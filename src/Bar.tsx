import type { ReactNode } from 'react';

/** 教材・ルールの上の帯。menu は、左の一覧を閉じているときに出す開くボタン */
export function Bar({ menu, children }: { menu?: ReactNode; children: ReactNode }) {
  return (
    <header className="flex h-12 flex-none items-center gap-2 px-3">
      {menu}
      {children}
    </header>
  );
}
