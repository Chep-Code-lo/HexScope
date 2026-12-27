use crate::{state::Shared, timing::measured};
use hexscope_core::{
    Error, Result,
    file::{Metadata, Source},
    jobs::Job,
};
use serde_json::Value;
use tauri::{
    AppHandle, State,
    ipc::{Request, Response},
};
use tauri_plugin_dialog::DialogExt;
type Reply<T> = std::result::Result<T, String>;
pub async fn offload<T: Send + 'static>(
    f: impl FnOnce() -> Result<T> + Send + 'static,
) -> Reply<T> {
    offload_with(f, |e| e.to_string()).await
}
async fn offload_with<T: Send + 'static, E: From<String>>(
    f: impl FnOnce() -> Result<T> + Send + 'static,
    map_error: impl FnOnce(Error) -> E,
) -> std::result::Result<T, E> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|_| "Worker stopped".to_string())?
        .map_err(map_error)
}
#[tauri::command]
pub async fn boot(state: State<'_, Shared>, request: Request<'_>) -> Reply<Value> {
    let s = state.inner().clone();

    measured(&request, "boot", move |probe| {
        probe.database(&s.db, |db| db.boot())
    })
    .await
}

#[tauri::command]
pub async fn list_recent_files(
    state: State<'_, Shared>,
    request: Request<'_>,
) -> Reply<Vec<Value>> {
    let s = state.inner().clone();
    measured(&request, "list_recent_files", move |probe| {
        probe.database(&s.db, |db| db.list_recent_files())
    })
    .await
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

    offload(move || s.recent(&key)).await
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
    request: Request<'_>,
    id: String,
    offset: String,
    length: usize,
) -> Reply<Response> {
    let s = state.inner().clone();

    measured(&request, "read", move |probe| {
        let d = s.handle(&id)?;
        let at = hexscope_core::offset(&offset)?;
        Ok(Response::new(probe.file(|| d.read(at, length))?))
    })
    .await
}

#[tauri::command]
pub async fn inspect(
    state: State<'_, Shared>,
    request: Request<'_>,
    id: String,
    offset: String,
    little: bool,
) -> Reply<Value> {
    let s = state.inner().clone();

    measured(&request, "inspect", move |probe| {
        probe.inspect(
            s.handle(&id)?.as_ref(),
            hexscope_core::offset(&offset)?,
            little,
        )
    })
    .await
}

#[tauri::command]
pub async fn settings(state: State<'_, Shared>, value: Value) -> Reply<()> {
    let s = state.inner().clone();

    offload(move || s.save_settings(&value)).await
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
    request: Request<'_>,
    id: String,
    change: Option<Value>,
    remove: Option<String>,
) -> Reply<Vec<Value>> {
    let s = state.inner().clone();

    measured(&request, "notes", move |probe| {
        let d = probe.file(|| s.get(&id))?;
        probe.database(&s.db, |db| db.notes(&d, change, remove))
    })
    .await
}

#[tauri::command]
pub async fn poll(state: State<'_, Shared>, job: String, request: Request<'_>) -> Reply<Job> {
    let s = state.inner().clone();

    measured(&request, "poll", move |_| s.jobs.poll(&job)).await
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

    offload(move || s.checked_output(&job)?.1.page(skip, take)).await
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
        let (j, output) = s.checked_output(&job)?;
        if j.kind != "diff" || j.other.is_none() {
            return Err(Error::InvalidRange);
        }
        hexscope_core::metrics::adjacent_change(&output, hexscope_core::offset(&offset)?, forward)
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

    offload(move || s.start(id, kind, options)).await
}

#[tauri::command]
pub async fn verify(state: State<'_, Shared>, id: String) -> Reply<Value> {
    let s = state.inner().clone();

    offload(move || {
        let d = s.handle(&id)?;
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
) -> std::result::Result<Option<Vec<Value>>, Value> {
    let s = state.inner().clone();

    offload_with(
        move || {
            let files = if action == "import" {
                app.dialog()
                    .file()
                    .add_filter("YARA", &["yar", "yara"])
                    .blocking_pick_files()
                    .unwrap_or_default()
                    .into_iter()
                    .map(|file| file.into_path().map_err(|_| Error::InvalidRange))
                    .collect::<Result<Vec<_>>>()?
            } else {
                vec![]
            };
            if action == "import" && files.is_empty() {
                return Ok(None);
            }
            s.update_rules(&action, id.as_deref(), rule, &files)
                .map(Some)
        },
        |err| match err {
            Error::RuleDependency { rule, dependent } => serde_json::json!({
                "kind": "RuleDependency", "rule": rule, "dependent": dependent
            }),
            other => Value::String(other.to_string()),
        },
    )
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
        let d = s.handle(&id)?;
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
