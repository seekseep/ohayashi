import { Stepper } from '@heroui-pro/react/stepper';
import { Alert, Button, Card, ProgressBar } from '@heroui/react';
import { ToolRow } from './ToolRow';
import { clock, type LessonState, type Tool } from './useLesson';

const STAGES = ['構成を決める', '節を書く', 'サンプルを作る', 'サイトをビルド', '完成'];

export function Creating({ state, onRetry, onBack }: { state: LessonState; onRetry: () => void; onBack: () => void }) {
  const { running, progress, items, error, elapsed, cost, lesson } = state;
  // サイトは途中でも一度できることがあるので、Claude の番が終わるまでは「完成」にしない
  const stage = Math.min(progress.stage, 3);
  const tools = items.filter((i): i is Tool => i.kind === 'tool').slice(-6);
  const said = items.findLast((i) => i.kind === 'assistant')?.text;
  return (
    <main className="flex min-h-0 flex-1 flex-col gap-4 p-8">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">{running ? '教材を作っています' : '途中で止まっています'}</h1>
          <p className="mt-1 text-muted">{lesson?.meta.form?.topic}</p>
        </div>
        {running ? (
          <Button variant="outline" onPress={state.cancel}>
            止める
          </Button>
        ) : (
          <>
            <Button variant="outline" onPress={onBack}>
              入力に戻る
            </Button>
            {lesson && <Button onPress={onRetry}>続きから作り直す</Button>}
          </>
        )}
      </div>
      <ProgressBar aria-label="進み具合" value={((stage + 0.5) / 4) * 100}>
        <ProgressBar.Track>
          <ProgressBar.Fill />
        </ProgressBar.Track>
      </ProgressBar>
      <div className="flex justify-between text-sm">
        <span>経過 {clock(elapsed)}</span>
        {cost !== null && <span className="text-muted">使用量（API 換算）${cost.toFixed(2)}</span>}
      </div>
      {!running && (
        <Alert status="danger">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title className="break-all">{error ?? 'まだ最後までできていません'}</Alert.Title>
            <Alert.Description>できたところまでは残っています</Alert.Description>
          </Alert.Content>
        </Alert>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-3 gap-4">
        <Card className="overflow-auto">
          <Stepper orientation="vertical" currentStep={stage} aria-label="段階">
            {STAGES.map((s) => (
              <Stepper.Step key={s}>
                <Stepper.Indicator />
                <Stepper.Content>
                  <Stepper.Title>{s}</Stepper.Title>
                </Stepper.Content>
                <Stepper.Separator />
              </Stepper.Step>
            ))}
          </Stepper>
        </Card>
        <Card className="overflow-auto">
          <h2 className="font-bold">できた節</h2>
          {progress.lectures.length ? (
            <ul className="divide-y divide-separator">
              {progress.lectures.map((l, i) => (
                <li key={i} className="py-3">
                  ✓ {l}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">まだありません</p>
          )}
        </Card>
        <Card className="overflow-auto">
          <h2 className="font-bold">いまやっていること</h2>
          {said && <p className="line-clamp-4 flex-none text-sm whitespace-pre-wrap">{said}</p>}
          <div className="flex flex-col gap-2">
            {tools.map((t) => (
              <ToolRow key={t.id} item={t} />
            ))}
          </div>
        </Card>
      </div>
    </main>
  );
}
