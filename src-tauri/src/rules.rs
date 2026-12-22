//! 自分のルール。1 件を 1 つの Markdown（最初の見出しがタイトル、残りが詳細）にし、フォルダで分ける。
//! 置き場所はアプリのデータの rules フォルダ。教材の保存先を変えても、同じルールを使える。
//! フォルダ全体が git で、「保存」でコミットし、GitHub につないでいれば送る。
use serde::Serialize;
use std::{
    fs,
    path::{Component, Path, PathBuf},
    sync::Mutex,
};
use tauri::State;

use crate::{
    history,
    lesson::{is_id, Lessons},
    publish,
    shell::run,
};

const SKILL: &str = include_str!("../text/rules-skill.md");
const README: &str = "# 教材づくりのルール\n\n「おはやし」で使うルール。1 件が 1 ファイルで、最初の見出しがタイトル、残りが詳細。フォルダは分類。\n";
/// このリポジトリがルール用だとわかるようにする印
const MARK: &str = ".ohayashi-rules";
/// 教材のフォルダの中で、Claude が新しいルールを置くところ
const INBOX: &str = ".tmp-rules";

/// ルールのフォルダ。git の操作が重ならないように、書く前に鍵を取る
pub struct Rules {
    dir: PathBuf,
    lock: Mutex<()>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Rule {
    /// rules フォルダからの場所。区切りは /
    path: String,
    folder: String,
    title: String,
    body: String,
}

#[derive(Serialize)]
pub struct RulesState {
    dir: PathBuf,
    rules: Vec<Rule>,
    folders: Vec<String>,
    /// まだ保存（コミット）していないファイルの数
    changes: usize,
    repo: Option<String>,
    /// 保存したが、GitHub にまだ送っていないコミットの数
    unsent: usize,
}

type Done = Result<(), String>;

impl Rules {
    pub fn open(data: &Path) -> Self {
        Self { dir: data.join("rules"), lock: Mutex::default() }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// 初めて使うときに、git のあるフォルダを作る
    fn ready(&self) -> Result<std::sync::MutexGuard<'_, ()>, String> {
        let guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        start(&self.dir)?;
        Ok(guard)
    }
}

fn text(e: std::io::Error) -> String {
    e.to_string()
}

fn start(dir: &Path) -> Done {
    if dir.join(MARK).is_file() && dir.join(".git").is_dir() {
        return Ok(());
    }
    fs::create_dir_all(dir).map_err(text)?;
    run(dir, "git", &["init", "-q", "-b", "main"])?;
    history::identity(dir)?;
    fs::write(dir.join(MARK), "1\n").and_then(|_| fs::write(dir.join("README.md"), README)).map_err(text)?;
    run(dir, "git", &["add", "--", MARK, "README.md"])?;
    run(dir, "git", &["commit", "-q", "-m", "ルールを始める", "--", MARK, "README.md"]).map(|_| ())
}

/// rules フォルダの中の、隠しでない場所だけを受け付ける
fn inside(dir: &Path, path: &str) -> Result<PathBuf, String> {
    let p = Path::new(path);
    let ok = p.components().all(|c| matches!(c, Component::Normal(n) if !n.to_string_lossy().starts_with('.')));
    if ok { Ok(dir.join(p)) } else { Err("ルールの場所が正しくありません".into()) }
}

fn is_link(p: &Path) -> bool {
    fs::symlink_metadata(p).is_ok_and(|m| m.file_type().is_symlink())
}

/// フォルダとルールを、名前の順に集める
fn walk(dir: &Path, folder: &str, rules: &mut Vec<Rule>, folders: &mut Vec<String>) {
    let mut names: Vec<String> = fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|e| e.file_name().into_string().ok()).filter(|n| !n.starts_with('.')).collect();
    names.sort();
    for name in names {
        let at = dir.join(&name);
        let path = if folder.is_empty() { name.clone() } else { format!("{folder}/{name}") };
        if is_link(&at) {
            continue; // フォルダの外を指していることがある
        }
        if at.is_dir() {
            folders.push(path.clone());
            walk(&at, &path, rules, folders);
        } else if path != "README.md" {
            if let Some(rule) = name.strip_suffix(".md").and_then(|stem| read(&at, stem, path.clone(), folder)) {
                rules.push(rule);
            }
        }
    }
}

fn read(at: &Path, stem: &str, path: String, folder: &str) -> Option<Rule> {
    let (title, body) = parse(&fs::read_to_string(at).ok()?, stem);
    Some(Rule { path, folder: folder.into(), title, body })
}

fn parse(content: &str, stem: &str) -> (String, String) {
    let content = content.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let trimmed = content.trim_start();
    match trimmed.strip_prefix("# ") {
        Some(rest) => {
            let (title, body) = rest.split_once('\n').unwrap_or((rest, ""));
            (title.trim().into(), body.trim().into())
        }
        None => (stem.into(), trimmed.trim_end().into()),
    }
}

fn format(title: &str, body: &str) -> String {
    let body = body.trim();
    if body.is_empty() { format!("# {title}\n") } else { format!("# {title}\n\n{body}\n") }
}

/// タイトルやフォルダ名を、Windows でも Mac でも使えるファイル名にする
fn file_name(s: &str) -> String {
    let name: String = s.trim().chars().map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { '_' } else { c }).take(60).collect();
    let name = name.trim_matches([' ', '.']).to_owned();
    let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    let device = ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str()) || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")));
    if name.is_empty() || device { format!("_{name}") } else { name }
}

/// まだ使われていないファイル名。同じタイトルのルールを上書きしない
fn vacant(folder: &Path, stem: &str) -> PathBuf {
    (1..).map(|n| folder.join(if n == 1 { format!("{stem}.md") } else { format!("{stem} {n}.md") })).find(|p| !p.exists()).unwrap()
}

fn relative(dir: &Path, p: &Path) -> String {
    p.strip_prefix(dir).unwrap_or(p).components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/")
}

fn check_title(title: &str) -> Result<&str, String> {
    let title = title.trim();
    if title.is_empty() || title.chars().count() > 100 || title.chars().any(char::is_control) {
        return Err("タイトルは 1〜100 文字で付けてください".into());
    }
    Ok(title)
}

/// 1 件を書く。path があれば直す。タイトルが変わったら、ファイル名も変える
fn write(dir: &Path, path: Option<&str>, folder: &str, title: &str, body: &str) -> Result<String, String> {
    let title = check_title(title)?;
    let old = path.map(|p| inside(dir, p)).transpose()?;
    if old.as_ref().is_some_and(|p| !p.is_file()) {
        return Err("このルールは、もうありません".into());
    }
    let parent = inside(dir, folder)?;
    fs::create_dir_all(&parent).map_err(text)?;
    let stem = file_name(title);
    let new = match &old {
        Some(p) if p.parent() == Some(&parent) && parse(&fs::read_to_string(p).unwrap_or_default(), "").0 == title => p.clone(),
        _ => vacant(&parent, &stem),
    };
    fs::write(&new, format(title, body)).map_err(text)?;
    if let Some(old) = old.filter(|p| *p != new) {
        fs::remove_file(old).map_err(text)?;
    }
    Ok(relative(dir, &new))
}

fn shift(dir: &Path, path: &str, folder: &str) -> Result<String, String> {
    let (from, parent) = (inside(dir, path)?, inside(dir, folder)?);
    if from.parent() == Some(&parent) {
        return Ok(path.into());
    }
    fs::create_dir_all(&parent).map_err(text)?;
    let to = vacant(&parent, &from.file_stem().unwrap_or_default().to_string_lossy());
    fs::rename(from, &to).map_err(text)?;
    Ok(relative(dir, &to))
}

/// 空のフォルダは git に残らないので、印を置く
fn make_folder(dir: &Path, name: &str) -> Result<String, String> {
    let name = file_name(check_title(name)?);
    let at = inside(dir, &name)?;
    if at.exists() {
        return Err("同じ名前のフォルダがあります".into());
    }
    fs::create_dir_all(&at).and_then(|_| fs::write(at.join(".gitkeep"), "")).map_err(text)?;
    Ok(name)
}

/// フォルダだけをなくす。中のルールは「フォルダなし」に移す
fn drop_folder(dir: &Path, folder: &str) -> Done {
    if folder.is_empty() {
        return Err("フォルダを選んでください".into());
    }
    let at = inside(dir, folder)?;
    let (mut rules, mut folders) = (vec![], vec![]);
    walk(&at, folder, &mut rules, &mut folders);
    for rule in rules {
        shift(dir, &rule.path, "")?;
    }
    // ルールでないファイルが残っていても戻せるように、ごみ箱へ移す
    trash::delete(at).map_err(|e| e.to_string())
}

fn origin(dir: &Path) -> Option<String> {
    run(dir, "git", &["remote", "get-url", "origin"]).ok()
}

fn state(dir: &Path) -> Result<RulesState, String> {
    let (mut rules, mut folders) = (vec![], vec![]);
    walk(dir, "", &mut rules, &mut folders);
    let changes = run(dir, "git", &["status", "--porcelain", "-uall"])?.lines().count();
    let repo = origin(dir).map(|url| publish::parse_origin(&url).map_or(url, |(o, n)| format!("{o}/{n}")));
    let range = if run(dir, "git", &["rev-parse", "--verify", "-q", "origin/main"]).is_ok() { "origin/main..main" } else { "main" };
    let unsent = if repo.is_some() { run(dir, "git", &["rev-list", "--count", range])?.parse().unwrap_or(0) } else { 0 };
    Ok(RulesState { dir: dir.into(), rules, folders, changes, repo, unsent })
}

fn commit(dir: &Path, message: &str) -> Done {
    run(dir, "git", &["add", "-A"])?;
    if run(dir, "git", &["diff", "--cached", "--quiet"]).is_err() {
        run(dir, "git", &["commit", "-q", "-m", message])?;
    }
    Ok(())
}

/// gh のログインで、GitHub とやり取りする
fn remote(dir: &Path, args: &[&str]) -> Result<String, String> {
    run(dir, "git", &[&["-c", "credential.https://github.com.helper=", "-c", "credential.https://github.com.helper=!gh auth git-credential"], args].concat())
}

/// ほかの PC で変えた分を取り込む。同じところを両方で変えていたら、取り込まずに伝える
fn pull(dir: &Path) -> Done {
    remote(dir, &["fetch", "-q", "origin"])?;
    if run(dir, "git", &["rev-parse", "--verify", "-q", "origin/main"]).is_err() {
        return Ok(()); // まだ空
    }
    if let Err(e) = run(dir, "git", &["merge", "-q", "--no-edit", "--allow-unrelated-histories", "origin/main"]) {
        let clash = run(dir, "git", &["diff", "--name-only", "--diff-filter=U"]).unwrap_or_default();
        let _ = run(dir, "git", &["merge", "--abort"]);
        return Err(if clash.is_empty() { e } else { format!("GitHub にあるルールと、同じところが違います。左のチャットで「GitHub のルールとまとめて」と頼んでください（{}）", clash.replace('\n', "、")) });
    }
    Ok(())
}

fn sync(dir: &Path) -> Done {
    if origin(dir).is_none() {
        return Ok(());
    }
    pull(dir)?;
    remote(dir, &["push", "-q", "-u", "origin", "main"]).map(|_| ())
}

/// 教材のフォルダに、いまのルールの写しと、使い方のスキルを入れる。skip は、ウィザードで外したフォルダ
fn give(dir: &Path, lesson: &Path, skip: &[String]) -> Done {
    // 前からある教材でも、写しと受け渡しの場所を履歴に入れない
    history::exclude(lesson)?;
    let skill = lesson.join(".claude/skills/ohayashi-rules");
    if skill.exists() {
        fs::remove_dir_all(&skill).map_err(text)?;
    }
    fs::create_dir_all(skill.join("rules")).and_then(|_| fs::write(skill.join("SKILL.md"), SKILL)).map_err(text)?;
    let (mut rules, mut folders) = (vec![], vec![]);
    walk(dir, "", &mut rules, &mut folders);
    for folder in folders.into_iter().filter(|f| !skip.contains(f)) {
        fs::create_dir_all(skill.join("rules").join(folder)).map_err(text)?;
    }
    for rule in rules.into_iter().filter(|r| !skip.contains(&r.folder)) {
        fs::write(skill.join("rules").join(&rule.path), format(&rule.title, &rule.body)).map_err(text)?;
    }
    Ok(())
}

/// Claude が教材に置いた新しいルールを取り込んで、それだけをコミットする。返すのはタイトル
fn take(dir: &Path, lesson: &Path) -> Result<Vec<String>, String> {
    let inbox = lesson.join(INBOX);
    if !inbox.is_dir() || is_link(&inbox) {
        return Ok(vec![]);
    }
    let (mut found, mut folders) = (vec![], vec![]);
    walk(&inbox, "", &mut found, &mut folders);
    let mut titles = vec![];
    for rule in found {
        let title = check_title(&rule.title)?;
        // 名前は Claude が付けたものなので、使えるファイル名に直す
        let folder = rule.folder.split('/').filter(|s| !s.is_empty()).map(file_name).collect::<Vec<_>>().join("/");
        let stem = file_name(rule.path.rsplit('/').next().unwrap_or("").trim_end_matches(".md"));
        let at = inside(dir, &folder)?.join(format!("{stem}.md"));
        fs::create_dir_all(at.parent().unwrap()).and_then(|_| fs::write(&at, format(title, &rule.body))).map_err(text)?;
        let path = relative(dir, &at);
        run(dir, "git", &["add", "--", &path])?;
        if run(dir, "git", &["diff", "--cached", "--quiet", "--", &path]).is_err() {
            run(dir, "git", &["commit", "-q", "-m", &format!("ルールを追加: {title}"), "--", &path])?;
        }
        titles.push(title.to_owned());
    }
    fs::remove_dir_all(inbox).map_err(text)?;
    Ok(titles)
}

#[tauri::command(async)]
pub fn rules_state(rules: State<Rules>) -> Result<RulesState, String> {
    let _guard = rules.ready()?;
    state(&rules.dir)
}

#[tauri::command(async)]
pub fn rules_write(rules: State<Rules>, path: Option<String>, folder: String, title: String, body: String) -> Result<String, String> {
    let _guard = rules.ready()?;
    write(&rules.dir, path.as_deref(), &folder, &title, &body)
}

#[tauri::command(async)]
pub fn rules_move(rules: State<Rules>, paths: Vec<String>, folder: String) -> Done {
    let _guard = rules.ready()?;
    paths.iter().try_for_each(|p| shift(&rules.dir, p, &folder).map(|_| ()))
}

#[tauri::command(async)]
pub fn rules_delete(rules: State<Rules>, path: String) -> Done {
    let _guard = rules.ready()?;
    let at = inside(&rules.dir, &path)?;
    if !at.is_file() {
        return Err("このルールは、もうありません".into());
    }
    trash::delete(at).map_err(|e| format!("ごみ箱に移せませんでした。{e}"))
}

#[tauri::command(async)]
pub fn rules_make_folder(rules: State<Rules>, name: String) -> Result<String, String> {
    let _guard = rules.ready()?;
    make_folder(&rules.dir, &name)
}

#[tauri::command(async)]
pub fn rules_rename_folder(rules: State<Rules>, folder: String, name: String) -> Done {
    let _guard = rules.ready()?;
    let from = inside(&rules.dir, &folder)?;
    let to = from.with_file_name(file_name(check_title(&name)?));
    if folder.is_empty() || to.exists() {
        return Err("同じ名前のフォルダがあります".into());
    }
    fs::rename(from, to).map_err(text)
}

#[tauri::command(async)]
pub fn rules_drop_folder(rules: State<Rules>, folder: String) -> Done {
    let _guard = rules.ready()?;
    drop_folder(&rules.dir, &folder)
}

/// 変えたところを残す。GitHub につないでいれば送る
#[tauri::command(async)]
pub fn rules_save(rules: State<Rules>) -> Done {
    let _guard = rules.ready()?;
    commit(&rules.dir, "ルールを整理する")?;
    sync(&rules.dir)
}

/// 最後に保存したところまで戻す。捨てる分は git の stash に残る
#[tauri::command(async)]
pub fn rules_undo(rules: State<Rules>) -> Done {
    let _guard = rules.ready()?;
    run(&rules.dir, "git", &["stash", "push", "-q", "-u", "-m", "元に戻す前"]).map(|_| ())
}

/// 画面を開いたときに、GitHub の変更を取り込む。保存していない変更があるときは何もしない
#[tauri::command(async)]
pub fn rules_pull(rules: State<Rules>) -> Done {
    let _guard = rules.ready()?;
    if origin(&rules.dir).is_none() || !run(&rules.dir, "git", &["status", "--porcelain"])?.is_empty() {
        return Ok(());
    }
    pull(&rules.dir)
}

/// その名前で始められるか。"new" なら作る、"join" ならもうあるルールのリポジトリにつなぐ
#[tauri::command(async)]
pub fn rules_check(rules: State<Rules>, owner: String, name: String) -> Result<&'static str, String> {
    let _guard = rules.ready()?;
    look(&rules.dir, &owner, &name)
}

fn look(dir: &Path, owner: &str, name: &str) -> Result<&'static str, String> {
    if publish::can_use(dir, owner, name)? {
        return Ok("new");
    }
    let mark = format!("repos/{owner}/{name}/contents/{MARK}");
    match run(dir, "gh", &["api", "--silent", &mark]) {
        Ok(_) => Ok("join"),
        Err(e) if e.contains("HTTP 404") => Err(format!("{owner}/{name} は、ほかのことに使っているリポジトリです。ほかの名前にしてください")),
        Err(e) => Err(publish::unknown(e)),
    }
}

/// GitHub のリポジトリにつないで、いまのルールを送る
#[tauri::command(async)]
pub fn rules_connect(rules: State<Rules>, owner: String, name: String, private: bool) -> Done {
    let _guard = rules.ready()?;
    let dir = &rules.dir;
    if origin(dir).is_some() {
        return Err("もう GitHub につないでいます".into());
    }
    let full = format!("{owner}/{name}");
    if look(dir, &owner, &name)? == "new" {
        run(dir, "gh", &["repo", "create", &full, "--description", "教材づくりのルール（おはやし）", if private { "--private" } else { "--public" }])?;
    }
    commit(dir, "ルールを整理する")?;
    run(dir, "git", &["remote", "add", "origin", &format!("https://github.com/{full}.git")])?;
    sync(dir)
}

/// GitHub に送るのをやめる。この PC のルールも、GitHub のリポジトリも残る
#[tauri::command(async)]
pub fn rules_disconnect(rules: State<Rules>) -> Done {
    let _guard = rules.ready()?;
    run(&rules.dir, "git", &["remote", "remove", "origin"]).map(|_| ())
}

fn lesson_dir(lessons: &Lessons, id: &str) -> Result<PathBuf, String> {
    let dir = lessons.root().join(id);
    if is_id(id) && dir.is_dir() { Ok(dir) } else { Err("教材が見つかりません".into()) }
}

/// 教材の Claude に指示を送る前に呼ぶ
#[tauri::command(async)]
pub fn rules_give(rules: State<Rules>, lessons: State<Lessons>, id: String) -> Done {
    let _guard = rules.ready()?;
    let skip = lessons.meta(&id)["form"]["skipRules"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(str::to_owned)).collect::<Vec<_>>();
    give(&rules.dir, &lesson_dir(&lessons, &id)?, &skip)
}

#[derive(Serialize)]
pub struct Taken {
    titles: Vec<String>,
    /// この PC には残せたが、GitHub に送れなかったとき
    problem: Option<String>,
}

/// 教材の Claude の番が終わるたびに呼ぶ
#[tauri::command(async)]
pub fn rules_take(rules: State<Rules>, lessons: State<Lessons>, id: String) -> Result<Taken, String> {
    let _guard = rules.ready()?;
    let titles = take(&rules.dir, &lesson_dir(&lessons, &id)?)?;
    let problem = if titles.is_empty() || origin(&rules.dir).is_none() {
        None
    } else if run(&rules.dir, "git", &["status", "--porcelain"])?.is_empty() {
        sync(&rules.dir).err()
    } else {
        // 整理の途中の変更に、GitHub の変更を重ねない
        remote(&rules.dir, &["push", "-q", "origin", "main"]).err()
    };
    Ok(Taken { titles, problem })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("ohayashi-rules-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn 書いて移して名前を変える() {
        let dir = temp("write").join("rules");
        start(&dir).unwrap();
        let a = write(&dir, None, "", "色だけで: 伝えない/絶対", "形も\r\n変える\n").unwrap();
        assert_eq!(a, "色だけで_ 伝えない_絶対.md");
        let same = write(&dir, None, "", "色だけで: 伝えない/絶対", "別").unwrap();
        assert_ne!(a, same); // 上書きしない
        make_folder(&dir, "見た目").unwrap();
        let b = shift(&dir, &a, "見た目").unwrap();
        let c = write(&dir, Some(&b), "見た目", "色だけで伝えない", "形も変える").unwrap();
        assert_eq!(c, "見た目/色だけで伝えない.md");
        let s = state(&dir).unwrap();
        assert_eq!(s.folders, ["見た目"]);
        assert_eq!(s.rules.iter().map(|r| (r.title.as_str(), r.folder.as_str())).collect::<Vec<_>>(), [("色だけで: 伝えない/絶対", ""), ("色だけで伝えない", "見た目")]);
        assert!(s.changes > 0);
        commit(&dir, "整理").unwrap();
        assert_eq!(state(&dir).unwrap().changes, 0);
        for bad in ["../x", ".git/config", "a/../../x", "/x", "C:/x"] {
            assert!(inside(&dir, bad).is_err() || !cfg!(windows) && bad == "C:/x", "{bad}");
        }
        assert_eq!(file_name("nul"), "_nul");
        assert_eq!(parse("見出しなし", "名前"), ("名前".into(), "見出しなし".into()));
        fs::remove_dir_all(dir.parent().unwrap()).unwrap();
    }

    #[test]
    fn 教材とやり取りする() {
        let base = temp("give");
        let (dir, lesson) = (base.join("rules"), base.join("kyozai-1"));
        start(&dir).unwrap();
        fs::create_dir_all(&lesson).unwrap();
        history::start(&lesson).unwrap();
        write(&dir, None, "文章", "短く書く", "1 文を短く").unwrap();
        commit(&dir, "x").unwrap();
        write(&dir, None, "", "整理の途中", "").unwrap();
        give(&dir, &lesson, &[]).unwrap();
        let skill = lesson.join(".claude/skills/ohayashi-rules");
        assert!(skill.join("SKILL.md").is_file() && skill.join("rules/文章/短く書く.md").is_file());
        assert!(skill.join("rules/整理の途中.md").is_file());
        // ウィザードで外したフォルダは、フォルダごと渡さない。「フォルダなし」は空文字
        give(&dir, &lesson, &["文章".into(), String::new()]).unwrap();
        assert_eq!(fs::read_dir(skill.join("rules")).unwrap().count(), 0);
        // Claude が承諾をもらって置いた形
        fs::create_dir_all(lesson.join(".tmp-rules/図")).unwrap();
        fs::write(lesson.join(".tmp-rules/図/図に題を付ける.md"), "# 図に題を付ける\n\n番号も付ける\n").unwrap();
        assert_eq!(run(&lesson, "git", &["status", "--porcelain", "-uall"]).unwrap(), ""); // 教材の履歴に混ざらない
        assert_eq!(take(&dir, &lesson).unwrap(), ["図に題を付ける"]);
        assert!(!lesson.join(".tmp-rules").exists() && take(&dir, &lesson).unwrap().is_empty());
        assert_eq!(run(&dir, "git", &["-c", "core.quotepath=off", "show", "--name-only", "--format=%s"]).unwrap(), "ルールを追加: 図に題を付ける\n\n図/図に題を付ける.md");
        assert_eq!(state(&dir).unwrap().changes, 1); // 整理の途中のものは、そのまま
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn 二台でそろえる() {
        let base = temp("sync");
        let (a, b, r) = (base.join("a"), base.join("b"), base.join("r.git"));
        run(&base, "git", &["init", "-q", "--bare", "-b", "main", "r.git"]).unwrap();
        for (dir, title) in [(&a, "一台目"), (&b, "二台目")] {
            start(dir).unwrap();
            write(dir, None, "", title, "x").unwrap();
            commit(dir, title).unwrap();
            run(dir, "git", &["remote", "add", "origin", &r.to_string_lossy()]).unwrap();
            sync(dir).unwrap();
        }
        pull(&a).unwrap();
        assert_eq!(state(&a).unwrap().rules.len(), 2);
        // 同じところを両方で変えたら、どちらも失わずに止まる
        for (dir, body) in [(&a, "a の中身"), (&b, "b の中身")] {
            write(dir, Some("一台目.md"), "", "一台目", body).unwrap();
            commit(dir, body).unwrap();
        }
        sync(&a).unwrap();
        assert!(sync(&b).unwrap_err().contains("同じところ"));
        let s = state(&b).unwrap();
        assert_eq!((s.changes, s.unsent), (0, 1));
        assert!(s.rules.iter().any(|r| r.body == "b の中身"));
        fs::remove_dir_all(base).unwrap();
    }
}
