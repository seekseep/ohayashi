// ウィザードの選択肢と、Claude への最初の指示。選択肢の値は仮。
export type Theme = 'sheet' | 'web' | 'game' | 'scratch';
export type Form = {
  theme: Theme | null;
  gas: boolean;
  os: string[];
  tech: string[];
  techNote: string;
  topic: string;
  hours: number;
  age: string;
  level: string;
  motive: string;
  note: string;
  /** 使わないルールのフォルダ。あとから増えたフォルダも使えるように、外したほうを覚える */
  skipRules: string[];
};

export const EMPTY: Form = {
  theme: null,
  gas: false,
  os: ['Windows', 'macOS'],
  tech: [],
  techNote: '',
  topic: '',
  hours: 1,
  age: '社会人',
  level: 'はじめて',
  motive: '興味本位',
  note: '',
  skipRules: [],
};

export const THEMES: { id: Theme; name: string; tool: string; about: string }[] = [
  { id: 'sheet', name: '表計算', tool: 'Excel', about: '関数や集計、マクロで業務の表を作る' },
  { id: 'web', name: 'Web アプリケーション', tool: '技術は次の画面で選ぶ', about: '画面と API とデータのあるアプリを作る' },
  { id: 'game', name: 'ゲーム', tool: 'Phaser', about: 'ブラウザで遊べる 2D ゲームを作る' },
  { id: 'scratch', name: 'スクラッチ', tool: '型なし', about: '決まった型を使わず、一から組み立てる' },
];
export const themeName = (t: Theme | null) => THEMES.find((x) => x.id === t)?.name ?? '';

export const OS = ['Windows', 'macOS'];
export const TECH: [string, string[]][] = [
  ['画面', ['React', 'Next.js', 'Vue', 'Astro']],
  ['サーバー', ['Hono', 'Express', 'NestJS']],
  ['データ', ['SQLite', 'PostgreSQL', 'MySQL']],
  ['動かす場所', ['Docker', 'Cloudflare Workers']],
];
export const WEB_DEFAULT = ['React', 'Hono', 'SQLite', 'Docker'];

export const LEARNER = {
  age: ['小中学生', '高校生', '大学・専門学生', '社会人', 'シニア'],
  level: ['はじめて', '少し触った', '基礎は学んだ', '実務経験あり'],
  motive: ['興味本位', '授業・研修で必要', '仕事で使いたい', '作りたいものがある'],
};

const SERVER = ['Next.js', 'Hono', 'Express', 'NestJS'];
const PAGES = ['Astro', 'Next.js', 'Vue', 'React'];
const DATA = ['SQLite', 'PostgreSQL', 'MySQL'];
type Topic = { text: string; needs?: string[][] };
const APPS: Topic[] = [
  { text: '社内の会議室を予約できるアプリ。一覧、予約、取り消しができる', needs: [SERVER, DATA] },
  { text: '読んだ本を記録して、感想と星の数で並べ替えられる本棚アプリ', needs: [DATA] },
  { text: 'お店の在庫を登録して、残りが少ないと知らせるアプリ', needs: [SERVER, DATA] },
  { text: 'チームのやることを追加して、担当と期限で絞り込める ToDo アプリ', needs: [DATA] },
  { text: '好きなお店を紹介する、写真つきの小さなサイト', needs: [PAGES] },
  { text: '自分の作品と自己紹介をまとめた、1 ページのサイト', needs: [PAGES] },
  { text: '旅行の記録を、日付と場所ごとに並べたサイト', needs: [PAGES] },
  { text: 'よくある質問をまとめて、言葉で探せるページ', needs: [PAGES] },
  { text: '長い URL を短くして、開かれた回数を数えるサービス', needs: [['Cloudflare Workers', 'Hono', 'Express']] },
  { text: '割り勘の金額を計算して、結果を見せられる 1 画面のアプリ', needs: [['React', 'Vue']] },
  { text: '天気を取ってきて、持ち物を教えてくれる API', needs: [SERVER] },
  { text: '郵便番号を送ると、住所を返す API', needs: [SERVER] },
  { text: 'じゃんけんの手を送ると、勝ち負けを返す API', needs: [SERVER] },
  { text: '家計の入出金を記録して、月ごとに集計するアプリ', needs: [DATA] },
  { text: '毎日の体重と運動を記録して、グラフで見られるアプリ', needs: [DATA] },
];
export const TOPICS: Record<Theme, Topic[]> = {
  sheet: [
    { text: 'シフトの希望表から、人数が足りない日を見つけて勤務表を作るマクロ' },
    { text: '売上の一覧から、取引先ごとの請求書を作って PDF に書き出すマクロ' },
    { text: '店舗ごとの売上ファイルを 1 つにまとめて、月別に集計するマクロ' },
    { text: '経費の申請をチェックして、間違いのある行に色を付けるマクロ' },
  ],
  game: [
    { text: '落ちてくる果物をかごでキャッチするゲーム。落とすとライフが減る' },
    { text: 'ボールを打ち返してブロックを全部こわす、ブロック崩し' },
    { text: 'ジャンプで障害物をよけながら走り続けるゲーム。長く走るほど高得点' },
    { text: 'パチンコで玉を飛ばして、積まれた箱をくずすゲーム' },
  ],
  web: APPS,
  scratch: [
    ...APPS,
    { text: 'フォルダの写真を、撮った日ごとに分けるコマンド' },
    { text: 'その日の予定とやることを 1 枚にまとめて表示するツール' },
    { text: '単語を出題して、間違えたものだけもう一度出す暗記ツール' },
    { text: 'ログのファイルを読んで、エラーの多い順に並べるコマンド' },
  ],
};

/** 選んだ技術で作れる題材を 4 つ。技術を選んでいなければ、技術を問わない題材を出す */
export function topicsFor(form: Form): string[] {
  if (!form.theme) return [];
  const fits = TOPICS[form.theme].filter((t) => (t.needs ?? []).every((any) => any.some((x) => form.tech.includes(x))));
  // 条件の多い題材ほど、選んだ技術をよく使う
  fits.sort((a, b) => (b.needs?.length ?? 0) - (a.needs?.length ?? 0));
  const rest = TOPICS[form.theme].filter((t) => !fits.includes(t));
  return [...fits, ...rest].slice(0, 4).map((t) => t.text);
}

export const hasStackStep = (t: Theme | null) => t === 'web' || t === 'scratch';

/** ルールのフォルダと、中のルールのタイトル。「フォルダなし」の名前は空 */
export type RuleFolder = { name: string; titles: string[] };
export const folderLabel = (name: string) => name || 'フォルダなし';

export function summary(f: Form, rules: RuleFolder[]): [step: string, label: string, value: string][] {
  const rows: [string, string, string][] = [
    ['テーマ', 'テーマ', themeName(f.theme) + (f.theme === 'sheet' && f.gas ? '（スプレッドシートも付ける）' : '')],
    ['テーマ', 'パソコン', f.os.join('・')],
  ];
  if (hasStackStep(f.theme)) rows.push(['構成', '構成', [f.tech.join('・'), f.techNote.trim()].filter(Boolean).join('。') || '（おまかせ）']);
  rows.push(['題材', '題材', f.topic], ['時間', '時間', `${f.hours} 時間`], ['対象者', '対象者', [f.age, f.level, f.motive].join('・')], ['対象者', 'ほかに', f.note.trim() || '（なし）']);
  if (rules.length) rows.push(['ルール', 'ルール', rules.filter((r) => !f.skipRules.includes(r.name)).map((r) => folderLabel(r.name)).join('・') || '（使わない）']);
  return rows;
}

function stack(f: Form): string {
  if (f.theme === 'sheet')
    return `表計算。Office マクロ系の雛形を使う（Excel VBA${f.gas ? ' と Google Apps Script の両方' : ' だけ。Google Apps Script とスプレッドシートの手順は付けない'}）`;
  if (f.theme === 'game') return 'ゲーム（Phaser）。静的ブラウザアプリ系の雛形を使う';
  const tech = [f.tech.length ? `使う技術: ${f.tech.join('、')}` : '', f.techNote.trim()].filter(Boolean).join('。') || '技術は題材に合うものを選ぶ';
  return f.theme === 'web'
    ? `Web アプリケーション。${tech}。いちばん近い雛形を土台にして、指定した技術に合わせる`
    : `型を決めずに一から組み立てる。${tech}。合う雛形がなければ、サイトの骨格だけ使う`;
}

export function request(f: Form, id: string): string {
  const other = f.os.length === 2 ? 'Windows と macOS の両方。手順が違うところは両方書く' : `${f.os[0]} だけ。ほかの OS の手順は書かない`;
  return `最初の一言から、報告はすべて日本語で書いてください。
handson-builder スキル（.claude/skills/handson-builder）を使って、このフォルダにハンズオン教材を作ってください。

- テーマ: ${stack(f)}
- 題材: ${f.topic}
- 時間: ${f.hours * 60} 分
- 対象者: ${f.age}。学習歴は「${f.level}」、動機は「${f.motive}」${f.note.trim() ? `\n- ほかに伝えたいこと: ${f.note.trim()}` : ''}
- 受講者のパソコン: ${other}

進め方の決まり:
- 要件はそろっているので、質問せずに最後まで進める
- リポジトリ名は ${id}、GitHub のユーザー名は ohayashi-user として雛形の値を埋める
- レクチャーは ${f.hours * 3} 個まで。図は各レクチャーのサムネイル 1 枚だけでよい
- ハンズ音頭（handsondo.dev）用の部品や案内は入れない。「その他のハンズオン」は、README の節もページも作らない
${RULES}`;
}

// アプリが自分で名前を変えるときの手順（history.rs）とそろえる
const GIT = `- 変更は git に残す。このフォルダでのコミットと main へのマージは、利用者が前もって承認している。どちらも確認を求めずに行う
  1. ファイルを変える前に、いまのブランチを確かめる。main にいたら、変更の内容がわかる名前のブランチを作って移る
  2. リモート（origin）が設定されているときは、ブランチを作る前に git fetch origin で main が最新かを確かめる。遅れていたら git merge --ff-only origin/main で最新にする。枝分かれしていてできないときは、変更を始めずに、どう違うかを伝えて止まる
  3. 区切りごとに、変えたファイルを指定してコミットする。見覚えのない変更は混ぜない
  4. サイトのビルドが通ったら main に git merge --no-ff でまとめ、作ったブランチを消す。終わったときは main にいる
  - main やコミットがまだないときは、いまあるファイルで main に最初のコミットを作ってから始める
  - 履歴を書き換える操作や、変更を捨てる操作はしない。コミットに共著の表記は付けない`;

const RULES = `- 最初に ohayashi-rules スキル（.claude/skills/ohayashi-rules）を読み、利用者のルールを守る。指摘を直したあとにルールへ追加するかを聞く手順も、そこに従う
${GIT}
- git の push や GitHub の操作はしない。このフォルダの外のファイルは変えない
- 最後に site で pnpm install と pnpm build を行い、site/dist ができたことを確かめる。サーバーは起動したままにしない
- 動作確認でブラウザを使うときは、自分で起動したブラウザだけを操作する。空いているポートを使う
- 作業の区切りごとに、いま何をしているかを短い日本語の 1 文で書く。利用者は、その文だけで進み具合を見ている。毎回「いま」で始めない。英語や、ファイル名・コマンドの羅列では書かない`;

/** 開き直した教材や、途中で止まった教材では、Claude は前のやり取りを知らない */
export const resume = (text: string) => `このフォルダは handson-builder スキル（.claude/skills/handson-builder）で作っているハンズオン教材です。

${text}

進め方の決まり:
${RULES}`;

/** ルールの整理を頼むとき、最初の指示に付ける */
export const organize = (text: string) => `このフォルダには、利用者が決めた「教材づくりのルール」が入っています。整理を手伝ってください。

${text}

決まり:
- 1 件が 1 つの .md。最初の行の「# 」のあとがタイトル、空行をはさんで残りが詳細。ファイル名はタイトルと同じにする（使えない文字は _ にする）
- フォルダは分類。1 段だけにして、短い名前を付ける。README.md と . で始まるファイルは変えない
- タイトルは、読めば何をするかがわかる 1 文。詳細には、どうするか、なぜか、どんなときに当てはまるかを書く
- ルールの意味を変えたり、消したりするのは、頼まれたときだけ。重なっているものをまとめるときは、中身を落とさない
- コミットや push はしない。利用者が画面で見てから、アプリの「保存」で残す
- 「GitHub のルールとまとめて」と頼まれたときだけ、git merge --allow-unrelated-histories origin/main をして、両方の中身を残す形で直し、マージのコミットを作る。どちらを残すか迷うものは聞く。push はしない
- このフォルダの外のファイルは変えない
- 終わったら、何をどう変えたかを短い日本語で伝える`;
