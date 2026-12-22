import { Button, Card } from '@heroui/react';
import { useEffect, useState } from 'react';
import { Doctor, Mark, Rows, worst } from './Doctor';
import { FolderField } from './FolderField';
import { Rules } from './Rules';
import { order, useShared, type Section } from './shared';
import { Item } from './Side';
import { useChat } from './useChat';

/** 項目ごとに出すもの。名前は doctor.rs の検査の名前 */
const GROUPS: [title: Section, names: string[]][] = [
  ['実行環境', ['Node.js', 'pnpm', 'Docker', 'Python と openpyxl']],
  ['AI エージェント', ['エージェント']],
  ['バージョン管理', ['git']],
  ['GitHub', ['GitHub CLI（gh）', 'GitHub アカウント']],
];

/** 設定のウィンドウ。左で項目を選ぶ */
export function SettingsWindow() {
  const shared = useShared();
  const [now, setNow] = useState<Section>('ドクター');
  const rules = useChat('rules'); // ほかの項目を見ていても、整理の会話は続く
  useEffect(() => {
    if (shared) setNow(shared.section.name);
  }, [shared?.section.key]);
  if (!shared) return null;
  const { checks, busy } = shared;
  const retry = () => void order({ do: 'examine' });
  const names = GROUPS.find(([title]) => title === now)?.[1];
  return (
    <div className="flex h-full bg-background">
      <nav aria-label="設定の項目" className="flex w-48 flex-none flex-col gap-0.5 p-3">
        <Item now={now === 'ドクター'} onPress={() => setNow('ドクター')} label="ドクター" end={checks && <Mark level={worst(checks)} />}>
          ドクター
        </Item>
        {(['ルール', '保存場所', ...GROUPS.map(([title]) => title)] as Section[]).map((title) => (
          <Item key={title} now={now === title} onPress={() => setNow(title)}>
            {title}
          </Item>
        ))}
      </nav>
      {now === 'ルール' ? (
        <main className="flex min-w-0 flex-1 flex-col">
          <Rules chat={rules} />
        </main>
      ) : (
        <main className="m-3 ml-0 min-w-0 flex-1 overflow-auto rounded-2xl border border-separator bg-surface p-6">
          {now === 'ドクター' && <Doctor checks={checks} onRetry={retry} />}
          {now === '保存場所' && (
            <>
              <h1 className="mb-4 text-xl font-bold">保存場所</h1>
              <FolderField action="変える" busy={busy} done="変えました。前の場所の教材は、そのまま残っています" onDone={() => void order({ do: 'moved' })} />
            </>
          )}
          {names && (
            <>
              <div className="mb-4 flex items-center justify-between">
                <h1 className="text-xl font-bold">{now}</h1>
                <Button size="sm" variant="outline" isDisabled={!checks} onPress={retry}>
                  もう一度調べる
                </Button>
              </div>
              {checks ? <Rows checks={checks.filter((c) => names.includes(c.name))} /> : <Card className="text-sm text-muted">調べています</Card>}
            </>
          )}
        </main>
      )}
    </div>
  );
}
