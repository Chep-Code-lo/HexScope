use super::*;
use serde_json::json;
use std::{
    fs,
    sync::mpsc,
    time::{Duration, Instant},
};

const WAIT: Duration = Duration::from_secs(5);

fn completed(s: &State, id: &str) {
    let start = Instant::now();
    loop {
        let j = s.jobs.poll(id).unwrap();
        if j.status == "Completed" {
            return;
        }
        assert!(matches!(j.status.as_str(), "Queued" | "Running"), "{j:?}");
        assert!(start.elapsed() < WAIT);
        std::thread::sleep(Duration::from_millis(2));
    }
}

#[test]
fn stale_output_is_rejected_for_pages_and_exports_on_either_input() {
    for side in 0..2 {
        let dir = tempfile::tempdir().unwrap();
        let s = State::new(dir.path()).unwrap();
        let paths = [dir.path().join("a"), dir.path().join("b")];
        for path in &paths {
            fs::write(path, "abc").unwrap();
        }
        let files = s.many(paths.to_vec()).unwrap();
        let id = &files[0].id;
        let job = s
            .start(id.clone(), "diff".into(), json!({"other":files[1].id}))
            .unwrap();
        completed(&s, &job.id);
        let fields = ["diff".to_owned()];
        let ids = [job.id];
        let page = s.checked_output(&ids[0]).unwrap().1.page(0, 32).unwrap();
        assert_eq!(page["summary"]["Equal"], "3");
        s.check_report(id, &fields, &ids).unwrap();
        fs::write(&paths[side], "changed").unwrap();
        assert!(matches!(s.checked_output(&ids[0]), Err(Error::FileChanged)));
        assert!(matches!(
            s.check_report(id, &fields, &ids),
            Err(Error::FileChanged)
        ));
        let replacement = s.refresh(&files[side].id).unwrap();
        assert!(replacement.changed);
        assert!(s.jobs.poll(&ids[0]).is_err());
        assert!(s.handle(&files[side].id).is_err());
    }
}

#[test]
fn many_queued_closures_do_not_pin_documents_behind_a_busy_worker() {
    let dir = tempfile::tempdir().unwrap();
    let s = State::new(dir.path()).unwrap();
    s.save_settings(&json!({"workers":1})).unwrap();
    let (started, ready) = mpsc::channel();
    let (unblock, wait) = mpsc::channel();
    s.jobs
        .start("other".into(), "hash".into(), None, move |_| {
            started.send(()).unwrap();
            wait.recv_timeout(WAIT).unwrap();
            Ok(Output::default())
        })
        .unwrap();
    ready.recv_timeout(WAIT).unwrap();
    let path = dir.path().join("sample");
    fs::write(&path, b"xyz").unwrap();
    for _ in 0..20 {
        let file = s.many(vec![path.clone()]).unwrap().remove(0);
        let weak = Arc::downgrade(&s.handle(&file.id).unwrap());
        let queued = s.start(file.id.clone(), "hash".into(), json!({})).unwrap();
        assert_eq!(s.jobs.poll(&queued.id).unwrap().status, "Queued");
        s.jobs.cancel(&queued.id);
        s.release(&file.id);
        assert!(weak.upgrade().is_none());
        assert!(s.jobs.poll(&queued.id).is_err());
        assert!(s.start(file.id, "hash".into(), json!({})).is_err());
    }
    unblock.send(()).unwrap();
}

#[test]
fn workspace_and_invalid_preferences_cannot_overwrite_another_snapshot() {
    let dir = tempfile::tempdir().unwrap();
    let s = State::new(dir.path()).unwrap();
    let path = dir.path().join("sample");
    fs::write(&path, b"abc").unwrap();
    let d = s.many(vec![path.clone()]).unwrap().remove(0);
    s.save_settings(&json!({"limit":37})).unwrap();
    assert!(s.save_settings(&json!({"limit":0,"workers":1})).is_err());
    assert_eq!(*s.result_limit.read(), 37);
    assert_eq!(s.db.lock().settings().unwrap()["limit"], 37);
    s.db.lock().action("create", "Empty").unwrap();
    assert!(s.open_in(vec![path], "default").is_err());
    assert!(s.recent(&d.key).is_err());
    assert!(s.refresh(&d.id).is_ok());
    assert_eq!(
        s.db.lock().boot().unwrap()["recent"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn failed_multi_open_leaves_no_handles_or_recents() {
    let dir = tempfile::tempdir().unwrap();
    let s = State::new(dir.path()).unwrap();
    let good = dir.path().join("good");
    fs::write(&good, "abc").unwrap();
    assert!(matches!(
        s.many(vec![good, dir.path().join("missing")]),
        Err(Error::FileNotFound)
    ));
    assert!(s.files.lock().is_empty());
    assert_eq!(s.db.lock().boot().unwrap()["recent"], json!([]));
}

#[test]
fn rule_access_is_lazy_and_does_not_hold_workspace_database() {
    let dir = tempfile::tempdir().unwrap();
    let s = State::new(dir.path()).unwrap();
    assert!(s.rule_store.lock().is_none());
    let rule = dir.path().join("local.yar");
    fs::write(&rule, "rule EmptyFile { condition: filesize == 0 }").unwrap();
    s.with_rules(|rules, db| {
        assert!(s.db.try_lock().is_some());
        rules.import(&db.db, &rule)?;
        assert_eq!(rules.list().len(), 1);
        assert!(s.with_rules(|_, _| Ok(())).is_err());
        Ok(())
    })
    .unwrap();
    assert!(s.rule_store.lock().is_some());
    drop(s);
    let s = State::new(dir.path()).unwrap();
    s.with_rules(|rules, db| {
        rules.load(&db.db)?;
        assert_eq!(rules.list()[0]["rules"][0]["name"], "EmptyFile");
        Ok(())
    })
    .unwrap();
}

#[test]
fn rule_batches_are_atomic_and_only_successful_changes_evict_scans() {
    let dir = tempfile::tempdir().unwrap();
    let s = State::new(dir.path()).unwrap();
    let sample = dir.path().join("empty");
    fs::write(&sample, []).unwrap();
    let id = s.many(vec![sample]).unwrap().remove(0).id;
    let first = dir.path().join("first.yar");
    let second = dir.path().join("second.yar");
    let third = dir.path().join("third.yar");
    fs::write(&first, "rule EmptyFile { condition: filesize == 0 }").unwrap();
    fs::write(&second, "rule OneByte { condition: filesize == 1 }").unwrap();
    fs::write(&third, "rule Incomplete {").unwrap();
    let initial = s.update_rules("import", None, None, &[first]).unwrap();
    let scan = s.start(id.clone(), "yara".into(), json!({})).unwrap();
    let hash = s.start(id, "hash".into(), json!({})).unwrap();
    completed(&s, &scan.id);
    completed(&s, &hash.id);
    let batch = [second, third];
    assert!(matches!(
        s.update_rules("import", None, None, &batch),
        Err(Error::ParseFailed(_))
    ));
    assert_eq!(s.update_rules("list", None, None, &[]).unwrap(), initial);
    let mut from_disk = Ruleset::default();
    from_disk.load(&s.db.lock().db).unwrap();
    assert_eq!(from_disk.list(), initial);
    assert_eq!(
        s.checked_output(&scan.id).unwrap().1.rows[0]["name"],
        "EmptyFile"
    );
    fs::write(&batch[1], "rule TwoBytes { condition: filesize == 2 }").unwrap();
    assert_eq!(
        s.update_rules("import", None, None, &batch).unwrap().len(),
        3
    );
    assert!(s.jobs.poll(&scan.id).is_err());
    assert!(s.checked_output(&hash.id).is_ok());
    drop(s);
    let s = State::new(dir.path()).unwrap();
    assert_eq!(s.update_rules("list", None, None, &[]).unwrap().len(), 3);
}

#[test]
fn open_close_cycles_and_multiple_tabs_release_all_sources() {
    let dir = tempfile::tempdir().unwrap();
    let s = State::new(dir.path()).unwrap();
    let mut paths = vec![];
    for i in 0..10 {
        let path = dir.path().join(format!("Mẫu {i}.txt"));
        fs::write(&path, [i, 2, 3]).unwrap();
        paths.push(path);
    }
    for _ in 0..100 {
        let doc = s.many(vec![paths[0].clone()]).unwrap().remove(0);
        assert_eq!(doc.size, "3");
        let weak = Arc::downgrade(&s.handle(&doc.id).unwrap());
        assert_eq!(s.get(&doc.id).unwrap().read(0, 3).unwrap(), [0, 2, 3]);
        s.release(&doc.id);
        assert!(weak.upgrade().is_none());
    }
    let files = s.many(paths).unwrap();
    for _ in 0..10 {
        for (i, file) in files.iter().enumerate().rev() {
            assert_eq!(s.get(&file.id).unwrap().read(0, 1).unwrap(), [i as u8]);
        }
    }
    for file in files {
        s.release(&file.id);
    }
    assert!(s.files.lock().is_empty());
}
