// 教材 1 つ分の状態。Claude との会話、進み具合、プレビューをまとめる。
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { request, resume, type Form } from './form';
import { message, useChat } from './useChat';

export type Published = { url: string; repo: string };
export type Lesson = { id: string; dir: string; title: string | null; built: boolean; meta: { form?: Form; published?: Published; archived?: boolean } };
type Preview = { url: string; version: number; title: string | null };

export function useLesson() {
  const chat = useChat('lesson');
  const { setRunning, setError } = chat;
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [creating, setCreating] = useState(false); // いまの番が、教材を作る番か（直す番なら false）

  /** 自分のルールを渡してから指示を送り、終わったら、承諾をもらった新しいルールを受け取る */
  async function say(target: Lesson, shown: string, prompt: string): Promise<boolean> {
    setRunning(true);
    await invoke('rules_give', { id: target.id }).catch((e) => chat.say('notice', `ルールを渡せませんでした。${message(e)}`));
    const ok = await chat.turn(target.dir, shown, prompt);
    try {
      const { titles, problem } = await invoke<{ titles: string[]; problem: string | null }>('rules_take', { id: target.id });
      for (const title of titles) chat.say('info', `ルール「${title}」を保存しました`);
      if (problem) chat.say('notice', `この PC には保存しましたが、GitHub には送れませんでした。「ルール」の画面で、もう一度保存してください。${problem}`);
    } catch (e) {
      chat.say('notice', `ルールを保存できませんでした。${message(e)}`);
    }
    return ok;
  }

  async function open(next: Lesson | null) {
    // 同じ教材を開き直したときは、会話を続けられるように残す
    if (next && next.id === lesson?.id) return setLesson(next);
    await chat.reset();
    setPreview(null);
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
      return finish(made, await say(made, form.topic, request(form, made.id)));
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
    const prompt = chat.isOpen() ? text : resume(`${text}${form ? `\n\n元の指示:\n${request(form, lesson.id)}` : ''}`);
    return finish(lesson, await say(lesson, '続きから作り直す', prompt));
  }

  const send = (text: string) => {
    if (!lesson) return;
    setCreating(false);
    return say(lesson, text, chat.isOpen() ? text : resume(text));
  };

  useEffect(() => {
    if (!lesson) return;
    const check = async () => {
      const p = await invoke<Preview | null>('preview', { id: lesson.id });
      setPreview((old) => (p && (p.version !== old?.version || p.url !== old?.url || p.title !== old?.title) ? p : old));
    };
    void check();
    const t = setInterval(() => void check(), 2000);
    return () => clearInterval(t);
  }, [lesson]);

  return { ...chat, lesson, preview, creating, open, create, retry, send };
}
export type LessonState = ReturnType<typeof useLesson>;
