import { Alert, Button, Drawer, Input, Label, RadioGroup, Spinner, TextField } from '@heroui/react';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { Choice } from './Publish';

type Props = { repo: string | null; count: number; isOpen: boolean; onOpenChange: (open: boolean) => void; onChanged: () => Promise<unknown> };
type Check = { how: 'new' | 'join' } | { problem: string };

/** ルールを GitHub のリポジトリに置く。もうあるルールのリポジトリにも、つなげる */
export function RulesGitHub({ repo, count, isOpen, onOpenChange, onChanged }: Props) {
  const [accounts, setAccounts] = useState<string[] | null>(null);
  const [owner, setOwner] = useState('');
  const [name, setName] = useState('ohayashi-rules');
  const [visibility, setVisibility] = useState('private');
  const [check, setCheck] = useState<Check | null>(null); // null は調べている途中
  const [doing, setDoing] = useState(false);
  const [error, setError] = useState('');
  const valid = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/.test(name);
  const how = check && 'how' in check ? check.how : null;

  useEffect(() => {
    if (!isOpen || repo) return;
    setError('');
    void invoke<string[]>('publish_accounts')
      .catch((): string[] => [])
      .then((found) => {
        setAccounts(found);
        setOwner((old) => (found.includes(old) ? old : (found[0] ?? '')));
      });
  }, [isOpen, repo]);
  // 入力が止まって少したってから、GitHub に聞く
  useEffect(() => {
    setCheck(null);
    if (!isOpen || repo || !owner || !valid) return;
    let old = false;
    const timer = setTimeout(() => {
      invoke<'new' | 'join'>('rules_check', { owner, name })
        .then((how): Check => ({ how }))
        .catch((e): Check => ({ problem: String(e) }))
        .then((found) => old || setCheck(found));
    }, 800);
    return () => {
      old = true;
      clearTimeout(timer);
    };
  }, [isOpen, repo, owner, name, valid]);

  async function work(command: string, args?: Record<string, unknown>) {
    setError('');
    setDoing(true);
    try {
      await invoke(command, args);
    } catch (e) {
      setError(String(e));
    } finally {
      await onChanged();
      setDoing(false);
    }
  }

  return (
    <Drawer.Backdrop isOpen={isOpen} onOpenChange={onOpenChange}>
      <Drawer.Content placement="right">
        <Drawer.Dialog>
          <Drawer.CloseTrigger aria-label="閉じる" />
          <Drawer.Header>
            <Drawer.Heading>{repo ? 'GitHub に保存しています' : 'ルールを GitHub に置く'}</Drawer.Heading>
          </Drawer.Header>
          <Drawer.Body className="flex flex-col gap-5">
            {error && (
              <Alert status="danger">
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title className="break-all">{error}</Alert.Title>
                </Alert.Content>
              </Alert>
            )}
            {doing ? (
              <div role="status" className="flex items-center gap-3 py-6">
                <Spinner size="sm" />
                GitHub とやり取りしています
              </div>
            ) : repo ? (
              <>
                <p className="rounded-xl bg-surface-secondary p-4 font-bold break-all">{repo}</p>
                <p className="text-sm text-muted">「GitHub に保存」を押すと、変えたところをここに送ります。教材のチャットで追加したルールは、自動で送ります</p>
                <Button fullWidth onPress={() => void invoke('open_url', { url: `https://github.com/${repo}` })}>
                  GitHub で見る
                </Button>
                <Button fullWidth variant="outline" onPress={() => void work('rules_disconnect')}>
                  GitHub に送るのをやめる
                </Button>
                <p className="text-sm text-muted">やめても、この PC のルールと GitHub のリポジトリは残ります</p>
              </>
            ) : !accounts ? (
              <Spinner size="sm" />
            ) : !accounts.length ? (
              <p>GitHub にログインしていません。「ドクター」の「GitHub アカウント」のとおりに、ログインしてください。</p>
            ) : (
              <>
                {accounts.length > 1 && (
                  <RadioGroup variant="secondary" value={owner} onChange={setOwner}>
                    <Label>アカウント</Label>
                    {accounts.map((a, i) => (
                      <Choice key={a} value={a} title={a} about={i ? '組織' : '自分のアカウント'} />
                    ))}
                  </RadioGroup>
                )}
                <TextField value={name} onChange={setName} isInvalid={!valid}>
                  <Label>リポジトリ名</Label>
                  <Input />
                  <span className="text-sm text-muted">{valid ? `github.com/${owner}/${name}` : '半角の英数字と - _ . が使えます'}</span>
                </TextField>
                {valid && (
                  <p role="status" className={`flex items-start gap-2 text-sm ${check ? (how ? 'text-success' : 'text-danger') : 'text-muted'}`}>
                    {check ? <span aria-hidden>{how ? '✓' : '×'}</span> : <Spinner size="sm" />}
                    <span className="min-w-0 flex-1 break-words">
                      {!check ? '使えるかを調べています' : 'problem' in check ? check.problem : how === 'new' ? 'この名前で作れます' : 'もうあるルールのリポジトリです。この PC のルールと合わせます'}
                    </span>
                  </p>
                )}
                {how !== 'join' && (
                  <RadioGroup variant="secondary" value={visibility} onChange={setVisibility}>
                    <Label>公開範囲</Label>
                    <Choice value="private" title="非公開" about="自分だけが見られる" />
                    <Choice value="public" title="公開" about="だれでもルールを読める" />
                  </RadioGroup>
                )}
                <Button fullWidth isDisabled={!valid || !how} onPress={() => void work('rules_connect', { owner, name, private: visibility === 'private' })}>
                  {how === 'join' ? 'つないで、ルールを合わせる' : 'リポジトリを作って保存する'}
                </Button>
                <p className="text-sm text-muted">いまあるルール {count} 件を送ります</p>
              </>
            )}
          </Drawer.Body>
        </Drawer.Dialog>
      </Drawer.Content>
    </Drawer.Backdrop>
  );
}
