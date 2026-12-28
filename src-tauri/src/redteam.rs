use crate::{commands::offload, state::Shared};
use hexscope_core::{file::Metadata, ops};
use serde_json::Value;
use tauri::{AppHandle, State};
type Reply<T> = std::result::Result<T, String>;

#[tauri::command]
pub async fn rt_open(state: State<'_, Shared>, paths: Vec<String>) -> Reply<Vec<Metadata>> {
    let s = state.inner().clone();
    offload(move || s.many(paths.into_iter().map(std::path::PathBuf::from).collect())).await
}

#[tauri::command]
pub async fn rt_read_file(path: String) -> Reply<Value> {
    offload(move || ops::read_file(&path)).await
}

#[tauri::command]
pub async fn rt_read_range(path: String, offset: String, length: usize) -> Reply<Value> {
    offload(move || {
        let at = hexscope_core::offset(&offset)?;
        ops::read_range(&path, at, length)
    })
    .await
}

#[tauri::command]
pub async fn rt_write_file(path: String, data: Vec<u8>, append: bool) -> Reply<Value> {
    offload(move || ops::write_file(&path, &data, append)).await
}

#[tauri::command]
pub async fn rt_patch(path: String, offset: String, data: Vec<u8>) -> Reply<Value> {
    offload(move || {
        let at = hexscope_core::offset(&offset)?;
        ops::patch(&path, at, &data)
    })
    .await
}

#[tauri::command]
pub async fn rt_truncate(path: String, length: String) -> Reply<Value> {
    offload(move || {
        let n = hexscope_core::offset(&length)?;
        ops::truncate(&path, n)
    })
    .await
}

#[tauri::command]
pub async fn rt_remove(path: String) -> Reply<Value> {
    offload(move || ops::remove(&path)).await
}

#[tauri::command]
pub async fn rt_list_dir(path: String) -> Reply<Value> {
    offload(move || ops::list_dir(&path)).await
}

#[tauri::command]
pub async fn rt_copy(from: String, to: String, overwrite: bool) -> Reply<Value> {
    offload(move || ops::copy_file(&from, &to, overwrite)).await
}

#[tauri::command]
pub async fn rt_stat(path: String) -> Reply<Value> {
    offload(move || ops::stat(&path)).await
}

#[tauri::command]
pub async fn rt_exec(
    executable: Option<String>,
    command: String,
    shell: bool,
    wait: bool,
) -> Reply<Value> {
    offload(move || ops::shell(executable.as_deref(), &command, shell, wait)).await
}

#[tauri::command]
pub async fn rt_load_dll(path: String) -> Reply<Value> {
    offload(move || ops::load_dll(&path)).await
}

#[tauri::command]
pub async fn rt_processes() -> Reply<Value> {
    offload(ops::processes).await
}

#[tauri::command]
pub async fn rt_kill(pid: u32) -> Reply<Value> {
    offload(move || ops::kill_process(pid)).await
}

#[tauri::command]
pub async fn rt_http(
    url: String,
    method: String,
    body: Option<Vec<u8>>,
    headers: Option<String>,
    insecure: bool,
    max: usize,
) -> Reply<Value> {
    offload(move || {
        ops::http(
            &url,
            &method,
            body.as_deref(),
            headers.as_deref(),
            insecure,
            max,
        )
    })
    .await
}

#[tauri::command]
pub async fn rt_yara(rules: String, target: String) -> Reply<Value> {
    offload(move || ops::yara_scan_all(&rules, &target)).await
}

#[tauri::command]
pub async fn rt_upload(
    url: String,
    path: String,
    headers: Option<String>,
    insecure: bool,
) -> Reply<Value> {
    offload(move || {
        let data = ops::all_bytes(&path)?;
        ops::http(
            &url,
            "POST",
            Some(&data),
            headers.as_deref(),
            insecure,
            1024 * 1024,
        )
    })
    .await
}

#[tauri::command]
pub async fn rt_run_sample(state: State<'_, Shared>, id: String, wait: bool) -> Reply<Value> {
    let s = state.inner().clone();
    offload(move || {
        let doc = s.handle(&id)?;
        let path = doc.path.to_string_lossy().to_string();
        ops::shell(Some(&path), &format!("\"{path}\""), false, wait)
    })
    .await
}

#[tauri::command]
pub fn rt_about() -> Value {
    serde_json::json!({"mode":"redteam","rules":"disabled"})
}

#[allow(dead_code)]
fn _app(_: AppHandle) {}
