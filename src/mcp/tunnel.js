import { createHash } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { readFile, writeFile, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { webEndpoint } from './web-mcp.js';

// Checksums from the cloudflare/cloudflared release assets for this version.
const release = '2026.12.0';
const hashes = {
  'linux-amd64': '55a73f40dfac9bee4a3bde83d8e8ff9364ba35816c4921adca949dc4fb9ba3ef',
  'linux-arm64': '113022beb797eb4bb1fa4a32f451aac7ea013dbfad1a55ee22b59c424bf2d373',
  'darwin-amd64.tgz': '09d1bf18ac1659e14d008e4111be2e312b0227173ace39f96219c8e1fa3bf5a7',
  'darwin-arm64.tgz': '898c3fbb9660b56c1badc03e9cb978e9c503c206dc9ce611126da681de726d60',
  'windows-amd64.exe': 'd0e5ea55d46d0d28e5b55029f5a960b08751594634eb75e43652aeeb0082bcba',
};
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export async function cloudflared(signal) {
  const platform = process.platform === 'win32' ? 'windows' : process.platform;
  const arch = process.arch === 'x64' ? 'amd64' : process.arch;
  const suffix = platform === 'darwin' ? '.tgz' : platform === 'windows' ? '.exe' : '';
  const key = platform + '-' + arch + suffix;
  if (!hashes[key]) throw Error('Unsupported computer. Use Linux or macOS x64/arm64 or Windows x64.');
  const dir = join(homedir(), '.autoquiz', release);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const asset = 'cloudflared-' + key;
  const path = join(dir, asset);
  const cached = await readFile(path).catch(() => null);
  if (!cached || digest(cached) !== hashes[key]) {
    const response = await fetch('https://github.com/cloudflare/cloudflared/releases/download/' + release + '/' + asset,
      { signal: AbortSignal.any([signal, AbortSignal.timeout(300000)]) });
    if (!response.ok) throw Error('Could not download cloudflared from GitHub.');
    const bytes = Buffer.from(await response.arrayBuffer());
    if (digest(bytes) !== hashes[key]) throw Error('Cloudflared download failed verification.');
    const temp = await mkdtemp(join(dir, 'download-'));
    try {
      await writeFile(join(temp, asset), bytes, { mode: 0o700 });
      await rename(join(temp, asset), path);
    } finally { await rm(temp, { recursive: true, force: true }); }
  }
  if (platform !== 'darwin') return path;
  execFileSync('tar', ['-xzf', path, '-C', dir, 'cloudflared']);
  return join(dir, 'cloudflared');
}

export function createTunnel(getBridge, getBinary = cloudflared, publicUrl = null) {
  let active;
  let state = { phase: 'off' };
  function stop(error) {
    const run = active;
    active = null;
    if (run) {
      run.controller.abort();
      clearTimeout(run.timeout);
      clearTimeout(run.retry);
      clearInterval(run.watch);
      run.endpoint?.close();
      run.child?.kill();
    }
    state = error ? { phase: 'error', error } : { phase: 'off' };
  }
  async function launch(run) {
    const { signal } = run.controller;
    if (publicUrl) {
      const parsed = new URL(publicUrl);
      if (parsed.protocol !== 'https:' || parsed.href !== parsed.origin + '/') throw Error('Use an HTTPS origin without a path.');
    }
    const binary = publicUrl ? null : await getBinary(signal);
    signal.throwIfAborted();
    state.phase = 'starting';
    const endpoint = run.endpoint = webEndpoint(getBridge(), run.provider);
    endpoint.server.listen(publicUrl ? 39483 : 0, '127.0.0.1');
    await once(endpoint.server, 'listening');
    signal.throwIfAborted();
    if (publicUrl) {
      state.url = new URL('/mcp', publicUrl).href;
      endpoint.publish(publicUrl);
      state.phase = 'checking';
      return checkEndpoint(run, undefined, state.url);
    }
    const child = run.child = spawn(binary, ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--url',
      'http://127.0.0.1:' + endpoint.server.address().port], { stdio: ['ignore','ignore','pipe'], windowsHide: true });
    child.on('error', () => { if (active === run) stop('Could not start cloudflared.'); });
    child.on('exit', () => {
      if (active !== run) return;
      clearTimeout(run.timeout);
      endpoint.close();
      if (++run.restarts > 2 || state.phase === 'ready') {
        stop('Tunnel closed. Stop sharing and reconnect for a new URL.');
        return;
      }
      state = { phase: 'retrying', provider: run.provider };
      run.retry = setTimeout(() => startAttempt(run), 3000 * run.restarts);
    });
    let log = '';
    child.stderr.on('data', bytes => {
      if (active !== run) return;
      log = (log + bytes).slice(-4096);
      const url = log.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=\s|\|)/)?.[0];
      if (url && !state.url) {
        state.url = url + '/mcp';
        endpoint.publish(url);
      }
      if (state.url && log.includes('Registered tunnel connection')) {
        if (state.phase === 'starting') {
          state.phase = 'checking';
          clearTimeout(run.timeout);
          void checkEndpoint(run, child, state.url);
        }
      }
    });
    run.timeout = setTimeout(() => { if (active === run) stop('Tunnel startup timed out. Retry from the popup.'); }, 60000);
  }
  async function checkEndpoint(run, child, url) {
    // Registration can precede DNS propagation. Never advertise an unreachable URL as ready.
    const deadline = Date.now() + 180000;
    while (active === run && run.child === child && state.url === url) {
      try {
        const reply = await fetch(new URL('/.well-known/oauth-authorization-server', url), {
          signal: AbortSignal.any([run.controller.signal, AbortSignal.timeout(6000)]), redirect: 'error',
        });
        if (reply.ok && (await reply.json()).issuer === new URL(url).origin) {
          if (active === run && state.url === url) state.phase = 'ready';
          return;
        }
      } catch { /* DNS or edge routing can take a little longer. */ }
      if (Date.now() >= deadline) {
        if (active === run && state.url === url) stop('Public connector URL did not become reachable. Stop sharing and retry.');
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 4000));
    }
  }
  function startAttempt(run) {
    launch(run).catch(err => { if (active === run) stop(err.message); });
  }
  return {
    start(provider) {
      if (active) return;
      const run = active = { provider, restarts: 0, controller: new AbortController() };
      state = { provider, phase: 'preparing' };
      let seen = Date.now();
      const deadline = seen + 15 * 60000;
      run.watch = setInterval(() => {
        if (getBridge().isConnected()) seen = Date.now();
        if (Date.now() - seen > 60000) return stop('Browser disconnected.');
        if (Date.now() >= (run.endpoint?.status().expires || deadline)) stop('Session expired. Connect again.');
      }, 2000);
      startAttempt(run);
    },
    status() { return { ...state, ...(state.phase === 'ready' ? active.endpoint.status() : {}) }; },
    stop,
  };
}
