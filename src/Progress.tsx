import { Button } from '@heroui/react';
import { closeWindow, openWindow, order, useShared } from './shared';
import { clock } from './useChat';

/** 教材を作っているあいだ、やっていることを文字で出す小さなウィンドウ */
export function ProgressWindow() {
  const work = useShared()?.work;
  if (!work) return null;
  const { title, lines, running, elapsed, error, built } = work;
  return (
    <main className="flex h-full flex-col gap-2 bg-surface p-4 text-sm">
      <h1 className="flex-none truncate font-bold">{title}</h1>
      {/* 新しい文を下に出し、入りきらない古い文は上に隠す */}
      <div role="log" className="flex min-h-0 flex-1 flex-col justify-end gap-1 overflow-hidden">
        {running || !built ? (
          lines.map((l, i) => (
            <p key={i} className={i < lines.length - 1 ? 'text-muted' : ''}>
              {l}
            </p>
          ))
        ) : (
          <p>できました</p>
        )}
        {!running && !built && <p className={error ? 'break-all text-danger' : ''}>{error ?? '仕上がりを確かめています'}</p>}
      </div>
      <div className="flex flex-none items-center justify-between">
        <span className="text-xs text-muted">{running ? `作業中・${clock(elapsed)}` : ''}</span>
        {running ? (
          <Button size="sm" variant="outline" onPress={() => void order({ do: 'stop' })}>
            止める
          </Button>
        ) : built ? (
          <Button size="sm" onPress={() => void openWindow('main').then(closeWindow)}>
            教材を見る
          </Button>
        ) : (
          error && (
            <Button size="sm" onPress={() => void order({ do: 'retry' })}>
              続きから作り直す
            </Button>
          )
        )}
      </div>
    </main>
  );
}
