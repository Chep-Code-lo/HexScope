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
    let permit = s
        .reports
        .clone()
        .try_acquire_owned()
        .map_err(|_| Error::Limit("report export in progress".into()).to_string())?;
    offload(move || {
        let _permit = permit;
        if table.len() > 32 || !table.bytes().all(|v| v.is_ascii_alphabetic()) {
            return Err(Error::InvalidRange);
        }
        let bytes = {
            let d = s.get(&id)?;
            let notes = if fields.iter().any(|field| field == "notes") {
                s.db.lock().notes(&d, None, None)?
            } else {
                vec![]
            };
            let v = report::collect(&d, &fields, &s.jobs, &jobs, notes)?;
            s.check_report(&id, &fields, &jobs)?;
            report::render(&v, &format, &table)?
        };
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
        // The user may keep Save As open while a source changes or closes.
        s.check_report(&id, &fields, &jobs)?;
        report::save(&path, &bytes)?;
        Ok(true)
    })
    .await
}
