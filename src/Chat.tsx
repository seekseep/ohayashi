import { ChatConversation, ChatMessage, PromptInput } from '@heroui-pro/react';
import { Markdown } from '@heroui-pro/react/markdown';
import { Button } from '@heroui/react';
import { invoke } from '@tauri-apps/api/core';
import { useState, type ComponentProps } from 'react';
import { ToolRow } from './ToolRow';
import { clock, type ChatState, type Item } from './useChat';

/** Claude がルールに追加するかを聞くときの、最後の 1 文（rules-skill.md とそろえる） */
const ASK = 'このルールを追加しますか？';

type Props = { chat: ChatState; onSend: (text: string) => unknown; isDisabled?: boolean; empty: string; placeholder: string };

/** 会話と、指示を書くところ */
export function Chat({ chat, onSend, isDisabled = false, empty, placeholder }: Props) {
  const { items, running, elapsed } = chat;
  const [value, setValue] = useState('');
  const submit = () => {
    const text = value.trim();
    if (!text || running || isDisabled) return;
    setValue('');
    void onSend(text);
  };
  const last = items.at(-1);
  const asked = !running && last?.kind === 'assistant' && last.text.trimEnd().endsWith(ASK);
  return (
    <>
      <ChatConversation className="min-h-0 flex-1" resize="instant">
        <ChatConversation.Content className="flex flex-col gap-3 p-4">
          {items.length === 0 && <p className="text-sm text-muted">{empty}</p>}
          {items.map((item) => (
            <Row key={item.id} item={item} />
          ))}
          {asked && (
            <div className="flex gap-2">
              <Button size="sm" isDisabled={isDisabled} onPress={() => void onSend('はい、追加してください')}>
                追加する
              </Button>
              <Button size="sm" variant="outline" isDisabled={isDisabled} onPress={() => void onSend('いいえ、追加しません')}>
                追加しない
              </Button>
            </div>
          )}
        </ChatConversation.Content>
        <ChatConversation.ScrollButton aria-label="一番下へ" />
      </ChatConversation>
      <div className="flex-none p-4 pt-0">
        {running && <p className="mb-2 text-xs text-muted">作業中・{clock(elapsed)}</p>}
        <PromptInput value={value} onValueChange={setValue} onSubmit={submit} onStop={chat.cancel} status={running ? 'streaming' : 'ready'} maxHeight={220}>
          <PromptInput.Shell>
            <PromptInput.Content>
              <PromptInput.TextArea aria-label="指示" placeholder={placeholder} />
            </PromptInput.Content>
            <PromptInput.Toolbar>
              <PromptInput.ToolbarEnd>
                <PromptInput.Send aria-label={running ? '止める' : '送る'} />
              </PromptInput.ToolbarEnd>
            </PromptInput.Toolbar>
          </PromptInput.Shell>
        </PromptInput>
      </div>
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
  if (item.kind === 'info') return <p role="status" className="rounded-lg bg-surface-secondary px-3 py-2 text-sm">✓ {item.text}</p>;
  if (item.kind === 'notice') return <p className="text-sm break-all text-danger">{item.text}</p>;
  // 細かい操作は出さない。許可を聞かれたときだけは、答えられるように出す
  return item.ask ? <ToolRow item={item} /> : null;
}
