use super::{commands::offload, state::Shared};
use hexscope_core::{Error, report};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
#[tauri::command]
pub async fn report(
    state: State<'_, Shared>,
    app: AppHandle,
    id: String,
    format: String,
    fields: Vec<String>,
    jobs: Vec<String>,
    table: String,
) -> Result<bool, String> {
    let s = state.inner().clone();
    offload(move || {
        if table.len() > 32 || !table.bytes().all(|v| v.is_ascii_alphabetic()) {
            return Err(Error::InvalidRange);
        }
        let d = s.get(&id)?;
        let notes = s.db.lock().notes(&d, None, None)?;
        let v = report::collect(&d, &fields, &s.jobs, &jobs, notes)?;
        let bytes = report::render(&v, &format, &table)?;
        let Some(dest) = app
            .dialog()
            .file()
            .add_filter("Report", &[&format])
            .set_file_name(format!(
                "HexScope-{}.{format}",
                if table.is_empty() { "report" } else { &table }
            ))
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = dest.into_path().map_err(|_| Error::InvalidRange)?;
        if path.extension().and_then(|x| x.to_str()) != Some(&format) {
            return Err(Error::InvalidFormat("report extension".into()));
        }
        report::save(&path, &bytes)?;
        Ok(true)
    })
    .await
}
