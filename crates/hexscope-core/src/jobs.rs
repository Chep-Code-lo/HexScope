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
fn worker_count(n: usize) -> usize {
    n.clamp(
        1,
        std::thread::available_parallelism()
            .map_or(1, usize::from)
            .min(8),
    )
}
fn pool(n: usize) -> Result<rayon::ThreadPool> {
    rayon::ThreadPoolBuilder::new()
        .num_threads(n)
        .thread_name(|n| format!("analysis-{n}"))
        .build()
        .map_err(|e| Error::Internal(e.to_string()))
}
impl Jobs {
    pub fn new(n: usize) -> Result<Self> {
        Ok(Self {
            tasks: Default::default(),
            pool: Mutex::new(pool(worker_count(n))?),
            pending: Default::default(),
        })
    }
    pub fn configure(&self, n: usize) -> Result<()> {
        self.configure_with(n, || Ok(()))
    }
    /// Prepare the replacement first, but keep the old pool if persistence fails.
    pub fn configure_with(&self, n: usize, save: impl FnOnce() -> Result<()>) -> Result<()> {
        let n = worker_count(n);
        let mut p = self.pool.lock();
        if p.current_num_threads() == n {
            return save();
        }
        // Closing or replacing a job detaches its public ID before the worker exits.
        if self.pending.load(Ordering::Acquire) != 0 {
            return Err(Error::Limit("wait for running jobs".into()));
        }
        let replacement = pool(n)?;
        save()?;
        *p = replacement;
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
            other,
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
            let replaced = map
                .extract_if(|_, t| t.job.doc == job.doc && t.job.kind == job.kind)
                .next();
            if let Some((_, previous)) = &replaced {
                previous.control.cancel();
            }
            if map.len() >= 64 {
                return Err(Error::Limit("64 retained jobs".into()));
            }
            map.insert(
                id.clone(),
                Task {
                    job: job.clone(),
                    start: Instant::now(),
                    control: ctrl.clone(),
                    output: None,
                },
            );
            // Destructors for large result tables must not block poll/cancel.
            drop(map);
            drop(replaced);
        }
        self.pool.lock().spawn(move || {
            let _slot = slot;
            {
                let mut map = tasks.lock();
                let Some(t) = map.get_mut(&id) else { return };
                if t.job.status == "Cancelled" {
                    return;
                }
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
                if ctrl.check().is_err() {
                    // Cancellation may race the provider's final successful
                    // return. Drop a potentially large result outside the map.
                    t.job.status = "Cancelled".into();
                    drop(map);
                    return;
                }
                match result {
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
        if let Some(t) = self.tasks.lock().get_mut(id) {
            t.control.cancel();
            if t.job.status == "Queued" {
                t.job.status = "Cancelled".into();
                t.job.duration = t.start.elapsed().as_millis() as u64;
            }
        }
    }
    pub fn close(&self, doc: &str) {
        self.discard(|job| job.doc == doc || job.other.as_deref() == Some(doc))
    }
    pub fn invalidate_kind(&self, kind: &str) {
        self.discard(|job| job.kind == kind)
    }
    pub fn clear(&self) {
        self.discard(|job| !active(job))
    }
    fn discard(&self, remove: impl Fn(&Job) -> bool) {
        let mut map = self.tasks.lock();
        let removed = map
            .extract_if(|_, t| remove(&t.job))
            .map(|(_, t)| {
                t.control.cancel();
                t
            })
            .collect::<Vec<_>>();
        drop(map);
        drop(removed);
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
