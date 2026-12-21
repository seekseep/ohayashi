import { Button } from '@heroui/react';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { Creating } from './Creating';
import { Doctor, DoctorButton, worst, type Check } from './Doctor';
import { EMPTY, type Form } from './form';
import { FirstFolder, type Root } from './FolderField';
import { Home } from './Home';
import { Settings } from './Settings';
import { useLesson } from './useLesson';
import { Wizard } from './Wizard';
import { Work } from './Work';

type Screen = 'loading' | 'first' | 'home' | 'doctor' | 'wizard' | 'creating' | 'work' | 'settings';

export function App() {
  const [screen, setScreen] = useState<Screen>('loading');
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const state = useLesson();

  async function examine() {
    setChecks(null);
    const found = await invoke<Check[]>('doctor');
    setChecks(found);
    return found;
  }
  /** 直さないと作れないものがあれば、起動したときにドクターを開く */
  const begin = () => {
    setScreen('home');
    void examine().then((found) => worst(found) === 'error' && setScreen('doctor'));
  };
  useEffect(() => {
    // はじめてのとき（保存先を決めていないとき）は、先に保存先を確かめる
    void invoke<Root>('get_root').then((root) => (root.chosen ? begin() : setScreen('first')));
  }, []);

  const after = (ok: boolean) => ok && setScreen((now) => (now === 'creating' ? 'work' : now));
  const nav = (to: Screen, label: string) => (
    <Button variant={screen === to ? 'secondary' : 'ghost'} size="sm" aria-current={screen === to ? 'page' : undefined} onPress={() => setScreen(to)}>
      {label}
    </Button>
  );

  return (
    <div className="flex h-full flex-col">
      {/* サイトエディターは、戻るボタンとドクターを自分の帯に持つ */}
      {!['work', 'first', 'loading'].includes(screen) && (
      <header className="flex h-14 flex-none items-center gap-2 border-b border-separator px-5">
        <strong className="mr-4 text-lg">おはやし</strong>
        <nav className="flex gap-1">
          {nav('home', 'ホーム')}
          {nav('settings', '設定')}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          {state.lesson && screen !== 'creating' && (
            <Button size="sm" variant="secondary" onPress={() => setScreen((state.running ? state.creating : !state.preview) ? 'creating' : 'work')}>
              {state.running ? '作業中の教材を見る' : '教材に戻る'}
            </Button>
          )}
          <DoctorButton checks={checks} onPress={() => setScreen('doctor')} />
        </div>
      </header>
      )}
      <div className={`flex min-h-0 flex-1 flex-col ${screen === 'work' ? '' : 'overflow-auto'}`}>
        {screen === 'first' && <FirstFolder onDone={begin} />}
        {screen === 'doctor' && <Doctor checks={checks} onRetry={() => void examine()} />}
        {screen === 'home' && (
          <Home
            running={state.running ? state.lesson?.id : undefined}
            busy={state.running}
            onNew={() => {
              setForm(EMPTY);
              setScreen('wizard');
            }}
            onDelete={async (l) => {
              // 開いたままだと、Claude がフォルダを使っていて消せない
              if (state.lesson?.id === l.id) await state.open(null);
              await invoke('delete_lesson', { id: l.id });
            }}
            onOpen={(l) => {
              if (!state.running) void state.open(l);
              setScreen(state.running ? (state.creating ? 'creating' : 'work') : l.built ? 'work' : 'creating');
            }}
          />
        )}
        {screen === 'wizard' && (
          <Wizard
            form={form}
            setForm={setForm}
            blocked={!checks || worst(checks) === 'error'}
            onDoctor={() => setScreen('doctor')}
            onCreate={() => {
              setScreen('creating');
              void state.create(form).then(after);
            }}
          />
        )}
        {screen === 'creating' && (
          <Creating
            state={state}
            onRetry={() => void state.retry().then(after)}
            onBack={() => {
              setForm({ ...form, ...state.lesson?.meta.form });
              setScreen('wizard');
            }}
          />
        )}
        {screen === 'work' && <Work
            key={state.lesson?.id}
            state={state}
            onHome={() => setScreen('home')}
            doctor={<DoctorButton checks={checks} onPress={() => setScreen('doctor')} />}
          />}
        {screen === 'settings' && (
          <Settings
            checks={checks}
            busy={state.running}
            onRetry={() => void examine()}
            onMoved={() => {
              void state.open(null);
              void examine();
            }}
          />
        )}
      </div>
    </div>
  );
}
