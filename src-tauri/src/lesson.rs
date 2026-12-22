//! 教材のフォルダ作りと、できあがったサイト（site/dist）の配信。
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs::{self, File},
    io::Read,
    path::{Component, Path, PathBuf},
    sync::{Arc, RwLock},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::State;
use tiny_http::{Header, Response, Server};

use crate::{
    history,
    shell::{run, shell},
};

pub const SKILL: &str = "https://github.com/seekseep/handson-builder.git";

/// 配信しているサイト。URL の最初のフォルダ（サイトの base）→ dist の場所と、読んだときの版
type Sites = Arc<RwLock<HashMap<String, (PathBuf, u64)>>>;

/// 教材の置き場所。設定で変えられるので、配信のスレッドと共有する
pub struct Lessons {
    root: Arc<RwLock<PathBuf>>,
    sites: Sites,
    settings: PathBuf,
    port: u16,
}

impl Lessons {
    pub fn open(data: &Path, desktop: PathBuf) -> Result<Self, Box<dyn std::error::Error>> {
        let settings = data.join("settings.json");
        // 決めるまではフォルダを作らない。決めるときに set_root で作る
        let root = read_json(&settings)["root"].as_str().map_or_else(|| desktop.join("ohayashi"), PathBuf::from);
        let root = Arc::new(RwLock::new(root));
        let sites = Sites::default();
        let port = serve(sites.clone())?;
        Ok(Self { root, sites, settings, port })
    }

    pub fn root(&self) -> PathBuf {
        self.root.read().unwrap().clone()
    }

    pub fn meta(&self, id: &str) -> Value {
        read_json(&self.root().join(format!("{id}.json")))
    }

    /// 入力した内容や公開した URL は、教材のリポジトリに混ぜず、フォルダの隣の <id>.json に置く
    pub fn set_meta(&self, id: &str, key: &str, value: Value) -> Result<(), String> {
        let path = self.root().join(format!("{id}.json"));
        let mut meta = read_json(&path);
        meta[key] = value;
        fs::write(path, meta.to_string()).map_err(|e| e.to_string())
    }
}

fn read_json(path: &Path) -> Value {
    fs::read(path).ok().and_then(|b| serde_json::from_slice(&b).ok()).filter(Value::is_object).unwrap_or_else(|| json!({}))
}

pub fn is_id(id: &str) -> bool {
    id.strip_prefix("kyozai-").is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
}

#[derive(Serialize)]
pub struct Lesson {
    id: String,
    dir: PathBuf,
    built: bool,
    title: Option<String>,
    meta: Value,
}

/// 保存先。まだ決めていないか、決めた場所がなくなっていたら chosen は false
#[derive(Serialize)]
pub struct Root {
    path: PathBuf,
    chosen: bool,
}

#[derive(Serialize)]
pub struct Preview {
    url: String,
    version: u64,
    title: Option<String>,
}

fn millis(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

fn lesson(root: &Path, id: String) -> Lesson {
    let dir = root.join(&id);
    Lesson { built: dir.join("site/dist/index.html").is_file(), title: title(&dir), meta: read_json(&root.join(format!("{id}.json"))), dir, id }
}

/// ひな形から、ハンズ音頭（handsondo.dev）用のヘッダーと案内を外す。
/// おはやしの教材には要らず、部品の置き場所の handsondo は非公開なので、残すとほかの人の PC でサイトを組み立てられない
fn without_hub(repo: &Path) -> Result<(), String> {
    for name in ["site/package.json", "site/astro.config.mjs", "README.md"] {
        let path = repo.join(name);
        let text = fs::read_to_string(&path).map_err(|e| format!("ひな形の {name} を読めませんでした: {e}"))?;
        fs::write(&path, drop_hub_lines(&text)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn drop_hub_lines(text: &str) -> String {
    text.split_inclusive('\n').filter(|l| !l.contains("handsondo") && !l.contains("ハンズ音頭") && l.trim() != "## その他のハンズオン").collect()
}

#[tauri::command(async)]
pub fn create_lesson(lessons: State<Lessons>, form: Value) -> Result<Lesson, String> {
    let id = format!("kyozai-{}", millis(SystemTime::now()) / 1000);
    let root = lessons.root();
    let dir = root.join(&id);
    let skills = dir.join(".claude/skills");
    fs::create_dir_all(&skills).map_err(|e| e.to_string())?;
    lessons.set_meta(&id, "form", form)?;
    history::start(&dir)?;
    // コミットに共著の表記を付けるかを、作っている途中で聞かれないように決めておく
    fs::write(dir.join(".claude/settings.local.json"), json!({ "attribution": { "commit": "", "pr": "" } }).to_string()).map_err(|e| e.to_string())?;
    run(&skills, "git", &["clone", "-q", "--depth", "1", SKILL])?;
    // 教材のリポジトリに入れ子の git を残さない
    let _ = fs::remove_dir_all(skills.join("handson-builder/.git"));
    without_hub(&skills.join("handson-builder/templates/repo"))?;
    Ok(lesson(&root, id))
}

#[tauri::command]
pub fn list_lessons(lessons: State<Lessons>) -> Vec<Lesson> {
    let root = lessons.root();
    let mut ids: Vec<String> = fs::read_dir(&root).into_iter().flatten().flatten().filter(|e| e.path().is_dir()).filter_map(|e| e.file_name().into_string().ok()).filter(|n| is_id(n)).collect();
    ids.sort_by(|a, b| b.cmp(a));
    ids.into_iter().map(|id| lesson(&root, id)).collect()
}

/// 一覧から隠す、または戻す。ファイルには触らない
#[tauri::command]
pub fn archive_lesson(lessons: State<Lessons>, id: String, archived: bool) -> Result<(), String> {
    if !is_id(&id) || !lessons.root().join(&id).is_dir() {
        return Err("教材が見つかりません".into());
    }
    lessons.set_meta(&id, "archived", json!(archived))
}

/// 教材のフォルダを、エクスプローラーや Finder で開く
#[tauri::command]
pub fn open_lesson_folder(lessons: State<Lessons>, id: String) -> Result<(), String> {
    let dir = lessons.root().join(&id);
    if !is_id(&id) || !dir.is_dir() {
        return Err("教材が見つかりません".into());
    }
    tauri_plugin_opener::open_path(dir, None::<&str>).map_err(|e| e.to_string())
}

/// 教材のフォルダと、隣の <id>.json を、OS のごみ箱に移す
#[tauri::command(async)]
pub fn delete_lesson(lessons: State<Lessons>, id: String) -> Result<(), String> {
    let dir = lessons.root().join(&id);
    if !is_id(&id) || !dir.is_dir() {
        return Err("教材が見つかりません".into());
    }
    trash::delete(&dir).map_err(|e| format!("ごみ箱に移せませんでした。教材のファイルを開いているアプリがあれば、閉じてください。{e}"))?;
    let meta = lessons.root().join(format!("{id}.json"));
    if meta.is_file() {
        trash::delete(meta).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn get_root(lessons: State<Lessons>) -> Root {
    let path = lessons.root();
    Root { chosen: lessons.settings.is_file() && path.is_dir(), path }
}

/// 保存先を変える。前の場所の教材は動かさない
#[tauri::command]
pub fn set_root(lessons: State<Lessons>, path: PathBuf) -> Result<(), String> {
    if !path.is_absolute() {
        return Err("C:\\ や / から始まる場所を書いてください".into());
    }
    fs::create_dir_all(&path).map_err(|e| format!("フォルダを作れませんでした: {e}"))?;
    fs::write(&lessons.settings, json!({ "root": path }).to_string()).map_err(|e| e.to_string())?;
    *lessons.root.write().unwrap() = path;
    Ok(())
}

/// 教材のサイトを、いつものブラウザで開く。この PC の配信（127.0.0.1）のページだけを開ける
#[tauri::command]
pub fn open_preview(lessons: State<Lessons>, url: String) -> Result<(), String> {
    let ours = format!("http://127.0.0.1:{}/", lessons.port);
    if !url.starts_with(&ours) || url.contains("..") {
        return Err("開けない URL です".into());
    }
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// 公開先を決めるとサイトの base が変わるので、配信の URL もそれに合わせる
#[tauri::command]
pub fn preview(lessons: State<Lessons>, id: String) -> Option<Preview> {
    if !is_id(&id) {
        return None;
    }
    let dir = lessons.root().join(&id);
    let meta = fs::metadata(dir.join("site/dist/index.html")).ok()?;
    let version = millis(meta.modified().ok()?);
    let dist = dir.join("site/dist");
    let mut sites = lessons.sites.write().unwrap();
    // 設定だけ変わって作り直しがまだのあいだは、前の base で配り続ける
    let known = sites.iter().find(|(_, (d, v))| *d == dist && *v == version).map(|(base, _)| base.clone());
    let base = match known {
        Some(base) => base,
        None => {
            let base = config_value(&fs::read_to_string(dir.join("site/astro.config.mjs")).ok()?, "base:")?.trim_matches('/').to_owned();
            sites.retain(|_, (d, _)| *d != dist);
            sites.insert(base.clone(), (dist, version));
            base
        }
    };
    Some(Preview { url: format!("http://127.0.0.1:{}/{base}/", lessons.port), version, title: title(&dir) })
}

/// サイトが自分の場所を画面に知らせ、戻る・進む・読み直すを受け取るための口。プレビューの配信でだけ付ける
const BRIDGE: &str = "<script>if(parent!==window){addEventListener('message',e=>{if(e.source!==parent)return;const c=e.data&&e.data.ohayashi;if(c==='back')history.back();if(c==='forward')history.forward();if(c==='reload')location.reload()});const t=()=>parent.postMessage({ohayashi:location.pathname+location.hash},'*');t();addEventListener('pageshow',t);addEventListener('hashchange',t)}</script>";

/// astro.config.mjs の「key '値'」の値
pub fn config_value(config: &str, key: &str) -> Option<String> {
    let rest = config.lines().find_map(|l| l.trim().strip_prefix(key))?.trim_start();
    let quote = rest.chars().next().filter(|c| "'\"".contains(*c))?;
    Some(rest[1..].split(quote).next()?.to_owned())
}

/// astro.config.mjs の starlight({ … }) にある title: '…' の、行の範囲と中身
fn title_line(config: &str) -> Option<(std::ops::Range<usize>, String)> {
    let mut at = config.find("starlight({")?;
    for line in config[at..].split_inclusive('\n') {
        if let Some(rest) = line.trim().strip_prefix("title:") {
            let mut chars = rest.trim_start().chars();
            let quote = chars.next().filter(|c| "'\"`".contains(*c))?;
            let mut text = String::new();
            while let Some(c) = chars.next() {
                match c {
                    '\\' => text.push(chars.next()?),
                    c if c == quote => {
                        let start = at + line.find("title:")?;
                        return Some((start..at + line.trim_end().len(), text));
                    }
                    c => text.push(c),
                }
            }
            return None;
        }
        at += line.len();
    }
    None
}

fn title(dir: &Path) -> Option<String> {
    Some(title_line(&fs::read_to_string(dir.join("site/astro.config.mjs")).ok()?)?.1)
}

fn with_title(config: &str, title: &str) -> Option<String> {
    let (range, _) = title_line(config)?;
    let quoted = title.replace('\\', "\\\\").replace('\'', "\\'");
    Some(format!("{}title: '{quoted}',{}", &config[..range.start], &config[range.end..]))
}

/// 先頭の --- で囲んだところの title を変える。なければそのまま
fn with_front_title(readme: &str, title: &str) -> String {
    let mut inside = false;
    let mut done = false;
    readme
        .split_inclusive('\n')
        .enumerate()
        .map(|(i, line)| {
            if line.trim_end() == "---" {
                inside = i == 0;
            } else if inside && !done && line.starts_with("title:") {
                done = true;
                return format!("title: {}\n", json!(title));
            }
            line.to_owned()
        })
        .collect()
}

/// サイト名を変えて、サイトを作り直す。作り直しに失敗したら、名前を元に戻す
#[tauri::command(async)]
pub fn rename_lesson(lessons: State<Lessons>, id: String, title: String) -> Result<(), String> {
    let title = title.trim();
    if !is_id(&id) || title.is_empty() || title.chars().count() > 100 || title.chars().any(char::is_control) {
        return Err("サイト名は 1〜100 文字で付けてください".into());
    }
    let dir = lessons.root().join(&id);
    let (config, readme) = (dir.join("site/astro.config.mjs"), dir.join("README.md"));
    // main を最新にするとファイルが変わることがあるので、読む前にブランチを作る
    let work = format!("rename-{}", millis(SystemTime::now()));
    let tracked = history::branch(&dir, &work)?;
    let old_config = fs::read_to_string(&config).map_err(|e| e.to_string())?;
    let old_readme = fs::read_to_string(&readme).map_err(|e| e.to_string())?;
    let new_config = with_title(&old_config, title).ok_or("サイト名の書いてある場所が見つかりませんでした。左から Claude に頼んでください").inspect_err(|_| {
        if tracked {
            history::abandon(&dir, &work);
        }
    })?;
    let write = |c: &str, r: &str| fs::write(&config, c).and_then(|_| fs::write(&readme, r)).map_err(|e| e.to_string());
    let built = write(&new_config, &with_front_title(&old_readme, title)).and_then(|_| shell(&dir.join("site"), "pnpm build"));
    if let Err(e) = built {
        write(&old_config, &old_readme)?;
        if tracked {
            history::abandon(&dir, &work);
        }
        return Err(format!("サイトを作り直せなかったので、名前を元に戻しました。{e}"));
    }
    if tracked {
        history::merge(&dir, &work, &["site/astro.config.mjs", "README.md"], &format!("サイト名を「{title}」に変える")).map_err(|e| format!("名前は変わりましたが、git に残せませんでした。{e}"))?;
    }
    Ok(())
}

fn serve(sites: Sites) -> Result<u16, Box<dyn std::error::Error>> {
    let server = Server::http("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = server.server_addr().to_ip().ok_or("ポートを取れませんでした")?.port();
    std::thread::spawn(move || {
        for request in server.incoming_requests() {
            let found = resolve(&sites.read().unwrap(), request.url()).and_then(|p| Some((mime(&p), File::open(&p).ok()?)));
            let _ = match found {
                Some((kind, mut file)) => {
                    let header = |k: &str, v: &str| Header::from_bytes(k, v).unwrap();
                    let headers = [header("Content-Type", kind), header("Cache-Control", "no-store")];
                    if kind.starts_with("text/html") {
                        let mut html = String::new();
                        let _ = file.read_to_string(&mut html);
                        let [a, b] = headers;
                        request.respond(Response::from_string(html + BRIDGE).with_header(a).with_header(b))
                    } else {
                        let [a, b] = headers;
                        request.respond(Response::from_file(file).with_header(a).with_header(b))
                    }
                }
                None => request.respond(Response::from_string("not found").with_status_code(404)),
            };
        }
    });
    Ok(port)
}

/// /<base>/a/b → <その教材の dist>/a/b。フォルダなら index.html。dist の外には出さない
fn resolve(sites: &HashMap<String, (PathBuf, u64)>, url: &str) -> Option<PathBuf> {
    let path = decode(url.split(['?', '#']).next()?)?;
    let mut parts = path.trim_start_matches('/').splitn(2, '/');
    let (dist, _) = sites.get(parts.next()?)?;
    let rest = Path::new(parts.next().unwrap_or(""));
    // ドライブ名（C:）や \ の区切りは、Mac でもただの名前として通るので、どの OS でも断る
    let plain = |c: Component| matches!(c, Component::Normal(n) if !n.to_string_lossy().contains([':', '\\']));
    if !rest.components().all(plain) {
        return None;
    }
    let file = dist.join(rest);
    Some(if file.is_dir() { file.join("index.html") } else { file })
}

fn decode(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let (mut out, mut i) = (Vec::with_capacity(b.len()), 0);
    while i < b.len() {
        if b[i] == b'%' {
            out.push(u8::from_str_radix(s.get(i + 1..i + 3)?, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn mime(p: &Path) -> &'static str {
    match p.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "woff2" => "font/woff2",
        "wasm" => "application/wasm",
        "zip" => "application/zip",
        "mp3" => "audio/mpeg",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ひな形からハンズ音頭の部品を外す() {
        let config = "import starlight from '@astrojs/starlight';\n// ハンズ音頭への案内\nimport handsondo from '@handsondo/starlight';\n      plugins: [handsondo()],\n      title: 'x',\n";
        assert_eq!(drop_hub_lines(config), "import starlight from '@astrojs/starlight';\n      title: 'x',\n");
        let package = "{\n  \"a\": \"1\",\n  \"@handsondo/starlight\": \"github:seekseep/handsondo#path:/packages/starlight\",\n  \"astro\": \"7\"\n}\n";
        assert!(serde_json::from_str::<Value>(&drop_hub_lines(package)).is_ok());
    }

    #[test]
    fn サイト名を変えられる() {
        let config = "const title: string = 'x';\nstarlight({\n  plugins: [a()],\n  title: 'It\\'s',\n  description: 'b',\n})";
        assert_eq!(title_line(config).unwrap().1, "It's");
        let next = with_title(config, "a'b\\c\"$&").unwrap();
        assert_eq!(title_line(&next).unwrap().1, "a'b\\c\"$&");
        assert!(next.contains("const title: string = 'x';") && next.ends_with(",\n  description: 'b',\n})"));
        assert_eq!(with_front_title("---\ndocs: true\ntitle: 古い\n---\ntitle: 本文\n", "新: \"い\""), "---\ndocs: true\ntitle: \"新: \\\"い\\\"\"\n---\ntitle: 本文\n");
        assert_eq!(with_front_title("# 見出し\ntitle: 本文\n", "新"), "# 見出し\ntitle: 本文\n");
    }

    #[test]
    fn dist_の外には出ない() {
        let root = &HashMap::from([("kyozai-1".to_owned(), (PathBuf::from("root/dist"), 1))]);
        assert!(resolve(root, "/kyozai-1/../../x").is_none());
        assert!(resolve(root, "/kyozai-1/%2e%2e/x").is_none());
        assert!(resolve(root, "/kyozai-1/C:/x").is_none());
        assert!(resolve(root, "/other/x").is_none());
        assert_eq!(resolve(root, "/kyozai-1/a%20b.js?v=1"), Some(PathBuf::from("root/dist/a b.js")));
    }
}
