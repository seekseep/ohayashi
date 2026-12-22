// ACP（Agent Client Protocol v1）の小さなクライアント。
// Rust 側は子プロセスの標準入出力を 1 行ずつ中継するだけで、JSON-RPC のやり取りはここで行う。
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

type Json = any;
export type PermissionOption = { optionId: string; name: string; kind: string };
/** どの Claude か。lesson は教材用、rules はルールの整理用 */
export type AgentKey = 'lesson' | 'rules';
export type Handlers = {
  onUpdate: (update: Json) => void;
  onPermission: (toolCall: Json, options: PermissionOption[]) => Promise<string | null>;
  onExit: (message: string) => void;
};

export class AcpClient {
  private nextId = 0;
  private pending = new Map<number, { resolve: (v: Json) => void; reject: (e: Error) => void }>();
  private unlisten: (() => void)[] = [];
  sessionId = '';

  constructor(
    private key: AgentKey,
    private handlers: Handlers,
  ) {}

  async start(dir: string) {
    this.unlisten.push(await listen<string>(`agent-line-${this.key}`, (e) => void this.receive(e.payload)));
    this.unlisten.push(
      await listen<string>(`agent-exit-${this.key}`, (e) => {
        for (const p of this.pending.values()) p.reject(new Error(e.payload));
        this.pending.clear();
        this.handlers.onExit(e.payload);
      }),
    );
    await invoke('agent_start', { key: this.key, dir });
    await this.request('initialize', {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: 'ohayashi', title: 'おはやし', version: '0.0.1' },
    });
    // 作業中の文がそのまま画面に出るので、日本語で書かせる
    const append = '利用者は日本語しか読まない。作業の合間の短い報告も含めて、利用者に見える文は、最初の一言からすべて日本語で書く。';
    const session = await this.request('session/new', { cwd: dir, mcpServers: [], _meta: { systemPrompt: { append } } });
    this.sessionId = session.sessionId;
    // 許可の判断は Claude に任せ、迷うものだけ画面で聞く。使えないときは、ファイルの編集だけを自動で許可する
    const modes: string[] = (session.modes?.availableModes ?? []).map((m: Json) => m.id);
    const mode = ['auto', 'acceptEdits'].find((m) => modes.includes(m));
    if (mode) await this.request('session/set_mode', { sessionId: this.sessionId, modeId: mode });
  }

  prompt(text: string) {
    return this.request('session/prompt', { sessionId: this.sessionId, prompt: [{ type: 'text', text }] });
  }

  cancel() {
    return this.write({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: this.sessionId } });
  }

  async stop() {
    this.unlisten.forEach((f) => f());
    await invoke('agent_stop', { key: this.key });
  }

  private write(message: Json) {
    return invoke('agent_send', { key: this.key, line: JSON.stringify(message) });
  }

  private request(method: string, params: Json): Promise<Json> {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.write({ jsonrpc: '2.0', id, method, params }).catch(reject);
    });
  }

  private async receive(line: string) {
    let m: Json;
    try {
      m = JSON.parse(line);
    } catch {
      return;
    }
    if (!m.method) {
      const p = this.pending.get(m.id);
      this.pending.delete(m.id);
      if (m.error) p?.reject(new Error(m.error.data?.details ?? m.error.message));
      else p?.resolve(m.result);
      return;
    }
    if (m.method === 'session/update') return this.handlers.onUpdate(m.params.update);
    if (m.id === undefined) return;
    if (m.method === 'session/request_permission') {
      const optionId = await this.handlers.onPermission(m.params.toolCall, m.params.options);
      const outcome = optionId ? { outcome: 'selected', optionId } : { outcome: 'cancelled' };
      return this.write({ jsonrpc: '2.0', id: m.id, result: { outcome } });
    }
    return this.write({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
  }
}
