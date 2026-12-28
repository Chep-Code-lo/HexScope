use hexscope_core::{
    analysis::{CHUNK, search},
    file::{Document, Source, inspect},
    jobs::{Control, Jobs},
    offset,
};
use std::{
    io::{Seek, SeekFrom, Write},
    time::Duration,
};
#[test]
fn bounds_and_inspection() {
    let mut f = tempfile::NamedTempFile::new().unwrap();
    f.write_all(&[1, 2, 255]).unwrap();
    let d = Document::open(f.path()).unwrap();
    assert_eq!(d.read(1, 2).unwrap(), [2, 255]);
    assert!(d.read(u64::MAX, 2).is_err());
    assert!(d.read(3, 1).is_err());
    assert_eq!(inspect(&d, 0, true).unwrap()["UInt16"], "513");
    assert_eq!(inspect(&d, 0, false).unwrap()["UInt16"], "258");
    assert!(inspect(&d, 2, false).unwrap()["UInt16"].is_null());
    assert!(offset("-1").is_err());
    assert_eq!(offset("9007199254740993").unwrap(), 9007199254740993);
    assert_eq!(offset("0x80").unwrap(), 128);
    assert_eq!(offset("0Xff").unwrap(), 255);
    f.write_all(&[0]).unwrap();
    assert!(d.read(0, 1).is_err())
}
#[test]
fn five_gib_tail() {
    let mut f = tempfile::NamedTempFile::new().unwrap();
    let n = 5u64 << 30;
    f.seek(SeekFrom::Start(n)).unwrap();
    f.write_all(b"end").unwrap();
    let d = Document::open(f.path()).unwrap();
    assert_eq!(d.size(), n + 3);
    assert_eq!(d.read(n, 3).unwrap(), b"end")
}
#[test]
fn across_boundary() {
    let mut f = tempfile::NamedTempFile::new().unwrap();
    f.write_all(&vec![0; CHUNK - 1]).unwrap();
    f.write_all(b"aaa").unwrap();
    let d = Document::open(f.path()).unwrap();
    let o = search(&d, &Control::default(), "61 61", true, 10).unwrap();
    assert_eq!(o.rows.len(), 2);
    assert_eq!(o.rows[0]["offset"], (CHUNK - 1).to_string())
}
#[test]
fn cancellation() {
    let jobs = Jobs::new(1).unwrap();
    let j = jobs
        .start("d".into(), "test".into(), None, |c| {
            loop {
                c.check()?;
                std::thread::yield_now()
            }
        })
        .unwrap();
    jobs.cancel(&j.id);
    for _ in 0..200 {
        if jobs.poll(&j.id).unwrap().status == "Cancelled" {
            jobs.close("d");
            assert!(jobs.poll(&j.id).is_err());
            return;
        }
        std::thread::sleep(Duration::from_millis(5))
    }
    panic!("cancellation deadline")
}
