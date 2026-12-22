# おはやし

テーマを選んで要望を伝えると、ハンズオン教材のサイトができるデスクトップアプリ（Windows・Mac）。
利用者の PC に入っている Claude Code を ACP で動かし、[handson-builder](https://github.com/seekseep/handson-builder) で教材を作る。

ダウンロード: https://handsondo.dev/ohayashi/（ページは [handsondo](https://github.com/seekseep/handsondo) の `hub/src/pages/ohayashi.astro`）

## 開発

Node.js 24、Rust、[HeroUI Pro](https://heroui.pro/) のライセンスが要る。

```sh
npx heroui-pro login
npm ci
npm ci --omit=optional --prefix sidecar
npm run tauri dev
```

Windows で Rust の GNU 版と WinLibs を使うときは `scripts/dev.ps1` で起動する。

## リリース

最初に 1 度だけ、HeroUI の管理画面で作った CI 用トークンを GitHub に登録する。

```sh
gh secret set HEROUI_AUTH_TOKEN
```

1. 版を上げる: `npm version 0.1.0`（`package.json` を書き換え、コミットとタグ `v0.1.0` を作る）
2. 送る: `git push --follow-tags`

[リリース](.github/workflows/release.yml)が Windows と Mac のインストーラーを作り、両方できたときだけ GitHub Releases に出す。ダウンロードページは、いつも最新のリリースを指す。
タグを送らずに確かめるときは、Actions の「リリース」を手で動かす。
