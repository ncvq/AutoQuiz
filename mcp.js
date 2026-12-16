import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { CLOUD_PROVIDERS, indexAnswers, validateModelOptions } from './firefox/answers.js';
import { scanForm, fillForm } from './form-sift.js';
import manifest from './firefox/manifest.json' with { type: 'json' };

const DEFAULT_PORT = 39481;
const POLL_TIMEOUT_MS = 25_000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const SUPPORTED_PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const TOOLS = [
  {
    name: 'autoquiz_status',
    description: 'Check the shared Firefox form, review progress and fill result, or CLI status.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'autoquiz_scan',
    description: 'Scan unanswered form questions (or export all Google Forms sections on Firefox with exportAll=true).',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['firefox', 'cli'], description: 'Browser target. Defaults to connected Firefox or CLI.' },
        url: { type: 'string', description: 'Form URL (http, https, or file) when using target "cli".' },
        exportAll: { type: 'boolean', description: 'Export full Google Forms template across sections (Firefox only).' },
        selector: { type: 'string', description: 'CSS form selector for CLI target.' },
        language: { type: 'string', description: 'Tesseract OCR language code fallback for CLI target.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'autoquiz_fill',
    description: 'Use supplied answers or a configured model. Firefox queues review in the AutoQuiz popup. Tell the user to review there, then check autoquiz_status for completion. Never submits.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['firefox', 'cli'], description: 'Browser target. Defaults to connected Firefox or CLI.' },
        answers: { type: 'object', description: 'AutoQuiz answers object (question-keyed map or version 1 template).' },
        url: { type: 'string', description: 'Form URL (http, https, or file) when using target "cli".' },
        autoNext: { type: 'boolean', description: 'Follow Google Forms Next sections on Firefox target.' },
        model: { type: 'string', description: 'Model ID when not supplying answers.' },
        provider: { type: 'string', enum: ['ollama', ...CLOUD_PROVIDERS.keys()], description: 'Model provider (default ollama).' },
        endpoint: { type: 'string', description: 'Custom Ollama endpoint for CLI target.' },
        selector: { type: 'string', description: 'CSS form selector for CLI target.' },
        language: { type: 'string', description: 'Tesseract OCR language code for CLI target.' },
      },
      additionalProperties: false,
    },
  },
];

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > MAX_BODY_BYTES) {
      const error = new Error('Payload too large');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

/**
 * Start a loopback HTTP long-poll bridge for the Firefox extension.
 */
export async function createBridge({ port = DEFAULT_PORT, explicitPort = false, token } = {}) {
  const secret = token?.trim() || randomBytes(32).toString('hex');
  const tokenBuffer = Buffer.from(secret, 'utf8');
  // shortcut: single Firefox bridge client and single queued command stream; add client IDs if multiple Firefox profiles connect simultaneously.
  const queue = [];
  const inFlight = new Map();
  let waiter = null;
  let lastSeen = 0;

  const clearWaiter = () => {
    if (!waiter) return;
    clearTimeout(waiter.timer);
    if (!waiter.res.writableEnded) waiter.res.writeHead(204).end();
    waiter = null;
  };

  const rejectPending = (message) => {
    const error = new Error(message);
    while (queue.length) {
      const { id } = queue.shift();
      const entry = inFlight.get(id);
      if (entry) {
        clearTimeout(entry.timer);
        inFlight.delete(id);
        entry.reject(error);
      }
    }
    for (const [id, entry] of inFlight) {
      clearTimeout(entry.timer);
      inFlight.delete(id);
      entry.reject(error);
    }
  };

  const authorized = (req) => {
    const header = req.headers.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
    const candidate = Buffer.from(header.slice(7), 'utf8');
    return candidate.length === tokenBuffer.length && timingSafeEqual(candidate, tokenBuffer);
  };

  const server = createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin !== undefined && !origin.startsWith('moz-extension://')) {
      sendJson(res, 403, { error: 'Forbidden origin' });
      return;
    }
    if (!authorized(req)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/ping') {
      lastSeen = Date.now();
      sendJson(res, 200, { ok: true, name: 'autoquiz-mcp' });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/poll') {
      lastSeen = Date.now();
      if (queue.length) {
        sendJson(res, 200, queue.shift());
        return;
      }
      clearWaiter();
      const timer = setTimeout(() => {
        if (waiter?.res === res) {
          waiter = null;
          if (!res.writableEnded) res.writeHead(204).end();
        }
      }, POLL_TIMEOUT_MS);
      waiter = { res, timer };
      const cleanup = () => {
        if (waiter?.res === res) {
          clearTimeout(timer);
          waiter = null;
        }
      };
      req.on('close', cleanup);
      res.on('close', cleanup);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/result') {
      try {
        const body = await readJsonBody(req);
        lastSeen = Date.now();
        const entry = inFlight.get(body?.id);
        if (entry) {
          clearTimeout(entry.timer);
          inFlight.delete(body.id);
          if (body.ok) entry.resolve(body.result);
          else entry.reject(new Error(body.error || 'Firefox MCP command failed.'));
        }
        sendJson(res, 200, { ok: true });
      } catch (error) {
        sendJson(res, error.statusCode ?? 400, { error: error.message });
      }
      return;
    }
    if (req.method === 'POST' && url.pathname === '/disconnect') {
      lastSeen = 0;
      clearWaiter();
      rejectPending('Firefox MCP bridge disconnected.');
      sendJson(res, 200, { ok: true });
      return;
    }
    sendJson(res, 404, { error: 'Not found' });
  });

  await new Promise((resolve, reject) => {
    const onError = (error) => {
      if (error.code === 'EADDRINUSE' && !explicitPort && port !== 0) {
        port = 0;
        server.listen(0, '127.0.0.1');
        return;
      }
      server.off('error', onError);
      reject(error);
    };
    server.on('error', onError);
    server.once('listening', () => {
      server.off('error', onError);
      resolve();
    });
    server.listen(port, '127.0.0.1');
  });

  const bridgeUrl = () => `http://127.0.0.1:${server.address().port}`;
  const isConnected = () => Boolean(waiter || inFlight.size || (lastSeen && Date.now() - lastSeen < 5000));

  return {
    get url() { return bridgeUrl(); },
    token: secret,
    isConnected,
    call(action, params = {}, timeoutMs = 30_000) {
      if (!isConnected()) {
        return Promise.reject(new Error(
          `Firefox extension is not connected. Open AutoQuiz -> MCP in Firefox, share the form using the local pairing code.`
        ));
      }
      const id = randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          inFlight.delete(id);
          const queued = queue.findIndex(item => item.id === id);
          if (queued !== -1) queue.splice(queued, 1);
          reject(new Error(`Timed out waiting for Firefox extension response (${action}).`));
        }, timeoutMs);
        inFlight.set(id, { resolve, reject, timer });
        const payload = { id, action, params };
        if (waiter) {
          const { res, timer: waitTimer } = waiter;
          waiter = null;
          clearTimeout(waitTimer);
          lastSeen = Date.now();
          sendJson(res, 200, payload);
        } else {
          queue.push(payload);
        }
      });
    },
    async close() {
      lastSeen = 0;
      clearWaiter();
      rejectPending('MCP bridge closed.');
      const closed = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections?.();
      await closed;
    },
  };
}

function validateCliUrl(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Provide a valid HTTP, HTTPS, or file URL.');
  }
  if (!['http:', 'https:', 'file:'].includes(parsed.protocol)) {
    throw new Error('Use an HTTP, HTTPS, or file URL.');
  }
  return parsed.href;
}

/**
 * Lazily launch and reuse a single Playwright Chromium page for CLI MCP calls.
 */
export function createCliDriver() {
  // shortcut: single CLI Chromium browser/page session; add a session map if concurrent CLI forms are needed.
  let browser = null;
  let page = null;

  async function ensurePage(url, selector) {
    const targetUrl = url !== undefined ? validateCliUrl(url) : null;
    const hasOpenPage = Boolean(page && !page.isClosed() && page.url() !== 'about:blank');
    if (!targetUrl && !hasOpenPage) throw new Error('Provide a form URL for target "cli".');
    const { chromium } = await import('playwright');
    if (!browser?.isConnected()) {
      const browserEnv = { ...process.env };
      for (const { key } of CLOUD_PROVIDERS.values()) delete browserEnv[key];
      delete browserEnv.AUTOQUIZ_MCP_TOKEN;
      browser = await chromium.launch({
        headless: process.env.AUTOQUIZ_MCP_HEADLESS === '1',
        executablePath: process.env.FORM_SIFT_CHROMIUM,
        env: browserEnv,
      });
    }
    if (!page || page.isClosed()) {
      page = await browser.newPage({ deviceScaleFactor: 2 });
      page.setDefaultTimeout(10_000);
    }
    if (targetUrl && page.url() !== targetUrl) {
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
    }
    await page.locator(selector || 'form').filter({ visible: true }).first().waitFor();
    return page;
  }

  return {
    status() {
      const open = Boolean(page && !page.isClosed());
      return { open, url: open ? page.url() : null };
    },
    async scan({ url, selector, language } = {}) {
      const active = await ensurePage(url, selector);
      const result = await scanForm(active, { selector, language });
      return { target: 'cli', url: active.url(), ...result };
    },
    async fill({ url, answers, model, provider, endpoint, selector, language } = {}) {
      if (answers !== undefined) indexAnswers(answers);
      else validateModelOptions({ model, provider, endpoint });
      const active = await ensurePage(url, selector);
      const result = await fillForm(active, { answers, model, provider, endpoint, language, selector });
      return { target: 'cli', url: active.url(), ...result };
    },
    async close() {
      if (browser?.isConnected()) await browser.close();
      browser = null;
      page = null;
    },
  };
}

/**
 * Run an MCP JSON-RPC 2.0 server over line-delimited stdio streams.
 */
export function createMcpServer({
  input = process.stdin,
  output = process.stdout,
  bridge = null,
  cli = createCliDriver(),
  version = manifest.version,
} = {}) {
  const writeMessage = (payload) => output.write(`${JSON.stringify(payload)}\n`);
  const sendResult = (id, result) => writeMessage({ jsonrpc: '2.0', id, result });
  const sendError = (id, code, message) => writeMessage({ jsonrpc: '2.0', id, error: { code, message } });

  function resolveTarget(args) {
    if (args.target !== undefined) {
      if (args.target !== 'firefox' && args.target !== 'cli') throw new Error('target must be "firefox" or "cli".');
      return args.target;
    }
    if (args.url !== undefined) return 'cli';
    if (bridge?.isConnected()) return 'firefox';
    if (cli.status().open) return 'cli';
    return bridge ? 'firefox' : 'cli';
  }

  async function callTool(name, args = {}) {
    if (!args || typeof args !== 'object' || Array.isArray(args)) {
      throw new Error('Tool arguments must be a JSON object.');
    }
    if (name === 'autoquiz_status') {
      const firefoxConnected = Boolean(bridge?.isConnected());
      const tab = firefoxConnected ? await bridge.call('tab-info').catch(() => null) : null;
      return {
        firefox: {
          enabled: Boolean(bridge),
          connected: firefoxConnected,
          bridgeUrl: bridge?.url ?? null,

          tab,
        },
        cli: cli.status(),
      };
    }
    if (name === 'autoquiz_scan') {
      const target = resolveTarget(args);
      if (target === 'firefox') {
        if (!bridge) throw new Error('Firefox MCP bridge is disabled.');
        if (args.url !== undefined) throw new Error('url is only used with target "cli"; Firefox targets the shared tab.');
        if (args.selector !== undefined || args.language !== undefined) {
          throw new Error('selector and language are only used with target "cli".');
        }
        const scanned = await bridge.call('scan', { exportAll: Boolean(args.exportAll) });
        return { target: 'firefox', ...scanned };
      }
      if (args.exportAll) throw new Error('exportAll is only supported with target "firefox".');
      return cli.scan({ url: args.url, selector: args.selector, language: args.language });
    }
    if (name === 'autoquiz_fill') {
      const { answers, model, provider, endpoint, url, autoNext, selector, language } = args;
      if (answers === undefined && !model?.trim()) {
        throw new Error('Provide either answers or model.');
      }
      if (answers !== undefined && [model, provider, endpoint].some((value) => value !== undefined)) {
        throw new Error('answers cannot be combined with model, provider, or endpoint.');
      }
      const target = resolveTarget(args);
      if (target === 'firefox') {
        if (!bridge) throw new Error('Firefox MCP bridge is disabled.');
        if (url !== undefined) throw new Error('url is only used with target "cli"; Firefox targets the shared tab.');
        if (endpoint !== undefined || selector !== undefined || language !== undefined) {
          throw new Error('endpoint, selector, and language are only used with target "cli".');
        }
        if (answers !== undefined) indexAnswers(answers, { matchSection: true });
        const modelConfig = answers === undefined ? validateModelOptions({ model, provider }) : null;
        const result = await bridge.call('fill', {
          answers,
          model: modelConfig?.model,
          provider: modelConfig ? (provider || 'ollama') : undefined,
          apiKey: modelConfig?.apiKey,
          autoNext: Boolean(autoNext),
        });
        return { target: 'firefox', ...result };
      }
      if (autoNext) throw new Error('autoNext is only supported with target "firefox".');
      return cli.fill({ url, answers, model, provider, endpoint, selector, language });
    }
    const unknown = new Error(`Unknown tool: ${name}`);
    unknown.rpcCode = -32602;
    throw unknown;
  }

  async function handleRequest(message) {
    if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      if (message?.id !== undefined) sendError(message.id ?? null, -32600, 'Invalid Request');
      return;
    }
    const { id, method, params } = message;
    // JSON-RPC notifications have no id and must not receive a response.
    if (id === undefined) return;
    if (method === 'initialize') {
      const requested = params?.protocolVersion;
      const protocolVersion = SUPPORTED_PROTOCOLS.includes(requested) ? requested : SUPPORTED_PROTOCOLS[0];
      sendResult(id, {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'autoquiz', version },
      });
      return;
    }
    if (method === 'ping') {
      sendResult(id, {});
      return;
    }
    if (method === 'tools/list') {
      sendResult(id, { tools: TOOLS });
      return;
    }
    if (method === 'tools/call') {
      if (!params || typeof params.name !== 'string') {
        sendError(id, -32602, 'Invalid params: tool name is required.');
        return;
      }
      try {
        const result = await callTool(params.name, params.arguments);
        sendResult(id, { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] });
      } catch (error) {
        if (error.rpcCode) sendError(id, error.rpcCode, error.message);
        else sendResult(id, { content: [{ type: 'text', text: error.message }], isError: true });
      }
      return;
    }
    sendError(id, -32601, `Method not found: ${method}`);
  }

  const rl = createInterface({ input, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      sendError(null, -32700, 'Parse error');
      return;
    }
    void handleRequest(parsed);
  });

  return {
    close() {
      rl.close();
    },
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      help: { type: 'boolean' },
      'bridge-port': { type: 'string' },
      token: { type: 'string' },
      'pair-file': { type: 'string' },
      'no-bridge': { type: 'boolean' },
    },
  });
  if (values.help) {
    process.stderr.write(
      'Usage: node mcp.js [--bridge-port <port>] [--pair-file <path>] [--token <secret>] [--no-bridge]\n' +
      'Env: AUTOQUIZ_MCP_PORT, AUTOQUIZ_MCP_TOKEN, AUTOQUIZ_MCP_NO_BRIDGE=1, AUTOQUIZ_MCP_HEADLESS=1\n'
    );
    return;
  }
  const noBridge = Boolean(values['no-bridge'] || process.env.AUTOQUIZ_MCP_NO_BRIDGE === '1');
  const rawPort = values['bridge-port'] ?? process.env.AUTOQUIZ_MCP_PORT;
  let port = DEFAULT_PORT;
  let explicitPort = false;
  if (rawPort !== undefined) {
    port = Number(rawPort);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      throw new Error('Bridge port must be an integer between 0 and 65535.');
    }
    explicitPort = true;
  }
  const bridge = noBridge ? null : await createBridge({
    port,
    explicitPort,
    token: values['pair-file'] ? (await readFile(values['pair-file'], 'utf8')).trim() : values.token ?? process.env.AUTOQUIZ_MCP_TOKEN,
  });
  if (bridge) {
    process.stderr.write(`AutoQuiz MCP bridge listening on ${bridge.url}\n`);
  }
  if (bridge && !values['pair-file'] && !values.token && !process.env.AUTOQUIZ_MCP_TOKEN && process.stderr.isTTY) {
    process.stderr.write(`Private pairing code: ${bridge.token}\n`);
  }
  const cli = createCliDriver();
  const server = createMcpServer({ bridge, cli });
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    server.close();
    await Promise.allSettled([bridge?.close(), cli.close()]);
  };
  process.stdin.once('close', () => { void shutdown(); });
  process.once('SIGINT', () => { void shutdown().then(() => process.exit(0)); });
  process.once('SIGTERM', () => { void shutdown().then(() => process.exit(0)); });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`AutoQuiz MCP: ${error.message}\n`);
    process.exitCode = 1;
  });
}
