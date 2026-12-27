use hexscope_core::{
    Error, Result,
    file::{Document, Metadata, Source},
    jobs::{Job, Jobs, Output},
    modules::Request,
    storage::Store,
    yara::Ruleset,
};
use parking_lot::{Mutex, RwLock};
use serde_json::Value;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::Arc,
};
pub type Shared = Arc<State>;
pub struct State {
    pub db: Mutex<Store>,
    files: Mutex<HashMap<String, Arc<Document>>>,
    rules: Arc<Mutex<Ruleset>>,
    rule_store: Mutex<Option<Store>>,
    db_path: PathBuf,
    result_limit: RwLock<usize>,
    pub registry: hexscope_core::modules::Registry,
    pub jobs: Jobs,
    // A multi-file drop must not start 32 object read caches at once.
    pub parsing: Arc<tokio::sync::Semaphore>,
    pub reports: Arc<tokio::sync::Semaphore>,
}
fn limit(settings: &Value) -> usize {
    settings["limit"].as_u64().unwrap_or(2000).clamp(1, 10000) as usize
}
impl State {
    pub fn new(dir: &Path) -> Result<Shared> {
        std::fs::create_dir_all(dir)?;
        let db_path = dir.join("hexscope.db");
        let db = Store::open(&db_path)?;
        let settings = db.settings()?;
        let workers = settings["workers"].as_u64().unwrap_or(2) as usize;
        Ok(Arc::new(Self {
            db: Mutex::new(db),
            db_path,
            rule_store: Mutex::default(),
            result_limit: RwLock::new(limit(&settings)),
            parsing: Arc::new(tokio::sync::Semaphore::new(workers.clamp(1, 2))),
            reports: Arc::new(tokio::sync::Semaphore::new(1)),
            files: Mutex::default(),
            rules: Default::default(),
            registry: hexscope_core::modules::Registry::builtins(),
            jobs: Jobs::new(workers)?,
        }))
    }
    pub fn save_settings(&self, settings: &Value) -> Result<()> {
        let mut limit_guard = self.result_limit.write();
        let workers = settings["workers"].as_u64().unwrap_or(2) as usize;
        self.jobs
            .configure_with(workers, || self.db.lock().save_settings(settings))?;
        *limit_guard = limit(settings);
        Ok(())
    }
    // Use only when the immediately following operation checks the source itself.
    pub fn handle(&self, id: &str) -> Result<Arc<Document>> {
        self.files
            .lock()
            .get(id)
            .cloned()
            .ok_or(Error::FileNotFound)
    }
    pub fn get(&self, id: &str) -> Result<Arc<Document>> {
        let d = self.handle(id)?;
        d.check()?;
        Ok(d)
    }
    pub fn recent(&self, key: &str) -> Result<Metadata> {
        let (path, workspace) = {
            let db = self.db.lock();
            (db.path(key)?, db.workspace.clone())
        };
        self.open_in(vec![path], &workspace)?
            .pop()
            .ok_or(Error::FileNotFound)
    }
    fn open_in(&self, paths: Vec<PathBuf>, workspace: &str) -> Result<Vec<Metadata>> {
        if paths.is_empty() {
            return Ok(vec![]);
        }
        if paths.len() > 32 {
            return Err(Error::Limit("32 documents".into()));
        }
        let mut docs = paths
            .iter()
            .map(|path| Document::open(path))
            .collect::<Result<Vec<_>>>()?;
        // All insertions serialize on db. Reads and closes need no SQLite lock.
        let mut db = self.db.lock();
        if db.workspace != workspace {
            return Err(Error::Cancelled);
        }
        if self.files.lock().len() + docs.len() > 32 {
            return Err(Error::Limit("32 documents".into()));
        }
        db.register_many(&mut docs)?;
        let info = docs.iter().map(|d| d.info.clone()).collect();
        let mut files = self.files.lock();
        for doc in docs {
            files.insert(doc.info.id.clone(), Arc::new(doc));
        }
        Ok(info)
    }
    pub fn refresh(&self, id: &str) -> Result<Metadata> {
        let old = self.handle(id)?;
        let mut replacement = Document::open(&old.path)?;
        let mut db = self.db.lock();
        if db.path(&old.info.key)? != old.path || !self.files.lock().contains_key(id) {
            return Err(Error::Cancelled);
        }
        db.register(&mut replacement)?;
        let info = replacement.info.clone();
        let mut files = self.files.lock();
        files.remove(id).ok_or(Error::Cancelled)?;
        old.close();
        files.insert(info.id.clone(), Arc::new(replacement));
        drop(files);
        drop(db);
        self.jobs.close(id);
        Ok(info)
    }
    pub fn release(&self, id: &str) {
        if let Some(d) = self.files.lock().remove(id) {
            d.close()
        }
        self.jobs.close(id)
    }
    pub fn many(&self, paths: Vec<PathBuf>) -> Result<Vec<Metadata>> {
        let workspace = self.db.lock().workspace.clone();
        self.open_in(paths, &workspace)
    }
    pub fn start(&self, id: String, kind: String, options: Value) -> Result<Job> {
        if options.to_string().len() > 16384 {
            return Err(Error::Limit("16 KiB job options".into()));
        }
        let d = self.get(&id)?;
        let other = options["other"].as_str().map(str::to_string);
        let second = other.as_deref().map(|id| self.get(id)).transpose()?;
        let provider = self.registry.find(&kind, &d)?;
        let rules = self.rules.clone();
        let doc = Arc::downgrade(&d);
        let second = second.as_ref().map(Arc::downgrade);
        let setting = self.result_limit.read();
        let limit = *setting;
        // Linearize enqueue against refresh/release. Queued work must not pin a handle.
        let files = self.files.lock();
        if !files.contains_key(&id) || other.as_ref().is_some_and(|key| !files.contains_key(key)) {
            return Err(Error::Cancelled);
        }
        self.jobs.start(id, kind, other, move |c| {
            let doc = doc.upgrade().ok_or(Error::Cancelled)?;
            let second = second
                .map(|d| d.upgrade().ok_or(Error::Cancelled))
                .transpose()?;
            provider.execute(&Request {
                doc: &doc,
                other: second.as_deref(),
                options: &options,
                limit,
                control: c,
                rules: &rules,
            })
        })
    }
    pub fn checked_output(&self, id: &str) -> Result<(Job, Arc<Output>)> {
        let job = self.jobs.poll(id)?;
        self.get(&job.doc)?;
        if let Some(other) = &job.other {
            self.get(other)?;
        }
        Ok((job, self.jobs.output(id)?))
    }
    pub fn check_report(&self, id: &str, fields: &[String], jobs: &[String]) -> Result<()> {
        self.get(id)?;
        for key in jobs {
            let job = self.jobs.poll(key)?;
            if job.doc != id {
                return Err(Error::PermissionDenied);
            }
            if fields.contains(&job.kind)
                && let Some(other) = &job.other
            {
                self.get(other)?;
            }
        }
        Ok(())
    }
    pub fn update_rules(
        &self,
        action: &str,
        id: Option<&str>,
        rule: Option<String>,
        paths: &[PathBuf],
    ) -> Result<Vec<Value>> {
        self.with_rules(|rules, db| {
            let changed = match action {
                "open" => {
                    let doc = self.get(id.ok_or(Error::InvalidRange)?)?;
                    rules.import(&db.db, &doc.path)?;
                    true
                }
                "import" => {
                    rules.load(&db.db)?;
                    match paths {
                        [] => false,
                        [path] => {
                            rules.import(&db.db, path)?;
                            true
                        }
                        _ => {
                            // The snapshot shares compiled rules by Arc. Publish it only
                            // once all inputs and the corresponding SQLite writes succeed.
                            let mut next = rules.clone();
                            let tx = db.db.unchecked_transaction()?;
                            for path in paths {
                                next.import(&tx, path)?;
                            }
                            tx.commit()?;
                            *rules = next;
                            true
                        }
                    }
                }
                _ => {
                    rules.action(&db.db, action, id.unwrap_or_default(), rule)?;
                    action != "list"
                }
            };
            if changed {
                self.jobs.invalidate_kind("yara");
            }
            Ok(rules.list())
        })
    }
    fn with_rules<T>(&self, f: impl FnOnce(&mut Ruleset, &Store) -> Result<T>) -> Result<T> {
        let mut rules = self
            .rules
            .try_lock()
            .ok_or_else(|| Error::Limit("YARA busy".into()))?;
        // Keep the main connection available during file reads and rule compilation.
        let mut slot = self.rule_store.lock();
        let store = match &*slot {
            Some(db) => db,
            None => slot.insert(Store::open(&self.db_path)?),
        };
        f(&mut rules, store)
    }
}
impl Drop for State {
    fn drop(&mut self) {
        for d in self.files.get_mut().values() {
            d.close()
        }
    }
}

#[cfg(test)]
mod tests;
