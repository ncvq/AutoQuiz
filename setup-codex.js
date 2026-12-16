import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = join(homedir(), '.autoquiz');
const key = join(directory, 'pairing-code');
await mkdir(directory, { recursive: true, mode: 0o700 });
try {
  await writeFile(key, randomBytes(18).toString('base64url'), { flag: 'wx', mode: 0o600 });
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}
const code = (await readFile(key, 'utf8')).trim();
if (!code) throw new Error('Empty AutoQuiz pairing file.');
const server = fileURLToPath(new URL('./mcp.js', import.meta.url));
try {
  execFileSync('codex', ['mcp', 'add', 'autoquiz', '--', process.execPath, server, '--pair-file', key, '--bridge-port', '39481'], { stdio: 'inherit' });
  console.log('Restart Codex, then open the form and choose AutoQuiz → MCP → Share this form.');
  console.log('Paste this private code only into AutoQuiz. Keep it out of chat.\n' + code);
} catch {
  console.error('Could not register AutoQuiz. Install the Codex CLI and check that codex mcp list works.');
  process.exitCode = 1;
}
