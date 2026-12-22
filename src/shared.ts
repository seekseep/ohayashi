// 「新しく作る」・作成中の様子・「設定」は別のウィンドウで開く。中身のもとは主のウィンドウが持ち、イベントで渡す。
import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { useEffect, useRef, useState } from 'react';
import type { Check } from './Doctor';
import type { Form } from './form';

export type Section = 'ドクター' | 'ルール' | '保存場所' | '実行環境' | 'AI エージェント' | 'バージョン管理' | 'GitHub';
export type Shared = {
  checks: Check[] | null;
  /** 教材を作っているか直している。いまは 1 本ずつしか動かせない */
  busy: boolean;
  /** ウィザードを開いたときに入れておく内容 */
  form: Form;
  /** 作っている教材の様子。小さなウィンドウに出す */
  work: { title: string; lines: string[]; running: boolean; elapsed: number; error: string | null; built: boolean };
  /** 設定で最初に見せる項目。同じ項目を開き直しても伝わるよう、番号を付ける */
  section: { name: Section; key: number };
};

/** 別のウィンドウから、主のウィンドウに頼むこと */
export type Order = { do: 'create'; form: Form } | { do: 'examine' } | { do: 'moved' } | { do: 'doctor' } | { do: 'stop' } | { do: 'retry' };
export const order = (o: Order) => emit('order', o);

export const openWindow = (name: 'main' | 'wizard' | 'settings' | 'progress') => invoke('open_window', { name });
export const closeWindow = () => invoke('close_window');

/** 主のウィンドウ側。変わるたびと、開いたウィンドウに聞かれたときに渡す */
export function useShare(value: Shared, onOrder: (o: Order) => void) {
  // 聞き続けたまま、いつも最新の値と手順を使う
  const now = useRef({ value, onOrder });
  now.current = { value, onOrder };
  useEffect(() => void emit('shared', value), [value.checks, value.busy, value.form, value.section, JSON.stringify(value.work)]);
  useEffect(() => {
    const stop = [listen('hello', () => void emit('shared', now.current.value)), listen<Order>('order', (e) => now.current.onOrder(e.payload))];
    return () => stop.forEach((s) => void s.then((f) => f()));
  }, []);
}

/** 開いたウィンドウ側 */
export function useShared() {
  const [value, setValue] = useState<Shared | null>(null);
  useEffect(() => {
    const stop = listen<Shared>('shared', (e) => setValue(e.payload));
    void stop.then(() => emit('hello'));
    return () => void stop.then((f) => f());
  }, []);
  return value;
}
