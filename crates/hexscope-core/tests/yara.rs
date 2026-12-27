use hexscope_core::{Error, file::Document, jobs::Control, storage::Store, yara::Ruleset};
use std::{fs, time::Duration};

#[test]
fn broken_persisted_collection_can_be_inspected_skipped_and_removed() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(&dir.path().join("rules.db")).unwrap();
    let good = dir.path().join("valid.yar");
    let broken = dir.path().join("stale.yar");
    fs::write(&good, "rule Good { condition: filesize > 0 }").unwrap();
    fs::write(&broken, "rule Old { condition: true }").unwrap();
    let mut initial = Ruleset::default();
    initial.import(&db.db, &good).unwrap();
    initial.import(&db.db, &broken).unwrap();
    let key = initial.list()[0]["id"].as_str().unwrap().to_owned();
    let invalid = "rule Old { condition: missing_identifier }";
    db.db
        .execute(
            "UPDATE collections SET source=? WHERE id=?",
            [invalid, &key],
        )
        .unwrap();
    let mut rules = Ruleset::default();
    rules.action(&db.db, "list", "", None).unwrap();
    let list = rules.list();
    assert_eq!(list.len(), 2);
    let bad = list.iter().find(|item| item["id"] == key).unwrap();
    assert_eq!(bad["source"], invalid);
    assert_eq!(bad["enabled"], false);
    assert!(
        bad["compileError"]
            .as_str()
            .unwrap()
            .contains("missing_identifier")
    );
    assert_eq!(bad["rules"], serde_json::json!([]));
    assert_eq!(bad["warnings"], serde_json::json!([]));
    assert!(rules.action(&db.db, "toggle", &key, None).is_err());
    let doc = Document::open(&good).unwrap();
    let scan = |rules: &Ruleset| rules.scan(&doc, &Control::default(), 10, Duration::from_secs(5));
    let result = scan(&rules).unwrap();
    assert_eq!(result.rows.len(), 1);
    assert_eq!(result.rows[0]["name"], "Good");
    let healthy = list.iter().find(|item| item["id"] != key).unwrap();
    assert!(healthy.get("compileError").is_none());
    let other = healthy["id"].as_str().unwrap();
    rules.action(&db.db, "toggle", other, None).unwrap();
    assert!(matches!(scan(&rules), Err(Error::InvalidRange)));
    rules.action(&db.db, "toggle", other, None).unwrap();
    rules.action(&db.db, "remove", &key, None).unwrap();
    let mut reopened = Ruleset::default();
    reopened.load(&db.db).unwrap();
    assert_eq!(reopened.list(), std::slice::from_ref(healthy));
    assert_eq!(scan(&reopened).unwrap().rows.len(), 1);
}

#[test]
fn invalid_collection_recovers_only_after_successful_refresh() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(&dir.path().join("rules.db")).unwrap();
    let path = dir.path().join("recover.yar");
    let source = "rule Healthy { condition: true }";
    fs::write(&path, source).unwrap();
    Ruleset::default().import(&db.db, &path).unwrap();
    db.db
        .execute("UPDATE collections SET source='rule incomplete {'", [])
        .unwrap();
    let mut rules = Ruleset::default();
    rules.load(&db.db).unwrap();
    let original = rules.list();
    let id = original[0]["id"].as_str().unwrap();
    fs::write(&path, "rule still_invalid {").unwrap();
    assert!(rules.action(&db.db, "refresh", id, None).is_err());
    assert_eq!(rules.list(), original);
    fs::write(&path, source).unwrap();
    rules.action(&db.db, "refresh", id, None).unwrap();
    let item = &rules.list()[0];
    assert_eq!(item["id"], id);
    assert!(item.get("compileError").is_none());
    assert_eq!(item["enabled"], true);
    let doc = Document::open(&path).unwrap();
    let result = rules
        .scan(&doc, &Control::default(), 10, Duration::from_secs(5))
        .unwrap();
    assert_eq!(result.rows[0]["name"], "Healthy");
}
#[test]
fn corrupt_exclusions_do_not_reenable_rules_on_refresh() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(&dir.path().join("rules.db")).unwrap();
    let path = dir.path().join("exclusions.yar");
    fs::write(&path, "rule Test { condition: true }").unwrap();
    Ruleset::default().import(&db.db, &path).unwrap();
    db.db
        .execute("UPDATE collections SET disabled='['", [])
        .unwrap();
    let mut rules = Ruleset::default();
    rules.load(&db.db).unwrap();
    let item = rules.list().remove(0);
    assert!(item["compileError"].is_string());
    assert_eq!(item["enabled"], false);
    rules
        .action(&db.db, "refresh", item["id"].as_str().unwrap(), None)
        .unwrap();
    let mut reopened = Ruleset::default();
    reopened.load(&db.db).unwrap();
    let refreshed = reopened.list().remove(0);
    assert_eq!(refreshed["enabled"], false);
    assert!(refreshed.get("compileError").is_none());
}

#[test]
fn disabling_a_required_rule_names_its_dependent_and_preserves_the_snapshot() {
    let dir = tempfile::tempdir().unwrap();
    let db = Store::open(&dir.path().join("rules.db")).unwrap();
    let path = dir.path().join("references.yar");
    let src = r#"
        private rule Base { condition: filesize > 0 }
        rule Similar { meta: description = "Base" condition: false }
        // Base is also mentioned here. Đối chiếu theo vị trí byte.
        rule Removed { condition: false }
        rule NeedsBase { condition: Base and filesize > 0 }
        rule Other { condition: true }
    "#;
    fs::write(&path, src).unwrap();
    let mut rules = Ruleset::default();
    rules.import(&db.db, &path).unwrap();
    let id = rules.list()[0]["id"].as_str().unwrap().to_owned();
    let toggle =
        |rules: &mut Ruleset, name: &str| rules.action(&db.db, "rule", &id, Some(name.into()));
    toggle(&mut rules, "Removed").unwrap();
    let before = rules.list();
    let error = toggle(&mut rules, "Base").unwrap_err();
    assert!(
        matches!(&error, Error::RuleDependency { rule, dependent } if rule == "Base" && dependent == "NeedsBase")
    );
    let err = error.to_string();
    assert!(
        err.contains("NeedsBase") && err.contains("depends on"),
        "{err}"
    );
    assert!(
        err.contains("Base") && !err.contains("E009") && !err.contains("Similar"),
        "{err}"
    );
    assert_eq!(rules.list(), before);
    let mut restored = Ruleset::default();
    restored.load(&db.db).unwrap();
    assert_eq!(restored.list(), before);
    let doc = Document::open(&path).unwrap();
    let result = restored
        .scan(&doc, &Control::default(), 10, Duration::from_secs(5))
        .unwrap();
    assert!(result.rows.iter().any(|r| r["name"] == "NeedsBase"));
    toggle(&mut restored, "NeedsBase").unwrap();
    toggle(&mut restored, "Base").unwrap();
    assert_eq!(
        restored.list()[0]["disabled"],
        serde_json::json!(["Removed", "NeedsBase", "Base"])
    );
}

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
