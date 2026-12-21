#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod agent;
mod doctor;
mod history;
mod lesson;
mod publish;
mod shell;

use tauri::Manager;

/// 直し方のページや公開したサイトを、いつものブラウザで開く
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("開けない URL です".into());
    }
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|e| e.to_string())
}

fn main() {
    // Mac の Finder から開くと、Homebrew などの PATH が入っていない
    #[cfg(target_os = "macos")]
    if let Ok(path) = shell::probe("printf %s \"$PATH\"") {
        std::env::set_var("PATH", path);
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data)?;
            app.manage(lesson::Lessons::open(&data, app.path().desktop_dir()?)?);
            app.manage(agent::Agent::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            agent::agent_start,
            agent::agent_send,
            agent::agent_stop,
            doctor::doctor,
            lesson::create_lesson,
            lesson::list_lessons,
            lesson::archive_lesson,
            lesson::delete_lesson,
            lesson::progress,
            lesson::preview,
            lesson::get_root,
            lesson::set_root,
            lesson::rename_lesson,
            publish::publish_state,
            publish::publish_accounts,
            publish::publish_check,
            publish::publish_repo,
            publish::publish_settings,
            publish::publish_push,
            publish::publish_stop,
            open_url
        ])
        .build(tauri::generate_context!())
        .expect("おはやしを起動できませんでした")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<agent::Agent>().kill();
            }
        });
}
