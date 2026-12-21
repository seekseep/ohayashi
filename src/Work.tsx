import { ChatConversation, ChatMessage, PromptInput } from '@heroui-pro/react';
import { Markdown } from '@heroui-pro/react/markdown';
import { Resizable } from '@heroui-pro/react/resizable';
import { Alert, Button, Spinner } from '@heroui/react';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Publish } from './Publish';
import { ToolRow } from './ToolRow';
import { clock, type Item, type LessonState } from './useLesson';

/** サイトエディター。上の帯で名前と公開、左で指示、右で教材を見る */
export function Work({ state, onHome, doctor }: { state: LessonState; onHome: () => void; doctor: ReactNode }) {
  const { lesson, items, preview, running, elapsed } = state;
  const [value, setValue] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [error, setError] = useState('');
  const busy = running || renaming;
  const name = preview?.title || lesson?.meta.form?.topic || '';

  const submit = () => {
    const text = value.trim();
    if (!text || busy) return;
    setValue('');
    void state.send(text);
  };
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
      <header className="flex h-14 flex-none items-center gap-2 border-b border-separator px-5">
        <Button isIconOnly size="sm" variant="ghost" aria-label="一覧に戻る" onPress={onHome}>
          ←
        </Button>
        <Title name={name} isDisabled={!preview || busy} onRename={(title) => void rename(title)} />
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
          {doctor}
        </div>
      </header>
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
          <ChatConversation className="min-h-0 flex-1" resize="instant">
            <ChatConversation.Content className="flex flex-col gap-3 p-4">
              {items.length === 0 && <p className="text-sm text-muted">直したいところを書くと、Claude が教材を直します。</p>}
              {items.map((item) => (
                <Row key={item.id} item={item} />
              ))}
            </ChatConversation.Content>
            <ChatConversation.ScrollButton aria-label="一番下へ" />
          </ChatConversation>
          <div className="flex-none p-4 pt-0">
            {running && <p className="mb-2 text-xs text-muted">作業中・{clock(elapsed)}</p>}
            <PromptInput
              value={value}
              onValueChange={setValue}
              onSubmit={submit}
              onStop={state.cancel}
              status={running ? 'streaming' : 'ready'}
              maxHeight={220}
            >
              <PromptInput.Shell>
                <PromptInput.Content>
                  <PromptInput.TextArea aria-label="指示" placeholder="「ここを直して」のように指示を書く" />
                </PromptInput.Content>
                <PromptInput.Toolbar>
                  <PromptInput.ToolbarEnd>
                    <PromptInput.Send aria-label={running ? '止める' : '送る'} />
                  </PromptInput.ToolbarEnd>
                </PromptInput.Toolbar>
              </PromptInput.Shell>
            </PromptInput>
          </div>
        </Resizable.Panel>
        <Resizable.Handle type="pill" aria-label="左右の幅を変える" />
        <Resizable.Panel id="site" minSize="35%" className="flex min-h-0 flex-col">
          {preview ? (
            <Browser url={preview.url} version={preview.version} />
          ) : (
            <div className="grid flex-1 place-items-center text-sm text-muted">まだサイトができていません。左から「続きを作って」と送ってください</div>
          )}
        </Resizable.Panel>
      </Resizable>
      {lesson && <Publish lesson={lesson} isOpen={publishing} onOpenChange={setPublishing} />}
    </>
  );
}

/** サイト名。ダブルクリック（キーボードなら Enter）で、その場で書き換える */
function Title({ name, isDisabled, onRename }: { name: string; isDisabled: boolean; onRename: (title: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null)
    return (
      <h1 className="min-w-0 truncate font-bold">
        <button
          type="button"
          className="max-w-80 truncate rounded px-1 align-middle"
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
      className="w-80 rounded border border-foreground bg-background px-2 py-1 font-bold"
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
        {[
          ['←', '前のページ', 'back'],
          ['→', '次のページ', 'forward'],
          ['↻', '読み直す', 'reload'],
        ].map(([mark, label, command]) => (
          <Button key={command} isIconOnly size="sm" variant="ghost" aria-label={label} onPress={() => tell(command)}>
            {mark}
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
      </div>
      <iframe key={version} ref={frame} src={src} title="教材のプレビュー" className="min-h-0 w-full flex-1 border-0 bg-white" />
    </>
  );
}

// 返事の中のリンクは、アプリの画面を切り替えずに、いつものブラウザで開く
const LINKS: ComponentProps<typeof Markdown>['components'] = {
  a: ({ href, children }) => (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        if (href?.startsWith('https://')) void invoke('open_url', { url: href });
      }}
    >
      {children}
    </a>
  ),
};

function Row({ item }: { item: Item }) {
  if (item.kind === 'user')
    return (
      <ChatMessage.User>
        <ChatMessage.Bubble>
          <ChatMessage.Content className="whitespace-pre-wrap">{item.text}</ChatMessage.Content>
        </ChatMessage.Bubble>
      </ChatMessage.User>
    );
  if (item.kind === 'assistant')
    return (
      <ChatMessage.Assistant>
        <ChatMessage.Body>
          <ChatMessage.Content>
            <Markdown components={LINKS}>{item.text}</Markdown>
          </ChatMessage.Content>
        </ChatMessage.Body>
      </ChatMessage.Assistant>
    );
  if (item.kind === 'notice') return <p className="text-sm break-all text-danger">{item.text}</p>;
  return <ToolRow item={item} />;
}
