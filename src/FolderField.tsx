import { Alert, Button, Card, Input, Label, TextField } from '@heroui/react';
import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { useEffect, useState } from 'react';

export type Root = { path: string; chosen: boolean };

/** 教材の保存先を書くか選んで決める。最初の確認と、設定で使う */
export function FolderField({ action, busy = false, done, onDone }: { action: string; busy?: boolean; done?: string; onDone: () => void }) {
  const [root, setRoot] = useState('');
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => void invoke<Root>('get_root').then((r) => setRoot(r.path)), []);
  const choose = async () => {
    const picked = await open({ directory: true, defaultPath: root, title: '教材の保存先' });
    if (picked) setRoot(picked);
  };
  const save = async () => {
    try {
      await invoke('set_root', { path: root });
      setResult(done ? { ok: true, text: done } : null);
      onDone();
    } catch (e) {
      setResult({ ok: false, text: String(e) });
    }
  };
  return (
    <Card>
      <div className="flex items-end gap-3">
        <TextField className="flex-1" value={root} onChange={setRoot}>
          <Label>フォルダ</Label>
          <Input />
        </TextField>
        <Button variant="outline" isDisabled={busy} onPress={() => void choose()}>
          参照
        </Button>
        <Button isDisabled={busy || !root.trim()} onPress={() => void save()}>
          {action}
        </Button>
      </div>
      {busy && <p className="text-sm text-muted">教材を作っているあいだは変えられません</p>}
      {result && (
        <Alert status={result.ok ? 'success' : 'danger'}>
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{result.text}</Alert.Title>
          </Alert.Content>
        </Alert>
      )}
    </Card>
  );
}

/** はじめて開いたときに、教材をどこに置くかを確かめる */
export function FirstFolder({ onDone }: { onDone: () => void }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-4 p-8">
      <strong className="text-lg">おはやし</strong>
      <h1 className="text-2xl font-bold">教材をどこに保存しますか？</h1>
      <p className="text-muted">作った教材は、このフォルダに 1 本ずつ入ります。フォルダがなければ作ります。あとから設定で変えられます</p>
      <FolderField action="ここに保存する" onDone={onDone} />
    </main>
  );
}
