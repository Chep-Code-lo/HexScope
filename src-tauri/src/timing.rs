//! Correlate a debug invoke with its blocking worker. The release adapter
//! compiles out the environment/header checks, clocks, counters and logging.
use crate::commands::offload;
use hexscope_core::{
    Result,
    file::{self, Document},
    storage::Store,
};
use parking_lot::Mutex;
use tauri::ipc::Request;

#[cfg(debug_assertions)]
use {
    hexscope_core::{file::Source, storage::profiling},
    std::{
        io::Write,
        sync::{
            OnceLock,
            atomic::{AtomicU64, Ordering},
        },
        time::{Duration, Instant},
    },
};

#[cfg(debug_assertions)]
#[derive(Default)]
struct Sample {
    wait: Duration,
    held: Duration,
    file: Duration,
    db: profiling::Metrics,
}

#[derive(Default)]
pub struct Probe {
    #[cfg(debug_assertions)]
    sample: Option<Sample>,
}

impl Probe {
    pub fn database<T>(&mut self, db: &Mutex<Store>, work: impl FnOnce(&Store) -> T) -> T {
        #[cfg(debug_assertions)]
        if let Some(sample) = &mut self.sample {
            let begin = Instant::now();
            let guard = db.lock();
            let held = Instant::now();
            let (result, metrics) = profiling::capture(|| work(&guard));
            drop(guard);
            sample.held = held.elapsed();
            sample.wait = held - begin;
            sample.db = metrics;
            return result;
        }
        work(&db.lock())
    }

    pub fn file<T>(&mut self, work: impl FnOnce() -> T) -> T {
        #[cfg(debug_assertions)]
        if let Some(sample) = &mut self.sample {
            let mark = Instant::now();
            let result = work();
            sample.file += mark.elapsed();
            return result;
        }
        work()
    }

    pub fn inspect(
        &mut self,
        d: &Document,
        offset: u64,
        little: bool,
    ) -> Result<serde_json::Value> {
        #[cfg(debug_assertions)]
        if let Some(sample) = &mut self.sample {
            let source = TimedSource(d, AtomicU64::new(0));
            let result = file::inspect(&source, offset, little);
            sample.file = Duration::from_nanos(source.1.load(Ordering::Relaxed));
            return result;
        }
        file::inspect(d, offset, little)
    }
}

// Measure only the read inside inspect; the remaining work includes value
// formatting and object construction. Forward to the same source, once.
#[cfg(debug_assertions)]
struct TimedSource<'a>(&'a Document, AtomicU64);
#[cfg(debug_assertions)]
impl Source for TimedSource<'_> {
    fn size(&self) -> u64 {
        self.0.size()
    }
    fn check(&self) -> Result<()> {
        self.0.check()
    }
    fn fill(&self, offset: u64, out: &mut [u8]) -> Result<()> {
        self.0.fill(offset, out)
    }
    fn read(&self, offset: u64, length: usize) -> Result<Vec<u8>> {
        let start = Instant::now();
        let result = self.0.read(offset, length);
        self.1
            .fetch_add(start.elapsed().as_nanos() as u64, Ordering::Relaxed);
        result
    }
}

#[cfg(debug_assertions)]
fn sequence(request: &Request<'_>) -> Option<u64> {
    static ENABLED: OnceLock<bool> = OnceLock::new();
    if !ENABLED.get_or_init(|| std::env::var("HEXSCOPE_PROFILE_IPC").as_deref() == Ok("1")) {
        return None;
    }
    request
        .headers()
        .get("x-hexscope-profile")?
        .to_str()
        .ok()?
        .parse()
        .ok()
}

pub async fn measured<T: Send + 'static>(
    _request: &Request<'_>,
    _cmd: &'static str,
    work: impl FnOnce(&mut Probe) -> Result<T> + Send + 'static,
) -> std::result::Result<T, String> {
    #[cfg(debug_assertions)]
    if let Some(seq) = sequence(_request) {
        let entry = Instant::now();
        let (result, started, finished, probe) = tokio::task::spawn_blocking(move || {
            let started = Instant::now();
            let mut probe = Probe {
                sample: Some(Sample::default()),
            };
            let result = work(&mut probe);
            (result, started, Instant::now(), probe)
        })
        .await
        .map_err(|_| "Worker stopped".to_string())?;
        let returned = Instant::now();
        let sample = probe.sample.unwrap_or_default();
        let worker = finished - started;
        let db = sample.wait + sample.held;
        let us = |d: Duration| d.as_secs_f64() * 1_000_000.;
        let log = serde_json::json!({
            "seq":seq, "cmd":_cmd, "success":result.is_ok(),
            "queueUs":us(started-entry), "workerUs":us(worker),
            "resumeUs":us(returned-finished), "totalUs":us(returned-entry),
            "lockWaitUs":us(sample.wait), "lockHeldUs":us(sample.held), "dbUs":us(db),
            "sqlUs":us(sample.db.sql), "transformUs":us(sample.db.transform),
            "jsonUs":us(sample.db.json), "transactionUs":us(sample.db.transaction),
            "sqlQueries":sample.db.queries, "fileUs":us(sample.file),
            "businessUs":us(worker.saturating_sub(db + sample.file)),
        });
        // An unavailable diagnostic stream must never fail an application request.
        let _ = writeln!(std::io::stderr().lock(), "HSIPC {log}");
        return result.map_err(|e| e.to_string());
    }
    offload(move || work(&mut Probe::default())).await
}
