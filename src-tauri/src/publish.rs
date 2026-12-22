//! GitHub Pages への公開。利用者の gh のログインを使う。
//! アカウント → リポジトリ → 設定の変更 → プッシュ の順に、画面から 1 段ずつ呼ばれる。
//! どこまで進んだかは教材の git から読むので、途中でやめても続きから始められる。
//! 教材は main に、この PC で組み立てたサイトは gh-pages に送る。GitHub の側では組み立てない
//! （共通の部品を非公開のリポジトリから取るので、GitHub Actions では作れない）。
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
/// 雛形に入っている、GitHub でサイトを組み立てる設定。使わないので、公開するときに外す
const WORKFLOW: &str = ".github/workflows/deploy-docs.yml";
/// 組み立てたサイトを送るブランチ
const PAGES_BRANCH: &str = "gh-pages";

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

pub fn parse_origin(url: &str) -> Option<(String, String)> {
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
    let by_actions = if dir.join(WORKFLOW).is_file() { "GitHub で組み立てる" } else { "この PC で組み立てて送る" };
    let rows = [
        ("サイトの作り方", by_actions.to_owned(), "この PC で組み立てて送る".to_owned()),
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
    if can_use(&lessons.root(), &owner, &name)? {
        Ok(())
    } else {
        Err(format!("{owner}/{name} は、もうあります。ほかの名前にしてください"))
    }
}

/// そのアカウントに作る権限があるかを確かめ、名前が空いていれば true、もうあれば false
pub fn can_use(root: &Path, owner: &str, name: &str) -> Result<bool, String> {
    if !valid_owner(owner) || !valid_name(name) {
        return Err("リポジトリ名は、半角の英数字と - _ . で付けてください".into());
    }
    let status = probe("gh auth status --active").unwrap_or_default();
    if lacks(&status, "repo") || lacks(&status, "workflow") {
        return Err("GitHub のログインに権限が足りません。ターミナルで gh auth refresh -s repo,workflow を実行してください".into());
    }
    const OWNER: &str = "query=query($o:String!){repositoryOwner(login:$o){... on User{isViewer} ... on Organization{viewerCanCreateRepositories}}}";
    let found = run(root, "gh", &["api", "graphql", "-f", OWNER, "-f", &format!("o={owner}"), "--jq", ".data.repositoryOwner | .isViewer // .viewerCanCreateRepositories // false"]).map_err(unknown)?;
    if found != "true" {
        return Err(format!("{owner} にリポジトリを作る権限がありません。戻って、ほかのアカウントを選んでください"));
    }
    match run(root, "gh", &["api", "--silent", &format!("repos/{owner}/{name}")]) {
        Ok(_) => Ok(false),
        Err(e) if e.contains("HTTP 404") => Ok(true),
        Err(e) => Err(unknown(e)),
    }
}

pub fn unknown(e: String) -> String {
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
    apply(&dir, &owner, &name, || shell(&dir.join("site"), "pnpm build").map(|_| ()))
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
    let write = |new: bool| {
        edits.iter().try_for_each(|(file, before, after)| match new {
            true if after.is_empty() => fs::remove_file(dir.join(file)),
            true => fs::write(dir.join(file), after),
            false => fs::write(dir.join(file), before),
        }).map_err(|e| e.to_string())
    };
    if let Err(e) = write(true).and_then(|_| build()) {
        write(false)?;
        history::abandon(dir, work);
        return Err(format!("サイトを作り直せなかったので、設定を元に戻しました。{e}"));
    }
    let files: Vec<&str> = edits.iter().map(|(file, ..)| file.as_str()).collect();
    history::merge(dir, work, &files, &format!("公開先を {owner}/{name} にする"))
}

/// 書き換えるファイルと、前後の中身。後が空なら、そのファイルは消す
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
        if file == WORKFLOW {
            after.clear();
        }
        if after != before {
            found.push((file.to_owned(), before, after));
        }
    }
    Ok(found)
}

/// GitHub Pages が gh-pages を出すようにする。いま有効にしたか、出し方を変えたら true
fn enable_pages(dir: &Path, full: &str) -> Result<bool, String> {
    let pages = format!("repos/{full}/pages");
    let method = match run(dir, "gh", &["api", &pages, "--jq", ".build_type + \" \" + .source.branch"]) {
        Ok(now) if now == format!("legacy {PAGES_BRANCH}") => return Ok(false),
        Ok(_) => "PUT",
        Err(_) => "POST",
    };
    run(dir, "gh", &["api", "-X", method, &pages, "-f", "build_type=legacy", "-f", &format!("source[branch]={PAGES_BRANCH}"), "-f", "source[path]=/"]).map(|_| true)
}

/// 組み立てたサイトを gh-pages に送り、そのコミットを返す。
/// 教材の履歴と混ざらないよう、.git の中に送るためだけのリポジトリを作る
fn push_site(dir: &Path, remote: &str) -> Result<String, String> {
    let dist = dir.join("site/dist");
    if !dist.join("index.html").is_file() {
        return Err("組み立てたサイトが見つかりません".into());
    }
    fs::write(dist.join(".nojekyll"), "").map_err(|e| e.to_string())?; // _astro のフォルダも出す
    let store = dir.join(".git/ohayashi-pages");
    if !store.is_dir() {
        fs::create_dir_all(&store).map_err(|e| e.to_string())?;
        run(&store, "git", &["init", "-q", "--bare", "."])?;
    }
    history::identity(&store)?;
    let (git_dir, tree) = (format!("--git-dir={}", store.display()), format!("--work-tree={}", dist.display()));
    let git = |args: &[&str]| run(&dist, "git", &[&["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential", "-c", "core.autocrlf=false", &git_dir, &tree], args].concat());
    // 前に送ったものがあれば、その続きにする（履歴を上書きしない）
    git(&["symbolic-ref", "HEAD", "refs/heads/work"])?;
    if git(&["ls-remote", remote, &format!("refs/heads/{PAGES_BRANCH}")])?.is_empty() {
        let _ = git(&["update-ref", "-d", "refs/heads/work"]);
    } else {
        git(&["fetch", "-q", "--depth", "1", remote, PAGES_BRANCH])?;
        git(&["update-ref", "refs/heads/work", "FETCH_HEAD"])?;
    }
    git(&["add", "-A", "-f", "."])?;
    if git(&["rev-parse", "--verify", "-q", "HEAD"]).is_err() || git(&["diff", "--cached", "--quiet"]).is_err() {
        git(&["commit", "-q", "-m", "サイトを更新する"])?;
        git(&["push", "-q", remote, &format!("HEAD:refs/heads/{PAGES_BRANCH}")])?;
    }
    git(&["rev-parse", "HEAD"])
}

#[derive(Serialize)]
pub struct Published {
    url: String,
    repo: String,
}

/// サイトを組み立て、教材とサイトを送って、開けるようになるのを待つ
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
    shell(&dir.join("site"), "pnpm build")?;

    step(1);
    run(&dir, "git", &["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential", "push", "-q", "-u", "origin", "main"])?;
    let head = push_site(&dir, &format!("https://github.com/{full}.git"))?;
    if enable_pages(&dir, &full).map_err(|e| format!("GitHub Pages を有効にできませんでした。非公開のリポジトリでは有料プランが要ります。{e}"))? {
        // 前に出したことのあるコミットでも、もう一度出してもらう。始まっていれば断られるが、それでよい
        let _ = run(&dir, "gh", &["api", "-X", "POST", &format!("repos/{full}/pages/builds")]);
    }

    step(2);
    let url = run(&dir, "gh", &["api", &format!("repos/{full}/pages"), "--jq", ".html_url"])?;
    wait(&dir, &full, &head, &url)?;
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

/// GitHub Pages が head を出し終わり、サイトを開けるようになるまで待つ
fn wait(dir: &Path, full: &str, head: &str, url: &str) -> Result<(), String> {
    let latest = format!("repos/{full}/pages/builds/latest");
    for _ in 0..120 {
        // 有効にした直後は、まだ結果がなくて失敗することがある
        let state = run(dir, "gh", &["api", &latest, "--jq", ".status + \" \" + .commit"]).unwrap_or_default();
        match state.split_once(' ') {
            Some(("built", commit)) if commit == head && run(dir, "curl", &["-fsI", url]).is_ok() => return Ok(()),
            Some(("errored", commit)) if commit == head => return Err(format!("GitHub Pages がサイトを出せませんでした: https://github.com/{full}/deployments")),
            _ => sleep(Duration::from_secs(5)),
        }
    }
    Err(format!("10 分たっても公開が終わりません: https://github.com/{full}/deployments"))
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
    fn 組み立てたサイトだけを送る() {
        let base = std::env::temp_dir().join(format!("ohayashi-pages-{}", std::process::id()));
        let (dir, bare) = (base.join("kyozai-1"), base.join("r.git"));
        let dist = dir.join("site/dist");
        fs::create_dir_all(&dist).unwrap();
        fs::write(dir.join("教材.md"), "送らない").unwrap();
        history::adopt(&dir).unwrap();
        let r = bare.to_string_lossy().into_owned();
        run(&base, "git", &["init", "-q", "--bare", &r]).unwrap();
        let sent = || run(&bare, "git", &["ls-tree", "-r", "--name-only", PAGES_BRANCH]).unwrap();
        let count = || run(&bare, "git", &["rev-list", "--count", PAGES_BRANCH]).unwrap();

        assert!(push_site(&dir, &r).is_err()); // まだ組み立てていない
        fs::write(dist.join("index.html"), "1").unwrap();
        fs::write(dist.join("old.html"), "1").unwrap();
        let first = push_site(&dir, &r).unwrap();
        assert_eq!(sent(), ".nojekyll\nindex.html\nold.html");
        assert_eq!(push_site(&dir, &r).unwrap(), first); // 変わらなければ、同じコミットのまま

        fs::remove_file(dist.join("old.html")).unwrap();
        fs::write(dist.join("index.html"), "2").unwrap();
        assert_ne!(push_site(&dir, &r).unwrap(), first);
        assert_eq!((sent().as_str(), count().as_str()), (".nojekyll\nindex.html", "2")); // 前の履歴に続く
        assert_eq!(run(&dir, "git", &["status", "--porcelain", "-b", "--", "教材.md"]).unwrap(), "## main");
        fs::remove_dir_all(base).unwrap();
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
        fs::create_dir_all(dir.join(".github/workflows")).unwrap();
        fs::write(dir.join(WORKFLOW), "name: deploy\n").unwrap();
        history::adopt(&dir).unwrap();
        history::adopt(&dir).unwrap(); // 2 回呼んでも変わらない
        assert_eq!(changes(&dir, "Me", "game").unwrap().len(), 3);

        assert!(apply(&dir, "Me", "game", || Err("だめ".into())).is_err());
        assert_eq!(read("site/astro.config.mjs"), config);
        assert_eq!(read(WORKFLOW), "name: deploy\n");
        assert_eq!(run(&dir, "git", &["status", "--porcelain", "-b"]).unwrap(), "## main");

        apply(&dir, "Me", "game", || Ok(())).unwrap();
        assert_eq!(read("site/astro.config.mjs"), "const repoUrl = 'https://github.com/Me/game';\nexport default defineConfig({\n  site: 'https://me.github.io',\n  base: '/game',\n});\n");
        assert_eq!(read("README.md"), "https://me.github.io/game/ https://github.com/Me/game");
        assert!(!dir.join(WORKFLOW).exists());
        assert!(changes(&dir, "Me", "game").unwrap().is_empty());
        assert_eq!(run(&dir, "git", &["status", "--porcelain", "-b"]).unwrap(), "## main");
        fs::remove_dir_all(base).unwrap();
    }
}
