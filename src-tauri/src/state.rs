use hexscope_core::{
    Error, Result,
    file::{Document, Metadata, Source},
    jobs::Jobs,
    storage::Store,
};
use parking_lot::Mutex;
use std::{collections::HashMap, path::Path, sync::Arc};
pub type Shared = Arc<State>;
pub struct State {
    pub db: Mutex<Store>,
    pub files: Mutex<HashMap<String, Arc<Document>>>,
    pub rules: Arc<Mutex<hexscope_core::yara::Ruleset>>,
    pub registry: hexscope_core::modules::Registry,
    pub jobs: Jobs,
    // A multi-file drop must not start 32 object read caches at once.
    pub parsing: Arc<tokio::sync::Semaphore>,
}
impl State {
    pub fn new(dir: &Path) -> Result<Shared> {
        std::fs::create_dir_all(dir)?;
        let db = Store::open(&dir.join("hexscope.db"))?;
        let workers = db.settings()?["workers"].as_u64().unwrap_or(2) as usize;
        Ok(Arc::new(Self {
            db: Mutex::new(db),
            parsing: Arc::new(tokio::sync::Semaphore::new(workers.clamp(1, 2))),
            files: Mutex::default(),
            rules: Default::default(),
            registry: hexscope_core::modules::Registry::builtins(),
            jobs: Jobs::new(workers)?,
        }))
    }
    pub fn get(&self, id: &str) -> Result<Arc<Document>> {
        let d = self
            .files
            .lock()
            .get(id)
            .cloned()
            .ok_or(Error::FileNotFound)?;
        d.check()?;
        Ok(d)
    }
    pub fn open(&self, path: &Path) -> Result<Metadata> {
        let mut d = Document::open(path)?;
        let mut files = self.files.lock();
        if files.len() >= 32 {
            return Err(Error::Limit("32 documents".into()));
        }
        self.db.lock().register(&mut d)?;
        let info = d.info.clone();
        files.insert(info.id.clone(), Arc::new(d));
        Ok(info)
    }
    pub fn refresh(&self, id: &str) -> Result<Metadata> {
        let old = self
            .files
            .lock()
            .get(id)
            .cloned()
            .ok_or(Error::FileNotFound)?;
        let mut replacement = Document::open(&old.path)?;
        let mut files = self.files.lock();
        if !files.contains_key(id) {
            return Err(Error::Cancelled);
        }
        self.db.lock().register(&mut replacement)?;
        let info = replacement.info.clone();
        old.close();
        files.remove(id);
        files.insert(info.id.clone(), Arc::new(replacement));
        drop(files);
        self.jobs.close(id);
        Ok(info)
    }
    pub fn release(&self, id: &str) {
        if let Some(d) = self.files.lock().remove(id) {
            d.close()
        }
        self.jobs.close(id)
    }
    pub fn many(&self, paths: Vec<std::path::PathBuf>) -> Result<Vec<Metadata>> {
        let mut files = vec![];
        for p in paths {
            match self.open(&p) {
                Ok(m) => files.push(m),
                Err(e) => {
                    for d in files {
                        self.release(&d.id)
                    }
                    return Err(e);
                }
            }
        }
        Ok(files)
    }
}
impl Drop for State {
    fn drop(&mut self) {
        for d in self.files.get_mut().values() {
            d.close()
        }
    }
}
