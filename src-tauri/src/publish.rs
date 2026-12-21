//! GitHub Pages への公開。利用者の gh のログインを使う。
//! アカウント → リポジトリ → 設定の変更 → プッシュ の順に、画面から 1 段ずつ呼ばれる。
//! どこまで進んだかは教材の git から読むので、途中でやめても続きから始められる。
use serde::Serialize;
use std::{fs, path::{Path, PathBuf}, thread::sleep, time::Duration};
use tauri::{AppHandle, Emitter, State};

use crate::{
    doctor::lacks,
    history,
    lesson::{config_value, is_id, Lessons},
    shell::{probe, run, shell},
};

/// 作るときに雛形へ入れておく、仮の GitHub ユーザー名
const PLACEHOLDER_OWNER: &str = "ohayashi-user";

fn dir_of(lessons: &Lessons, id: &str) -> Result<PathBuf, String> {
    if !is_id(id) {
        return Err("教材が見つかりません".into());
    }
    Ok(lessons.root().join(id))
}

fn valid_name(name: &str) -> bool {
    !name.is_empty() && name.len() <= 100 && !name.starts_with(['.', '-']) && !name.to_lowercase().ends_with(".github.io") && name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
}

fn valid_owner(owner: &str) -> bool {
    !owner.is_empty() && !owner.starts_with('-') && owner.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// origin が GitHub なら (owner, name)
fn origin(dir: &Path) -> Option<(String, String)> {
    parse_origin(&run(dir, "git", &["config", "--get", "remote.origin.url"]).ok()?)
}

fn parse_origin(url: &str) -> Option<(String, String)> {
    let rest = url.strip_prefix("https://github.com/").or_else(|| url.strip_prefix("git@github.com:"))?;
    let (owner, name) = rest.trim_end_matches('/').trim_end_matches(".git").split_once('/')?;
    (valid_owner(owner) && valid_name(name)).then(|| (owner.into(), name.into()))
}

#[derive(Serialize)]
pub struct Change {
    label: &'static str,
    before: String,
    after: String,
}

#[derive(Serialize)]
pub struct PublishState {
    repo: Option<String>,
    changes: Vec<Change>,
    commits: Vec<String>,
    /// 公開中なら、その URL など
    published: serde_json::Value,
}

fn site_url(owner: &str, name: &str) -> String {
    format!("https://{}.github.io/{name}/", owner.to_lowercase())
}

/// 教材の設定のうち、公開先に合わせて変わるところ。もう合っていれば空
fn changes(dir: &Path, owner: &str, name: &str) -> Result<Vec<Change>, String> {
    let config = fs::read_to_string(dir.join("site/astro.config.mjs")).map_err(|e| e.to_string())?;
    let base = config_value(&config, "base:").ok_or("サイトの場所（base）の設定が見つかりません")?;
    let site = config_value(&config, "site:").ok_or("サイトの URL（site）の設定が見つかりません")?;
    let link = config_value(&config, "const repoUrl =").unwrap_or_default();
    let rows = [
        ("サイトの URL", format!("{}{}/", site.trim_end_matches('/'), base.trim_end_matches('/')), site_url(owner, name)),
        ("GitHub へのリンク", link.clone(), if link.is_empty() { link } else { format!("https://github.com/{owner}/{name}") }),
    ];
    Ok(rows.into_iter().filter(|(_, before, after)| before != after).map(|(label, before, after)| Change { label, before, after }).collect())
}

#[tauri::command(async)]
pub fn publish_state(lessons: State<Lessons>, id: String) -> Result<PublishState, String> {
    let dir = dir_of(&lessons, &id)?;
    let published = lessons.meta(&id)["published"].take();
    let Some((owner, name)) = origin(&dir) else {
        return Ok(PublishState { published, repo: None, changes: vec![], commits: vec![] });
    };
    let range = if run(&dir, "git", &["rev-parse", "--verify", "-q", "origin/main"]).is_ok() { "origin/main..main" } else { "main" };
    let commits = run(&dir, "git", &["log", "--no-merges", "--format=%s", range]).unwrap_or_default().lines().map(str::to_owned).collect();
    Ok(PublishState { published, changes: changes(&dir, &owner, &name)?, repo: Some(format!("{owner}/{name}")), commits })
}

/// 公開先に選べるアカウント。先頭が自分で、あとは入っている組織
#[tauri::command(async)]
pub fn publish_accounts(lessons: State<Lessons>) -> Result<Vec<String>, String> {
    let root = lessons.root();
    let mut found = vec![run(&root, "gh", &["api", "user", "--jq", ".login"])?];
    if let Ok(orgs) = run(&root, "gh", &["api", "user/orgs", "--paginate", "--jq", ".[].login"]) {
        found.extend(orgs.lines().map(str::to_owned));
    }
    Ok(found)
}

/// そのアカウントに、その名前のリポジトリを作れるかを調べる。読むだけで、何も作らない
#[tauri::command(async)]
pub fn publish_check(lessons: State<Lessons>, owner: String, name: String) -> Result<(), String> {
    if !valid_owner(&owner) || !valid_name(&name) {
        return Err("リポジトリ名は、半角の英数字と - _ . で付けてください".into());
    }
    let status = probe("gh auth status --active").unwrap_or_default();
    if lacks(&status, "repo") || lacks(&status, "workflow") {
        return Err("GitHub のログインに権限が足りません。ターミナルで gh auth refresh -s repo,workflow を実行してください".into());
    }
    let root = lessons.root();
    const OWNER: &str = "query=query($o:String!){repositoryOwner(login:$o){... on User{isViewer} ... on Organization{viewerCanCreateRepositories}}}";
    let found = run(&root, "gh", &["api", "graphql", "-f", OWNER, "-f", &format!("o={owner}"), "--jq", ".data.repositoryOwner | .isViewer // .viewerCanCreateRepositories // false"]).map_err(unknown)?;
    if found != "true" {
        return Err(format!("{owner} にリポジトリを作る権限がありません。戻って、ほかのアカウントを選んでください"));
    }
    match run(&root, "gh", &["api", "--silent", &format!("repos/{owner}/{name}")]) {
        Ok(_) => Err(format!("{owner}/{name} は、もうあります。ほかの名前にしてください")),
        Err(e) if e.contains("HTTP 404") => Ok(()),
        Err(e) => Err(unknown(e)),
    }
}

fn unknown(e: String) -> String {
    format!("GitHub で調べられませんでした。{e}")
}

/// 空のリポジトリを作り、教材の origin にする
#[tauri::command(async)]
pub fn publish_repo(lessons: State<Lessons>, id: String, owner: String, name: String, private: bool) -> Result<(), String> {
    let dir = dir_of(&lessons, &id)?;
    if !valid_owner(&owner) || !valid_name(&name) {
        return Err("リポジトリ名は、半角の英数字と - _ . で付けてください".into());
    }
    if run(&dir, "git", &["remote", "get-url", "origin"]).is_ok() {
        return Err("この教材には、もうリモートリポジトリが設定されています".into());
    }
    history::adopt(&dir)?;
    let full = format!("{owner}/{name}");
    // 同じ名前のリポジトリがすでにあれば、ここで失敗する（上書きしない）
    run(&dir, "gh", &["repo", "create", &full, if private { "--private" } else { "--public" }])?;
    run(&dir, "git", &["remote", "add", "origin", &format!("https://github.com/{full}.git")]).map(|_| ())
}

/// 教材の設定を公開先に合わせ、サイトを作り直して main にまとめる
#[tauri::command(async)]
pub fn publish_settings(lessons: State<Lessons>, id: String) -> Result<(), String> {
    let dir = dir_of(&lessons, &id)?;
    let (owner, name) = origin(&dir).ok_or("先にリポジトリを作ってください")?;
    apply(&dir, &owner, &name, || shell(&dir.join("site"), "pnpm build").map(|_| ()))?;
    // まだ空のリポジトリでは有効にできないことがあるので、失敗してもプッシュのあとにもう一度試す
    let _ = enable_pages(&dir, &format!("{owner}/{name}"));
    Ok(())
}

fn apply(dir: &Path, owner: &str, name: &str, build: impl Fn() -> Result<(), String>) -> Result<(), String> {
    if changes(dir, owner, name)?.is_empty() {
        return Ok(());
    }
    let work = "publish-settings";
    if !history::branch(dir, work)? {
        return Err("教材がまだ git に残されていません".into());
    }
    // 書く前の中身を取っておき、作り直せなかったら元に戻す
    let edits = edits(dir, owner, name)?;
    let write = |new: bool| edits.iter().try_for_each(|(file, before, after)| fs::write(dir.join(file), if new { after } else { before })).map_err(|e| e.to_string());
    if let Err(e) = write(true).and_then(|_| build()) {
        write(false)?;
        history::abandon(dir, work);
        return Err(format!("サイトを作り直せなかったので、設定を元に戻しました。{e}"));
    }
    let files: Vec<&str> = edits.iter().map(|(file, ..)| file.as_str()).collect();
    history::merge(dir, work, &files, &format!("公開先を {owner}/{name} にする"))
}

/// 書き換えるファイルと、前後の中身
fn edits(dir: &Path, owner: &str, name: &str) -> Result<Vec<(String, String, String)>, String> {
    const CONFIG: &str = "site/astro.config.mjs";
    let id = dir.file_name().unwrap_or_default().to_string_lossy();
    let host = owner.to_lowercase();
    let mut found = vec![];
    for file in run(dir, "git", &["ls-files"])?.lines().filter(|f| !f.starts_with(".claude/")) {
        let Ok(before) = fs::read_to_string(dir.join(file)) else { continue }; // 画像など
        let mut after = before
            .replace(&format!("{PLACEHOLDER_OWNER}.github.io/{id}"), &format!("{host}.github.io/{name}"))
            .replace(&format!("{PLACEHOLDER_OWNER}/{id}"), &format!("{owner}/{name}"));
        if file == CONFIG {
            for (key, value) in [("site:", format!("https://{host}.github.io")), ("base:", format!("/{name}")), ("const repoUrl =", format!("https://github.com/{owner}/{name}"))] {
                if let Some(old) = config_value(&after, key) {
                    after = after.replacen(&format!("{key} '{old}'"), &format!("{key} '{value}'"), 1).replacen(&format!("{key} \"{old}\""), &format!("{key} '{value}'"), 1);
                }
            }
        }
        if after != before {
            found.push((file.to_owned(), before, after));
        }
    }
    Ok(found)
}

fn enable_pages(dir: &Path, full: &str) -> Result<bool, String> {
    let pages = format!("repos/{full}/pages");
    if run(dir, "gh", &["api", &pages]).is_ok() {
        return Ok(false);
    }
    run(dir, "gh", &["api", "-X", "POST", &pages, "-f", "build_type=workflow"]).map(|_| true)
}

#[derive(Serialize)]
pub struct Published {
    url: String,
    repo: String,
}

/// main を送り、GitHub がサイトを作り終わるのを待つ
#[tauri::command(async)]
pub fn publish_push(app: AppHandle, lessons: State<Lessons>, id: String) -> Result<Published, String> {
    let dir = dir_of(&lessons, &id)?;
    let (owner, name) = origin(&dir).ok_or("先にリポジトリを作ってください")?;
    if !changes(&dir, &owner, &name)?.is_empty() {
        return Err("先に設定を変えてください".into());
    }
    let full = format!("{owner}/{name}");
    let step = |n: u8| {
        let _ = app.emit("publish-step", n);
    };

    step(0);
    run(&dir, "git", &["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential", "push", "-q", "-u", "origin", "main"])?;
    let head = run(&dir, "git", &["rev-parse", "main"])?;
    let late = enable_pages(&dir, &full).map_err(|e| format!("GitHub Pages を有効にできませんでした。非公開のリポジトリでは有料プランが要ります。{e}"))?;

    step(1);
    wait(&dir, &full, &head, late)?;

    step(2);
    let url = run(&dir, "gh", &["api", &format!("repos/{full}/pages"), "--jq", ".html_url"])?;
    let published = Published { url, repo: format!("https://github.com/{full}") };
    lessons.set_meta(&id, "published", serde_json::json!(published))?;
    Ok(published)
}

/// サイトの公開を止める。リポジトリと教材は残るので、もう一度プッシュすれば公開し直せる
#[tauri::command(async)]
pub fn publish_stop(lessons: State<Lessons>, id: String) -> Result<(), String> {
    let dir = dir_of(&lessons, &id)?;
    let (owner, name) = origin(&dir).ok_or("公開先のリポジトリが見つかりません")?;
    let pages = format!("repos/{owner}/{name}/pages");
    if let Err(e) = run(&dir, "gh", &["api", "-X", "DELETE", &pages]) {
        // GitHub の画面などで、先に止めてあったときは、止まったものとして扱う
        let gone = run(&dir, "gh", &["api", &pages]).is_err_and(|e| e.contains("HTTP 404"));
        if !gone {
            return Err(format!("公開を止められませんでした。{e}"));
        }
    }
    lessons.set_meta(&id, "published", serde_json::Value::Null)
}

#[derive(Debug, PartialEq)]
enum Next {
    Wait,
    Done,
    Rerun,
    Failed,
}

/// GitHub Actions の状態から、次にすることを決める。
/// Pages をいま有効にしたとき（fresh）は、それより前の結果では公開されていないので、成功でも失敗でもやり直す
fn next(status: &str, conclusion: &str, attempt: u32, fresh: bool, rerun_from: Option<u32>) -> Next {
    match (status, conclusion) {
        _ if rerun_from.is_some_and(|old| attempt <= old) => Next::Wait, // やり直しがまだ始まっていない
        ("completed", _) if fresh && rerun_from.is_none() => Next::Rerun,
        ("completed", "success") => Next::Done,
        ("completed", _) => Next::Failed,
        _ => Next::Wait,
    }
}

/// 送ったコミットの GitHub Actions が終わるまで待つ
fn wait(dir: &Path, full: &str, head: &str, fresh: bool) -> Result<(), String> {
    let actions = format!("https://github.com/{full}/actions");
    let mut rerun_from = None;
    for _ in 0..120 {
        let state = run(dir, "gh", &["run", "list", "-R", full, "--commit", head, "--limit", "1", "--json", "status,conclusion,databaseId,attempt", "--jq", ".[0] // empty | [.status, .conclusion, .databaseId, .attempt] | map(tostring) | join(\",\")"])?;
        if let [status, conclusion, run_id, attempt] = state.split(',').collect::<Vec<_>>()[..] {
            let attempt = attempt.parse().unwrap_or(1);
            match next(status, conclusion, attempt, fresh, rerun_from) {
                Next::Wait => {}
                Next::Done => return Ok(()),
                Next::Failed => return Err(format!("GitHub でのサイト作りに失敗しました: {actions}")),
                Next::Rerun => {
                    run(dir, "gh", &["run", "rerun", run_id, "-R", full])?;
                    rerun_from = Some(attempt);
                }
            }
        }
        sleep(Duration::from_secs(5));
    }
    Err(format!("GitHub でのサイト作りが 10 分たっても終わりません: {actions}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn リポジトリ名と_origin_を確かめる() {
        assert!(valid_name("kaigishitsu-handson"));
        for bad in ["", "../x", "a/b", "-x", "会議室", "a b", "me.github.io"] {
            assert!(!valid_name(bad), "{bad}");
        }
        let me = Some(("me".to_owned(), "game".to_owned()));
        assert_eq!(parse_origin("https://github.com/me/game.git"), me);
        assert_eq!(parse_origin("git@github.com:me/game.git"), me);
        assert_eq!(parse_origin("C:/rem.git"), None);
    }

    #[test]
    fn サイト作りの結果を見分ける() {
        assert_eq!(next("in_progress", "", 1, true, None), Next::Wait);
        assert_eq!(next("completed", "success", 1, false, None), Next::Done);
        assert_eq!(next("completed", "failure", 1, false, None), Next::Failed);
        // 止めたあとの公開し直しでは、前の成功を信じない
        assert_eq!(next("completed", "success", 1, true, None), Next::Rerun);
        assert_eq!(next("completed", "success", 1, true, Some(1)), Next::Wait);
        assert_eq!(next("completed", "success", 2, true, Some(1)), Next::Done);
        assert_eq!(next("completed", "failure", 2, true, Some(1)), Next::Failed);
    }

    #[test]
    fn 設定を公開先に合わせる() {
        let base = std::env::temp_dir().join(format!("ohayashi-publish-{}", std::process::id()));
        let dir = base.join("kyozai-1");
        fs::create_dir_all(dir.join("site")).unwrap();
        let config = "const repoUrl = 'https://github.com/ohayashi-user/kyozai-1';\nexport default defineConfig({\n  site: 'https://ohayashi-user.github.io',\n  base: '/kyozai-1',\n});\n";
        let read = |f: &str| fs::read_to_string(dir.join(f)).unwrap().replace("\r\n", "\n"); // git の設定で改行が変わる
        fs::write(dir.join("site/astro.config.mjs"), config).unwrap();
        fs::write(dir.join("README.md"), "https://ohayashi-user.github.io/kyozai-1/ https://github.com/ohayashi-user/kyozai-1").unwrap();
        history::adopt(&dir).unwrap();
        history::adopt(&dir).unwrap(); // 2 回呼んでも変わらない
        assert_eq!(changes(&dir, "Me", "game").unwrap().len(), 2);

        assert!(apply(&dir, "Me", "game", || Err("だめ".into())).is_err());
        assert_eq!(read("site/astro.config.mjs"), config);
        assert_eq!(run(&dir, "git", &["status", "--porcelain", "-b"]).unwrap(), "## main");

        apply(&dir, "Me", "game", || Ok(())).unwrap();
        assert_eq!(read("site/astro.config.mjs"), "const repoUrl = 'https://github.com/Me/game';\nexport default defineConfig({\n  site: 'https://me.github.io',\n  base: '/game',\n});\n");
        assert_eq!(read("README.md"), "https://me.github.io/game/ https://github.com/Me/game");
        assert!(changes(&dir, "Me", "game").unwrap().is_empty());
        assert_eq!(run(&dir, "git", &["status", "--porcelain", "-b"]).unwrap(), "## main");
        fs::remove_dir_all(base).unwrap();
    }
}
