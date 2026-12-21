import { CheckboxButtonGroup } from '@heroui-pro/react/checkbox-button-group';
import { PromptSuggestion } from '@heroui-pro/react/prompt-suggestion';
import { RadioButtonGroup } from '@heroui-pro/react/radio-button-group';
import { Stepper } from '@heroui-pro/react/stepper';
import { Alert, Button, Card, Label, NumberField, Slider, Switch, TextArea } from '@heroui/react';
import { useState, type ReactNode } from 'react';
import { hasStackStep, LEARNER, OS, summary, TECH, THEMES, topicsFor, WEB_DEFAULT, type Form, type Theme } from './form';

type Props = { form: Form; setForm: (f: Form) => void; blocked: boolean; onCreate: () => void; onDoctor: () => void };

export function Wizard({ form, setForm, blocked, onCreate, onDoctor }: Props) {
  const [name, setName] = useState('テーマ');
  const [suggested, setSuggested] = useState('');
  const steps = ['テーマ', ...(hasStackStep(form.theme) ? ['構成'] : []), '題材', '時間', '対象者', '確認'];
  const at = steps.indexOf(name);
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });
  const ready = name === 'テーマ' ? form.theme !== null && form.os.length > 0 : name === '題材' ? form.topic.trim() !== '' : true;

  // テーマや技術が変わったら、題材は新しい文例の 1 つ目にする。自分で書いた文はそのまま残す
  const move = (to: string) => {
    if (to === '題材' && (!form.topic || form.topic === suggested)) {
      const first = topicsFor(form)[0] ?? '';
      setSuggested(first);
      set({ topic: first });
    }
    setName(to);
  };

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col p-8">
      <Stepper currentStep={at} aria-label="入力の進み具合">
        {steps.map((s) => (
          <Stepper.Step key={s}>
            <Stepper.Indicator />
            <Stepper.Content>
              <Stepper.Title>{s}</Stepper.Title>
            </Stepper.Content>
            <Stepper.Separator />
          </Stepper.Step>
        ))}
      </Stepper>
      <div className="flex flex-1 flex-col gap-5 py-6">
        {name === 'テーマ' && <ThemeStep form={form} set={set} />}
        {name === '構成' && <StackStep form={form} set={set} />}
        {name === '題材' && <TopicStep form={form} set={set} onPick={setSuggested} />}
        {name === '時間' && <HoursStep form={form} set={set} />}
        {name === '対象者' && <LearnerStep form={form} set={set} />}
        {name === '確認' && (
          <>
            <Head title="この内容で作ります" />
            <Card className="gap-0 py-1">
              <dl className="divide-y divide-separator">
                {summary(form).map(([step, label, value]) => (
                  <div key={label} className="flex items-center gap-4 py-3">
                    <dt className="w-20 flex-none text-sm text-muted">{label}</dt>
                    <dd className="min-w-0 flex-1 break-words">{value}</dd>
                    <Button size="sm" variant="outline" aria-label={`${label}を直す`} onPress={() => setName(step)}>
                      直す
                    </Button>
                  </div>
                ))}
              </dl>
            </Card>
            {blocked && (
              <Alert status="danger">
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>足りないものがあるので、まだ作れません</Alert.Title>
                  <Alert.Description>ドクターで直し方を見てください</Alert.Description>
                </Alert.Content>
                <Button size="sm" onPress={onDoctor}>
                  ドクターを開く
                </Button>
              </Alert>
            )}
          </>
        )}
      </div>
      <div className="flex justify-between">
        {at > 0 ? (
          <Button variant="outline" size="lg" onPress={() => setName(steps[at - 1])}>
            戻る
          </Button>
        ) : (
          <span />
        )}
        {name === '確認' ? (
          <Button size="lg" isDisabled={blocked} onPress={onCreate}>
            作る
          </Button>
        ) : (
          <Button size="lg" isDisabled={!ready} onPress={() => move(steps[at + 1])}>
            {steps[at + 1] === '確認' ? '確認へ' : '次へ'}
          </Button>
        )}
      </div>
    </main>
  );
}

type StepProps = { form: Form; set: (patch: Partial<Form>) => void };

function Head({ title, help }: { title: string; help?: string }) {
  return (
    <div>
      <h1 className="text-2xl font-bold">{title}</h1>
      {help && <p className="mt-1 text-muted">{help}</p>}
    </div>
  );
}

function ThemeStep({ form, set }: StepProps) {
  const pick = (theme: Theme) => set({ theme, tech: theme === 'web' ? WEB_DEFAULT : [], techNote: '', gas: false });
  return (
    <>
      <Head title="どのハンズオンを作りますか？" help="1 つ選んでください" />
      <RadioButtonGroup aria-label="テーマ" layout="grid" className="grid-cols-4" value={form.theme} onChange={(v) => pick(v as Theme)}>
        {THEMES.map((t) => (
          <RadioButtonGroup.Item key={t.id} value={t.id} className="h-full items-start">
            <RadioButtonGroup.ItemContent>
              <strong className="pr-5">{t.name}</strong>
              <span className="text-xs text-muted">{t.tool}</span>
              <span className="mt-2 text-sm">{t.about}</span>
            </RadioButtonGroup.ItemContent>
            <RadioButtonGroup.Indicator />
          </RadioButtonGroup.Item>
        ))}
      </RadioButtonGroup>
      {form.theme === 'sheet' && (
        <Card>
          <Switch isSelected={form.gas} onChange={(gas) => set({ gas })}>
            <Switch.Content className="flex w-full items-center justify-between gap-4">
              <span>
                <strong className="block">スプレッドシート（Google Apps Script）も付ける</strong>
                <span className="text-sm text-muted">同じ課題を、Google スプレッドシートでも進められるようにします</span>
              </span>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
            </Switch.Content>
          </Switch>
        </Card>
      )}
      {form.theme === 'scratch' && (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>スクラッチには型がないので、技術や構成を自分で色々指定する必要があります</Alert.Title>
          </Alert.Content>
        </Alert>
      )}
      {form.theme && (
        <Row label="受講者のパソコン">
          <Checks label="受講者のパソコン" options={OS} value={form.os} onChange={(os) => set({ os: OS.filter((o) => os.includes(o)) })} />
          <span className="text-sm text-muted">{form.os.length ? '両方も選べます' : '1 つは選んでください'}</span>
        </Row>
      )}
    </>
  );
}

function StackStep({ form, set }: StepProps) {
  return (
    <>
      <Head title="使いたい技術はありますか？" help="いくつでも選べます。選ばなければ、おまかせになります" />
      <div className="flex flex-col gap-3">
        {TECH.map(([group, options]) => (
          <Row key={group} label={group}>
            <Checks
              label={group}
              options={options}
              value={form.tech.filter((t) => options.includes(t))}
              onChange={(picked) => set({ tech: TECH.flatMap(([, all]) => all.filter((t) => (all === options ? picked : form.tech).includes(t))) })}
            />
          </Row>
        ))}
      </div>
      <Area
        label="ほかに使いたい技術や、構成の希望"
        placeholder="例: 認証は Better Auth を使う。画面とサーバーは 1 つのリポジトリに入れる"
        value={form.techNote}
        onChange={(techNote) => set({ techNote })}
      />
    </>
  );
}

function TopicStep({ form, set, onPick }: StepProps & { onPick: (s: string) => void }) {
  return (
    <>
      <Head title="何を作る教材にしますか？" help="自由に書き換えられます" />
      <Area label="題材" value={form.topic} onChange={(topic) => set({ topic })} />
      <PromptSuggestion>
        <PromptSuggestion.Group label="選択肢から選ぶ（押すと、上の入力欄がその文に置き換わります）">
          <PromptSuggestion.Items className="flex-col items-stretch">
            {topicsFor(form).map((t) => (
              <PromptSuggestion.Item
                key={t}
                onPress={() => {
                  onPick(t);
                  set({ topic: t });
                }}
              >
                {t}
              </PromptSuggestion.Item>
            ))}
          </PromptSuggestion.Items>
        </PromptSuggestion.Group>
      </PromptSuggestion>
    </>
  );
}

function HoursStep({ form, set }: StepProps) {
  const change = (h: number) => Number.isFinite(h) && set({ hours: Math.min(8, Math.max(1, Math.round(h))) });
  return (
    <>
      <Head title="何時間でやりますか？" help="数字を入れるか、つまみを動かして選んでください" />
      <Card className="gap-8 p-8">
        <div className="flex items-center justify-center gap-3">
          <NumberField aria-label="時間" className="w-48" minValue={1} maxValue={8} step={1} value={form.hours} onChange={change}>
            <NumberField.Group>
              <NumberField.DecrementButton />
              <NumberField.Input className="text-center text-2xl font-bold" />
              <NumberField.IncrementButton />
            </NumberField.Group>
          </NumberField>
          時間
        </div>
        <div>
          <Slider aria-label="時間" minValue={1} maxValue={8} step={1} value={form.hours} onChange={(v) => change(Number(v))}>
            <Slider.Track>
              <Slider.Fill />
              <Slider.Thumb />
            </Slider.Track>
          </Slider>
          <div className="mt-2 flex justify-between text-sm text-muted">
            <span>1 時間</span>
            <span>8 時間</span>
          </div>
        </div>
      </Card>
    </>
  );
}

function LearnerStep({ form, set }: StepProps) {
  const groups = [
    ['age', '年齢'],
    ['level', '学習歴'],
    ['motive', 'モチベーション'],
  ] as const;
  return (
    <>
      <Head title="だれ向けの教材ですか？" help="それぞれ 1 つ選んでください" />
      {groups.map(([key, label]) => (
        <RadioButtonGroup key={key} className="flex-row flex-wrap" value={form[key]} onChange={(v) => set({ [key]: v })}>
          <Label className="w-full font-bold">{label}</Label>
          {LEARNER[key].map((s) => (
            <RadioButtonGroup.Item key={s} value={s} className="w-auto px-4 py-2">
              {s}
            </RadioButtonGroup.Item>
          ))}
        </RadioButtonGroup>
      ))}
      <Area label="ほかに伝えたいこと（なくてもよい）" placeholder="自由に書いてください" value={form.note} onChange={(note) => set({ note })} />
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4">
      <span className="w-32 flex-none text-sm font-bold">{label}</span>
      {children}
    </div>
  );
}

function Checks({ label, options, value, onChange }: { label: string; options: string[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <CheckboxButtonGroup aria-label={label} className="flex-row flex-wrap" value={value} onChange={onChange}>
      {options.map((o) => (
        <CheckboxButtonGroup.Item key={o} value={o} className="w-auto px-4 py-2">
          {o}
        </CheckboxButtonGroup.Item>
      ))}
    </CheckboxButtonGroup>
  );
}

function Area({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label className="flex flex-col gap-2">
      <span className="font-bold">{label}</span>
      <TextArea rows={3} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
