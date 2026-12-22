//! 教材のフォルダの git。変更はブランチで行い、main にまとめる。
//! Claude には form.ts の GIT で同じ手順を指示している。ここは、アプリが自分でファイルを変えるとき用。
use std::{fs, path::Path};

use crate::shell::run;

/// 新しい教材を、main に最初のコミットがある状態にする
pub fn start(dir: &Path) -> Result<(), String> {
    run(dir, "git", &["init", "-q", "-b", "main"])?;
    prepare(dir)?;
    run(dir, "git", &["commit", "-q", "--allow-empty", "-m", "教材を作り始める"]).map(|_| ())
}

/// コミットがまだない前からの教材を、いまあるファイルで main から始める。もう main があれば何もしない
pub fn adopt(dir: &Path) -> Result<(), String> {
    if run(dir, "git", &["rev-parse", "--verify", "-q", "main"]).is_ok() {
        return Ok(());
    }
    run(dir, "git", &["init", "-q"])?;
    if run(dir, "git", &["rev-parse", "--verify", "-q", "HEAD"]).is_ok() {
        return Err("main ブランチがありません。左から Claude に「main にまとめて」と頼んでください".into());
    }
    run(dir, "git", &["symbolic-ref", "HEAD", "refs/heads/main"])?;
    prepare(dir)?;
    run(dir, "git", &["add", "-A"])?;
    run(dir, "git", &["commit", "-q", "-m", "教材を追加"]).map(|_| ())
}

fn prepare(dir: &Path) -> Result<(), String> {
    exclude(dir)?;
    identity(dir)
}

/// 教材の作り方のデータと、ルールの写しと、この PC だけの設定は、教材の履歴に入れない
pub fn exclude(dir: &Path) -> Result<(), String> {
    if !dir.join(".git").is_dir() {
        return Ok(());
    }
    let info = dir.join(".git/info");
    fs::create_dir_all(&info)
        .and_then(|_| fs::write(info.join("exclude"), ".claude/skills/handson-builder/\n.claude/skills/ohayashi-rules/\n.claude/settings.local.json\n.tmp*\n"))
        .map_err(|e| e.to_string())
}

pub fn identity(dir: &Path) -> Result<(), String> {
    // git の名前を決めていない PC でも、コミットできるようにする
    for (key, value) in [("user.name", "ohayashi"), ("user.email", "ohayashi@localhost")] {
        if run(dir, "git", &["config", key]).is_err() {
            run(dir, "git", &["config", "--local", key, value])?;
        }
    }
    Ok(())
}

fn current(dir: &Path) -> Result<String, String> {
    run(dir, "git", &["branch", "--show-current"])
}

/// main を最新にしてから、作業用のブランチに移る。git をまだ使っていない教材では何もしない
pub fn branch(dir: &Path, name: &str) -> Result<bool, String> {
    if run(dir, "git", &["rev-parse", "--verify", "-q", "main"]).is_err() {
        return Ok(false);
    }
    if current(dir)? != "main" {
        return Err("途中の変更が残っています。先に、左から「途中の変更を仕上げて main にまとめて」と送ってください".into());
    }
    if run(dir, "git", &["remote"])?.lines().any(|r| r == "origin") {
        run(dir, "git", &["-c", "credential.https://github.com.helper=!gh auth git-credential", "fetch", "-q", "origin"])?;
        if run(dir, "git", &["rev-parse", "--verify", "-q", "origin/main"]).is_ok() {
            run(dir, "git", &["merge", "-q", "--ff-only", "origin/main"]).map_err(|e| format!("main を最新にできませんでした。{e}"))?;
        }
    }
    run(dir, "git", &["switch", "-q", "-c", name])?;
    Ok(true)
}

/// 決まったファイルだけをコミットして、main にまとめる
pub fn merge(dir: &Path, name: &str, files: &[&str], message: &str) -> Result<(), String> {
    run(dir, "git", &[&["add", "--"], files].concat())?;
    if run(dir, "git", &[&["diff", "--cached", "--quiet", "--"], files].concat()).is_err() {
        run(dir, "git", &[&["commit", "-q", "-m", message, "--"], files].concat())?;
    }
    run(dir, "git", &["switch", "-q", "main"])?;
    run(dir, "git", &["merge", "-q", "--no-ff", "-m", message, name])?;
    run(dir, "git", &["branch", "-q", "-d", name]).map(|_| ())
}

/// 何も変えずに main へ戻る
pub fn abandon(dir: &Path, name: &str) {
    let _ = run(dir, "git", &["switch", "-q", "main"]);
    let _ = run(dir, "git", &["branch", "-q", "-d", name]);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ブランチで変えて_main_にまとめる() {
        let base = std::env::temp_dir().join(format!("ohayashi-git-{}", std::process::id()));
        let (dir, remote, other) = (base.join("a"), base.join("r.git"), base.join("b"));
        fs::create_dir_all(&dir).unwrap();
        start(&dir).unwrap();
        fs::write(dir.join("x"), "1").unwrap();
        fs::write(dir.join("y"), "ほかの変更").unwrap();
        assert!(branch(&dir, "t1").unwrap());
        merge(&dir, "t1", &["x"], "x を足す").unwrap();
        assert_eq!(current(&dir).unwrap(), "main");
        assert_eq!(run(&dir, "git", &["ls-files"]).unwrap(), "x");

        // リモートの main が先に進んでいたら、取り込んでからブランチを作る
        let r = remote.to_string_lossy().into_owned();
        run(&base, "git", &["init", "-q", "--bare", "-b", "main", &r]).unwrap();
        run(&dir, "git", &["remote", "add", "origin", &r]).unwrap();
        run(&dir, "git", &["push", "-q", "origin", "main"]).unwrap();
        run(&base, "git", &["clone", "-q", &r, "b"]).unwrap();
        run(&other, "git", &["-c", "user.name=b", "-c", "user.email=b@localhost", "commit", "-q", "--allow-empty", "-m", "先に進む"]).unwrap();
        run(&other, "git", &["push", "-q", "origin", "main"]).unwrap();
        branch(&dir, "t2").unwrap();
        assert_eq!(run(&dir, "git", &["log", "-1", "--format=%s"]).unwrap(), "先に進む");
        assert!(branch(&dir, "t3").is_err()); // 途中のブランチにいるときは、勝手に移らない
        abandon(&dir, "t2");
        assert_eq!(run(&dir, "git", &["branch", "--format=%(refname:short)"]).unwrap(), "main");
        fs::remove_dir_all(base).unwrap();
    }
}
