#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod commands;
mod export;
mod redteam;
mod state;
mod timing;
use commands::*;
use tauri::{DragDropEvent, Emitter, Manager, WindowEvent};
fn main() -> tauri::Result<()> {
    tracing_subscriber::fmt()
        .with_max_level(tracing::Level::WARN)
        .init();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            #[cfg(debug_assertions)]
            let dir = if std::env::var_os("HEXSCOPE_TEST_PROFILE").is_some() {
                dir.join("test-profile")
            } else {
                dir
            };
            app.manage(state::State::new(&dir)?);
            Ok(())
        })
        .on_window_event(|w, event| {
            if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                let state = w.state::<state::Shared>().inner().clone();
                let paths = paths.clone();
                let win = w.clone();
                tauri::async_runtime::spawn(async move {
                    let opener = state.clone();
                    match offload(move || opener.many(paths)).await {
                        Ok(d) => {
                            if win.emit("opened", &d).is_err() {
                                for doc in d {
                                    state.release(&doc.id);
                                }
                            }
                        }
                        Err(e) => {
                            let _ = win.emit("open-error", e);
                        }
                    }
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            boot,
            list_recent_files,
            validate,
            initial,
            pick,
            recent,
            release,
            refresh,
            read,
            inspect,
            settings,
            save_session,
            workspace,
            notes,
            poll,
            cancel,
            page,
            adjacent_change,
            clear_cache,
            start,
            structure,
            verify,
            modules,
            rules,
            export::report,
            redteam::rt_open,
            redteam::rt_read_file,
            redteam::rt_read_range,
            redteam::rt_write_file,
            redteam::rt_patch,
            redteam::rt_truncate,
            redteam::rt_remove,
            redteam::rt_list_dir,
            redteam::rt_copy,
            redteam::rt_stat,
            redteam::rt_exec,
            redteam::rt_load_dll,
            redteam::rt_processes,
            redteam::rt_kill,
            redteam::rt_http,
            redteam::rt_yara,
            redteam::rt_upload,
            redteam::rt_run_sample,
            redteam::rt_about
        ])
        .run(tauri::generate_context!())
}
