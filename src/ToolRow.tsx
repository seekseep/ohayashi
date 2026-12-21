import { ChatTool } from '@heroui-pro/react/chat-tool';
import type { Tool } from './useLesson';

// 長いコマンドがそのまま見出しに来るので、短くする。許可を聞くときは、判断できるよう全部見せる
const short = (s: string) => {
  const line = s.replace(/\s+/g, ' ').trim();
  return line.length > 60 ? `${line.slice(0, 60)}…` : line;
};

export function ToolRow({ item }: { item: Tool }) {
  const { ask } = item;
  const pick = (kind: string) => ask?.options.find((o) => o.kind.startsWith(kind))?.optionId ?? null;
  const state = ask
    ? 'requires-action'
    : item.status === 'completed'
      ? 'output-available'
      : item.status === 'failed'
        ? 'output-error'
        : 'input-available';
  return (
    <ChatTool
      className="flex-none break-all"
      state={state}
      toolCallId={item.id}
      toolName={ask ? item.title : short(item.title)}
      {...(ask && {
        approveLabel: '許可する',
        rejectLabel: '断る',
        onApprove: () => ask.answer(pick('allow_once') ?? pick('allow')),
        onReject: () => ask.answer(pick('reject')),
      })}
    />
  );
}
