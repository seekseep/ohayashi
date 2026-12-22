import { LayoutSideContentLeft, Plus } from '@gravity-ui/icons';
import { ContextMenu } from '@heroui-pro/react/context-menu';
import { Segment } from '@heroui-pro/react/segment';
import { AlertDialog, Button, Label, SearchField, Spinner } from '@heroui/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavMark, type Check } from './Doctor';
import type { Lesson } from './useLesson';

export const nameOf = (l: Lesson) => l.title ?? l.meta.form?.topic ?? l.id;
export type Act = 'rename' | 'publish' | 'folder' | 'archive' | 'delete';

type Props = {
  lessons: Lesson[] | null;
  current?: string;
  /** Claude が動いている教材 */
  running?: string;
  busy: boolean;
  deleting: string[];
  checks: Check[] | null;
  onNew: () => void;
  onOpen: (l: Lesson) => void;
  onAct: (l: Lesson, act: Act) => void;
  onRules: () => void;
  onDoctor: () => void;
  onSettings: () => void;
  onHide: () => void;
};

/** 左の一覧。教材を選ぶ。探す欄の下で、教材とアーカイブを切り替える。下のメニューから、設定のウィンドウでルールやドクターを開く */
export function Side(p: Props) {
  const [word, setWord] = useState('');
  const [archived, setArchived] = useState(false);
  const [target, setTarget] = useState<Lesson | null>(null); // ごみ箱に入れてよいかを聞いている教材
  const [asking, setAsking] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      search.current?.focus();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);

  const old = p.lessons?.filter((l) => l.meta.archived) ?? [];
  const shown = p.lessons?.filter((l) => !!l.meta.archived === archived && nameOf(l).toLowerCase().includes(word.trim().toLowerCase()));
  const need = p.checks?.filter((c) => c.level !== 'ok').length ?? 0;
  const status = (l: Lesson) => (p.deleting.includes(l.id) ? '削除中' : l.id === p.running ? '作業中' : l.meta.published ? '公開中' : l.built ? '' : '途中');

  return (
    <nav aria-label="教材とメニュー" className="flex w-60 flex-none flex-col gap-2 border-r border-separator p-3">
      <div className="flex items-center gap-1">
        <Button className="flex-1" isDisabled={p.busy} onPress={p.onNew}>
          <Plus />
          新しく作る
        </Button>
        <Button isIconOnly variant="ghost" aria-label="一覧を閉じる" onPress={p.onHide}>
          <LayoutSideContentLeft />
        </Button>
      </div>
      <SearchField aria-label="教材を探す（Ctrl K）" value={word} onChange={setWord}>
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input ref={search} className="w-full min-w-0" placeholder="探す" />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
      <Segment aria-label="一覧に出す教材" size="sm" className="w-full" selectedKey={archived ? 'archived' : 'active'} onSelectionChange={(key) => setArchived(key === 'archived')}>
        <Segment.Item id="active" className="flex-1">
          教材
        </Segment.Item>
        <Segment.Item id="archived" className="flex-1">
          アーカイブ{old.length ? ` ${old.length}` : ''}
        </Segment.Item>
      </Segment>
      <ul className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto">
        {shown?.length === 0 && <li className="px-3 text-sm text-muted">{word ? '見つかりません' : archived ? 'アーカイブした教材はありません' : 'まだありません'}</li>}
        {shown?.map((l) => (
          <li key={l.id}>
            <ContextMenu isDisabled={p.deleting.includes(l.id)}>
              <ContextMenu.Trigger className="block w-full min-w-0">
                <Item
                  now={l.id === p.current}
                  // Claude は 1 本ずつしか動かせないので、動いているあいだは、ほかの教材に切り替えない
                  isDisabled={(p.busy && l.id !== p.running) || p.deleting.includes(l.id)}
                  title={p.busy && l.id !== p.running ? 'いまの作業が終わると開けます' : nameOf(l)}
                  onPress={() => p.onOpen(l)}
                  end={status(l)}
                >
                  {nameOf(l)}
                </Item>
              </ContextMenu.Trigger>
              <ContextMenu.Popover>
                <ContextMenu.Menu
                  aria-label={`${nameOf(l)}のメニュー`}
                  disabledKeys={[...(p.busy || !l.built ? ['rename', 'publish'] : []), ...(l.id === p.running ? ['archive', 'delete'] : [])]}
                  onAction={(key) => {
                    if (key !== 'delete') return p.onAct(l, key as Act);
                    setTarget(l);
                    setAsking(true);
                  }}
                >
                  <ContextMenu.Item id="rename" textValue="名前を変える">
                    <Label>名前を変える</Label>
                  </ContextMenu.Item>
                  <ContextMenu.Item id="publish" textValue="公開">
                    <Label>公開…</Label>
                  </ContextMenu.Item>
                  <ContextMenu.Item id="folder" textValue="フォルダを開く">
                    <Label>フォルダを開く</Label>
                  </ContextMenu.Item>
                  <ContextMenu.Separator />
                  <ContextMenu.Item id="archive" textValue="アーカイブ">
                    <Label>{l.meta.archived ? '一覧に戻す' : 'アーカイブする'}</Label>
                  </ContextMenu.Item>
                  <ContextMenu.Item id="delete" textValue="ごみ箱に入れる" variant="danger">
                    <Label>ごみ箱に入れる…</Label>
                  </ContextMenu.Item>
                </ContextMenu.Menu>
              </ContextMenu.Popover>
            </ContextMenu>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-0.5">
        <Item now={false} onPress={p.onRules}>
          ルール
        </Item>
        <Item now={false} onPress={p.onDoctor} label={need ? `ドクター。対応が必要なものが ${need} 件` : 'ドクター'} end={p.checks ? <NavMark checks={p.checks} /> : <Spinner size="sm" />}>
          ドクター
        </Item>
        <Item now={false} onPress={p.onSettings}>
          設定
        </Item>
      </div>
      <AlertDialog.Backdrop isOpen={asking} onOpenChange={setAsking}>
        <AlertDialog.Container>
          <AlertDialog.Dialog>
            <AlertDialog.Header>
              <AlertDialog.Icon status="danger" />
              <AlertDialog.Heading>この教材をごみ箱に入れますか？</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body className="flex flex-col gap-2">
              <strong>{target && nameOf(target)}</strong>
              <p>教材のフォルダを、この PC のごみ箱に移します。ごみ箱を空にするまでは戻せます。</p>
              {target?.meta.published && (
                <p className="text-danger">
                  この教材は公開中です。ごみ箱に入れても、サイトと GitHub のリポジトリは残ります。サイトを止めるときは、先に教材を開いて「公開」から止めてください。
                </p>
              )}
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button slot="close" variant="tertiary">
                やめる
              </Button>
              <Button slot="close" variant="danger" onPress={() => target && p.onAct(target, 'delete')}>
                ごみ箱に入れる
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </nav>
  );
}

type ItemProps = { now: boolean; onPress: () => void; children: ReactNode; end?: ReactNode; isDisabled?: boolean; title?: string; label?: string };

/** 一覧の 1 行 */
export function Item({ now, onPress, children, end, isDisabled, title, label }: ItemProps) {
  return (
    <button
      type="button"
      aria-current={now || undefined}
      aria-label={label}
      disabled={isDisabled}
      title={title}
      className={`flex h-9 w-full items-center gap-2 rounded-lg px-3 text-left text-sm disabled:opacity-50 ${now ? 'bg-default font-bold' : 'enabled:hover:bg-default/60'}`}
      onClick={onPress}
    >
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {end && <span className="flex-none text-xs font-normal text-muted">{end}</span>}
    </button>
  );
}
