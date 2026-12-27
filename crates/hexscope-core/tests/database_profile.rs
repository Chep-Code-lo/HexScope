use hexscope_core::{file::Document, storage::Store};
use serde_json::{Value, json};
use std::{fs, path::Path};

fn file(dir: &Path, name: &str) -> Document {
    let path = dir.join(name);
    fs::write(&path, b"fixture").unwrap();
    Document::open(&path).unwrap()
}

fn recent(store: &Store) -> Vec<Value> {
    let recent = store.list_recent_files().unwrap();
    assert_eq!(store.boot().unwrap()["recent"].as_array(), Some(&recent));
    recent
}

#[test]
fn recent_list_tracks_new_reopened_and_batched_files_and_respects_history() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Store::open(&dir.path().join("workspace.db")).unwrap();
    assert!(recent(&db).is_empty());
    let mut a = file(dir.path(), "một.bin");
    db.register(&mut a).unwrap();
    let first = recent(&db);
    assert_eq!(
        first,
        [json!({"id":a.info.key,"name":a.info.name,"path":a.info.path})]
    );
    let mut batch = [file(dir.path(), "two"), file(dir.path(), "three")];
    db.register_many(&mut batch).unwrap();
    let all = recent(&db);
    assert_eq!(all.len(), 3);
    // Make old times deterministic even on systems with coarse clock precision.
    db.db
        .execute("UPDATE recent_files SET opened='2000-01-01'", [])
        .unwrap();
    let mut reopened = Document::open(&a.path).unwrap();
    db.register(&mut reopened).unwrap();
    assert_eq!(reopened.info.key, a.info.key);
    let reordered = recent(&db);
    assert_eq!(reordered.len(), 3);
    assert_eq!(reordered[0], first[0]);
    db.action("clear", "").unwrap();
    assert!(recent(&db).is_empty());
    db.save_settings(&json!({"recent":false})).unwrap();
    db.register(&mut reopened).unwrap();
    assert!(recent(&db).is_empty());
    assert_eq!(db.path(&a.info.key).unwrap(), a.path);
}

#[test]
fn recent_list_is_bounded_workspace_local_and_independent_of_session_restore() {
    let dir = tempfile::tempdir().unwrap();
    let database = dir.path().join("workspace.db");
    let mut db = Store::open(&database).unwrap();
    let mut files: Vec<_> = (0..32)
        .map(|i| file(dir.path(), &format!("local-{i}")))
        .collect();
    db.register_many(&mut files).unwrap();
    let local = recent(&db);
    assert_eq!(local.len(), 24);
    let session = json!({"tabs":[{"key":files[0].info.key,"offset":"4","view":"hex"}]});
    db.session("default", session.clone()).unwrap();
    db.action("create", "Second").unwrap();
    assert!(recent(&db).is_empty());
    let mut same = Document::open(&files[0].path).unwrap();
    db.register(&mut same).unwrap();
    assert_ne!(same.info.key, files[0].info.key);
    assert_eq!(recent(&db).len(), 1);
    let restored = db.action("close", "").unwrap();
    assert_eq!(restored["session"], session);
    assert_eq!(recent(&db), local);
    drop(db);
    let reopened = Store::open(&database).unwrap();
    assert_eq!(recent(&reopened), local);
    assert_eq!(reopened.boot().unwrap()["session"], session);
}

#[cfg(debug_assertions)]
#[test]
fn query_scopes_count_actual_statements_without_mutating_payloads() {
    use hexscope_core::storage::profiling::capture;
    let dir = tempfile::tempdir().unwrap();
    let mut db = Store::open(&dir.path().join("workspace.db")).unwrap();
    let mut d = file(dir.path(), "alpha");
    db.register(&mut d).unwrap();
    let (boot, scan) = capture(|| db.boot().unwrap());
    let (recent, list) = capture(|| db.list_recent_files().unwrap());
    assert_eq!(boot["recent"].as_array(), Some(&recent));
    assert_eq!(scan.queries, 5);
    assert_eq!(list.queries, 1);
    let (notes, read) = capture(|| db.notes(&d, None, None).unwrap());
    assert_eq!(read.queries, 2);
    assert!(notes.is_empty());
    let note = json!({"id":"","offset":"0","length":"1","body":"sample","color":"#123456"});
    let (saved, insert) = capture(|| db.notes(&d, Some(note), None).unwrap());
    assert_eq!(insert.queries, 4);
    assert_eq!(saved, db.notes(&d, None, None).unwrap());
    let (_, empty) = capture(|| ());
    assert_eq!(empty.queries, 0);
}
