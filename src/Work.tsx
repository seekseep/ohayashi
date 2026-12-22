import { ArrowLeft, ArrowRight, ArrowRotateRight, ArrowUpRightFromSquare } from '@gravity-ui/icons';
import { Resizable } from '@heroui-pro/react/resizable';
import { Alert, Button, Spinner } from '@heroui/react';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Bar } from './Bar';
import { Chat } from './Chat';
import { Publish } from './Publish';
import type { LessonState } from './useLesson';

/** 一覧の右クリックから頼まれたこと */
export type Ask = { id: string; what: 'rename' | 'publish' };
type Props = { state: LessonState; menu: ReactNode; ask: Ask | null; onAsked: () => void; onRetry: () => void; onBack: () => void };

/** 教材の画面。上の帯で名前と公開、左でチャット、右でサイトを見る */
export function Work({ state, menu, ask, onAsked, onRetry, onBack }: Props) {
  const { lesson, preview, running } = state;
  const [publishing, setPublishing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState<string | null>(null); // 書き換えているサイト名
  const [error, setError] = useState('');
  const busy = running || renaming;
  const name = preview?.title || lesson?.meta.form?.topic || '';

  useEffect(() => {
    if (!ask || !preview || busy) return;
    if (ask.what === 'publish') setPublishing(true);
    else setDraft(name);
    onAsked();
  }, [ask, preview, busy]);

  async function rename(title: string) {
    setRenaming(true);
    setError('');
    try {
      await invoke('rename_lesson', { id: lesson!.id, title });
    } catch (e) {
      setError(String(e));
    } finally {
      setRenaming(false);
    }
  }

  return (
    <>
      <Bar menu={menu}>
        <Title name={name} draft={draft} setDraft={setDraft} isDisabled={!preview || busy} onRename={(title) => void rename(title)} />
        {renaming && (
          <span role="status" className="flex flex-none items-center gap-2 text-sm text-muted">
            <Spinner size="sm" />
            名前を変えて、サイトを作り直しています
          </span>
        )}
        <div className="ml-auto flex flex-none items-center gap-3">
          <Button size="sm" isDisabled={!preview || busy} onPress={() => setPublishing(true)}>
            公開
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
      <Resizable autoSaveId="editor" className="min-h-0 flex-1" orientation="horizontal">
        <Resizable.Panel id="chat" defaultSize="30%" minSize="22%" className="flex min-h-0 flex-col">
          {!running && !preview && (
            <div className="flex-none p-4 pb-0">
              <Alert status="danger">
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title className="break-all">{state.error ?? 'まだ最後までできていません'}</Alert.Title>
                  <Alert.Description>できたところまでは残っています</Alert.Description>
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" onPress={onRetry}>
                      続きから作り直す
                    </Button>
                    <Button size="sm" variant="outline" onPress={onBack}>
                      入力に戻る
                    </Button>
                  </div>
                </Alert.Content>
              </Alert>
            </div>
          )}
          <Chat chat={state} onSend={state.send} isDisabled={busy} empty={preview ? '直したいところを書くと、Claude が教材を直します。' : ''} placeholder="「ここを直して」のように指示を書く" />
        </Resizable.Panel>
        <Resizable.Handle type="pill" aria-label="左右の幅を変える" />
        <Resizable.Panel id="site" minSize="35%" className="flex min-h-0 flex-col">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-t border-l border-separator bg-surface">
            {preview ? (
              <Browser url={preview.url} version={preview.version} />
            ) : (
              <div className="grid flex-1 place-items-center text-sm text-muted">{running ? 'できあがると、ここにサイトが出ます' : 'まだサイトができていません'}</div>
            )}
          </div>
        </Resizable.Panel>
      </Resizable>
      {lesson && <Publish lesson={lesson} isOpen={publishing} onOpenChange={setPublishing} />}
    </>
  );
}

/** サイト名。ダブルクリック（キーボードなら Enter）で、その場で書き換える */
type TitleProps = { name: string; draft: string | null; setDraft: (s: string | null) => void; isDisabled: boolean; onRename: (title: string) => void };
function Title({ name, draft, setDraft, isDisabled, onRename }: TitleProps) {
  if (draft === null)
    return (
      <h1 className="min-w-0 truncate font-bold">
        <button
          type="button"
          className="max-w-full truncate rounded px-1 align-middle"
          title={`${name}（ダブルクリックで変えられます）`}
          aria-label={`サイト名 ${name}。変える`}
          disabled={isDisabled}
          onDoubleClick={() => setDraft(name)}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), setDraft(name))}
        >
          {name}
        </button>
      </h1>
    );
  const decide = () => {
    const next = draft.trim();
    setDraft(null);
    if (next && next !== name) onRename(next);
  };
  return (
    <input
      autoFocus
      aria-label="サイト名"
      maxLength={100}
      className="min-w-0 flex-1 rounded border border-foreground bg-background px-2 py-1 font-bold"
      value={draft}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return; // 変換を決める Enter では終わらせない
        if (e.key === 'Enter') decide();
        if (e.key === 'Escape') setDraft(null);
      }}
    />
  );
}

/** 教材のサイト。いまの場所はサイト側から知らせてもらう（lesson.rs の BRIDGE） */
function Browser({ url, version }: { url: string; version: number }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const root = url.replace(/\/$/, '');
  const [src, setSrc] = useState(url);
  const [here, setHere] = useState('/');
  const [draft, setDraft] = useState<string | null>(null);
  const now = useRef('/');

  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== new URL(url).origin || typeof e.data?.ohayashi !== 'string') return;
      const base = new URL(root).pathname;
      now.current = e.data.ohayashi.startsWith(base) ? e.data.ohayashi.slice(base.length) || '/' : '/';
      setHere(now.current);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [url, root]);
  // 作り直したら、いま見ているページを開き直す
  useEffect(() => setSrc(root + now.current), [version, root]);

  const tell = (command: string) => frame.current?.contentWindow?.postMessage({ ohayashi: command }, new URL(url).origin);
  const go = () => {
    if (draft === null) return;
    const path = draft.trim().replace(root, '');
    setDraft(null);
    if (frame.current) frame.current.src = `${root}/${path.replace(/^\/+/, '')}`;
  };
  return (
    <>
      <div className="flex h-12 flex-none items-center gap-1 border-b border-separator px-3">
        {(
          [
            [ArrowLeft, '前のページ', 'back'],
            [ArrowRight, '次のページ', 'forward'],
            [ArrowRotateRight, '読み直す', 'reload'],
          ] as const
        ).map(([Icon, label, command]) => (
          <Button key={command} isIconOnly size="sm" variant="ghost" aria-label={label} onPress={() => tell(command)}>
            <Icon />
          </Button>
        ))}
        <input
          aria-label="ページの場所"
          className="ml-1 min-w-0 flex-1 rounded-full border border-separator bg-background px-4 py-1 text-sm"
          value={draft ?? here}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) go();
            if (e.key === 'Escape') setDraft(null);
          }}
        />
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label="いつものブラウザで開く"
          onPress={() => void invoke('open_preview', { url: `${root}${now.current === '/' ? '/' : now.current}` })}
        >
          <ArrowUpRightFromSquare />
        </Button>
      </div>
      <iframe key={version} ref={frame} src={src} title="教材のプレビュー" className="min-h-0 w-full flex-1 border-0 bg-white" />
    </>
  );
}
