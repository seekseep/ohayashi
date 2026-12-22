#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod agent;
mod doctor;
mod history;
mod lesson;
mod publish;
mod rules;
mod shell;

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// 直し方のページや公開したサイトを、いつものブラウザで開く
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("開けない URL です".into());
    }
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// 「新しく作る」・作成中の様子・「設定」を、別のウィンドウで開く。もう開いていれば前に出す
#[tauri::command(async)]
fn open_window(app: AppHandle, name: String) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(&name) {
        return window.unminimize().and_then(|_| window.set_focus()).map_err(|e| e.to_string());
    }
    // どちらの画面を出すかは、main.tsx がウィンドウの名前で決める
    let window = WebviewWindowBuilder::new(&app, &name, WebviewUrl::default());
    let window = match name.as_str() {
        "wizard" => window.title("新しく作る").inner_size(1040.0, 780.0).min_inner_size(820.0, 560.0).center(),
        "settings" => window.title("設定").inner_size(1200.0, 780.0).min_inner_size(900.0, 560.0).center(),
        "progress" => {
            let (width, height) = (380.0, 220.0);
            // ほかの作業をしながら見られるよう、画面の右下に小さく、手前に出したままにする
            let small = window.title("教材を作っています").inner_size(width, height).min_inner_size(300.0, 180.0).always_on_top(true).maximizable(false);
            match app.get_webview_window("main").and_then(|w| w.current_monitor().ok().flatten()) {
                Some(monitor) => {
                    let (area, scale) = (monitor.work_area(), monitor.scale_factor());
                    let (corner, size) = (area.position.to_logical::<f64>(scale), area.size.to_logical::<f64>(scale));
                    small.position(corner.x + size.width - width - 24.0, corner.y + size.height - height - 56.0)
                }
                None => small.center(),
            }
        }
        _ => return Err("開けないウィンドウです".into()),
    };
    window.build().map(|_| ()).map_err(|e| e.to_string())
}

/// 呼んだウィンドウを閉じる
#[tauri::command]
fn close_window(window: WebviewWindow) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

fn main() {
    // Mac の Finder から開くと、Homebrew などの PATH が入っていない
    #[cfg(target_os = "macos")]
    if let Ok(path) = shell::probe("printf %s \"$PATH\"") {
        std::env::set_var("PATH", path);
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data)?;
            app.manage(lesson::Lessons::open(&data, app.path().desktop_dir()?)?);
            app.manage(rules::Rules::open(&data));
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
            lesson::open_lesson_folder,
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
            rules::rules_state,
            rules::rules_write,
            rules::rules_move,
            rules::rules_delete,
            rules::rules_make_folder,
            rules::rules_rename_folder,
            rules::rules_drop_folder,
            rules::rules_save,
            rules::rules_undo,
            rules::rules_pull,
            rules::rules_check,
            rules::rules_connect,
            rules::rules_disconnect,
            rules::rules_give,
            rules::rules_take,
            open_url,
            lesson::open_preview,
            open_window,
            close_window
        ])
        .build(tauri::generate_context!())
        .expect("おはやしを起動できませんでした")
        .run(|app, event| match event {
            // 主のウィンドウを閉じたら、開いているほかのウィンドウも終わらせる
            tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } if label == "main" => app.exit(0),
            // ルールの整理は設定のウィンドウの中で動くので、閉じたら Claude も止める。変えたところは残る
            tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } if label == "settings" => app.state::<agent::Agent>().kill("rules"),
            tauri::RunEvent::Exit => app.state::<agent::Agent>().kill_all(),
            _ => {}
        });
}
