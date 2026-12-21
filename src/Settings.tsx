import { Button, Card } from '@heroui/react';
import { Rows, type Check } from './Doctor';
import { FolderField } from './FolderField';

/** 項目ごとに出すもの。名前は doctor.rs の検査の名前 */
const GROUPS: [title: string, names: string[]][] = [
  ['実行環境', ['Node.js', 'pnpm', 'Docker', 'Python と openpyxl']],
  ['AI エージェント', ['エージェント']],
  ['バージョン管理', ['git']],
  ['GitHub', ['GitHub CLI（gh）', 'GitHub アカウント']],
];

export function Settings({ checks, busy, onRetry, onMoved }: { checks: Check[] | null; busy: boolean; onRetry: () => void; onMoved: () => void }) {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">設定</h1>
        <Button variant="outline" isDisabled={!checks} onPress={onRetry}>
          もう一度調べる
        </Button>
      </div>
      <section>
        <h2 className="mb-2 font-bold">保存場所</h2>
        <FolderField action="変える" busy={busy} done="変えました。前の場所の教材は、そのまま残っています" onDone={onMoved} />
      </section>
      {GROUPS.map(([title, names]) => (
        <section key={title}>
          <h2 className="mb-2 font-bold">{title}</h2>
          {checks ? <Rows checks={checks.filter((c) => names.includes(c.name))} /> : <Card className="text-sm text-muted">調べています</Card>}
        </section>
      ))}
    </main>
  );
}
