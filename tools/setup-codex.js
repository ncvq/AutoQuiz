import { pairingFile, showPairingCode } from './pairing.js';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const { key, code } = await pairingFile('pairing-code');
const server = fileURLToPath(new URL('../mcp.js', import.meta.url));
try {
  execFileSync('codex', ['mcp', 'add', 'autoquiz', '--', process.execPath, server, '--pair-file', key, '--bridge-port', '39481'], { stdio: 'inherit' });
  console.log('Restart Codex, then choose AutoQuiz → MCP → Codex → Connect for automatic filling.');
  showPairingCode(code);
} catch {
  console.error('Could not register AutoQuiz. Install the Codex CLI and check that codex mcp list works.');
  process.exitCode = 1;
}
