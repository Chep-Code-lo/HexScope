use hexscope_core::{
    Error, analysis,
    file::{Document, Source},
    formats,
    jobs::{Control, Jobs, Output},
    metrics,
    modules::Registry,
    storage::Store,
    strings,
};
use serde_json::json;
use std::{
    io::Write,
    sync::{Arc, mpsc},
    time::Duration,
};
#[test]
fn close_cancels_dependent_work_and_releases_document() {
    let mut temp = tempfile::NamedTempFile::new().unwrap();
    temp.write_all(b"benign sample").unwrap();
    let d = Arc::new(Document::open(temp.path()).unwrap());
    let weak = Arc::downgrade(&d);
    let jobs = Jobs::new(1).unwrap();
    let (tx, rx) = mpsc::sync_channel(1);
    let key = d.info.id.clone();
    let j = jobs
        .start("other".into(), "diff".into(), Some(key.clone()), move |c| {
            tx.send(()).unwrap();
            loop {
                c.check()?;
                d.check()?;
                std::thread::yield_now()
            }
        })
        .unwrap();
    rx.recv_timeout(Duration::from_secs(5)).unwrap();
    jobs.close(&key);
    assert!(jobs.poll(&j.id).is_err());
    let until = std::time::Instant::now() + Duration::from_secs(3);
    while weak.upgrade().is_some() {
        assert!(std::time::Instant::now() < until);
        std::thread::sleep(Duration::from_millis(5))
    }
}
#[test]
fn replacement_and_queue_limit() {
    let jobs = Jobs::new(1).unwrap();
    let (tx, rx) = mpsc::sync_channel(1);
    let (started, ready) = mpsc::sync_channel(1);
    let first = jobs
        .start("a".into(), "hash".into(), None, move |_| {
            started.send(()).unwrap();
            rx.recv_timeout(Duration::from_secs(5)).unwrap();
            Ok(Output::default())
        })
        .unwrap();
    ready.recv_timeout(Duration::from_secs(5)).unwrap();
    for _ in 0..31 {
        jobs.start("b".into(), "hash".into(), None, |_| Ok(Output::default()))
            .unwrap();
    }
    assert!(matches!(
        jobs.start("c".into(), "hash".into(), None, |_| Ok(Output::default())),
        Err(Error::Limit(_))
    ));
    tx.send(()).unwrap();
    jobs.close("a");
    assert!(jobs.output(&first.id).is_err())
}
#[test]
fn zero_one_uniform_random_and_limits() {
    let mut seed = 42u32;
    let random = (0..4096)
        .map(|_| {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            seed as u8
        })
        .collect::<Vec<_>>();
    for data in [
        vec![],
        vec![0xff],
        vec![0; 4097],
        random,
        b"MZ".to_vec(),
        b"Hello world\0second\0third".to_vec(),
    ] {
        let mut f = tempfile::NamedTempFile::new().unwrap();
        f.write_all(&data).unwrap();
        let d = Document::open(f.path()).unwrap();
        let c = Control::default();
        assert!(d.read(0, 1024 * 1024 + 1).is_err());
        assert_eq!(d.read(0, data.len()).unwrap(), data);
        assert_eq!(formats::parse(&d).unwrap()["format"], "Binary");
        assert!(analysis::search(&d, &c, "F", true, 1).is_err());
        let r = strings::strings(&d, &c, &json!({"max":3}), 1).unwrap();
        assert!(r.rows.len() <= 1);
        if data.starts_with(b"Hello") {
            assert_eq!(r.rows[0]["value"], "Hel");
            assert!(r.incomplete);
            let r = strings::strings(&d, &c, &json!({"text":"WORLD","max":2}), 4).unwrap();
            assert_eq!(r.rows.len(), 1)
        }
        let r = metrics::diff(&d, &d, &c, 10).unwrap();
        assert_eq!(r.summary["Equal"], data.len().to_string());
        assert!(r.page(0, 513).is_err());
        let reg = Registry::builtins();
        assert!(reg.find("hash", &d).is_ok());
        assert!(reg.find("not-installed", &d).is_err());
    }
}
#[test]
fn workspace_isolation_and_settings() {
    let db = tempfile::NamedTempFile::new().unwrap();
    let mut f = tempfile::NamedTempFile::new().unwrap();
    f.write_all(b"123").unwrap();
    let mut store = Store::open(db.path()).unwrap();
    let mut d = Document::open(f.path()).unwrap();
    store.register(&mut d).unwrap();
    let key = d.info.key.clone();
    store.save_settings(&json!({"bpr":32,"lang":"vi"})).unwrap();
    assert!(store.save_settings(&json!({"bpr":0})).is_err());
    store.action("create", "Analysis").unwrap();
    assert!(store.path(&key).is_err());
    store.action("close", "").unwrap();
    assert!(store.path(&key).is_ok());
    drop(store);
    let mut store = Store::open(db.path()).unwrap();
    assert_eq!(store.settings().unwrap()["bpr"], 32);
    f.write_all(b"4").unwrap();
    let mut next = Document::open(f.path()).unwrap();
    store.register(&mut next).unwrap();
    assert!(next.info.changed);
    assert_eq!(next.info.key, key);
}
