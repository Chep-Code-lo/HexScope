//! Repeatable warm-cache probes. Run from a volume with at least 6 GiB free.
use hexscope_core::{
    Result,
    file::{Document, Source},
    jobs::{Control, Jobs},
    metrics, report,
    storage::Store,
    strings,
};
use serde_json::json;
use std::{hint::black_box, io::Write, time::Instant};

fn measure<T>(name: &str, n: usize, mut work: impl FnMut() -> Result<T>) -> Result<()> {
    black_box(work()?);
    let mut times = Vec::with_capacity(n);
    for _ in 0..n {
        let start = Instant::now();
        black_box(work()?);
        times.push(start.elapsed().as_secs_f64() * 1000.);
    }
    times.sort_by(f64::total_cmp);
    let median = (times[(n - 1) / 2] + times[n / 2]) / 2.;
    let p95 = if n >= 20 {
        format!("{:.6}", times[(n * 95).div_ceil(100) - 1])
    } else {
        "NA".into()
    };
    println!(
        "{name},{n},{median:.6},{p95},{:.6},{:.6}",
        times[0],
        times[n - 1]
    );
    Ok(())
}
fn main() -> Result<()> {
    let dir = tempfile::tempdir_in(".")?;
    let db = Store::open(&dir.path().join("bench.db"))?;
    let work = Jobs::new(2)?;
    let control = Control::default();
    println!("probe,n,median_ms,p95_ms,min_ms,max_ms");
    measure("workspace_boot", 30, || db.boot())?;
    for mib in [1u64, 10, 100, 512, 1024, 5120] {
        if mib == 5120 && std::env::var_os("HEXSCOPE_SKIP_LARGE").is_some() {
            continue;
        }
        let f = tempfile::NamedTempFile::new_in(dir.path())?;
        let n = mib << 20;
        f.as_file().set_len(n)?;
        measure(&format!("open_{mib}"), 30, || Document::open(f.path()))?;
        let d = Document::open(f.path())?;
        measure(&format!("tail64k_{mib}"), 30, || d.read(n - 65536, 65536))?;
        if mib <= 10 {
            measure(&format!("hash_{mib}"), 5, || metrics::hashes(&d, &control))?;
            measure(&format!("entropy_{mib}"), 5, || {
                metrics::entropy(&d, &control, 0, n, 4096)
            })?;
            measure(&format!("ascii_{mib}"), 5, || {
                strings::strings(&d, &control, &json!({}), 2000)
            })?;
        }
    }
    // A fixed seed, fixed source excerpt and repeating multilingual text across both builds.
    let mut seed = 37u32;
    let mut bytes = vec![0u8; 1 << 20];
    for v in &mut bytes {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        *v = (seed >> 24) as u8;
    }
    let mut file = tempfile::NamedTempFile::new_in(dir.path())?;
    file.write_all(&bytes)?;
    let d = Document::open(file.path())?;
    measure("entropy_random", 5, || {
        metrics::entropy(&d, &control, 0, d.size(), 4096)
    })?;
    drop(d);
    let mut file = tempfile::NamedTempFile::new_in(dir.path())?;
    let sample = concat!("HexScope tiếng Việt\0", include_str!("audit.rs"));
    for block in bytes[..524288].chunks_mut(sample.len()) {
        block.copy_from_slice(&sample.as_bytes()[..block.len()]);
    }
    file.write_all(&bytes)?;
    let d = Document::open(file.path())?;
    measure("strings_mixed", 5, || {
        strings::strings(&d, &control, &json!({}), 2000)
    })?;
    let fields = ["metadata".into(), "sections".into(), "headers".into()];
    measure("report_json", 30, || {
        report::render(
            &report::collect(&d, &fields, &work, &[], vec![])?,
            "json",
            "",
        )
    })?;
    Ok(())
}
