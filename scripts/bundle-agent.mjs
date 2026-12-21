// claude-agent-acp を 1 つの JS にまとめ、配布版に同梱する（src-tauri/resources/agent.mjs）。
// Claude Code 本体は入れない。利用者が入れたものを使う（src-tauri/src/agent.rs）。
import { rolldown } from 'rolldown';

const bundle = await rolldown({
  input: 'sidecar/node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js',
  platform: 'node',
});
await bundle.write({ file: 'src-tauri/resources/agent.mjs', format: 'esm', codeSplitting: false, minify: true });
