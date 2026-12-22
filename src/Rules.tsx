import { FolderPlus, Plus } from '@gravity-ui/icons';
import { FileTree } from '@heroui-pro/react/file-tree';
import { Resizable } from '@heroui-pro/react/resizable';
import { Alert, AlertDialog, Button, Card, Input, Label, TextArea, TextField } from '@heroui/react';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState } from 'react';
import { useDragAndDrop, type DropItem } from 'react-aria-components';
import { Bar } from './Bar';
import { Chat } from './Chat';
import { organize } from './form';
import { RulesGitHub } from './RulesGitHub';
import type { ChatState } from './useChat';

export type Rule = { path: string; folder: string; title: string; body: string };
export type RulesState = { dir: string; rules: Rule[]; folders: string[]; changes: number; repo: string | null; unsent: number };
/** 右で開いているもの。key が変わると、中身を読み直す */
type Selected = { key: number; kind: 'rule' | 'folder'; path: string };

const TYPE = 'application/x-ohayashi-rule';
let keys = 0;

/** 自分のルール。左のチャットで整理を頼み、右で書く・フォルダに分ける。「保存」で git に残す */
export function Rules({ chat }: { chat: ChatState }) {
  const [state, setState] = useState<RulesState | null>(null);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [folderName, setFolderName] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [doing, setDoing] = useState('');
  const [error, setError] = useState('');
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const read = () => invoke<RulesState>('rules_state').then(setState);
  /** 書き換えは 1 つずつ順に行い、終わるたびに一覧を読み直す */
  function change<T>(job: () => Promise<T>): Promise<T | undefined> {
    const next = queue.current.then(async () => {
      setError('');
      try {
        return await job();
      } catch (e) {
        setError(String(e));
      } finally {
        await read().catch((e) => setError(String(e)));
      }
    });
    queue.current = next;
    return next;
  }
  useEffect(() => {
    // 先に手元のルールを見せて、GitHub の変更はあとから取り込む
    void change(async () => {}).then(() => chat.running || change(() => invoke('rules_pull')));
  }, []);
  // Claude が整理しているあいだは変わっていく様子を見せ、終わったら右の中身も読み直す
  useEffect(() => {
    if (!chat.running) {
      void change(async () => {}).then(() => setSelected((s) => s && { ...s, key: ++keys }));
      return;
    }
    const t = setInterval(() => void change(async () => {}), 2000);
    return () => clearInterval(t);
  }, [chat.running]);

  const busy = chat.running || doing !== '';
  const open = (kind: Selected['kind'], path: string) => setSelected({ key: ++keys, kind, path });
  const waiting = state ? state.changes + state.unsent : 0;

  async function add() {
    const folder = selected?.kind === 'folder' ? selected.path : (state?.rules.find((r) => r.path === selected?.path)?.folder ?? '');
    const path = await change(() => invoke<string>('rules_write', { path: null, folder, title: '新しいルール', body: '' }));
    if (path) open('rule', path);
  }
  async function makeFolder() {
    const name = folderName?.trim();
    setFolderName(null);
    if (name) await change(() => invoke('rules_make_folder', { name }));
  }
  async function move(paths: string[], folder: string) {
    await change(() => invoke('rules_move', { paths, folder }));
    setSelected((s) => (s?.kind === 'rule' && paths.includes(s.path) ? null : s));
  }
  async function save() {
    setDoing(state?.repo ? 'GitHub に保存しています' : '保存しています');
    await change(() => invoke('rules_save'));
    setDoing('');
  }
  async function send(text: string) {
    await queue.current;
    if (state) void chat.turn(state.dir, text, chat.isOpen() ? text : organize(text));
  }

  const folderOf = (key: string) => (key.startsWith('d:') ? key.slice(2) : (state?.rules.find((r) => r.path === key.slice(2))?.folder ?? ''));
  const drop = async (items: DropItem[], folder: string) => {
    const paths = await Promise.all(items.flatMap((i) => (i.kind === 'text' && i.types.has(TYPE) ? [i.getText(TYPE)] : [])));
    if (paths.length) await move(paths, folder);
  };
  const { dragAndDropHooks } = useDragAndDrop({
    isDisabled: busy,
    getItems: (picked) => [...picked].map(String).filter((k) => k.startsWith('r:')).map((k) => ({ [TYPE]: k.slice(2), 'text/plain': k.slice(2) })),
    acceptedDragTypes: [TYPE],
    getDropOperation: () => 'move',
    onItemDrop: (e) => void drop(e.items, folderOf(String(e.target.key))),
    onRootDrop: (e) => void drop(e.items, ''),
  });

  const item = (r: Rule) => <FileTree.Item key={`r:${r.path}`} id={`r:${r.path}`} title={r.title} textValue={r.title} />;
  const rule = selected?.kind === 'rule' ? state?.rules.find((r) => r.path === selected.path) : undefined;

  return (
    <>
      <Bar>
        <h1 className="font-bold">ルール</h1>
        <div className="ml-auto flex flex-none items-center gap-3">
          {doing && (
            <span role="status" className="text-sm text-muted">
              {doing}
            </span>
          )}
          {!!state?.changes && (
            <Button size="sm" variant="ghost" isDisabled={busy} onPress={() => setUndoing(true)}>
              元に戻す
            </Button>
          )}
          {state?.repo && (
            <Button size="sm" variant="outline" isDisabled={busy} onPress={() => setConnecting(true)}>
              GitHub
            </Button>
          )}
          <Button size="sm" isDisabled={busy || !waiting} onPress={() => void save()}>
            {state?.repo ? 'GitHub に保存' : 'この PC に保存'}
            {waiting > 0 && `（${waiting}）`}
          </Button>
        </div>
      </Bar>
      {error && (
        <Alert status="danger" className="flex-none rounded-none">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title className="break-all">{error}</Alert.Title>
          </Alert.Content>
          <Button size="sm" variant="ghost" onPress={() => setError('')}>
            閉じる
          </Button>
        </Alert>
      )}
      <Resizable autoSaveId="rules" className="min-h-0 flex-1" orientation="horizontal">
        <Resizable.Panel id="chat" defaultSize="30%" minSize="22%" className="flex min-h-0 flex-col">
          <Chat chat={chat} onSend={send} isDisabled={busy} empty="ルールの整理を頼めます。変えたところは、右で確かめてから保存できます。" placeholder="「似ているものをまとめて」「フォルダに分けて」など" />
        </Resizable.Panel>
        <Resizable.Handle type="pill" aria-label="左右の幅を変える" />
        <Resizable.Panel id="rules" minSize="45%" className="flex min-h-0 flex-col pr-2 pb-2">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-separator bg-surface">
            {state && !state.repo && (
              <div className="flex flex-none items-center gap-4 border-b border-separator bg-surface-secondary px-5 py-3 text-sm">
                <p className="min-w-0 flex-1">
                  <strong>GitHub への保存がおすすめです。</strong>
                  いまはこの PC だけにあります。GitHub に置くと、PC が壊れても残り、ほかの PC でも同じルールを使えます。
                </p>
                <Button size="sm" isDisabled={busy} onPress={() => setConnecting(true)}>
                  GitHub に置く
                </Button>
              </div>
            )}
            <div className="grid min-h-0 flex-1 grid-cols-[minmax(14rem,2fr)_3fr]">
              <section aria-label="ルールの一覧" className="flex min-h-0 flex-col border-r border-separator">
                <div className="flex flex-none gap-2 p-3">
                  <Button size="sm" isDisabled={busy || !state} onPress={() => void add()}>
                    <Plus />
                    ルール
                  </Button>
                  <Button size="sm" variant="outline" isDisabled={busy || !state} onPress={() => setFolderName('')}>
                    <FolderPlus />
                    フォルダ
                  </Button>
                </div>
                {folderName !== null && (
                  <input
                    autoFocus
                    aria-label="フォルダの名前"
                    placeholder="フォルダの名前（Enter で決定）"
                    maxLength={60}
                    className="mx-3 mb-2 rounded border border-foreground bg-background px-2 py-1 text-sm"
                    value={folderName}
                    onChange={(e) => setFolderName(e.target.value)}
                    onBlur={() => void makeFolder()}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === 'Enter') e.currentTarget.blur();
                      if (e.key === 'Escape') setFolderName(null);
                    }}
                  />
                )}
                <FileTree
                  aria-label="ルール"
                  className="min-h-0 flex-1 overflow-auto px-2 pb-8"
                  selectionMode="single"
                  selectionBehavior="replace"
                  selectedKeys={selected ? [`${selected.kind === 'rule' ? 'r' : 'd'}:${selected.path}`] : []}
                  onSelectionChange={(picked) => {
                    const key = picked === 'all' ? undefined : [...picked].map(String)[0];
                    if (key && key !== 'd:') open(key.startsWith('d:') ? 'folder' : 'rule', key.slice(2));
                  }}
                  expandedKeys={[...(state?.folders ?? []), ''].filter((f) => !collapsed.includes(f)).map((f) => `d:${f}`)}
                  onExpandedChange={(now) => setCollapsed([...(state?.folders ?? []), ''].filter((f) => !now.has(`d:${f}`)))}
                  dragAndDropHooks={dragAndDropHooks}
                  renderEmptyState={() => (
                    <p className="p-3 text-sm text-muted">
                      {state ? 'まだルールがありません。「ルール」で書くか、教材のチャットで直したときに「追加する」を選ぶと、ここに入ります。' : '読んでいます'}
                    </p>
                  )}
                >
                  {(state?.folders ?? []).map((f) => (
                    <FileTree.Item key={`d:${f}`} id={`d:${f}`} title={f} textValue={f} dragIcon={false} icon="📁">
                      {state!.rules.filter((r) => r.folder === f).map(item)}
                    </FileTree.Item>
                  ))}
                  {/* フォルダから出すときの落とし先になるように、フォルダがあるあいだは行を置く */}
                  {state?.folders.length ? (
                    <FileTree.Item key="d:" id="d:" title="フォルダなし" textValue="フォルダなし" dragIcon={false} className="text-muted">
                      {state.rules.filter((r) => !r.folder).map(item)}
                    </FileTree.Item>
                  ) : (
                    (state?.rules ?? []).map(item)
                  )}
                </FileTree>
              </section>
              <section aria-label="ルールの中身" className="min-h-0 overflow-auto p-5">
                {rule && selected ? (
                  <Editor
                    key={selected.key}
                    rule={rule}
                    folders={state!.folders}
                    isDisabled={busy}
                    onWrite={(job) =>
                      void change(async () => {
                        const path = await job();
                        setSelected((s) => (s?.key === selected.key ? { ...s, path } : s));
                      })
                    }
                    onDelete={(path) => {
                      setSelected(null);
                      void change(() => invoke('rules_delete', { path: path() }));
                    }}
                  />
                ) : selected?.kind === 'folder' && state?.folders.includes(selected.path) ? (
                  <Folder
                    key={selected.key}
                    name={selected.path}
                    count={state.rules.filter((r) => r.folder === selected.path).length}
                    isDisabled={busy}
                    onRename={(name) => {
                      setSelected(null);
                      void change(() => invoke('rules_rename_folder', { folder: selected.path, name }));
                    }}
                    onDrop={() => {
                      setSelected(null);
                      void change(() => invoke('rules_drop_folder', { folder: selected.path }));
                    }}
                  />
                ) : (
                  <p className="text-sm text-muted">左のルールを選ぶと、ここで読んだり直したりできます。ルールは、つかんでフォルダに入れられます。</p>
                )}
              </section>
            </div>
          </div>
        </Resizable.Panel>
      </Resizable>
      {state && <RulesGitHub repo={state.repo} count={state.rules.length} isOpen={connecting} onOpenChange={setConnecting} onChanged={() => change(async () => {})} />}
      <AlertDialog.Backdrop isOpen={undoing} onOpenChange={setUndoing}>
        <AlertDialog.Container>
          <AlertDialog.Dialog>
            <AlertDialog.Header>
              <AlertDialog.Icon status="danger" />
              <AlertDialog.Heading>保存していない変更を元に戻しますか？</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p>最後に保存したところまで、すべてのルールとフォルダを戻します。チャットで整理した分も、自分で書いた分も戻ります。</p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                やめる
              </Button>
              <Button
                slot="close"
                variant="danger"
                onPress={() => {
                  setSelected(null);
                  void change(() => invoke('rules_undo'));
                }}
              >
                元に戻す
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </>
  );
}

/** 1 件を書くところ。入力欄を離れるたびに、ファイルに書く */
function Editor({ rule, folders, isDisabled, onWrite, onDelete }: { rule: Rule; folders: string[]; isDisabled: boolean; onWrite: (job: () => Promise<string>) => void; onDelete: (path: () => string) => void }) {
  const [title, setTitle] = useState(rule.title);
  const [body, setBody] = useState(rule.body);
  const now = useRef({ path: rule.path, title: rule.title, body: rule.body, folder: rule.folder });
  const draft = useRef({ title, body });
  draft.current = { title, body };
  const write = (folder = now.current.folder) => {
    const { title, body } = draft.current;
    const old = now.current;
    if (!title.trim() || (title === old.title && body === old.body && folder === old.folder)) return;
    now.current = { ...old, title, body, folder };
    onWrite(async () => {
      const path = await invoke<string>('rules_write', { path: now.current.path, folder, title, body });
      now.current.path = path;
      return path;
    });
  };
  // 書いている途中で別のルールを選んだり、画面を離れたりしても残す
  useEffect(() => () => write(), []);
  return (
    <div className="flex h-full flex-col gap-4">
      <TextField value={title} onChange={setTitle} onBlur={() => write()} isDisabled={isDisabled} isInvalid={!title.trim()}>
        <Label>タイトル</Label>
        <Input maxLength={100} onFocus={(e) => rule.title === '新しいルール' && e.target.select()} />
      </TextField>
      <label className="flex flex-col gap-1 text-sm font-medium">
        フォルダ
        <select className="rounded-lg border border-separator bg-background px-3 py-2 font-normal" value={rule.folder} disabled={isDisabled} onChange={(e) => write(e.target.value)}>
          <option value="">フォルダなし</option>
          {folders.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      </label>
      <TextField className="flex min-h-0 flex-1 flex-col" value={body} onChange={setBody} onBlur={() => write()} isDisabled={isDisabled}>
        <Label>詳細</Label>
        <TextArea className="min-h-40 flex-1" placeholder="どうするか、なぜか、どんなときに当てはまるか" />
      </TextField>
      <Button size="sm" variant="danger-soft" className="flex-none self-start" isDisabled={isDisabled} onPress={() => onDelete(() => now.current.path)}>
        ごみ箱に入れる
      </Button>
    </div>
  );
}

function Folder({ name, count, isDisabled, onRename, onDrop }: { name: string; count: number; isDisabled: boolean; onRename: (name: string) => void; onDrop: () => void }) {
  const [draft, setDraft] = useState(name);
  const next = draft.trim();
  return (
    <Card className="gap-4">
      <TextField value={draft} onChange={setDraft} isDisabled={isDisabled}>
        <Label>フォルダの名前</Label>
        <Input maxLength={60} />
      </TextField>
      <p className="text-sm text-muted">ルール {count} 件</p>
      <div className="flex gap-2">
        <Button size="sm" isDisabled={isDisabled || !next || next === name} onPress={() => onRename(next)}>
          名前を変える
        </Button>
        <Button size="sm" variant="outline" isDisabled={isDisabled} onPress={onDrop}>
          フォルダをなくす
        </Button>
      </div>
      <p className="text-sm text-muted">フォルダをなくしても、中のルールは残ります</p>
    </Card>
  );
}
