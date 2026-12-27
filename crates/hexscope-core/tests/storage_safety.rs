use hexscope_core::{Error, file::Document, storage::Store};
use rusqlite::params;
use serde_json::{Value, json};
use std::fs;

fn memo() -> Value {
    json!({"id":"","offset":"1","length":"2","color":"#123456","body":"original"})
}

#[test]
fn batch_registration_rolls_back_keys_and_recents_on_error() {
    let tmp = tempfile::tempdir().unwrap();
    let mut store = Store::open(&tmp.path().join("db")).unwrap();
    let mut docs = ["one", "two", "three"].map(|name| {
        let path = tmp.path().join(name);
        fs::write(&path, name).unwrap();
        Document::open(&path).unwrap()
    });
    store
        .register(&mut Document::open(&docs[0].path).unwrap())
        .unwrap();
    store.action("clear", "").unwrap();
    let original = docs[0].info.key.clone();
    store
        .db
        .execute_batch(
            "CREATE TEMP TRIGGER fail_insert BEFORE INSERT ON workspace_files
         WHEN new.name = 'three' BEGIN SELECT RAISE(ABORT, 'write failed'); END;",
        )
        .unwrap();
    assert!(store.register_many(&mut docs).is_err());
    assert_eq!(docs[0].info.key, original);
    assert!(store.path(&docs[1].info.key).is_err());
    assert_eq!(store.boot().unwrap()["recent"], json!([]));
    store.db.execute_batch("DROP TRIGGER fail_insert").unwrap();
    store.register_many(&mut docs).unwrap();
    assert_ne!(docs[0].info.key, original);
    assert_eq!(store.boot().unwrap()["recent"].as_array().unwrap().len(), 3);
}

#[test]
fn edits_cannot_recreate_deleted_rows_or_bypass_the_create_limit() {
    let tmp = tempfile::tempdir().unwrap();
    let mut store = Store::open(&tmp.path().join("db")).unwrap();
    let path = tmp.path().join("ghi chú.bin");
    fs::write(&path, "hello").unwrap();
    let mut doc = Document::open(&path).unwrap();
    store.register(&mut doc).unwrap();
    let mut row = store.notes(&doc, Some(memo()), None).unwrap().remove(0);
    row["body"] = json!("edited");
    let updated = store.notes(&doc, Some(row.clone()), None).unwrap();
    assert_eq!(updated, std::slice::from_ref(&row));
    let id = row["id"].as_str().unwrap().to_owned();
    assert!(
        store
            .notes(&doc, Some(row.clone()), Some(id.clone()))
            .is_err()
    );
    assert!(store.notes(&doc, None, Some(id)).unwrap().is_empty());
    assert!(matches!(
        store.notes(&doc, Some(row), None),
        Err(Error::InvalidRange)
    ));
    assert!(store.notes(&doc, None, None).unwrap().is_empty());

    let stamp = format!("{}:{}", doc.info.size, doc.info.modified);
    store
        .db
        .execute(
            "WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<2000)
         INSERT INTO bookmarks SELECT i, ?1, ?2, '0', '1', 'a', '#123456' FROM n",
            params![doc.info.key, stamp],
        )
        .unwrap();
    assert!(matches!(
        store.notes(&doc, Some(memo()), None),
        Err(Error::Limit(_))
    ));
    let mut forged = memo();
    forged["id"] = json!("unknown");
    assert!(store.notes(&doc, Some(forged), None).is_err());
    assert_eq!(
        store
            .db
            .query_row("SELECT COUNT(*) FROM bookmarks", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        2000
    );
}

#[test]
fn notes_and_sessions_are_scoped_to_their_workspace_and_file_revision() {
    let tmp = tempfile::tempdir().unwrap();
    let mut store = Store::open(&tmp.path().join("db")).unwrap();
    let path = tmp.path().join("example");
    fs::write(&path, "hello").unwrap();
    let mut old = Document::open(&path).unwrap();
    store.register(&mut old).unwrap();
    let row = store.notes(&old, Some(memo()), None).unwrap().remove(0);
    let id = row["id"].as_str().unwrap().to_owned();
    let session = json!({"tabs":[{"key":old.info.key,"offset":"1","view":"hex"}]});
    store.session("default", session.clone()).unwrap();
    store.action("create", "other").unwrap();
    assert!(store.notes(&old, None, Some(id.clone())).is_err());
    assert!(store.session(&store.workspace, session.clone()).is_err());
    assert!(store.boot().unwrap()["session"].is_null());
    assert_eq!(store.action("close", "").unwrap()["session"], session);
    assert_eq!(
        store.notes(&old, None, None).unwrap(),
        std::slice::from_ref(&row)
    );
    fs::write(&path, "longer file").unwrap();
    let mut new = Document::open(&path).unwrap();
    store.register(&mut new).unwrap();
    assert!(new.info.changed);
    assert!(store.notes(&old, None, Some(id.clone())).is_err());
    assert!(store.notes(&new, None, Some(id)).is_err());
    assert!(store.notes(&new, Some(row), None).is_err());
    assert!(store.notes(&new, None, None).unwrap().is_empty());
    assert_eq!(
        store
            .db
            .query_row("SELECT body FROM bookmarks", [], |r| r.get::<_, String>(0))
            .unwrap(),
        "original"
    );
}

#[test]
fn a_failed_workspace_restore_preserves_the_last_working_workspace() {
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("db");
    let mut store = Store::open(&path).unwrap();
    store.action("create", "other").unwrap();
    let other = store.workspace.clone();
    store.action("close", "").unwrap();
    store
        .db
        .execute("INSERT INTO sessions VALUES(?, 'broken')", [&other])
        .unwrap();
    assert!(store.action("open", &other).is_err());
    assert_eq!(store.workspace, "default");
    // Valid JSON is not necessarily an iterable session for the WebView.
    let malformed = json!({"tabs":null}).to_string();
    store
        .db
        .execute(
            "UPDATE sessions SET data=? WHERE workspace=?",
            params![malformed, other],
        )
        .unwrap();
    assert!(matches!(
        store.action("open", &other),
        Err(Error::InvalidFormat(_))
    ));
    assert_eq!(store.workspace, "default");
    assert_eq!(
        store
            .db
            .query_row(
                "SELECT data FROM sessions WHERE workspace=?",
                [&other],
                |r| r.get::<_, String>(0)
            )
            .unwrap(),
        malformed
    );
    drop(store);
    let reopened = Store::open(&path).unwrap();
    assert_eq!(reopened.boot().unwrap()["workspace"]["id"], "default");
}

#[test]
fn malformed_session_writes_leave_the_existing_valid_record_intact() {
    let tmp = tempfile::tempdir().unwrap();
    let store = Store::open(&tmp.path().join("db")).unwrap();
    let original = json!({"tabs": [], "layout":{"split":"vertical", "ratio":33.5}});
    store.session("default", original.clone()).unwrap();
    for malformed in [
        json!({"tabs":null}),
        json!({"tabs":[{"key":3}]}),
        json!({"tabs":[{"key":"a","view":{"name":"hex"}}]}),
        json!({"tabs":[{"key":"a","offset":"18446744073709551616"}]}),
        json!({"tabs":[],"layout":{"side":"bad"}}),
        json!({"tabs":[],"layout":{"split":[]}}),
    ] {
        assert!(matches!(
            store.session("default", malformed),
            Err(Error::InvalidRange)
        ));
        assert_eq!(store.boot().unwrap()["session"], original);
    }
}
