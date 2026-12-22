import { CircleCheckFill, CircleXmarkFill } from '@gravity-ui/icons';
import { Stepper } from '@heroui-pro/react/stepper';
import { Alert, AlertDialog, Button, ComboBox, Description, Drawer, Input, Label, ListBox, Radio, RadioGroup, Spinner, TextField } from '@heroui/react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect, useState } from 'react';
import type { Lesson, Published } from './useLesson';

type PublishState = { repo: string | null; changes: { label: string; before: string; after: string }[]; commits: string[]; published: Published | null };
const STAGES = ['アカウント', 'リポジトリ', '設定', 'プッシュ'];
const PUSHING = ['サイトを組み立てています', 'GitHub に送っています', '開けるようになるのを待っています'];
const LOGIN = 'gh auth login -s workflow';

/** 公開。アカウント → リポジトリ → 設定の変更 → プッシュを、1 段ずつ確かめて進める */
export function Publish({ lesson, isOpen, onOpenChange }: { lesson: Lesson; isOpen: boolean; onOpenChange: (open: boolean) => void }) {
  const [state, setState] = useState<PublishState | null>(null);
  const [stage, setStage] = useState(0);
  const [accounts, setAccounts] = useState<string[] | null>(null);
  const [owner, setOwner] = useState('');
  const [name, setName] = useState(`handson-${lesson.id.slice(7)}`);
  const [visibility, setVisibility] = useState('public');
  const [check, setCheck] = useState<{ ok: boolean; text: string } | null>(null); // null は調べている途中
  const [tries, setTries] = useState(0);
  const [doing, setDoing] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState<Published | null>(null);
  const [asking, setAsking] = useState(false);
  const [stopped, setStopped] = useState(false);
  const valid = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/.test(name) && !/\.github\.io$/i.test(name);
  const ownerValid = isOwner(owner);

  async function work(label: string, job: () => Promise<void>) {
    setError('');
    setStopped(false);
    setDoing(label);
    try {
      await job();
    } catch (e) {
      setError(String(e));
    } finally {
      setDoing('');
    }
  }
  const read = async () => {
    const now = await invoke<PublishState>('publish_state', { id: lesson.id });
    setState(now);
    return now;
  };
  const findAccounts = async () => {
    setAccounts(null);
    const found = await invoke<string[]>('publish_accounts').catch((): string[] => []);
    setAccounts(found);
    setOwner((old) => (found.includes(old) ? old : (found[0] ?? '')));
  };
  // 開くたびに、どこまで済んでいるかを教材の git から読む
  useEffect(() => {
    if (!isOpen || doing) return;
    setDone(null);
    void work('調べています', async () => {
      const now = await read();
      setStage(!now.repo ? 0 : now.changes.length ? 2 : 3);
      if (!now.repo) await findAccounts();
    });
  }, [isOpen]);

  // 入力が止まって少したってから、そのアカウントにその名前で作れるかを GitHub に聞く
  useEffect(() => {
    setCheck(null);
    if (!isOpen || stage !== 1 || !valid) return;
    let old = false;
    const timer = setTimeout(() => {
      invoke('publish_check', { owner, name })
        .then(() => ({ ok: true, text: `${owner} に、この名前で作れます` }))
        .catch((e) => ({ ok: false, text: String(e) }))
        .then((result) => old || setCheck(result));
    }, 800);
    return () => {
      old = true;
      clearTimeout(timer);
    };
  }, [isOpen, stage, owner, name, valid, tries]);

  const createRepo = () =>
    work('リポジトリを作っています', async () => {
      await invoke('publish_repo', { id: lesson.id, owner, name, private: visibility === 'private' });
      const now = await read();
      setStage(now.changes.length ? 2 : 3);
    });
  const changeSettings = () =>
    work('設定を変えて、サイトを作り直しています', async () => {
      await invoke('publish_settings', { id: lesson.id });
      await read();
      setStage(3);
    });
  const push = () =>
    work(PUSHING[0], async () => {
      const stop = await listen<number>('publish-step', (e) => setDoing(PUSHING[e.payload]));
      try {
        setDone(await invoke<Published>('publish_push', { id: lesson.id }));
      } finally {
        stop();
        await read(); // 送れたところまでを、送る変更の一覧に反映する
      }
    });

  const stopSite = () =>
    work('公開を止めています', async () => {
      await invoke('publish_stop', { id: lesson.id });
      setDone(null);
      await read();
      setStopped(true);
    });

  return (
    <Drawer.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Drawer.Content placement="right">
        <Drawer.Dialog>
          <Drawer.CloseTrigger aria-label="閉じる" />
          <Drawer.Header>
            <Drawer.Heading>{done ? '公開しました' : 'GitHub Pages に公開'}</Drawer.Heading>
          </Drawer.Header>
          <Drawer.Body className="flex flex-col gap-5">
            <Stepper currentStep={done ? STAGES.length : stage} aria-label="公開の段階">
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
            {error && (
              <Alert status="danger">
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>{STAGES[stage]}の段階で止まりました</Alert.Title>
                  <Alert.Description className="break-all">{error}</Alert.Description>
                </Alert.Content>
              </Alert>
            )}
            {doing ? (
              <div role="status" className="flex items-center gap-3 py-6">
                <Spinner size="sm" />
                <span>
                  {doing}
                  {PUSHING.includes(doing) && <span className="block text-sm text-muted">1〜2 分かかります。閉じても、公開は続きます</span>}
                </span>
              </div>
            ) : done ? (
              <>
                <p className="rounded-xl bg-surface-secondary p-4 font-bold break-all">{done.url}</p>
                <Button fullWidth onPress={() => void invoke('open_url', { url: done.url })}>サイトを開く</Button>
                <Button fullWidth variant="outline" onPress={() => void navigator.clipboard.writeText(done.url)}>
                  URL をコピー
                </Button>
                <Button fullWidth variant="outline" onPress={() => void invoke('open_url', { url: done.repo })}>
                  GitHub で見る
                </Button>
                <Button fullWidth variant="danger-soft" onPress={() => setAsking(true)}>
                  公開を止める
                </Button>
              </>
            ) : !state ? null : stage === 0 ? (
              accounts?.length ? (
                <>
                  <AccountField accounts={accounts} owner={owner} setOwner={setOwner} label="どのアカウントに公開しますか？" />
                  <Button fullWidth isDisabled={!ownerValid} onPress={() => setStage(1)}>
                    次へ
                  </Button>
                </>
              ) : (
                <>
                  <p>GitHub にログインしていません。ターミナルで次を実行して、ログインしてください。</p>
                  <code className="rounded-lg bg-surface-secondary p-3 text-sm">{LOGIN}</code>
                  <Button fullWidth variant="outline" onPress={() => void navigator.clipboard.writeText(LOGIN)}>
                    コピー
                  </Button>
                  <Button fullWidth onPress={() => void work('調べています', findAccounts)}>もう一度調べる</Button>
                </>
              )
            ) : stage === 1 ? (
              <>
                <TextField value={name} onChange={setName} isInvalid={!valid}>
                  <Label>リポジトリ名</Label>
                  <Input />
                  <span className="text-sm text-muted">{valid ? `github.com/${owner}/${name}` : '半角の英数字と - _ . が使えます'}</span>
                </TextField>
                {valid && (
                  <div role="status" className={`flex items-start gap-2 text-sm ${check ? (check.ok ? 'text-success' : 'text-danger') : 'text-muted'}`}>
                    {check ? check.ok ? <CircleCheckFill className="mt-0.5 flex-none" aria-hidden /> : <CircleXmarkFill className="mt-0.5 flex-none" aria-hidden /> : <Spinner size="sm" />}
                    <span className="min-w-0 flex-1 break-words">{check ? check.text : '作れるかを調べています'}</span>
                    {check && !check.ok && (
                      <Button size="sm" variant="outline" onPress={() => setTries(tries + 1)}>
                        調べ直す
                      </Button>
                    )}
                  </div>
                )}
                <RadioGroup variant="secondary" value={visibility} onChange={setVisibility}>
                  <Label>公開範囲</Label>
                  <Choice value="public" title="公開" about="だれでもリポジトリとサイトを見られる" />
                  <Choice value="private" title="非公開" about="リポジトリは自分だけ。Pages には有料プランが必要で、サイトはだれでも見られる" />
                </RadioGroup>
                <Button fullWidth isDisabled={!valid || !check?.ok} onPress={() => void createRepo()}>
                  リポジトリを作る
                </Button>
                <Button fullWidth variant="ghost" onPress={() => setStage(0)}>
                  戻る
                </Button>
                <p className="text-sm text-muted">GitHub に空のリポジトリができます。教材はまだ送りません</p>
              </>
            ) : stage === 2 ? (
              <>
                <p>{state.repo} に合わせて、教材の設定を変えます。</p>
                <dl className="flex flex-col gap-4 rounded-xl border border-separator p-4">
                  {state.changes.map((c) => (
                    <div key={c.label}>
                      <dt className="font-bold">{c.label}</dt>
                      <dd className="text-sm break-all text-muted line-through">{c.before}</dd>
                      <dd className="text-sm break-all">{c.after}</dd>
                    </div>
                  ))}
                </dl>
                <Button fullWidth onPress={() => void changeSettings()}>設定を変える</Button>
              </>
            ) : (
              <>
                {stopped && (
                  <Alert status="success">
                    <Alert.Indicator />
                    <Alert.Content>
                      <Alert.Title>公開を止めました</Alert.Title>
                      <Alert.Description>もう一度プッシュすると、同じ URL で公開し直せます</Alert.Description>
                    </Alert.Content>
                  </Alert>
                )}
                {state.published && (
                  <div className="flex flex-col gap-3 rounded-xl bg-surface-secondary p-4">
                    <span className="text-sm text-muted">公開中</span>
                    <strong className="break-all">{state.published.url}</strong>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onPress={() => void invoke('open_url', { url: state.published!.url })}>
                        サイトを開く
                      </Button>
                      <Button size="sm" variant="danger-soft" onPress={() => setAsking(true)}>
                        公開を止める
                      </Button>
                    </div>
                  </div>
                )}
                <p>
                  <strong className="break-all">{state.repo}</strong> に、教材とサイトを送ります。
                  {!state.published && '送ると、サイトがだれでも見られるようになります。'}
                </p>
                <div>
                  <h3 className="mb-2 font-bold">送る変更（{state.commits.length}）</h3>
                  <ul className="flex max-h-60 flex-col gap-1 overflow-auto rounded-xl border border-separator p-4 text-sm">
                    {state.commits.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                    {state.commits.length === 0 && <li className="text-muted">前に送ったあと、変更はありません</li>}
                  </ul>
                </div>
                <Button fullWidth onPress={() => void push()}>{state.published ? 'プッシュして更新する' : 'プッシュして公開する'}</Button>
              </>
            )}
            <AlertDialog.Backdrop isOpen={asking} onOpenChange={setAsking}>
              <AlertDialog.Container>
                <AlertDialog.Dialog>
                  <AlertDialog.Header>
                    <AlertDialog.Icon status="danger" />
                    <AlertDialog.Heading>公開を止めますか？</AlertDialog.Heading>
                  </AlertDialog.Header>
                  <AlertDialog.Body>
                    <p>サイトを開けなくなります。教材と GitHub のリポジトリは残ります。公開リポジトリの中身は、GitHub で見られるままです。</p>
                  </AlertDialog.Body>
                  <AlertDialog.Footer>
                    <Button slot="close" variant="tertiary">
                      やめる
                    </Button>
                    <Button slot="close" variant="danger" onPress={() => void stopSite()}>
                      公開を止める
                    </Button>
                  </AlertDialog.Footer>
                </AlertDialog.Dialog>
              </AlertDialog.Container>
            </AlertDialog.Backdrop>
          </Drawer.Body>
        </Drawer.Dialog>
      </Drawer.Content>
    </Drawer.Backdrop>
  );
}

// GitHub のアカウント名・組織名に使える形（英数字と -、39 文字まで）
export const isOwner = (s: string) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(s);

/**
 * 公開先のアカウント。候補は、ログインしている GitHub のアカウントと、入っている組織。
 * 候補に出ない組織（gh の利用を許可していない組織など）も、名前を打てば選べる
 */
export function AccountField({ accounts, owner, setOwner, label }: { accounts: string[]; owner: string; setOwner: (s: string) => void; label: string }) {
  return (
    <ComboBox
      fullWidth
      allowsCustomValue
      menuTrigger="focus"
      inputValue={owner}
      onInputChange={(v) => setOwner(v.trim())}
      onSelectionChange={(key) => key != null && setOwner(String(key))}
      defaultItems={accounts.map((a, i) => ({ id: a, about: i ? '組織' : '自分のアカウント' }))}
    >
      <Label>{label}</Label>
      <ComboBox.InputGroup>
        <Input placeholder="アカウント名か組織名" />
        <ComboBox.Trigger />
      </ComboBox.InputGroup>
      {isOwner(owner) || !owner ? <Description>候補から選ぶか、名前を打ってください</Description> : <Description className="text-danger">英数字と - だけの名前です</Description>}
      <ComboBox.Popover>
        <ListBox>
          {(a: { id: string; about: string }) => (
            <ListBox.Item id={a.id} textValue={a.id}>
              <span>
                <strong className="block">{a.id}</strong>
                <span className="text-sm text-muted">{a.about}</span>
              </span>
            </ListBox.Item>
          )}
        </ListBox>
      </ComboBox.Popover>
    </ComboBox>
  );
}

export function Choice({ value, title, about }: { value: string; title: string; about: string }) {
  return (
    <Radio value={value}>
      <Radio.Content>
        <Radio.Control>
          <Radio.Indicator />
        </Radio.Control>
        <span>
          <strong className="block">{title}</strong>
          <span className="text-sm text-muted">{about}</span>
        </span>
      </Radio.Content>
    </Radio>
  );
}
