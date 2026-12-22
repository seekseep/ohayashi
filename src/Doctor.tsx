import { Button, Card } from '@heroui/react';
import { invoke } from '@tauri-apps/api/core';

export type Check = { name: string; why: string; required: boolean; level: 'ok' | 'warn' | 'error'; value: string; fix: string; url: string };
type Level = Check['level'];

export const worst = (checks: Check[]): Level =>
  checks.some((c) => c.level === 'error') ? 'error' : checks.some((c) => c.level === 'warn') ? 'warn' : 'ok';

const LOOK: Record<Level, [mark: string, name: string, className: string]> = {
  ok: ['✓', '問題なし', 'bg-success text-success-foreground'],
  warn: ['!', '注意', 'bg-warning text-warning-foreground'],
  error: ['×', 'エラー', 'bg-danger text-danger-foreground'],
};

export function Mark({ level }: { level: Level }) {
  const [mark, name, look] = LOOK[level];
  return (
    <span role="img" aria-label={name} className={`grid size-6 flex-none place-items-center rounded-full text-sm font-bold ${look}`}>
      {mark}
    </span>
  );
}

export function Doctor({ checks, onRetry }: { checks: Check[] | null; onRetry: () => void }) {
  const need = (checks ?? []).filter((c) => c.level !== 'ok').sort((a, b) => Number(b.level === 'error') - Number(a.level === 'error'));
  const fine = (checks ?? []).filter((c) => c.level === 'ok');
  return (
    <div>
      <div className="flex items-start gap-4">
        <div className="flex-1">
          <h1 className="text-xl font-bold">
            {!checks ? '調べています' : need.length ? `対応が必要なものが ${need.length} 件あります` : 'すべてそろっています'}
          </h1>
          <p className="mt-1 text-muted">
            {!checks
              ? '20 秒ほどかかることがあります'
              : worst(checks) === 'error'
                ? '× は、直さないと教材を作れません。! は、使うテーマや公開のときだけ要ります'
                : need.length
                  ? 'いまのままでも教材は作れます。! は、使うテーマや公開のときだけ要ります'
                  : 'このまま教材を作れます'}
          </p>
        </div>
        <Button variant="outline" isDisabled={!checks} onPress={onRetry}>
          もう一度調べる
        </Button>
      </div>
      {need.length > 0 && <List title={`対応が必要（${need.length}）`} checks={need} />}
      {fine.length > 0 && <List title={`問題なし（${fine.length}）`} checks={fine} />}
    </div>
  );
}

function List({ title, checks }: { title: string; checks: Check[] }) {
  return (
    <section className="mt-6">
      <h2 className="mb-2 font-bold">{title}</h2>
      <Rows checks={checks} />
    </section>
  );
}

/** 調べた結果の一覧。設定でも使う */
export function Rows({ checks }: { checks: Check[] }) {
  return (
    <Card className="gap-0 py-1">
      <ul className="divide-y divide-separator">
        {checks.map((c) => (
          <li key={c.name} className="flex items-center gap-4 py-3">
            <Mark level={c.level} />
            <div className="min-w-0 flex-1">
              <strong>{c.name}</strong>
              <span className="ml-3 text-sm text-muted">{c.why}</span>
              {c.level !== 'ok' && <p className="mt-1 text-sm">{c.fix}</p>}
            </div>
            <span className="text-right text-sm">{c.value}</span>
            {c.level !== 'ok' && c.url && (
              <Button size="sm" variant="outline" onPress={() => void invoke('open_url', { url: c.url })}>
                ページを開く
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
