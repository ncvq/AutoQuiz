import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { styleText } from 'node:util';

export function showPairingCode(code) {
  const rule = '='.repeat(Math.max(32, code.length));
  console.log('\n' + rule);
  console.log(styleText('bold', 'AUTOQUIZ PRIVATE PAIRING CODE'));
  console.log('Copy the line below into AutoQuiz → MCP. Never share it in chat.\n');
  console.log(styleText('bold', code));
  console.log('\n' + rule + '\n');
}

export async function pairingFile(filename) {
  const directory = join(homedir(), '.autoquiz');
  const key = join(directory, filename);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    await writeFile(key, randomBytes(18).toString('base64url'), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const code = (await readFile(key, 'utf8')).trim();
  if (!code) throw new Error('Empty AutoQuiz pairing file.');
  return { key, code };
}
