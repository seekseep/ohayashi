//! ドクター。教材を作るのに要るものがそろっているかを調べる。
use serde::Serialize;
use std::{fs, net::TcpStream, net::ToSocketAddrs, path::Path, thread, time::Duration};
use tauri::State;

use crate::{
    lesson::{Lessons, SKILL},
    shell::{probe, run},
};

const NODE_MIN: (u32, u32, u32) = (22, 23, 4); // Astro が求める版
const FREE_MIN_GB: u64 = 2;

#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
enum Level {
    Ok,
    Warn,
    Error,
}

#[derive(Serialize)]
pub struct Check {
    name: &'static str,
    why: &'static str,
    required: bool,
    level: Level,
    value: String,
    fix: &'static str,
    url: &'static str,
}

type Found = Result<String, String>;

#[tauri::command(async)]
pub fn doctor(lessons: State<Lessons>) -> Vec<Check> {
    let root = lessons.root();
    let r = root.as_path();
    thread::scope(|s| {
        let jobs = [
            s.spawn(|| check("エージェント", "Claude Code で教材を作る", true, agent(), "Claude Code を入れて、ターミナルで claude を開き、ログインしてください", "https://code.claude.com/docs/en/setup")),
            s.spawn(|| check("Node.js", "教材のサイトを作るのに使う", true, node(), "22.23.4 以上の Node.js を入れてください", "https://nodejs.org/")),
            s.spawn(|| check("pnpm", "サイトの部品を入れるのに使う", true, pnpm(), "ターミナルで corepack enable pnpm、または npm install -g pnpm を実行してください", "https://pnpm.io/installation")),
            s.spawn(|| check("git", "教材の変更を残すのに使う", true, git(), "git を入れてください", "https://git-scm.com/downloads")),
            s.spawn(|| check("保存先フォルダ", "書き込めるか、空きがあるか", true, folder(r), "設定で、書き込めて空きが 2 GB 以上ある場所に変えてください", "")),
            s.spawn(|| check("ネット接続", "npm と GitHub につながるか", true, network(), "ネットの接続を確かめてください", "")),
            s.spawn(|| check("Docker", "Web アプリケーションの教材で要る", false, docker(), "Docker Desktop を入れて、起動してください", "https://docs.docker.com/get-started/get-docker/")),
            s.spawn(|| check("Python と openpyxl", "表計算の練習用ブックで要る", false, python(), "Python を入れて、ターミナルで python -m pip install openpyxl を実行してください", "https://www.python.org/downloads/")),
            s.spawn(|| check("GitHub CLI（gh）", "GitHub Pages への公開で要る", false, gh(), "gh を入れてください", "https://cli.github.com/")),
            s.spawn(|| check("GitHub アカウント", "公開する先のアカウント", false, account(), "アカウントを作り、ターミナルで gh auth login -s workflow を実行してログインしてください", "https://github.com/signup")),
            s.spawn(|| check("handson-builder", "教材の作り方のデータ", false, builder(r), "GitHub につながるか確かめてください", "https://github.com/seekseep/handson-builder")),
        ];
        jobs.into_iter().map(|j| j.join().expect("検査が途中で止まりました")).collect()
    })
}

fn check(name: &'static str, why: &'static str, required: bool, found: Found, fix: &'static str, url: &'static str) -> Check {
    let (level, value) = match found {
        Ok(v) => (Level::Ok, v),
        Err(v) => (if required { Level::Error } else { Level::Warn }, v),
    };
    Check { name, why, required, level, value, fix, url }
}

const MISSING: &str = "入っていない";

fn agent() -> Found {
    let version = match probe("claude --version") {
        Ok(v) => v.split_whitespace().next().unwrap_or("").to_owned(),
        Err(_) => {
            // いま動かせるのは Claude Code だけなので、ほかのエージェントがあっても足りないと伝える
            let other = [("codex --version", "Codex CLI"), ("gemini --version", "Gemini CLI")].into_iter().find(|(c, _)| probe(c).is_ok());
            return Err(other.map_or(MISSING.into(), |(_, n)| format!("{n} だけある（まだ使えない）")));
        }
    };
    // メールアドレスなども返ってくるので、要るところだけ読む
    let status: serde_json::Value = probe("claude auth status").ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    if status["loggedIn"] == true {
        Ok(format!("Claude Code {version}・ログイン済み"))
    } else {
        Err("ログインしていない".into())
    }
}

fn numbers(s: &str) -> (u32, u32, u32) {
    let mut n = s.trim_start_matches('v').split('.').map(|x| x.chars().take_while(char::is_ascii_digit).collect::<String>().parse().unwrap_or(0));
    (n.next().unwrap_or(0), n.next().unwrap_or(0), n.next().unwrap_or(0))
}

fn node() -> Found {
    let v = probe("node --version").map_err(|_| MISSING)?;
    if numbers(&v) >= NODE_MIN {
        Ok(v.trim_start_matches('v').into())
    } else {
        Err(format!("{v} は古い"))
    }
}

fn pnpm() -> Found {
    probe("pnpm --version").map_err(|_| MISSING.into())
}

fn git() -> Found {
    let v = probe("git --version").map_err(|_| MISSING)?;
    Ok(v.trim_start_matches("git version ").split(['(', ' ']).next().unwrap_or("").trim_end_matches(".windows.1").to_owned())
}

fn folder(root: &Path) -> Found {
    let test = root.join(".ohayashi-write-test");
    fs::write(&test, "").and_then(|_| fs::remove_file(&test)).map_err(|_| "書き込めない")?;
    let gb = fs4::available_space(root).map_err(|_| "空きを調べられない")? / (1 << 30);
    if gb >= FREE_MIN_GB {
        Ok(format!("書ける・空き {gb} GB"))
    } else {
        Err(format!("空きが {gb} GB しかない"))
    }
}

fn network() -> Found {
    for host in ["registry.npmjs.org", "github.com"] {
        let ok = (host, 443).to_socket_addrs().is_ok_and(|mut all| all.any(|a| TcpStream::connect_timeout(&a, Duration::from_secs(4)).is_ok()));
        if !ok {
            return Err(format!("{host} につながらない"));
        }
    }
    Ok("つながる".into())
}

fn docker() -> Found {
    probe("docker --version").map_err(|_| MISSING)?;
    let v = probe("docker info --format {{.ServerVersion}}").map_err(|_| "起動していない")?;
    Ok(format!("{v}・起動中"))
}

fn python() -> Found {
    let (v, x) = if cfg!(windows) {
        ("python --version", "python -c \"import openpyxl;print(openpyxl.__version__)\"")
    } else {
        ("python3 --version", "python3 -c \"import openpyxl;print(openpyxl.__version__)\"")
    };
    let version = probe(v).map_err(|_| MISSING)?;
    let openpyxl = probe(x).map_err(|_| "openpyxl がない")?;
    Ok(format!("{}・{openpyxl}", version.trim_start_matches("Python ")))
}

fn gh() -> Found {
    let v = probe("gh --version").map_err(|_| MISSING)?;
    Ok(v.split_whitespace().nth(2).unwrap_or("").into())
}

fn account() -> Found {
    probe("gh --version").map_err(|_| "gh が入っていないので調べられない")?;
    let login = probe("gh api user --jq .login").map_err(|_| "ログインしていない")?;
    if lacks(&probe("gh auth status --active").unwrap_or_default(), "workflow") {
        return Err(format!("{login}・workflow の権限がない"));
    }
    Ok(login)
}

/// 教材には GitHub Actions の設定が入っているので、workflow の権限がないと送れない。
/// 権限の一覧が出ないログインの方法もあるので、一覧があるときだけ見る
pub fn lacks(status: &str, scope: &str) -> bool {
    status.lines().any(|l| l.contains("Token scopes:") && l.contains('\'') && !l.contains(&format!("'{scope}'")))
}

fn builder(root: &Path) -> Found {
    run(root, "git", &["ls-remote", SKILL, "HEAD"]).map_err(|_| "取りに行けない")?;
    Ok("作るたびに最新を使う".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 版を比べる() {
        assert!(numbers("v24.20.0") >= NODE_MIN);
        assert!(numbers("v22.23.4") >= NODE_MIN);
        assert!(numbers("v22.9.0") < NODE_MIN);
        assert_eq!(numbers("v23.0.0-rc.1"), (23, 0, 0));
    }

    #[test]
    fn workflow_の権限を見る() {
        assert!(lacks("  - Token scopes: 'gist', 'repo'", "workflow"));
        assert!(!lacks("  - Token scopes: 'repo', 'workflow'", "workflow"));
        assert!(!lacks("  - Token: github_pat_***", "workflow"));
    }

    #[test]
    fn 必須でないものは注意にする() {
        assert_eq!(check("", "", true, Err("".into()), "", "").level, Level::Error);
        assert_eq!(check("", "", false, Err("".into()), "", "").level, Level::Warn);
    }
}
