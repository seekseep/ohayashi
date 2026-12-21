// 教材 1 つ分の状態。Claude との対話、進み具合、プレビューをまとめる。
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState } from 'react';
import { AcpClient, type PermissionOption } from './acp';
import { request, resume, type Form } from './form';

export type Published = { url: string; repo: string };
export type Lesson = { id: string; dir: string; title: string | null; built: boolean; meta: { form?: Form; published?: Published; archived?: boolean } };
type Preview = { url: string; version: number; title: string | null };
type Progress = { lectures: string[]; stage: number };
type Text<K> = { kind: K; id: string; text: string };
export type Tool = { kind: 'tool'; id: string; title: string; status: string; ask?: { options: PermissionOption[]; answer: (id: string | null) => void } };
export type Item = Text<'user'> | Text<'assistant'> | Text<'notice'> | Tool;

export const clock = (s: number) => `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
const newId = () => crypto.randomUUID();
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function useLesson() {
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [progress, setProgress] = useState<Progress>({ lectures: [], stage: 0 });
  const [running, setRunning] = useState(false);
  const [creating, setCreating] = useState(false); // いまの番が、教材を作る番か（直す番なら false）
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [cost, setCost] = useState<number | null>(null);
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
    } else if (u.sessionUpdate === 'usage_update' && u.cost) {
      setCost(u.cost.amount);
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
  async function turn(target: Lesson, shown: string, prompt: string): Promise<boolean> {
    add({ kind: 'user', id: newId(), text: shown });
    setRunning(true);
    setError(null);
    setElapsed(0);
    startedAt.current = Date.now();
    try {
      if (!client.current) {
        const next = new AcpClient({
          onUpdate,
          onPermission,
          onExit: () => {
            client.current = null;
          },
        });
        try {
          await next.start(target.dir);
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

  async function open(next: Lesson | null) {
    await client.current?.stop();
    client.current = null;
    setItems([]);
    setPreview(null);
    setProgress({ lectures: [], stage: 0 });
    setError(null);
    setElapsed(0);
    setCost(null);
    setLesson(next);
  }

  /** できあがったかは、Claude の返事ではなく、サイトのファイルがあるかで決める */
  async function finish(target: Lesson, ok: boolean) {
    if (!ok) return false;
    if (await invoke<Preview | null>('preview', { id: target.id })) return true;
    setError('サイトができていません。「続きから作り直す」で、残りを作れます');
    return false;
  }

  async function create(form: Form) {
    await open(null);
    setCreating(true);
    setRunning(true);
    try {
      const made = await invoke<Lesson>('create_lesson', { form });
      setLesson(made);
      return finish(made, await turn(made, form.topic, request(form, made.id)));
    } catch (e) {
      setError(message(e));
      setRunning(false);
      return false;
    }
  }

  async function retry() {
    if (!lesson) return false;
    setCreating(true);
    const form = lesson.meta.form;
    const text = '途中で止まりました。いまあるファイルを確かめて、続きから最後まで作ってください。';
    const prompt = client.current ? text : resume(`${text}${form ? `\n\n元の指示:\n${request(form, lesson.id)}` : ''}`);
    return finish(lesson, await turn(lesson, '続きから作り直す', prompt));
  }

  const send = (text: string) => {
    if (!lesson) return;
    setCreating(false);
    return turn(lesson, text, client.current ? text : resume(text));
  };

  useEffect(() => {
    if (!lesson) return;
    const check = async () => {
      const [p, g] = await Promise.all([
        invoke<Preview | null>('preview', { id: lesson.id }),
        invoke<Progress | null>('progress', { id: lesson.id }),
      ]);
      setPreview((old) => (p && (p.version !== old?.version || p.url !== old?.url || p.title !== old?.title) ? p : old));
      if (g) setProgress(g);
    };
    void check();
    const t = setInterval(() => void check(), 2000);
    return () => clearInterval(t);
  }, [lesson]);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => startedAt.current && setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)), 1000);
    return () => clearInterval(t);
  }, [running]);

  return { lesson, items, preview, progress, running, creating, error, elapsed, cost, open, create, retry, send, cancel: () => void client.current?.cancel() };
}
export type LessonState = ReturnType<typeof useLesson>;
