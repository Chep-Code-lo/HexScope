use hexscope_core::{
    Error,
    file::{Document, Source, hex},
    jobs::{Control, Jobs, Output},
    modules::{Registry, Request},
    timestamp,
};
use serde_json::json;
use std::{
    fs,
    sync::mpsc,
    time::{Duration, SystemTime},
};

const WAIT: Duration = Duration::from_secs(5);

#[test]
fn late_success_after_cancel_is_not_published_or_retained_after_clear() {
    let jobs = Jobs::new(1).unwrap();
    let (sent, ready) = mpsc::sync_channel(1);
    let (release, wait) = mpsc::sync_channel(1);
    let job = jobs
        .start("doc".into(), "strings".into(), None, move |_| {
            let result = Output {
                rows: (0..10_000).map(|_| "x".repeat(192).into()).collect(),
                ..Output::default()
            };
            sent.send(()).unwrap();
            wait.recv_timeout(WAIT).unwrap();
            Ok(result)
        })
        .unwrap();
    ready.recv_timeout(WAIT).unwrap();
    jobs.cancel(&job.id);
    release.send(()).unwrap();
    let until = std::time::Instant::now() + WAIT;
    loop {
        match jobs.poll(&job.id).unwrap().status.as_str() {
            "Cancelled" => break,
            "Running" => {
                assert!(std::time::Instant::now() < until);
                std::thread::yield_now();
            }
            status => panic!("unexpected late result status {status}"),
        }
    }
    assert!(jobs.output(&job.id).is_err());
    jobs.clear();
    assert!(matches!(jobs.poll(&job.id), Err(Error::Cancelled)));
}

#[test]
fn long_unicode_readonly_path_can_reopen_without_changing_source() {
    let temp = tempfile::tempdir().unwrap();
    let mut dir = temp.path().to_path_buf();
    for _ in 0..8 {
        dir.push("sample-đường-dẫn-dài-01234567890123456789");
    }
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("dữ-liệu.bin");
    fs::write(&path, [0xa5]).unwrap();
    let original = path.metadata().unwrap().permissions();
    let mut protected = original.clone();
    protected.set_readonly(true);
    fs::set_permissions(&path, protected).unwrap();
    let first = Document::open(&path).unwrap();
    let other = Document::open(&path).unwrap();
    assert_ne!(first.info.id, other.info.id);
    assert_eq!(first.info.name, "dữ-liệu.bin");
    assert_eq!(first.read(0, 1).unwrap(), [0xa5]);
    drop(first);
    assert_eq!(other.read(0, 1).unwrap(), [0xa5]);
    drop(other);
    assert!(path.metadata().unwrap().permissions().readonly());
    fs::set_permissions(&path, original).unwrap();
    assert_eq!(fs::read(path).unwrap(), [0xa5]);
}

#[cfg(windows)]
#[test]
fn windows_exclusive_handle_returns_the_io_error_and_releases_cleanly() {
    use std::os::windows::fs::OpenOptionsExt;
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("held.bin");
    fs::write(&path, b"data").unwrap();
    let held = fs::File::options()
        .read(true)
        .share_mode(0)
        .open(&path)
        .unwrap();
    assert!(matches!(Document::open(&path), Err(Error::Io(e)) if e.raw_os_error()==Some(32)));
    drop(held);
    assert_eq!(Document::open(&path).unwrap().read(0, 4).unwrap(), b"data");
}

#[test]
fn queued_cancel_and_closed_worker_do_not_start_another_pool() {
    let jobs = Jobs::new(1).unwrap();
    let (started, ready) = mpsc::channel();
    let (unblock, wait) = mpsc::channel();
    let (ran, executed) = mpsc::channel();
    let active = jobs
        .start("a".into(), "hash".into(), None, move |_| {
            started.send(()).unwrap();
            wait.recv_timeout(WAIT).unwrap();
            Ok(Output::default())
        })
        .unwrap();
    ready.recv_timeout(WAIT).unwrap();
    let queued = jobs
        .start("b".into(), "hash".into(), None, move |_| {
            ran.send(()).unwrap();
            Ok(Output::default())
        })
        .unwrap();
    assert_eq!(jobs.poll(&queued.id).unwrap().status, "Queued");
    jobs.cancel(&queued.id);
    assert_eq!(jobs.poll(&queued.id).unwrap().status, "Cancelled");
    jobs.close("a");
    assert!(jobs.poll(&active.id).is_err());
    jobs.clear();
    assert!(jobs.poll(&queued.id).is_err());
    if std::thread::available_parallelism().is_ok_and(|n| n.get() > 1) {
        assert!(matches!(jobs.configure(2), Err(Error::Limit(_))));
    }
    jobs.configure(1).unwrap();
    unblock.send(()).unwrap();
    assert_eq!(
        executed.recv_timeout(WAIT),
        Err(mpsc::RecvTimeoutError::Disconnected)
    );
}

#[test]
fn rejected_preferences_preserve_worker_configuration() {
    let jobs = Jobs::new(1).unwrap();
    assert!(matches!(
        jobs.configure_with(2, || Err(Error::InvalidRange)),
        Err(Error::InvalidRange)
    ));
    let (unblock, wait) = mpsc::channel();
    jobs.start("a".into(), "hash".into(), None, move |_| {
        wait.recv_timeout(WAIT).unwrap();
        Ok(Output::default())
    })
    .unwrap();
    jobs.configure(1).unwrap();
    unblock.send(()).unwrap();
}

#[test]
fn diff_checks_the_other_input_even_when_there_is_no_common_prefix() {
    let dir = tempfile::tempdir().unwrap();
    let a = dir.path().join("a");
    let b = dir.path().join("b");
    fs::write(&a, []).unwrap();
    fs::write(&b, b"ok").unwrap();
    let doc = Document::open(&a).unwrap();
    let other = Document::open(&b).unwrap();
    let provider = Registry::builtins().find("diff", &doc).unwrap();
    fs::write(&b, b"changed").unwrap();
    let result = provider.execute(&Request {
        doc: &doc,
        other: Some(&other),
        options: &json!({}),
        control: &Control::default(),
        limit: 100,
        rules: &Default::default(),
    });
    assert!(matches!(result, Err(Error::FileChanged)));
}

#[test]
fn timestamp_and_hex_boundaries() {
    let epoch = SystemTime::UNIX_EPOCH;
    assert_eq!(
        timestamp(epoch - Duration::from_millis(125)),
        "1969-12-31T23:59:59.875Z"
    );
    if let Some(too_late) = epoch.checked_add(Duration::from_secs(253_402_300_800)) {
        assert!(timestamp(too_late).is_empty());
    }
    assert_eq!(hex(&[]), "");
    assert_eq!(hex(&[0, 1, 15, 16, 127, 128, 255]), "00 01 0F 10 7F 80 FF");
}

#[test]
fn moved_and_removed_files_invalidate_reads() {
    let dir = tempfile::tempdir().unwrap();
    let name = dir.path().join("Dữ liệu.bin");
    let moved = dir.path().join("moved");
    fs::write(&name, b"read only").unwrap();
    let d = Document::open(&name).unwrap();
    fs::rename(&name, &moved).unwrap();
    assert!(matches!(d.read(0, 1), Err(Error::FileChanged)));
    let d = Document::open(&moved).unwrap();
    fs::remove_file(&moved).unwrap();
    assert!(matches!(d.read(0, 1), Err(Error::FileChanged)));
}

#[cfg(unix)]
#[test]
fn same_size_and_mtime_replacement_does_not_reuse_the_old_handle() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("data");
    let replacement = dir.path().join("next");
    fs::write(&path, b"before").unwrap();
    let d = Document::open(&path).unwrap();
    fs::write(&replacement, b"after!").unwrap();
    let stamp = fs::metadata(&path).unwrap().modified().unwrap();
    fs::File::open(&replacement)
        .unwrap()
        .set_modified(stamp)
        .unwrap();
    fs::rename(&replacement, &path).unwrap();
    assert!(matches!(d.read(0, 6), Err(Error::FileChanged)));
}
