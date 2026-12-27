use crate::state::Shared;
use hexscope_core::{
    Error, Result,
    file::{self, Metadata, Source},
    jobs::Job,
    modules::Request,
};
use serde_json::Value;
use tauri::{AppHandle, State, ipc::Response};
use tauri_plugin_dialog::DialogExt;
type Reply<T> = std::result::Result<T, String>;
pub async fn offload<T: Send + 'static>(
    f: impl FnOnce() -> Result<T> + Send + 'static,
) -> Reply<T> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|_| "Worker stopped".to_string())?
        .map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn boot(state: State<'_, Shared>) -> Reply<Value> {
    let s = state.inner().clone();

    offload(move || s.db.lock().boot()).await
}

#[tauri::command]
pub async fn validate(state: State<'_, Shared>, id: String) -> Reply<()> {
    let s = state.inner().clone();

    offload(move || {
        s.get(&id)?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn pick(
    state: State<'_, Shared>,
    app: AppHandle,
    multiple: bool,
) -> Reply<Vec<Metadata>> {
    let s = state.inner().clone();

    offload(move || {
        let dialog = app.dialog().file();
        let picked = if multiple {
            dialog.blocking_pick_files().unwrap_or_default()
        } else {
            dialog.blocking_pick_file().into_iter().collect()
        };
        let paths = picked
            .into_iter()
            .map(|p| p.into_path().map_err(|_| Error::InvalidRange))
            .collect::<Result<Vec<_>>>()?;
        s.many(paths)
    })
    .await
}

#[tauri::command]
pub async fn recent(state: State<'_, Shared>, key: String) -> Reply<Metadata> {
    let s = state.inner().clone();

    offload(move || {
        let path = s.db.lock().path(&key)?;
        s.open(&path)
    })
    .await
}

#[tauri::command]
pub async fn release(state: State<'_, Shared>, id: String) -> Reply<()> {
    let s = state.inner().clone();

    offload(move || {
        s.release(&id);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn refresh(state: State<'_, Shared>, id: String) -> Reply<Metadata> {
    let s = state.inner().clone();

    offload(move || s.refresh(&id)).await
}

#[tauri::command]
pub async fn read(
    state: State<'_, Shared>,
    id: String,
    offset: String,
    length: usize,
) -> Reply<Response> {
    let s = state.inner().clone();

    offload(move || {
        let d = s.get(&id)?;
        Ok(Response::new(
            d.read(hexscope_core::offset(&offset)?, length)?,
        ))
    })
    .await
}

#[tauri::command]
pub async fn inspect(
    state: State<'_, Shared>,
    id: String,
    offset: String,
    little: bool,
) -> Reply<Value> {
    let s = state.inner().clone();

    offload(move || {
        file::inspect(
            s.get(&id)?.as_ref(),
            hexscope_core::offset(&offset)?,
            little,
        )
    })
    .await
}

#[tauri::command]
pub async fn settings(state: State<'_, Shared>, value: Value) -> Reply<()> {
    let s = state.inner().clone();

    offload(move || {
        s.jobs
            .configure(value["workers"].as_u64().unwrap_or(2) as usize)?;
        s.db.lock().save_settings(&value)
    })
    .await
}

#[tauri::command]
pub async fn save_session(state: State<'_, Shared>, workspace: String, value: Value) -> Reply<()> {
    let s = state.inner().clone();

    offload(move || s.db.lock().session(&workspace, value)).await
}

#[tauri::command]
pub async fn workspace(state: State<'_, Shared>, action: String, value: String) -> Reply<Value> {
    let s = state.inner().clone();

    offload(move || s.db.lock().action(&action, &value)).await
}

#[tauri::command]
pub async fn notes(
    state: State<'_, Shared>,
    id: String,
    change: Option<Value>,
    remove: Option<String>,
) -> Reply<Vec<Value>> {
    let s = state.inner().clone();

    offload(move || {
        let d = s.get(&id)?;
        s.db.lock().notes(&d, change, remove)
    })
    .await
}

#[tauri::command]
pub async fn poll(state: State<'_, Shared>, job: String) -> Reply<Job> {
    let s = state.inner().clone();

    offload(move || s.jobs.poll(&job)).await
}

#[tauri::command]
pub async fn cancel(state: State<'_, Shared>, job: String) -> Reply<()> {
    let s = state.inner().clone();

    offload(move || {
        s.jobs.cancel(&job);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn page(state: State<'_, Shared>, job: String, skip: usize, take: usize) -> Reply<Value> {
    let s = state.inner().clone();

    offload(move || s.jobs.output(&job)?.page(skip, take)).await
}

#[tauri::command]
pub async fn adjacent_change(
    state: State<'_, Shared>,
    job: String,
    offset: String,
    forward: bool,
) -> Reply<Option<(usize, String)>> {
    let s = state.inner().clone();
    offload(move || {
        let j = s.jobs.poll(&job)?;
        if j.kind != "diff" {
            return Err(Error::InvalidRange);
        }
        s.get(&j.doc)?;
        s.get(j.other.as_deref().ok_or(Error::InvalidRange)?)?;
        hexscope_core::metrics::adjacent_change(
            &*s.jobs.output(&job)?,
            hexscope_core::offset(&offset)?,
            forward,
        )
    })
    .await
}

#[tauri::command]
pub async fn clear_cache(state: State<'_, Shared>) -> Reply<()> {
    let s = state.inner().clone();

    offload(move || {
        s.jobs.clear();
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn start(
    state: State<'_, Shared>,
    id: String,
    kind: String,
    options: Value,
) -> Reply<Job> {
    let s = state.inner().clone();

    offload(move || {
        if options.to_string().len() > 16384 {
            return Err(Error::Limit("16 KiB job options".into()));
        }
        let d = s.get(&id)?;
        let limit = s.db.lock().settings()?["limit"]
            .as_u64()
            .unwrap_or(2000)
            .clamp(1, 10000) as usize;
        let other = options["other"].as_str().map(str::to_string);
        let second = other.as_deref().map(|id| s.get(id)).transpose()?;
        let provider = s.registry.find(&kind, &d)?;
        let rules = s.rules.clone();
        s.jobs.start(id, kind, other, move |c| {
            provider.execute(&Request {
                doc: &d,
                other: second.as_deref(),
                options: &options,
                limit,
                control: c,
                rules: &rules,
            })
        })
    })
    .await
}

#[tauri::command]
pub async fn verify(state: State<'_, Shared>, id: String) -> Reply<Value> {
    let s = state.inner().clone();

    offload(move || {
        let d = s.get(&id)?;
        hexscope_core::signature::verify(&d)
    })
    .await
}

#[tauri::command]
pub async fn modules(state: State<'_, Shared>) -> Reply<Vec<Value>> {
    let s = state.inner().clone();

    offload(move || Ok(s.registry.list())).await
}

#[tauri::command]
pub async fn rules(
    state: State<'_, Shared>,
    app: AppHandle,
    action: String,
    id: Option<String>,
    rule: Option<String>,
) -> Reply<Vec<Value>> {
    let s = state.inner().clone();

    offload(move || {
        let open_rule = if action == "open" {
            Some(s.get(id.as_deref().ok_or(Error::InvalidRange)?)?)
        } else {
            None
        };
        let files = if action == "import" {
            app.dialog()
                .file()
                .add_filter("YARA", &["yar", "yara"])
                .blocking_pick_files()
                .unwrap_or_default()
        } else {
            vec![]
        };
        let mut rules = s
            .rules
            .try_lock()
            .ok_or_else(|| Error::Limit("YARA busy".into()))?;
        let db = s.db.lock();
        if let Some(d) = open_rule {
            d.check()?;
            rules.import(&db.db, &d.path)?
        } else if action == "import" {
            rules.load(&db.db)?;
            for file in files {
                rules.import(&db.db, &file.into_path().map_err(|_| Error::InvalidRange)?)?
            }
        } else {
            rules.action(&db.db, &action, id.as_deref().unwrap_or_default(), rule)?
        }
        Ok(rules.list())
    })
    .await
}

#[tauri::command]
pub async fn structure(state: State<'_, Shared>, id: String) -> Reply<Value> {
    let s = state.inner().clone();
    let permit = s
        .parsing
        .clone()
        .acquire_owned()
        .await
        .map_err(|_| "Parser closed".to_owned())?;
    offload(move || {
        let _permit = permit;
        let d = s.get(&id)?;
        hexscope_core::formats::parse(&d)
    })
    .await
}

#[tauri::command]
pub async fn initial(state: State<'_, Shared>) -> Reply<Vec<Metadata>> {
    let s = state.inner().clone();

    offload(move || {
        let mut args = std::env::args_os().skip(1);
        if args.next().as_deref() != Some(std::ffi::OsStr::new("--inspect")) {
            return Ok(vec![]);
        }
        s.many(args.take(32).map(std::path::PathBuf::from).collect())
    })
    .await
}
