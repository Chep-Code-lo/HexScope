use hexscope_core::{
    Error,
    file::{Document, Source},
    jobs::Control,
    ops,
    storage::Store,
    yara::Ruleset,
};
use serde_json::json;
use std::fs;

#[test]
fn arbitrary_path_operations_roundtrip() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("data.bin");
    let path = file.to_string_lossy().to_string();
    ops::write_file(&path, b"abcdef", false).unwrap();
    ops::patch(&path, 2, b"XY").unwrap();
    assert_eq!(fs::read(&file).unwrap(), b"abXYef");
    ops::write_file(&path, b"!", true).unwrap();
    assert_eq!(fs::read(&file).unwrap(), b"abXYef!");
    ops::truncate(&path, 4).unwrap();
    assert_eq!(fs::read(&file).unwrap(), b"abXY");
    let copy = dir.path().join("copy.bin").to_string_lossy().to_string();
    ops::copy_file(&path, &copy, true).unwrap();
    assert_eq!(fs::read(&copy).unwrap(), b"abXY");
    assert_eq!(ops::read_file(&path).unwrap()["size"], "4");
    assert_eq!(
        ops::list_dir(&dir.path().to_string_lossy()).unwrap()["rows"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    ops::remove(&copy).unwrap();
    assert!(!dir.path().join("copy.bin").exists());
}

#[test]
fn reads_beyond_old_one_mib_limit_are_allowed() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("large");
    fs::write(&file, vec![7u8; 2 * 1024 * 1024 + 5]).unwrap();
    let doc = Document::open(&file).unwrap();
    assert_eq!(
        doc.read(0, 2 * 1024 * 1024 + 5).unwrap().len(),
        2 * 1024 * 1024 + 5
    );
    let out = hexscope_core::metrics::diff(&doc, &doc, &Control::default(), 10).unwrap();
    assert_eq!(
        out.page(0, 600).unwrap()["rows"].as_array().unwrap().len(),
        1
    );
    assert_eq!(doc.size() as usize, 2 * 1024 * 1024 + 5);
}

#[test]
fn yara_includes_are_enabled() {
    let dir = tempfile::tempdir().unwrap();
    let included = dir.path().join("base.yar");
    fs::write(&included, "rule Base { condition: filesize > 0 }").unwrap();
    let main = dir.path().join("main.yar");
    fs::write(
        &main,
        "include \"base.yar\"\nrule UsesBase { condition: Base }",
    )
    .unwrap();
    let db = Store::open(&dir.path().join("db")).unwrap();
    let mut rules = Ruleset::default();
    rules.import(&db.db, &main).unwrap();
    let item = rules.list().remove(0);
    assert!(item.get("compileError").is_none());
    let names: Vec<_> = item["rules"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["name"].as_str().unwrap().to_owned())
        .collect();
    assert!(names.contains(&"UsesBase".to_string()), "{names:?}");
}

#[test]
fn rule_collections_accept_any_extension_and_many_rules() {
    let dir = tempfile::tempdir().unwrap();
    let rule = dir.path().join("rules.txt");
    let mut source = String::new();
    for i in 0..600 {
        source.push_str(&format!("rule R{i} {{ condition: filesize == {i} }}\n"));
    }
    fs::write(&rule, source).unwrap();
    let db = Store::open(&dir.path().join("db")).unwrap();
    let mut rules = Ruleset::default();
    rules.import(&db.db, &rule).unwrap();
    assert_eq!(rules.list()[0]["rules"].as_array().unwrap().len(), 600);
}

#[test]
fn direct_yara_operation_scans_with_includes() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join("base.yar"), "rule Base { condition: true }").unwrap();
    let main = dir.path().join("main.yar");
    fs::write(
        &main,
        "include \"base.yar\"\nrule UsesBase { condition: Base }",
    )
    .unwrap();
    let target = dir.path().join("target");
    fs::write(&target, b"hello").unwrap();
    let out = ops::yara_scan_all(&main.to_string_lossy(), &target.to_string_lossy()).unwrap();
    let names: Vec<_> = out["rows"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["name"].as_str().unwrap().to_owned())
        .collect();
    assert!(names.contains(&"UsesBase".to_string()), "{names:?}");
}

#[test]
fn error_variants_remain_typed() {
    assert!(matches!(
        ops::read_file("definitely-missing-file-xyz"),
        Err(Error::Io(_)) | Err(Error::FileNotFound)
    ));
    let _ = json!({});
}
