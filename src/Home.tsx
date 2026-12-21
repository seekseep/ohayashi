import { Alert, AlertDialog, Button, Card, Chip, Dropdown, Label } from '@heroui/react';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { themeName } from './form';
import type { Lesson } from './useLesson';

const nameOf = (l: Lesson) => l.title ?? l.meta.form?.topic ?? l.id;

type Props = { running?: string; busy: boolean; onNew: () => void; onOpen: (l: Lesson) => void; onDelete: (l: Lesson) => Promise<void> };

export function Home({ running, busy, onNew, onOpen, onDelete }: Props) {
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [target, setTarget] = useState<Lesson | null>(null); // 削除してよいかを聞いている教材
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState<string[]>([]);
  const [error, setError] = useState('');
  const read = () => invoke<Lesson[]>('list_lessons').then(setLessons);
  useEffect(() => void read(), []);

  async function change(job: Promise<unknown>) {
    setError('');
    await job.catch((e) => setError(String(e)));
    await read();
  }
  /** 部品のファイルが多いので、数秒かかる */
  async function remove(l: Lesson) {
    setDeleting((ids) => [...ids, l.id]);
    await change(onDelete(l));
    setDeleting((ids) => ids.filter((id) => id !== l.id));
  }
  const archived = lessons?.filter((l) => l.meta.archived) ?? [];
  const shown = showArchived ? archived : lessons?.filter((l) => !l.meta.archived);

  return (
    <main className="mx-auto w-full max-w-6xl p-8">
      <div className="mb-6 flex items-center gap-3">
        <h1 className="mr-auto text-2xl font-bold">{showArchived ? 'アーカイブ' : '自分の教材'}</h1>
        {showArchived ? (
          <Button variant="outline" onPress={() => setShowArchived(false)}>
            ← 自分の教材
          </Button>
        ) : (
          <>
            {archived.length > 0 && (
              <Button size="lg" variant="ghost" onPress={() => setShowArchived(true)}>
                アーカイブ（{archived.length}）
              </Button>
            )}
            <Button size="lg" isDisabled={busy} onPress={onNew}>
              ＋ 新しく作る
            </Button>
          </>
        )}
      </div>
      {error && (
        <Alert status="danger" className="mb-4">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title className="break-all">{error}</Alert.Title>
          </Alert.Content>
        </Alert>
      )}
      {shown?.length === 0 && <p className="text-muted">{showArchived ? 'アーカイブした教材はありません' : 'まだありません。「新しく作る」から始めてください'}</p>}
      <ul className="grid grid-cols-3 gap-4">
        {shown?.map((l) => (
          <li key={l.id}>
            <Card className="h-full">
              <div className="flex items-start gap-2">
                <h2 className="line-clamp-2 min-w-0 flex-1 font-bold">{nameOf(l)}</h2>
                <Dropdown>
                  <Button isIconOnly size="sm" variant="ghost" isDisabled={l.id === running || deleting.includes(l.id)} aria-label={`${nameOf(l)}のメニュー`}>
                    …
                  </Button>
                  <Dropdown.Popover placement="bottom end">
                    <Dropdown.Menu
                      onAction={(key) => {
                        if (key === 'archive') return void change(invoke('archive_lesson', { id: l.id, archived: !l.meta.archived }));
                        setTarget(l);
                        setAsking(true);
                      }}
                    >
                      <Dropdown.Item id="archive" textValue="アーカイブ">
                        <Label>{l.meta.archived ? '一覧に戻す' : 'アーカイブする'}</Label>
                      </Dropdown.Item>
                      <Dropdown.Item id="delete" textValue="削除" variant="danger">
                        <Label>削除する</Label>
                      </Dropdown.Item>
                    </Dropdown.Menu>
                  </Dropdown.Popover>
                </Dropdown>
              </div>
              <div className="flex gap-2">
                {l.meta.form && <Chip>{themeName(l.meta.form.theme)}</Chip>}
                <Chip>{deleting.includes(l.id) ? '削除中' : l.id === running ? '作業中' : l.meta.published ? '公開済み' : l.built ? '完成' : '途中'}</Chip>
              </div>
              <p className="text-sm text-muted">作成日 {new Date(Number(l.id.slice(7)) * 1000).toLocaleDateString('ja-JP')}</p>
              <Button className="mt-auto" variant="outline" isDisabled={(busy && l.id !== running) || deleting.includes(l.id)} aria-label={`${nameOf(l)}を開く`} onPress={() => onOpen(l)}>
                開く
              </Button>
            </Card>
          </li>
        ))}
      </ul>
      <AlertDialog.Backdrop isOpen={asking} onOpenChange={setAsking}>
        <AlertDialog.Container>
          <AlertDialog.Dialog>
            <AlertDialog.Header>
              <AlertDialog.Icon status="danger" />
              <AlertDialog.Heading>この教材を削除しますか？</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body className="flex flex-col gap-2">
              <strong>{target && nameOf(target)}</strong>
              <p>教材のフォルダを、この PC のごみ箱に移します。ごみ箱を空にするまでは戻せます。</p>
              {target?.meta.published && (
                <p className="text-danger">
                  この教材は公開中です。削除しても、サイトと GitHub のリポジトリは残ります。サイトを止めるときは、先に教材を開いて「公開」から止めてください。
                </p>
              )}
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                やめる
              </Button>
              <Button slot="close" variant="danger" onPress={() => target && void remove(target)}>
                削除する
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </main>
  );
}
