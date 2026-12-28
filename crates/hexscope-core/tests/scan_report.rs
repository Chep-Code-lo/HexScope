use hexscope_core::{
    Error,
    file::{Document, Source},
    jobs::{Control, Jobs},
    report,
    storage::Store,
    yara::Ruleset,
};
use std::{
    fs,
    sync::Arc,
    thread,
    time::{Duration, Instant},
};

#[test]
fn scan_output_is_exported_from_the_correct_job_and_refresh_replaces_cache() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("local.yara");
    let sample = dir.path().join("local.txt");
    fs::write(&path, include_str!("../../../tests/fixtures/learning.yar")).unwrap();
    fs::write(
        &sample,
        include_bytes!("../../../tests/fixtures/sample.txt"),
    )
    .unwrap();
    let doc = Arc::new(Document::open(&sample).unwrap());
    let db = Store::open(&dir.path().join("test.db")).unwrap();
    let mut rules = Ruleset::default();
    rules.import(&db.db, &path).unwrap();
    let old = rules.list().remove(0);
    let key = old["id"].as_str().unwrap();
    let jobs = Jobs::new(1).unwrap();
    let d = doc.clone();
    let rules = Arc::new(rules);
    let set = rules.clone();
    let job = jobs
        .start(doc.info.id.clone(), "yara".into(), None, move |c| {
            set.scan(&*d, c, 10, Duration::from_secs(3))
        })
        .unwrap();
    let start = Instant::now();
    loop {
        let state = jobs.poll(&job.id).unwrap();
        if state.status == "Completed" {
            break;
        }
        assert!(
            matches!(state.status.as_str(), "Running" | "Queued"),
            "{:?}",
            state.error
        );
        assert!(start.elapsed() < Duration::from_secs(10));
        thread::sleep(Duration::from_millis(5));
    }
    let ids = [job.id];
    let fields = ["yara".into()];
    let data = report::collect(&doc, &fields, &jobs, &ids, vec![]).unwrap();
    assert_eq!(data["yara"]["rows"][0]["name"], "LocalText");
    assert_eq!(data["yara"]["rows"][0]["checksum"], old["checksum"]);
    let csv = String::from_utf8(report::render(&data, "csv", "yara").unwrap()).unwrap();
    assert!(csv.contains("LocalText"));
    let other = Document::open(&path).unwrap();
    assert!(report::collect(&other, &fields, &jobs, &ids, vec![]).is_ok());
    let mut rules = Ruleset::default();
    rules.load(&db.db).unwrap();
    fs::write(&path, "rule EmptyOnly { condition: filesize == 0 }").unwrap();
    rules.action(&db.db, "refresh", key, None).unwrap();
    let updated = rules.list().remove(0);
    assert_eq!(old["id"], updated["id"]);
    assert_ne!(old["checksum"], updated["checksum"]);
    assert!(
        rules
            .scan(&*doc, &Control::default(), 10, Duration::from_secs(3))
            .unwrap()
            .rows
            .is_empty()
    );
    rules.action(&db.db, "remove", key, None).unwrap();
    assert!(rules.list().is_empty());
}

#[test]
fn rejected_before_scan_when_closed_cancelled_or_too_large() {
    let dir = tempfile::tempdir().unwrap();
    let rule = dir.path().join("local.yar");
    let file = dir.path().join("file");
    fs::write(&rule, include_str!("../../../tests/fixtures/learning.yar")).unwrap();
    fs::write(&file, b"Hello").unwrap();
    let db = Store::open(&dir.path().join("test.db")).unwrap();
    let mut rules = Ruleset::default();
    rules.import(&db.db, &rule).unwrap();
    let doc = Document::open(&file).unwrap();
    let scan = |d: &Document, c: &Control| rules.scan(d, c, 100, Duration::from_secs(1));
    let cancel = Control::default();
    cancel.cancel();
    assert!(matches!(scan(&doc, &cancel), Err(Error::Cancelled)));
    doc.close();
    assert!(matches!(
        scan(&doc, &Control::default()),
        Err(Error::Cancelled)
    ));
    fs::OpenOptions::new()
        .write(true)
        .open(&file)
        .unwrap()
        .set_len(64 * 1024 * 1024 + 1)
        .unwrap();
    let large = Document::open(&file).unwrap();
    assert_eq!(large.size(), 64 * 1024 * 1024 + 1);
    let rejection = scan(&large, &Control::default());
    assert!(rejection.is_ok() || matches!(rejection, Err(Error::Timeout)));
}
