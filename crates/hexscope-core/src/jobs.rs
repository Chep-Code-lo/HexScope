use crate::{Error, Result, id};
use parking_lot::Mutex;
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering},
    },
    time::{Instant, SystemTime, UNIX_EPOCH},
};
#[derive(Default)]
pub struct Control {
    stop: AtomicBool,
    progress: AtomicU64,
}
impl Control {
    pub fn check(&self) -> Result<()> {
        if self.stop.load(Ordering::Relaxed) {
            Err(Error::Cancelled)
        } else {
            Ok(())
        }
    }
    pub fn tick(&self, done: u64, total: u64) -> Result<()> {
        self.check()?;
        self.progress.store(
            1 + (10000. * done as f64 / total.max(1) as f64) as u64,
            Ordering::Relaxed,
        );
        Ok(())
    }
    pub fn cancel(&self) {
        self.stop.store(true, Ordering::Relaxed)
    }
}
#[derive(Serialize, Clone, Debug)]
pub struct Job {
    pub id: String,
    pub doc: String,
    pub kind: String,
    pub status: String,
    pub started: u64,
    pub duration: u64,
    pub progress: Option<f64>,
    pub error: Option<String>,
    pub other: Option<String>,
}
#[derive(Default, Serialize, Debug)]
pub struct Output {
    pub summary: Value,
    pub rows: Vec<Value>,
    pub histogram: Vec<u64>,
    pub incomplete: bool,
}
impl Output {
    pub fn page(&self, skip: usize, take: usize) -> Result<Value> {
        if take > 512 || skip > self.rows.len() {
            return Err(Error::InvalidRange);
        }
        Ok(
            json!({"summary":self.summary,"rows":&self.rows[skip..(skip+take).min(self.rows.len())],"incomplete":self.incomplete,"histogram":self.histogram,"total":self.rows.len()}),
        )
    }
}
struct Task {
    job: Job,
    other: Option<String>,
    start: Instant,
    control: Arc<Control>,
    output: Option<Arc<Output>>,
}
pub struct Jobs {
    tasks: Arc<Mutex<HashMap<String, Task>>>,
    pool: Mutex<rayon::ThreadPool>,
    pending: Arc<AtomicUsize>,
}
// Replacing a task removes its public ID before Rayon pops the old closure.
// Count the closures separately to keep rapid restarts bounded too.
struct Slot(Arc<AtomicUsize>);
impl Drop for Slot {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Release);
    }
}
fn pool(n: usize) -> Result<rayon::ThreadPool> {
    rayon::ThreadPoolBuilder::new()
        .num_threads(
            n.clamp(
                1,
                std::thread::available_parallelism()
                    .map_or(1, usize::from)
                    .min(8),
            ),
        )
        .thread_name(|n| format!("analysis-{n}"))
        .build()
        .map_err(|e| Error::Internal(e.to_string()))
}
impl Jobs {
    pub fn new(n: usize) -> Result<Self> {
        Ok(Self {
            tasks: Default::default(),
            pool: Mutex::new(pool(n)?),
            pending: Default::default(),
        })
    }
    pub fn configure(&self, n: usize) -> Result<()> {
        let mut p = self.pool.lock();
        if p.current_num_threads() != n {
            if self.tasks.lock().values().any(|t| active(&t.job)) {
                return Err(Error::Limit("wait for running jobs".into()));
            }
            *p = pool(n)?
        }
        Ok(())
    }
    pub fn start(
        &self,
        doc: String,
        kind: String,
        other: Option<String>,
        work: impl FnOnce(&Control) -> Result<Output> + Send + 'static,
    ) -> Result<Job> {
        let occupied = self.pending.fetch_add(1, Ordering::AcqRel);
        let slot = Slot(self.pending.clone());
        if occupied >= 32 {
            return Err(Error::Limit("32 active or queued jobs".into()));
        }
        let job = Job {
            other: other.clone(),
            id: id(),
            doc,
            kind,
            status: "Queued".into(),
            started: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64,
            duration: 0,
            progress: None,
            error: None,
        };
        let id = job.id.clone();
        let tasks = self.tasks.clone();
        let ctrl = Arc::new(Control::default());
        {
            let mut map = tasks.lock();
            map.retain(|_, t| {
                if t.job.doc == job.doc && t.job.kind == job.kind {
                    t.control.cancel();
                    false
                } else {
                    true
                }
            });
            if map.len() >= 64 {
                return Err(Error::Limit("64 retained jobs".into()));
            }
            map.insert(
                id.clone(),
                Task {
                    job: job.clone(),
                    start: Instant::now(),
                    other,
                    control: ctrl.clone(),
                    output: None,
                },
            );
        }
        self.pool.lock().spawn(move || {
            let _slot = slot;
            {
                let mut map = tasks.lock();
                let Some(t) = map.get_mut(&id) else { return };
                t.job.status = "Running".into()
            }
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                ctrl.check()?;
                work(&ctrl)
            }))
            .unwrap_or_else(|_| Err(Error::Internal("worker failed".into())));
            let mut map = tasks.lock();
            if let Some(t) = map.get_mut(&id) {
                t.job.duration = t.start.elapsed().as_millis() as u64;
                match ctrl.check().and(result) {
                    Ok(out) => {
                        t.output = Some(Arc::new(out));
                        t.job.status = "Completed".into();
                        t.job.progress = Some(1.)
                    }
                    Err(Error::Cancelled) => t.job.status = "Cancelled".into(),
                    Err(e) => {
                        t.job.status = "Failed".into();
                        t.job.error = Some(e.to_string())
                    }
                }
            }
        });
        Ok(job)
    }
    pub fn poll(&self, id: &str) -> Result<Job> {
        let map = self.tasks.lock();
        let t = map.get(id).ok_or(Error::Cancelled)?;
        let mut j = t.job.clone();
        if active(&j) {
            j.duration = t.start.elapsed().as_millis() as u64;
            j.progress = t
                .control
                .progress
                .load(Ordering::Relaxed)
                .checked_sub(1)
                .map(|x| x as f64 / 10000.)
        }
        Ok(j)
    }
    pub fn output(&self, id: &str) -> Result<Arc<Output>> {
        self.tasks
            .lock()
            .get(id)
            .and_then(|t| t.output.clone())
            .ok_or(Error::Cancelled)
    }
    pub fn cancel(&self, id: &str) {
        if let Some(t) = self.tasks.lock().get(id) {
            t.control.cancel()
        }
    }
    pub fn close(&self, doc: &str) {
        self.tasks.lock().retain(|_, t| {
            let remove = t.job.doc == doc || t.other.as_deref() == Some(doc);
            if remove {
                t.control.cancel()
            }
            !remove
        })
    }
    pub fn clear(&self) {
        self.tasks.lock().retain(|_, t| active(&t.job))
    }
}
fn active(j: &Job) -> bool {
    matches!(j.status.as_str(), "Queued" | "Running")
}
impl Drop for Jobs {
    fn drop(&mut self) {
        for t in self.tasks.lock().values() {
            t.control.cancel()
        }
    }
}
