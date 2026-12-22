// Claude との会話 1 本分の状態。教材用（lesson）とルール用（rules）で 1 つずつ使う。
import { useEffect, useRef, useState } from 'react';
import { AcpClient, type AgentKey, type PermissionOption } from './acp';

type Text<K> = { kind: K; id: string; text: string };
export type Tool = { kind: 'tool'; id: string; title: string; status: string; ask?: { options: PermissionOption[]; answer: (id: string | null) => void } };
export type Item = Text<'user'> | Text<'assistant'> | Text<'notice'> | Text<'info'> | Tool;

export const clock = (s: number) => `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
const newId = () => crypto.randomUUID();
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function useChat(key: AgentKey) {
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const client = useRef<AcpClient | null>(null);
  const startedAt = useRef(0);

  const add = (item: Item) => setItems((xs) => [...xs, item]);
  const patchTool = (id: string, patch: Partial<Tool>) =>
    setItems((xs) => {
      if (!xs.some((x) => x.kind === 'tool' && x.id === id))
        return [...xs, { kind: 'tool', id, title: 'ツール', status: 'pending', ...patch }];
      return xs.map((x) => (x.kind === 'tool' && x.id === id ? { ...x, ...patch } : x));
    });

  function onUpdate(u: any) {
    if (u.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text') {
      setItems((xs) => {
        const last = xs.at(-1);
        if (last?.kind === 'assistant') return [...xs.slice(0, -1), { ...last, text: last.text + u.content.text }];
        return [...xs, { kind: 'assistant', id: newId(), text: u.content.text }];
      });
    } else if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
      patchTool(u.toolCallId, { ...(u.title && { title: u.title }), ...(u.status && { status: u.status }) });
    }
  }

  const onPermission = (toolCall: any, options: PermissionOption[]) =>
    new Promise<string | null>((resolve) =>
      patchTool(toolCall.toolCallId, {
        ...(toolCall.title && { title: toolCall.title }),
        ask: {
          options,
          answer: (id) => {
            patchTool(toolCall.toolCallId, { ask: undefined });
            resolve(id);
          },
        },
      }),
    );

  /** 指示を 1 つ送り、Claude の番が終わるまで待つ。最後まで進んだら true */
  async function turn(dir: string, shown: string, prompt: string): Promise<boolean> {
    add({ kind: 'user', id: newId(), text: shown });
    setRunning(true);
    setError(null);
    setElapsed(0);
    startedAt.current = Date.now();
    try {
      if (!client.current) {
        const next = new AcpClient(key, {
          onUpdate,
          onPermission,
          onExit: () => {
            client.current = null;
          },
        });
        try {
          await next.start(dir);
        } catch (e) {
          await next.stop();
          throw e;
        }
        client.current = next;
      }
      const { stopReason } = await client.current.prompt(prompt);
      if (stopReason === 'end_turn') return true;
      throw new Error(stopReason === 'cancelled' ? '止めました' : `途中で終わりました（${stopReason}）`);
    } catch (e) {
      setError(message(e));
      add({ kind: 'notice', id: newId(), text: message(e) });
      return false;
    } finally {
      setRunning(false);
      setElapsed(Math.floor((Date.now() - startedAt.current) / 1000));
    }
  }

  /** Claude を終わらせて、会話を空にする */
  async function reset() {
    await client.current?.stop();
    client.current = null;
    setItems([]);
    setError(null);
    setElapsed(0);
  }

  const say = (kind: 'info' | 'notice', text: string) => add({ kind, id: newId(), text });

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => startedAt.current && setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)), 1000);
    return () => clearInterval(t);
  }, [running]);

  return {
    items,
    running,
    setRunning,
    error,
    setError,
    elapsed,
    turn,
    reset,
    say,
    /** いまの Claude が、前のやり取りを覚えているか */
    isOpen: () => client.current !== null,
    cancel: () => void client.current?.cancel(),
  };
}
export type ChatState = ReturnType<typeof useChat>;
