//! Reproducible, non-destructive release probes. Synthetic fixtures are deleted on drop.
use hexscope_core::{
    disasm,
    file::{Document, Source},
    jobs::Control,
    metrics,
    storage::Store,
    strings,
    yara::Ruleset,
};
use serde_json::json;
use std::{
    hint::black_box,
    io::Write,
    time::{Duration, Instant},
};
fn duration(f: impl FnOnce() -> hexscope_core::Result<()>) -> hexscope_core::Result<f64> {
    let t = Instant::now();
    f()?;
    Ok(t.elapsed().as_secs_f64() * 1000.)
}
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let dir = tempfile::tempdir_in(".")?;
    let db = Store::open(&dir.path().join("profile.db"))?;
    let path = dir.path().join("sample.yar");
    std::fs::write(&path, include_str!("../../../tests/fixtures/learning.yar"))?;
    let mut rules = Ruleset::default();
    let c = Control::default();
    println!(
        "YARA import including SQLite (ms): {:.3}",
        duration(|| rules.import(&db.db, &path))?
    );
    println!(
        "MiB,mean_open_first_64KiB_ms_10x,tail_ms,hash_ms,entropy_4096_ms,ascii_ms,yara_ms,disasm_512_ms"
    );
    for mib in [1u64, 10, 100, 1024, 5120] {
        let mut f = tempfile::NamedTempFile::new_in(dir.path())?;
        f.write_all(&[0x90; 8192])?;
        let n = mib << 20;
        f.as_file().set_len(n)?;
        let open = duration(|| {
            for _ in 0..10 {
                let d = Document::open(f.path())?;
                black_box(d.read(0, 65536)?);
            }
            Ok(())
        })? / 10.;
        let d = Document::open(f.path())?;
        let tail = duration(|| {
            black_box(d.read(n - 65536, 65536)?);
            Ok(())
        })?;
        let hash = duration(|| {
            black_box(metrics::hashes(&d, &c)?);
            Ok(())
        })?;
        let entropy = duration(|| {
            black_box(metrics::entropy(&d, &c, 0, n, 4096)?);
            Ok(())
        })?;
        let ascii = duration(|| {
            black_box(strings::strings(&d, &c, &json!({}), 2000)?);
            Ok(())
        })?;
        let scan = if n <= hexscope_core::yara::MAX_SCAN {
            format!(
                "{:.3}",
                duration(|| {
                    black_box(rules.scan(&d, &c, 100, Duration::from_secs(15))?);
                    Ok(())
                })?
            )
        } else {
            "n/a".into()
        };
        let asm = duration(|| {
            black_box(disasm::decode(&d, &c, 0, &json!({"arch":"X86_64"}))?);
            Ok(())
        })?;
        println!("{mib},{open:.3},{tail:.3},{hash:.3},{entropy:.3},{ascii:.3},{scan},{asm:.3}");
    }
    Ok(())
}
