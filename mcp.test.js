import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { createBridge, createCliDriver, createMcpServer } from './mcp.js';

function connectMcpTestClient(options = {}) {
  const input = new PassThrough();
  const output = new PassThrough();
  const server = createMcpServer({ input, output, ...options });
  const pending = new Map();
  const rl = createInterface({ input: output, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const message = JSON.parse(line);
    const entry = pending.get(message.id);
    if (entry) {
      pending.delete(message.id);
      entry.resolve(message);
    }
  });
  let nextId = 1;
  return {
    request(method, params) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      });
    },
    notify(method, params) {
      input.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
    },
    raw(line) {
      input.write(`${line}\n`);
    },
    close() {
      rl.close();
      server.close();
      input.end();
    },
  };
}

test('MCP JSON-RPC protocol handles initialize, notifications, tools/list, and errors', async (t) => {
  const client = connectMcpTestClient({ cli: { status: () => ({ open: false, url: null }) } });
  t.after(() => client.close());

  const init = await client.request('initialize', { protocolVersion: '2025-03-26' });
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal(init.result.serverInfo.name, 'autoquiz');
  assert.deepEqual(init.result.capabilities, { tools: {} });

  client.notify('notifications/initialized');
  const pong = await client.request('ping');
  assert.deepEqual(pong.result, {});

  const list = await client.request('tools/list');
  assert.deepEqual(list.result.tools.map((tool) => tool.name), ['autoquiz_status', 'autoquiz_scan', 'autoquiz_fill']);

  const unknownMethod = await client.request('nonexistent/method');
  assert.equal(unknownMethod.error.code, -32601);

  const unknownTool = await client.request('tools/call', { name: 'does_not_exist', arguments: {} });
  assert.equal(unknownTool.error.code, -32602);

  const parseError = new Promise((resolve) => {
    const input = new PassThrough();
    const output = new PassThrough();
    const s = createMcpServer({ input, output, cli: { status: () => ({ open: false, url: null }) } });
    output.once('data', (chunk) => {
      s.close();
      resolve(JSON.parse(chunk.toString('utf8')));
    });
    input.write('{bad json\n');
  });
  assert.equal((await parseError).error.code, -32700);
});

test('Bridge enforces bearer token, moz-extension origin, and POST size limits', async (t) => {
  const bridge = await createBridge({ port: 0, explicitPort: true, token: 'bridge-secret' });
  t.after(() => bridge.close());

  const unauth = await fetch(`${bridge.url}/ping`);
  assert.equal(unauth.status, 401);

  const badToken = await fetch(`${bridge.url}/ping`, {
    headers: { Authorization: 'Bearer wrong-token' },
  });
  assert.equal(badToken.status, 401);

  const badOrigin = await fetch(`${bridge.url}/ping`, {
    headers: { Authorization: 'Bearer bridge-secret', Origin: 'https://evil.example' },
  });
  assert.equal(badOrigin.status, 403);

  const ok = await fetch(`${bridge.url}/ping`, {
    headers: { Authorization: 'Bearer bridge-secret', Origin: 'moz-extension://1234-5678' },
  });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, name: 'autoquiz-mcp' });

  const tooBig = await fetch(`${bridge.url}/result`, {
    method: 'POST',
    headers: { Authorization: 'Bearer bridge-secret', 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: '1', ok: true, result: 'x'.repeat(2 * 1024 * 1024 + 64) }),
  });
  assert.equal(tooBig.status, 413);
});

test('Firefox background bridge connects, scans, fills without submitting, and disconnects', async (t) => {
  const bridge = await createBridge({ port: 0, explicitPort: true });
  t.after(() => bridge.close());

  let listener;
  const session = {};
  const filledValues = {};
  const tab = { id: 7, title: 'Quiz Form', url: 'https://docs.google.com/forms/d/e/demo-form/viewform' };
  const originalBrowser = globalThis.browser;
  t.after(() => { globalThis.browser = originalBrowser; });

  globalThis.browser = {
    runtime: {
      onMessage: { addListener(fn) { listener = fn; } },
      getURL: () => 'moz-extension://test-id/',
    },
    storage: {
      session: {
        get: async (key) => ({ [key]: structuredClone(session[key]) }),
        set: async (updates) => Object.assign(session, structuredClone(updates)),
        remove: async (key) => { delete session[key]; },
      },
    },
    tabs: {
      onRemoved: { addListener() {} },
      query: async () => [tab],
      get: async () => tab,
    },
    scripting: {
      async executeScript({ func, args }) {
        if (func.name === 'exportGoogleForm') {
          return [{
            result: {
              version: 1,
              title: tab.title,
              sections: [{ number: 1, title: '' }, { number: 2, title: 'Second' }],
              questions: [
                { section: 1, question: 'Capital of France?', type: 'text', choices: [], multiple: false, answer: null },
                { section: 2, question: 'Red planet?', type: 'radio', choices: ['Venus', 'Mars'], multiple: false, answer: null },
              ],
            },
          }];
        }
        if (func.name === 'googleSection') {
          if (args[1] !== undefined) return [{ result: { invalid: false, advanced: false } }];
          return [{ result: { formId: 'demo-form', section: '0', history: '0', invalid: false, url: tab.url } }];
        }
        if (func.name === 'scanFields') {
          const pending = args[2];
          if (pending) {
            for (const [index, answer] of pending.answers) {
              filledValues[pending.questions[index].question] = answer;
            }
            return [{ result: pending.answers.length }];
          }
          return [{
            result: [
              { question: 'Capital of France?', type: 'text', choices: [], multiple: false, maxLength: -1, section: 1 },
            ],
          }];
        }
        if (func.name === 'applyFields') {
          filledValues['Capital of France?'] = args[1][0][1];
          return [{ result: args[1].length }];
        }
        throw new Error(`Unexpected injected function: ${func.name}`);
      },
    },
  };

  await import(`./firefox/background.js?${encodeURIComponent(t.name)}`);
  const connected = await listener({ type: 'mcp-connect', url: bridge.url, token: bridge.token });
  assert.equal(connected.mcp.connected, true);

  const client = connectMcpTestClient({ bridge, cli: { status: () => ({ open: false, url: null }) } });
  t.after(() => client.close());

  const statusRes = await client.request('tools/call', { name: 'autoquiz_status', arguments: {} });
  const statusData = JSON.parse(statusRes.result.content[0].text);
  assert.equal(statusData.firefox.connected, true);
  assert.equal(statusData.firefox.tab.url, tab.url);
  assert.equal(statusData.firefox.bridgeUrl, bridge.url);

  const scanRes = await client.request('tools/call', { name: 'autoquiz_scan', arguments: {} });
  const scanData = JSON.parse(scanRes.result.content[0].text);
  assert.equal(scanData.target, 'firefox');
  assert.equal(scanData.questions[0].question, 'Capital of France?');

  const exportRes = await client.request('tools/call', { name: 'autoquiz_scan', arguments: { exportAll: true } });
  const exportData = JSON.parse(exportRes.result.content[0].text);
  assert.equal(exportData.sections.length, 2);
  assert.equal(exportData.questions.length, 2);

  const fillRes = await client.request('tools/call', {
    name: 'autoquiz_fill',
    arguments: { answers: { 'Capital of France?': 'Paris' }, autoNext: true },
  });
  const fillData = JSON.parse(fillRes.result.content[0].text);
  assert.equal(fillData.target, 'firefox');
  assert.equal(fillData.filled, 1);
  assert.equal(filledValues['Capital of France?'], 'Paris');

  const disconnected = await listener({ type: 'mcp-disconnect' });
  assert.equal(disconnected.mcp.connected, false);

  const afterDisconnect = await client.request('tools/call', { name: 'autoquiz_scan', arguments: {} });
  assert.equal(afterDisconnect.result.isError, true);
  assert.match(afterDisconnect.result.content[0].text, new RegExp(bridge.token));
});

test('CLI target validates URLs, answer combinations, and dispatches scan/fill', async (t) => {
  const realCli = createCliDriver();
  await assert.rejects(realCli.scan({ url: 'javascript:alert(1)' }), /HTTP, HTTPS, or file/);
  await assert.rejects(realCli.fill({ url: 'https://example.test/form', answers: { '': 'bad' } }), /blank or duplicate/);

  const calls = [];
  const stubCli = {
    status: () => ({ open: false, url: null }),
    async scan(opts) {
      calls.push(['scan', opts]);
      return { target: 'cli', url: opts.url, questions: [{ question: 'Name', type: 'text', choices: [] }], skipped: [] };
    },
    async fill(opts) {
      calls.push(['fill', opts]);
      return { target: 'cli', url: opts.url, filled: 1, skipped: [] };
    },
  };
  const client = connectMcpTestClient({ cli: stubCli });
  t.after(() => client.close());

  const combined = await client.request('tools/call', {
    name: 'autoquiz_fill',
    arguments: { url: 'https://example.test/form', answers: { Name: 'Ada' }, model: 'qwen2.5:3b' },
  });
  assert.equal(combined.result.isError, true);
  assert.match(combined.result.content[0].text, /cannot be combined/);

  const urlOnFirefox = await client.request('tools/call', {
    name: 'autoquiz_scan',
    arguments: { target: 'firefox', url: 'https://example.test/form' },
  });
  assert.equal(urlOnFirefox.result.isError, true);

  const scanRes = await client.request('tools/call', {
    name: 'autoquiz_scan',
    arguments: { url: 'https://example.test/form', selector: '#quiz' },
  });
  assert.equal(JSON.parse(scanRes.result.content[0].text).questions[0].question, 'Name');

  const fillRes = await client.request('tools/call', {
    name: 'autoquiz_fill',
    arguments: { target: 'cli', url: 'https://example.test/form', answers: { Name: 'Ada' } },
  });
  assert.equal(JSON.parse(fillRes.result.content[0].text).filled, 1);
  assert.deepEqual(calls.map(([kind]) => kind), ['scan', 'fill']);
});
