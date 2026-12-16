const jobs = new Map();
const session = browser.storage.session;
const statusKey = tabId => `fill:${tabId}`;
const GOOGLE_FORM_RE = /^https:\/\/docs\.google\.com\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?[\w-]+\/(?:viewform|formResponse)(?:[?#]|$)/;
const mcp = { connected: false, connecting: false, url: 'http://127.0.0.1:39481', token: '', error: null, controller: null };

browser.runtime.onMessage.addListener((message, sender) => {
  if (message.type === 'continue-fill') {
    const job = jobs.get(sender.tab?.id);
    return Promise.resolve(Boolean(job?.status.running && job.token === message.token && !job.controller.signal.aborted));
  }
  if (message.type === 'mcp-review') {
    const pending = mcp.review;
    if (!pending || message.tabId !== mcp.tab?.id || message.id !== pending.id) {
      return Promise.reject(new Error('This review has expired.'));
    }
    pending.finish(message.approve === true);
    return Promise.resolve();
  }
  if (message.type === 'mcp-status') return Promise.resolve({ mcp: mcpState() });
  if (message.type === 'mcp-connect') return connectMcp(message).then(state => ({ mcp: state }));
  if (message.type === 'mcp-disconnect') return disconnectMcp(true).then(state => ({ mcp: state }));
  const current = jobs.get(message.tabId);
  if (message.type === 'status') return current ? Promise.resolve(current.status) : savedStatus(message.tabId);
  if (message.type === 'export-form') return exportForm(message.tabId);
  if (message.type === 'cancel') {
    if (current?.status.running) {
      current.status.cancelling = true;
      current.status.message = 'Cancelling…';
      current.controller.abort();
    }
    return Promise.resolve(current?.status ?? null);
  }
  if (message.type !== 'start') return undefined;
  if (current?.status.running) return Promise.resolve({ error: 'A fill is already in progress for this tab.' });

  const status = { running: true, message: 'Reading questions…' };
  const controller = new AbortController();
  jobs.set(message.tabId, { status, controller });
  void fill(message, status, controller.signal);
  return Promise.resolve(status);
});

async function savedStatus(tabId) {
  const key = statusKey(tabId);
  const saved = (await session.get(key))[key];
  return saved?.running ? { running: false, message: 'Fill interrupted. Review the form before trying again.' } : saved ?? null;
}

async function exportForm(tabId, sharedUrl = null) {
  const tab = await browser.tabs.get(tabId);
  const google = /^https:\/\/docs\.google\.com\/forms\//.test(tab.url);
  const { scanFields, exportGoogleForm } = await import('./fields.js');
  const result = await runInTab(tabId, google ? exportGoogleForm : scanFields, google ? [sharedUrl] : [null, null, null, false, true, sharedUrl]);
  const template = google ? result : {
    version: 1,
    sections: [{ number: 1, title: '' }],
    questions: result.map(({ maxLength, ...question }) => ({
      ...question, ...(maxLength >= 0 ? { maxLength } : {}), answer: null,
    })),
  };
  if (!template?.questions.length) throw new Error(google
    ? 'Open the Google Forms respondent page to export its questions.'
    : 'No supported form controls were found on this page.');
  return template;
}

async function runInTab(tabId, func, args) {
  const [frame] = await browser.scripting.executeScript({ target: { tabId }, func, args });
  if (frame?.error) throw new Error(frame.error.message || String(frame.error));
  if (frame?.result === undefined) throw new Error('Cannot access this tab. Open a regular form page.');
  return frame.result;
}

browser.tabs.onRemoved.addListener(tabId => {
  jobs.get(tabId)?.controller.abort();
  if (mcp.tab?.id === tabId) void disconnectMcp();
  jobs.delete(tabId);
  void session.remove(statusKey(tabId)).catch(console.error);
});

async function fill({ tabId, mode, model, apiKey, autoNext, answers: suppliedAnswers, review }, job, signal) {
  const saveStatus = () => {
    if (jobs.get(tabId)?.status === job) void session.set({ [statusKey(tabId)]: job }).catch(console.error);
  };
  saveStatus();
  // Extension API calls keep Firefox's event page active during long model requests and retries.
  const checkpoint = setInterval(saveStatus, 10_000);
  let total = 0;
  let filled = 0;
  try {
    const { MAX_QUESTIONS, ask, wait, validateAnswer, validateModelOptions, indexAnswers, questionKey, sectionQuestionKey, answerByLabel } =
      await import('./answers.js');
    const { scanFields, applyFields, googleSection } = await import('./fields.js');
    const supplied = mode === 'file' ? indexAnswers(suppliedAnswers, { matchSection: true }) : null;
    const config = supplied ? null : validateModelOptions({ provider: mode, model, apiKey });
    const script = async (func, ...args) => {
      signal.throwIfAborted();
      if (review) {
        const tab = await sharedTab();
        if (func === scanFields) args.push(false, tab.url);
        if (func === googleSection && !args.length) args.push(tab.url.match(/\/([\w-]+)\/(?:viewform|formResponse)/)[1]);
      }
      signal.throwIfAborted();
      const result = await runInTab(tabId, func, args);
      signal.throwIfAborted();
      return result;
    };
    let current = autoNext ? await script(googleSection) : null;
    if (autoNext && !current?.formId) throw new Error(current?.stopped || 'Wait for the Google Form to load.');
    const visited = new Set();
    while (true) {
      const token = crypto.randomUUID();
      signal.throwIfAborted();
      jobs.get(tabId).token = token;
      if (current) visited.add(current.section);
      const questions = await script(scanFields, token, current, null, true);
      if (!questions.length && !autoNext) throw new Error('No supported unanswered fields found. Open the form’s respondent page.');
      total += questions.length;
      if (questions.length > MAX_QUESTIONS) throw new Error('This section exceeds the 80-question limit.');
      const answers = [];
      const prefix = current?.history && /^\d+$/.test(current.section) ? `Section ${Number(current.section) + 1}. ` : '';
      for (const [index, data] of questions.entries()) {
        signal.throwIfAborted();
        const progress = `${prefix}Checking question ${index + 1} of ${questions.length}…`;
        job.message = progress;
        const key = questionKey(data.question);
        const value = supplied?.get(sectionQuestionKey(data.question, data.section)) ?? supplied?.get(key);
        if (supplied && value === undefined) continue;
        let raw;
        if (supplied) raw = answerByLabel(value, data);
        else if (data.type === 'date' && /^(?:(?:enter|provide) )?(?:what is )?today['’]s date[.?]?$/.test(key)) {
          const now = new Date();
          raw = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
            .map(value => String(value).padStart(2, '0')).join('-');
        } else {
          raw = await ask(config, data.question, data, {
            signal,
            onRetry(seconds) {
              job.message = `${progress} Groq rate limit. Retrying at ${new Date(Date.now() + seconds * 1000).toLocaleTimeString()}.`;
            },
          });
          signal.throwIfAborted();
        }
        const answer = validateAnswer(raw, data);
        if (answer !== null) answers.push([index, answer]);
      }
      if (review && (answers.length || autoNext)) {
        job.message = 'Open AutoQuiz on the shared tab to review this section.';
        await review(answers.map(([index, value]) => {
          const { question, choices } = questions[index];
          return { question, answer: Array.isArray(value) ? value.map(i => choices[i]).join(', ') : String(value) };
        }), autoNext);
        signal.throwIfAborted();
      }
      job.message = `${prefix}Applying answers…`;
      filled += (current || review)
        ? await script(scanFields, token, current, { questions, answers }, true)
        : await script(applyFields, token, answers);
      if (!autoNext) break;
      const result = await script(googleSection, current.formId, current.section);
      if (result.stopped) throw new Error(result.stopped);
      if (result.advanced) job.message = 'Waiting for the next section…';
      const next = result.advanced ? await waitForSection(script, googleSection, current, () => wait(300, signal)) : result;
      if (next.invalid) {
        throw new Error(`Filled ${filled} of ${total} detected questions. Check the highlighted answers before continuing.`);
      }
      if (!result.advanced) break;
      current = next;
      if (visited.has(current.section)) throw new Error('This section was already visited. Review the form.');
    }
    job.message = `Filled ${filled} of ${total} detected questions. Review the form before submitting.`;
    return { ok: true, message: job.message, filled, total };
  } catch (error) {
    job.message = signal.aborted ? 'Cancelled. Review any answers already filled.'
      : error.message === 'Ollama returned HTTP 403'
      ? `Ollama blocked this extension. Add this origin to OLLAMA_ORIGINS and restart Ollama.\n${new URL(browser.runtime.getURL('/')).origin}`
      : error.message;
    return { ok: false, message: job.message, filled, total };
  } finally {
    clearInterval(checkpoint);
    job.running = false;
    job.cancelling = false;
    saveStatus();
  }
}

function mcpState() {
  return {
    connected: mcp.connected, connecting: mcp.connecting, url: mcp.url, error: mcp.error,
    tabId: mcp.tab?.id, title: mcp.tab?.title, autoNext: mcp.autoNext,
    review: mcp.review?.data,
  };
}

function parseBridgeUrl(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Enter a valid local MCP bridge URL (http://127.0.0.1:PORT).');
  }
  if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1') {
    throw new Error('MCP bridge URL must use http://127.0.0.1.');
  }
  return parsed.origin;
}

function mcpFetch(path, options = {}) {
  return fetch(mcp.url + path, {
    redirect: 'error',
    ...options,
    headers: { Authorization: `Bearer ${mcp.token}`, ...options.headers },
  });
}

async function connectMcp({ url, token, tabId, autoNext }) {
  await disconnectMcp(true);
  const tab = await browser.tabs.get(tabId);
  if (!tab.url || !/^https?:/.test(tab.url)) throw new Error('Open a web form before sharing.');
  const origin = parseBridgeUrl(url);
  const secret = token?.trim();
  if (!secret) throw new Error('Enter the MCP bridge token.');
  const controller = new AbortController();
  mcp.url = origin;
  mcp.token = secret;
  mcp.connecting = true;
  mcp.connected = false;
  mcp.error = null;
  mcp.controller = controller;
  try {
    const response = await mcpFetch('/ping', {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
    });
    if (!response.ok) {
      throw new Error(response.status === 401 ? 'Pairing code did not match. Check the code from your local setup.' : `MCP bridge returned HTTP ${response.status}.`);
    }
    controller.signal.throwIfAborted();
    mcp.tab = { id: tabId, title: tab.title, url: tab.url };
    mcp.autoNext = Boolean(autoNext && GOOGLE_FORM_RE.test(tab.url));
    mcp.connected = true;
    mcp.connecting = false;
    void pollMcp(controller);
    return mcpState();
  } catch (error) {
    if (mcp.controller === controller) {
      mcp.connected = false;
      mcp.connecting = false;
      mcp.token = '';
      mcp.controller = null;
      mcp.error = error.message || 'Could not reach MCP bridge.';
    }
    if (error instanceof TypeError) throw new Error('Cannot reach AutoQuiz. Start your local assistant and check the bridge address.');
    throw error;
  }
}

async function disconnectMcp(notify = true) {
  const wasConnected = mcp.connected;
  const prevUrl = mcp.url;
  const prevToken = mcp.token;
  mcp.controller?.abort();
  mcp.job?.controller.abort();
  mcp.job = null;
  mcp.tab = null;
  mcp.controller = null;
  mcp.connected = false;
  mcp.connecting = false;
  mcp.token = '';
  mcp.error = null;
  if (notify && wasConnected && prevToken) {
    await fetch(prevUrl + '/disconnect', {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: `Bearer ${prevToken}` },
      signal: AbortSignal.timeout(2000),
    }).catch(() => {});
  }
  return mcpState();
}

async function pollMcp(controller) {
  try {
    while (!controller.signal.aborted && mcp.controller === controller) {
      const response = await mcpFetch('/poll', { signal: controller.signal });
      if (response.status === 204) {
        void session.set({ mcpAlive: Date.now() }).catch(() => {});
        continue;
      }
      if (!response.ok) {
        throw new Error(response.status === 401 ? 'MCP bridge token rejected.' : `MCP bridge returned HTTP ${response.status}.`);
      }
      const { id, action, params } = await response.json();
      controller.signal.throwIfAborted();
      let payload;
      try {
        payload = { id, ok: true, result: await handleMcpCommand(action, params) };
      } catch (error) {
        payload = { id, ok: false, error: error.message || String(error) };
      }
      controller.signal.throwIfAborted();
      const sent = await mcpFetch('/result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!sent.ok) throw new Error('Could not return the result. Reconnect AutoQuiz.');
    }
  } catch (error) {
    if (!controller.signal.aborted && mcp.controller === controller) {
      await disconnectMcp(false);
      mcp.error = error.message || 'MCP bridge disconnected.';
    }
  }
}

async function handleMcpCommand(action, params = {}) {
  const tab = await sharedTab();
  if (action === 'tab-info') {
    return { id: tab.id, title: tab.title, url: tab.url, status: mcp.job?.status };
  }
  if (action === 'scan') {
    if (params.exportAll) {
      const template = await exportForm(tab.id, tab.url);
      return { url: tab.url ?? '', title: tab.title ?? '', ...template };
    }
    const { scanFields } = await import('./fields.js');
    const questions = await runInTab(tab.id, scanFields, [null, null, null, false, false, tab.url]);
    return { url: tab.url ?? '', title: tab.title ?? '', questions };
  }
  if (action === 'fill') {
    if (jobs.get(tab.id)?.status.running) throw new Error('A fill is already in progress for this tab.');
    const mode = params.answers !== undefined ? 'file' : (params.provider || 'ollama');
    const autoNext = Boolean(params.autoNext && mcp.autoNext);
    if (params.autoNext && !autoNext) throw new Error('Auto-next was not authorized when sharing this form.');
    const status = { running: true, message: 'Reading questions…' };
    const controller = new AbortController();
    const job = { status, controller };
    jobs.set(tab.id, job);
    mcp.job = job;
    const signal = controller.signal;
    const review = (items, advance, provider) => new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const id = crypto.randomUUID();
      function finish(approved) {
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        mcp.review = null;
        void browser.action?.setBadgeText({ text: '' });
        if (approved) resolve();
        else reject(new Error('Review declined or expired. No further answers applied.'));
      }
      const cancel = () => finish(false);
      const timer = setTimeout(cancel, 300_000);
      signal.addEventListener('abort', cancel, { once: true });
      mcp.review = { id, finish, data: { id, items, advance, provider } };
      void browser.action?.setBadgeText({ text: '!' });
    });
    async function start() {
      if (mode !== 'file') {
        status.message = 'Approve the model request in AutoQuiz.';
        await review([], autoNext, mode);
      }
      const outcome = await fill({
        tabId: tab.id, mode, model: params.model, apiKey: params.apiKey,
        autoNext, answers: params.answers, review,
      }, status, signal);
      Object.assign(status, outcome);
    }
    void start().catch(error => Object.assign(status, { running: false, ok: false, message: error.message }));
    return { pending: true, message: 'Review in AutoQuiz on the shared tab. Check autoquiz_status for the final result.' };
  }
  throw new Error(`Unsupported MCP action: ${action}`);
}

async function waitForSection(runInTab, googleSection, previous, pause) {
  const deadline = Date.now() + 15000;
  let candidate;
  while (Date.now() < deadline) {
    await pause();
    // The previous document may disappear while Firefox injects the check.
    const page = await runInTab(googleSection, previous.formId).catch(() => null);
    if (!page) continue;
    if (page.stopped) throw new Error(page.stopped);
    if (page.invalid) return page;
    // Next can update pageHistory before the new document arrives.
    if (page.section !== previous.section && page.section === candidate?.section
        && page.history === candidate.history && page.url === candidate.url) return page;
    candidate = page;
  }
  throw new Error('Next section did not load. Check required answers and try again.');
}

async function sharedTab() {
  const shared = mcp.tab;
  if (!shared) throw new Error('No shared form.');
  const tab = await browser.tabs.get(shared.id);
  const identity = url => GOOGLE_FORM_RE.test(url)
    ? url.replace(/\/(viewform|formResponse)([?#].*)?$/, '') : url;
  if (shared !== mcp.tab || !tab.url || identity(tab.url) !== identity(shared.url)) {
    throw new Error('The shared form changed. Disconnect and share the new form.');
  }
  return tab;
}
