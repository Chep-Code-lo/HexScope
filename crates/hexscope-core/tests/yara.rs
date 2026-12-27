use hexscope_core::{Error, file::Document, jobs::Control, storage::Store, yara::Ruleset};
use std::{fs, time::Duration};
#[test]
fn local_rules() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("file.yar");
    let data = dir.path().join("hello.txt");
    fs::write(&data, "hexscope").unwrap();
    let doc = Document::open(&data).unwrap();
    let db = Store::open(&dir.path().join("db")).unwrap();
    let mut rules = Ruleset::default();
    let src = "rule hello { strings: $a = \"hexscope\" condition: $a } rule other { condition: filesize == 0 }";
    fs::write(&path, src).unwrap();
    rules.import(&db.db, &path).unwrap();
    let i = rules.list()[0]["id"].as_str().unwrap().to_owned();
    let scan = |r: &Ruleset| {
        r.scan(&doc, &Control::default(), 200, Duration::from_secs(10))
            .unwrap()
            .rows
            .len()
    };
    assert_eq!(scan(&rules), 1);
    for bad in [
        "rule x {",
        "rule x { condition:true } rule x { condition:true }",
        "include \"etc.yar\"",
    ] {
        fs::write(&path, bad).unwrap();
        assert!(rules.import(&db.db, &path).is_err());
        assert_eq!(scan(&rules), 1)
    }
    rules
        .action(&db.db, "rule", &i, Some("hello".into()))
        .unwrap();
    assert_eq!(scan(&rules), 0);
    let mut loaded = Ruleset::default();
    loaded.load(&db.db).unwrap();
    assert_eq!(scan(&loaded), 0);
    assert!(matches!(
        loaded.scan(&doc, &Control::default(), 10, Duration::ZERO),
        Err(Error::Timeout)
    ));
    loaded.action(&db.db, "toggle", &i, None).unwrap();
    assert!(
        loaded
            .scan(&doc, &Control::default(), 10, Duration::from_secs(2))
            .is_err()
    );
}
