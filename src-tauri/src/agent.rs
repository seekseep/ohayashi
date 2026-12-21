//! ACP のエージェント（claude-agent-acp）を子プロセスで動かし、標準入出力を画面へ 1 行ずつ中継する。
//! Claude のログインには関わらない。利用者の Claude Code のログインを、エージェントがそのまま使う。
use std::{
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, ChildStdin, Command, Stdio},
    sync::Mutex,
};
use tauri::{path::BaseDirectory, AppHandle, Emitter, Manager, State};

use crate::{lesson::Lessons, shell::{probe, quiet}};

#[derive(Default)]
pub struct Agent(Mutex<Option<(Child, ChildStdin)>>);

impl Agent {
    pub fn kill(&self) {
        if let Some((mut child, stdin)) = self.0.lock().unwrap().take() {
            drop(stdin);
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

/// 同梱した agent.mjs を利用者の Node.js で動かし、利用者が入れた Claude Code を使わせる。
fn agent_command(app: &AppHandle) -> Result<Command, String> {
    let script = app.path().resolve("agent.mjs", BaseDirectory::Resource).map_err(|e| e.to_string())?;
    let mut command = quiet("node");
    // Windows で返る \\?\ 付きの場所は、Node.js が読めない
    command.arg(script.to_string_lossy().trim_start_matches(r"\\?\"));
    command.env("CLAUDE_CODE_EXECUTABLE", claude()?);
    Ok(command)
}

fn claude() -> Result<String, String> {
    let found = probe(if cfg!(windows) { "where claude" } else { "command -v claude" }).unwrap_or_default();
    // npm で入れたものは、拡張子のない sh 用と .cmd の両方が見つかる
    let runs = |l: &&str| !cfg!(windows) || [".exe", ".cmd"].iter().any(|e| l.to_lowercase().ends_with(e));
    found.lines().map(str::trim).find(runs).map(str::to_owned).ok_or("Claude Code が見つかりません。ドクターで確かめてください".into())
}

#[tauri::command]
pub fn agent_start(app: AppHandle, agent: State<Agent>, lessons: State<Lessons>, dir: PathBuf) -> Result<(), String> {
    if dir.parent() != Some(lessons.root().as_path()) {
        return Err("教材のフォルダではありません".into());
    }
    agent.kill();
    let mut child = agent_command(&app)?
        .current_dir(&dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .map_err(|e| format!("エージェントを起動できませんでした: {e}"))?;
    let stdin = child.stdin.take().unwrap();
    let stdout = child.stdout.take().unwrap();
    *agent.0.lock().unwrap() = Some((child, stdin));
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let _ = app.emit("agent-line", line);
        }
        let _ = app.emit("agent-exit", "エージェントが終了しました");
    });
    Ok(())
}

#[tauri::command]
pub fn agent_send(agent: State<Agent>, line: String) -> Result<(), String> {
    let mut guard = agent.0.lock().unwrap();
    let (_, stdin) = guard.as_mut().ok_or("エージェントが動いていません")?;
    writeln!(stdin, "{line}").and_then(|_| stdin.flush()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn agent_stop(agent: State<Agent>) {
    agent.kill();
}
