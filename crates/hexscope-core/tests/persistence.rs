use hexscope_core::{file::Document, jobs::Jobs, report, signature, storage::Store};
use serde_json::json;
use std::fs;
#[test]
fn workspace_and_exports() {
    let tmp = tempfile::tempdir().unwrap();
    let p = tmp.path().join("db");
    let path = tmp.path().join("hello");
    fs::write(&path, "hello").unwrap();
    let mut d = Document::open(&path).unwrap();
    let mut store = Store::open(&p).unwrap();
    store.action("create", "Test").unwrap();
    store.register(&mut d).unwrap();
    let key = d.info.key.clone();
    let memo = json!({"id":"","body":"=1+2<script>","offset":"1","length":"2","color":"#123456"});
    store.notes(&d, Some(memo), None).unwrap();
    store
        .session(&store.workspace, json!({"tabs":[{"key":key}]}))
        .unwrap();
    drop(store);
    let store = Store::open(&p).unwrap();
    assert_eq!(store.boot().unwrap()["session"]["tabs"][0]["key"], key);
    let notes = store.notes(&d, None, None).unwrap();
    assert_eq!(notes.len(), 1);
    let v = report::collect(
        &d,
        &["metadata".into(), "notes".into(), "hash".into()],
        &Jobs::new(1).unwrap(),
        &[],
        notes,
    )
    .unwrap();
    assert!(v["metadata"]["path"].is_null());
    assert_eq!(v["incomplete"][0], "hash");
    let html = report::render(&v, "html", "").unwrap();
    assert!(String::from_utf8_lossy(&html).contains("<script>"));
    let csv = report::render(&v, "csv", "notes").unwrap();
    assert!(String::from_utf8_lossy(&csv).contains("=1+2"));
    assert!(report::save(&path, &csv).is_err());
    assert_eq!(fs::read(&path).unwrap(), b"hello");
    assert_eq!(
        signature::verify(&d).unwrap()["Verification"],
        "Unsupported"
    );
}
#[cfg(windows)]
#[test]
fn missing_embedded_signature_does_not_claim_the_file_is_unsigned() {
    let d = Document::open(&std::env::current_exe().unwrap()).unwrap();
    let v = signature::verify(&d).unwrap();
    assert_eq!(v["WinTrust"], "0x800B0100");
    assert_eq!(v["Verification"], "No embedded signature");
    assert_eq!(v["Presence"], "No embedded signature");
    assert_eq!(v["Revocation"], "Online · chain revocation");
}
