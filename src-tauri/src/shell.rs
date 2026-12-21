//! 外部コマンドの実行。
use std::{
    ffi::OsStr,
    path::Path,
    process::{Command, Stdio},
    time::{Duration, Instant},
};

pub fn quiet(program: impl AsRef<OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut command = Command::new(program);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000); // 黒い窓を出さない
    command
}

/// 決まった 1 行をシェルで動かし、標準出力を返す。.cmd や、利用者のシェルの PATH にあるものも見つけるため。
/// 画面から受け取った文字は渡さないこと。
pub fn probe(line: &'static str) -> Result<String, String> {
    #[cfg(windows)]
    let mut command = {
        let mut c = quiet("cmd");
        std::os::windows::process::CommandExt::raw_arg(&mut c, format!("/D /C {line}"));
        c
    };
    #[cfg(not(windows))]
    let mut command = {
        let mut c = quiet(std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into()));
        c.args(["-lc", line]);
        c
    };
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let start = Instant::now();
    while child.try_wait().map_err(|e| e.to_string())?.is_none() {
        if start.elapsed() > Duration::from_secs(20) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("時間切れ".into());
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    if out.status.success() {
        Ok(text)
    } else {
        Err(text)
    }
}

/// 決まった 1 行を、場所を指定してシェルで動かす。画面から受け取った文字は渡さないこと。
pub fn shell(dir: &Path, line: &'static str) -> Result<String, String> {
    #[cfg(windows)]
    return run(dir, "cmd", &["/D", "/C", line]);
    #[cfg(not(windows))]
    run(dir, &std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into()), &["-lc", line])
}

/// 引数を分けて渡す実行。失敗したら標準エラーを返す。
pub fn run(dir: &Path, program: &str, args: &[&str]) -> Result<String, String> {
    let out = quiet(program)
        .current_dir(dir)
        .args(args)
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("{program} を実行できませんでした: {e}"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_owned())
    } else {
        Err(format!("{program}: {}", String::from_utf8_lossy(&out.stderr).trim()))
    }
}
