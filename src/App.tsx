import { LayoutSideContentLeft, Plus } from '@gravity-ui/icons';
import { Alert, Button, Spinner } from '@heroui/react';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState } from 'react';
import { worst, type Check } from './Doctor';
import { FirstFolder, type Root } from './FolderField';
import { EMPTY, type Form } from './form';
import { openWindow, useShare, type Section } from './shared';
import { Side, type Act } from './Side';
import { useLesson, type Lesson } from './useLesson';
import { Work, type Ask } from './Work';
import { Update } from './Update';

/** 主のウィンドウ。左の一覧から教材を選び、チャットで直しながらサイトを見る */
export function App() {
  const [screen, setScreen] = useState<'loading' | 'first' | 'main'>('loading');
  const [showSide, setShowSide] = useState(true);
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [deleting, setDeleting] = useState<string[]>([]);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [error, setError] = useState('');
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [section, setSection] = useState<{ name: Section; key: number }>({ name: 'ドクター', key: 0 });
  const state = useLesson();
  // create は await のあとに続くので、いまの値をここから読む
  const busy = useRef(false);
  busy.current = state.running;

  async function examine() {
    setChecks(null);
    const found = await invoke<Check[]>('doctor');
    setChecks(found);
    return found;
  }
  const read = async () => {
    const found = await invoke<Lesson[]>('list_lessons');
    setLessons(found);
    return found;
  };
  /** いちばん新しい教材を開く */
  const openNewest = async () => state.open((await read()).find((l) => !l.meta.archived) ?? null);
  const settings = (name: Section) => {
    setSection((s) => ({ name, key: s.key + 1 }));
    void openWindow('settings');
  };
  const wizard = (first: Form) => {
    setForm(first);
    void openWindow('wizard');
  };
  /** 直さないと作れないものがあれば、起動したときにドクターを開く */
  const begin = () => {
    setScreen('main');
    void openNewest();
    void examine().then((found) => worst(found) === 'error' && settings('ドクター'));
  };
  useEffect(() => {
    // はじめてのとき（保存先を決めていないとき）は、先に保存先を確かめる
    void invoke<Root>('get_root').then((root) => (root.chosen ? begin() : setScreen('first')));
  }, []);
  // 作り始めた・終わった・名前が変わったら、一覧を読み直す
  useEffect(() => {
    if (screen === 'main') void read();
  }, [state.lesson?.id, state.running, state.preview?.title]);

  /** 続きから作り直す。小さなウィンドウを閉じていたら、もう一度出す */
  const retry = () => {
    if (busy.current) return;
    void openWindow('progress');
    void state.retry();
  };

  const work = {
    title: state.preview?.title ?? state.lesson?.meta.form?.topic ?? '教材を用意しています',
    // 作業の合間に英語の 1 文が混ざることがある。小さなウィンドウでは出さない（チャットには残る）
    lines: state.items.filter((i) => i.kind === 'assistant' && /[ぁ-んァ-ヶ一-龠]/.test(i.text)).slice(-4).map((i) => (i as { text: string }).text),
    running: state.running,
    elapsed: state.elapsed,
    error: state.error,
    built: !!state.preview,
  };
  useShare({ checks, busy: state.running, form, work, section }, (o) => {
    if (o.do === 'stop') state.cancel();
    if (o.do === 'retry') retry();
    if (o.do === 'examine') void examine();
    if (o.do === 'doctor') settings('ドクター');
    if (o.do === 'moved') {
      void openNewest();
      void examine();
    }
    if (o.do === 'create' && !busy.current) {
      void openWindow('progress');
      void state.create(o.form);
    }
  });

  const show = async (l: Lesson) => {
    if (!state.running) await state.open(l);
  };
  async function act(l: Lesson, what: Act) {
    setError('');
    try {
      if (what === 'rename' || what === 'publish') {
        await show(l);
        setAsk({ id: l.id, what });
      }
      if (what === 'folder') await invoke('open_lesson_folder', { id: l.id });
      if (what === 'archive') await invoke('archive_lesson', { id: l.id, archived: !l.meta.archived });
      if (what === 'delete') {
        // 部品のファイルが多いので、数秒かかる。開いたままだと、Claude がフォルダを使っていて消せない
        const open = state.lesson?.id === l.id;
        setDeleting((ids) => [...ids, l.id]);
        if (open) await state.open(null);
        try {
          await invoke('delete_lesson', { id: l.id });
        } finally {
          setDeleting((ids) => ids.filter((id) => id !== l.id));
        }
        if (open && !busy.current) await openNewest();
      }
    } catch (e) {
      setError(String(e));
    }
    await read();
  }

  if (screen === 'loading') return null;
  if (screen === 'first')
    return (
      <div className="flex h-full flex-col overflow-auto bg-background">
        <FirstFolder onDone={begin} />
      </div>
    );
  const menu = !showSide && (
    <Button isIconOnly size="sm" variant="ghost" aria-label="一覧を開く" onPress={() => setShowSide(true)}>
      <LayoutSideContentLeft />
    </Button>
  );
  return (
    <div className="flex h-full bg-background">
      {showSide && (
        <Side
          lessons={lessons}
          current={state.lesson?.id}
          running={state.running ? state.lesson?.id : undefined}
          busy={state.running}
          deleting={deleting}
          checks={checks}
          onNew={() => wizard(EMPTY)}
          onOpen={(l) => void show(l)}
          onAct={(l, what) => void act(l, what)}
          onRules={() => settings('ルール')}
          onDoctor={() => settings('ドクター')}
          onSettings={() => settings('保存場所')}
          onHide={() => setShowSide(false)}
        />
      )}
      <main className="flex min-w-0 flex-1 flex-col">
        <Update />
        {error && (
          <Alert status="danger" className="flex-none rounded-none">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title className="break-all">{error}</Alert.Title>
            </Alert.Content>
            <Button size="sm" variant="ghost" onPress={() => setError('')}>
              閉じる
            </Button>
          </Alert>
        )}
        {state.lesson ? (
          <Work
            key={state.lesson.id}
            state={state}
            menu={menu}
            ask={ask?.id === state.lesson.id ? ask : null}
            onAsked={() => setAsk(null)}
            onRetry={retry}
            onBack={() => wizard({ ...EMPTY, ...state.lesson?.meta.form })}
          />
        ) : (
          <div className="relative m-2 grid flex-1 place-items-center rounded-2xl border border-separator bg-surface p-8 text-center">
            {menu && <div className="absolute top-2 left-2">{menu}</div>}
            {state.running ? (
              <p role="status" className="flex items-center gap-2 text-muted">
                <Spinner size="sm" />
                教材のフォルダを用意しています
              </p>
            ) : (
              <div className="flex flex-col items-center gap-3">
                <h1 className="text-2xl font-bold">{lessons?.some((l) => !l.meta.archived) ? '教材を選んでください' : '最初の教材を作りましょう'}</h1>
                <p className="text-muted">作りたいものを選んでいくと、Claude がハンズオン教材のサイトを作ります</p>
                {state.error && <p className="break-all text-danger">{state.error}</p>}
                <Button size="lg" onPress={() => wizard(EMPTY)}>
                  <Plus />
                  新しく作る
                </Button>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
