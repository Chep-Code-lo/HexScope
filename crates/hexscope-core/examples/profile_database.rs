//! Warm, repeatable database probes. Uses a private temporary directory only.
use hexscope_core::{Result, file::Document, storage::Store};
use parking_lot::Mutex;
use serde_json::{Value, json};
use std::{fs, hint::black_box, time::Instant};

fn probe(db: &Mutex<Store>, name: &str, work: impl Fn(&Store) -> Result<Value>) -> Result<()> {
    const N: usize = 200;
    for _ in 0..10 {
        black_box(work(&db.lock())?);
    }
    let mut samples = Vec::with_capacity(N);
    #[cfg(debug_assertions)]
    let mut details = Vec::with_capacity(N);
    let mut payload = 0;
    #[cfg(debug_assertions)]
    let mut queries = 0;
    for _ in 0..N {
        let entry = Instant::now();
        let store = db.lock();
        let held = Instant::now();
        #[cfg(not(debug_assertions))]
        let value = work(&store)?;
        #[cfg(debug_assertions)]
        let (value, stages) = hexscope_core::storage::profiling::capture(|| work(&store));
        #[cfg(debug_assertions)]
        let value = value?;
        drop(store);
        let released = Instant::now();
        let encoded = serde_json::to_vec(&value)?;
        let finish = Instant::now();
        #[cfg(debug_assertions)]
        {
            queries = stages.queries;
            details.push([
                stages.sql.as_secs_f64() * 1e6,
                stages.transform.as_secs_f64() * 1e6,
                stages.json.as_secs_f64() * 1e6,
                stages.transaction.as_secs_f64() * 1e6,
            ]);
        }
        payload = black_box(encoded.len());
        samples.push([
            (held - entry).as_secs_f64() * 1e6,
            (released - held).as_secs_f64() * 1e6,
            (finish - released).as_secs_f64() * 1e6,
            (finish - entry).as_secs_f64() * 1e6,
        ]);
    }
    let mut report = json!({"name":name,"samples":N,"bytes":payload});
    let mut summarize = |samples: &mut [[f64; 4]], labels: [&str; 4]| {
        for (i, label) in labels.into_iter().enumerate() {
            samples.sort_unstable_by(|a, b| a[i].total_cmp(&b[i]));
            report[label] = json!({
                "median": (samples[N/2-1][i]+samples[N/2][i])/2.,
                "p95":samples[(N*95).div_ceil(100)-1][i],
            });
        }
    };
    summarize(&mut samples, ["waitUs", "heldUs", "encodeUs", "totalUs"]);
    #[cfg(debug_assertions)]
    {
        summarize(
            &mut details,
            ["sqlUs", "transformUs", "jsonUs", "transactionUs"],
        );
        report["sqlQueries"] = json!(queries);
    }
    println!("{report}");
    Ok(())
}

fn main() -> Result<()> {
    let tmp = tempfile::tempdir_in(".")?;
    let mut db = Store::open(&tmp.path().join("profile.sqlite"))?;
    for i in 0..64 {
        db.action("create", &format!("Workspace {i:02}"))?;
    }
    db.save_settings(&json!({"recent":true,"theme":"dark","lang":"vi","cache":8,"workers":2}))?;
    let mut files = Vec::new();
    for i in 0..32 {
        let path = tmp.path().join(format!("mẫu-{i:02}.bin"));
        fs::write(&path, [0u8; 4096])?;
        files.push(Document::open(&path)?);
    }
    db.register_many(&mut files)?;
    let tabs: Vec<_> = files
        .iter()
        .map(|d| json!({"key":d.info.key,"view":"hex","offset":"4095"}))
        .collect();
    db.session(&db.workspace,json!({"tabs":tabs,"layout":{"side":220,"ratio":50,"split":"none"},"active":files[0].info.key}))?;
    for (index, count) in [(1, 100), (2, 2000)] {
        let d = &files[index];
        let stamp = format!("{}:{}", d.info.size, d.info.modified);
        db.db.execute(
            "WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i < ?1)
             INSERT INTO bookmarks SELECT ?2||'-'||i,?2,?3,CAST(i AS TEXT),'1','Ghi chú cục bộ','#60a5fa' FROM n",
            rusqlite::params![count, d.info.key, stamp],
        )?;
    }
    let shared = Mutex::new(db);
    probe(&shared, "boot", Store::boot)?;
    probe(&shared, "list_recent_files", |store| {
        Ok(Value::Array(store.list_recent_files()?))
    })?;
    for (index, count) in [0, 100, 2000].into_iter().enumerate() {
        probe(&shared, &format!("notes_{count}"), |store| {
            Ok(Value::Array(store.notes(&files[index], None, None)?))
        })?;
    }
    Ok(())
}
