import { Check } from '@gravity-ui/icons';
import { ChainOfThought, ChatConversation, ChatMessage, PromptInput, Reasoning } from '@heroui-pro/react';
import { Markdown } from '@heroui-pro/react/markdown';
import { Button } from '@heroui/react';
import { invoke } from '@tauri-apps/api/core';
import { useState, type ComponentProps } from 'react';
import { ToolRow } from './ToolRow';
import { clock, type ChatState, type Item, type Tool } from './useChat';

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
          {turns(items).map((turn, i, all) =>
            turn.kind === 'user' ? (
              <Row key={turn.item.id} item={turn.item} />
            ) : (
              <Turn key={turn.items[0].id} items={turn.items} live={running && i === all.length - 1} elapsed={elapsed} />
            ),
          )}
          {running && items.at(-1)?.kind === 'user' && <Turn items={[]} live elapsed={elapsed} />}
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

type Group = { kind: 'user'; item: Item } | { kind: 'turn'; items: Item[] };

/** 指示ごとに、そのあとの Claude の返事と操作をまとめる */
function turns(items: Item[]): Group[] {
  const out: Group[] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (item.kind === 'user') out.push({ kind: 'user', item });
    else if (last?.kind === 'turn') last.items.push(item);
    else out.push({ kind: 'turn', items: [item] });
  }
  return out;
}

/**
 * Claude の 1 回分の返事。作業中は、途中の一言を「作業の流れ」に並べて広げておく。
 * 終わったら、最後の返事だけを吹き出しで見せ、途中の一言はたたむ
 */
function Turn({ items, live, elapsed }: { items: Item[]; live: boolean; elapsed: number }) {
  const said = items.filter((x) => x.kind === 'assistant');
  const tools = items.filter((x): x is Tool => x.kind === 'tool');
  const final = live ? undefined : said.at(-1);
  const steps = final ? said.slice(0, -1) : said;
  const done = tools.filter((t) => t.status === 'completed' || t.status === 'failed').length;
  const rest = items.filter((x) => x.kind !== 'assistant' && x.kind !== 'tool');
  return (
    <>
      {(live || steps.length > 0) && (
        <Reasoning status={live ? 'streaming' : 'complete'} autoExpand={live}>
          <Reasoning.Trigger>
            <Reasoning.Label>
              {live ? `作業中・${clock(elapsed)}` : `作業の流れ（${steps.length} 件）`}
              {done > 0 && <span className="ml-2 text-muted">操作 {done} 回</span>}
            </Reasoning.Label>
            <Reasoning.Indicator />
          </Reasoning.Trigger>
          <Reasoning.Content>
            <ChainOfThought>
              {steps.map((x, i) => (
                <ChainOfThought.Step key={x.id} status={live && i === steps.length - 1 ? 'active' : 'complete'}>
                  <ChainOfThought.StepTitle>
                    <Markdown components={LINKS}>{x.kind === 'assistant' ? x.text : ''}</Markdown>
                  </ChainOfThought.StepTitle>
                </ChainOfThought.Step>
              ))}
            </ChainOfThought>
          </Reasoning.Content>
        </Reasoning>
      )}
      {final && <Row item={final} />}
      {tools.filter((t) => t.ask).map((t) => (
        <Row key={t.id} item={t} />
      ))}
      {rest.map((x) => (
        <Row key={x.id} item={x} />
      ))}
    </>
  );
}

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
        <ChatMessage.Avatar alt="Claude" fallback="C" />
        <ChatMessage.Body>
          <ChatMessage.Content>
            <Markdown components={LINKS}>{item.text}</Markdown>
          </ChatMessage.Content>
          <ChatMessage.Actions>
            <ChatMessage.Actions.Copy aria-label="コピー" onPress={() => void navigator.clipboard.writeText(item.text)} />
          </ChatMessage.Actions>
        </ChatMessage.Body>
      </ChatMessage.Assistant>
    );
  if (item.kind === 'info')
    return (
      <p role="status" className="flex items-start gap-2 rounded-lg bg-surface-secondary px-3 py-2 text-sm">
        <Check className="mt-0.5 flex-none text-success" aria-hidden />
        <span>{item.text}</span>
      </p>
    );
  if (item.kind === 'notice') return <p className="text-sm break-all text-danger">{item.text}</p>;
  // 細かい操作は出さない。許可を聞かれたときだけは、答えられるように出す
  return item.ask ? <ToolRow item={item} /> : null;
}
