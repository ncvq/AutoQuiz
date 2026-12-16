import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pairingFile, showPairingCode } from './pairing.js';

const client = process.argv[2];
const ports = { antigravity: 39484, cursor: 39485, vscode: 39486, 'claude-code': 39487, other: 39488 };
if (!Object.hasOwn(ports, client)) throw Error('Choose a client: ' + Object.keys(ports).join(', '));

const port = ports[client];
const { key, code } = await pairingFile('pairing-' + client);
const server = fileURLToPath(new URL('../mcp.js', import.meta.url));
const args = [server, '--firefox-only', '--pair-file', key, '--bridge-port', String(port)];
const entry = { command: process.execPath, args };

if (client === 'claude-code') {
  try {
    execFileSync('claude', ['mcp', 'add', '--scope', 'user', 'autoquiz', '--', entry.command, ...args], { stdio: 'inherit' });
  } catch {
    console.error('Registration failed. Check the Claude Code CLI and any existing autoquiz entry with claude mcp get autoquiz.');
    process.exitCode = 1;
  }
} else {
  const vscode = client === 'vscode';
  if (vscode || client === 'cursor') entry.type = 'stdio';
  const group = vscode ? 'servers' : 'mcpServers';
  const json = JSON.stringify({ [group]: { autoquiz: entry } }, null, 2);
  const file = client === 'cursor' ? join(homedir(), '.cursor', 'mcp.json')
    : client === 'antigravity' ? join(homedir(), '.gemini', 'config', 'mcp_config.json') : null;
  if (file) {
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    try {
      await writeFile(file, json + '\n', { flag: 'wx', mode: 0o600 });
      console.log('Created', file);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      console.log('Existing settings preserved in', file);
      console.log('Add or update just the autoquiz entry under mcpServers if needed.\n' + json);
    }
  } else {
    console.log(vscode ? 'Run MCP: Open User Configuration in VS Code.' : 'Open your local MCP client settings.');
    console.log(`Add the autoquiz entry under ${group}. Keep any other entries.\n` + json);
  }
}
if (!process.exitCode) console.log('Enable autoquiz and restart the client if necessary. Keep this folder in place.');
showPairingCode(port + '.' + code);
