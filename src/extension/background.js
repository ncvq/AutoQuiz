import { formScope, profileValue, savedLookup } from './saved.js';
import { personalType } from './web-chat.js';
import { MAX_QUESTIONS, askBatch, wait, validateAnswer, validateModelOptions, questionKey, answerByLabel } from './answers.js';
import { sitePattern, scanFields, applyFields, reviewFields, googleSection, exportGoogleForm } from './fields.js';

const browser = globalThis.browser ?? globalThis.chrome;
const jobs = new Map();
const session = browser.storage.session;
const statusKey = tabId => `fill:${tabId}`;
const GOOGLE_FORM_RE = /^https:\/\/docs\.google\.com\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?[\w-]+\/(?:viewform|formResponse)(?:[?#]|$)/;
const mcp = { connected: false, connecting: false, url: 'http://127.0.0.1:39481', token: '', error: null, controller: null };

browser.runtime.onInstalled?.addListener(({ reason }) => {
  if (reason === 'install') return browser.tabs.create({ url: browser.runtime.getURL('welcome.html') });
});

// Chromium builds without Promise listener support need an explicit response channel.
if (globalThis.location?.protocol === 'chrome-extension:') {
  browser.runtime.onMessage.addListener((message, sender, respond) => {
    handleMessage(message, sender).then(respond, error => respond({ autoQuizError: error.message }));
    return true;
  });
} else {
  browser.runtime.onMessage.addListener(handleMessage);
}

async function resumePoint(status, signal) {
  while (status.paused) await wait(200, signal);
  signal.throwIfAborted();
}

function recordSection(job, result) {
  (job.reports ??= []).push(result);
  return result.filled;
}

async function handleReport({ tabId, token, action, index }) {
  const current = jobs.get(tabId);
  const status = current?.status ?? await savedStatus(tabId);
  const last = status?.reports?.at(-1);
  if (!last || last.token !== token || status.running || current !== jobs.get(tabId)) {
    throw Error('This report is no longer current.');
  }
  if (action === 'retry' && !last.skipped.some(row => row.retry)) throw Error('No failed answers to retry.');
  if (action === 'undo' && !last.undoable) throw Error('No more answers to undo.');
  if (action === 'jump') return runInTab(tabId, reviewFields, [token, action, index]);
  if (!['undo', 'retry'].includes(action)) throw Error('Unknown report action.');
  const controller = new AbortController();
  const job = { status, controller, token };
  status.runId = crypto.randomUUID();
  jobs.set(tabId, job);
  status.running = true;
  status.undoing = action === 'undo';
  status.message = action === 'undo' ? 'Undoing changes…' : 'Retrying failed answers…';
  try {
    const result = await runInTab(tabId, reviewFields, [token, action]);
    for (const row of result.skipped) {
      if (row.reason === 'No answer supplied') row.reason = last.skipped.find(old => old.index === row.index)?.reason ?? row.reason;
    }
    status.reports[status.reports.length - 1] = result;
    if (status.filled != null) status.filled += result.filled - last.filled;
    status.message = action === 'undo'
      ? `Restored ${result.restored} of ${last.filled} answers in this section. Edited or unsupported fields were left alone.`
      : `Retry filled ${result.filled - last.filled} more answers. Review this section before continuing.`;
    if (controller.signal.aborted) status.message = 'Cancelled. Review any answers already filled.';
  } catch (error) {
    status.message = error.message;
  } finally {
    status.running = status.paused = status.cancelling = false;
    delete status.undoing;
    if (jobs.get(tabId) === job) await session.set({ [statusKey(tabId)]: status }).catch(console.error);
    void refreshBadge(tabId);
  }
  return status;
}

async function handleMessage(message, sender) {
  if (message.type === 'continue-fill') {
    const job = jobs.get(sender.tab?.id);
    if (!job?.status.running || job.token !== message.token || job.controller.signal.aborted) return false;
    if (message.applied && job === mcp.job) job.status.filled++;
    try {
      await resumePoint(job.status, job.controller.signal);
      return jobs.get(sender.tab.id) === job;
    } catch { return false; }
  }
  if (message.type === 'mcp-review') {
    const pending = mcp.review;
    if (!pending || message.tabId !== mcp.tab?.id || message.id !== pending.id) {
      throw new Error('This review has expired.');
    }
    pending.finish(message.approve === true);
    return;
  }
  if (message.type === 'mcp-reconnect') {
    mcp.retryWait?.abort();
    return;
  }
  if (message.type === 'mcp-cancel') {
    if (!mcp.job?.status.running || mcp.job.id !== message.id) throw Error('This fill has ended.');
    mcp.job.status.cancelling = true;
    mcp.job.controller.abort();
    return;
  }
  if (message.type === 'mcp-status') {
    if (mcp.connected && mcp.web && !mcp.retrying) {
      const controller = mcp.controller;
      return mcpFetch('/web-status', { signal: controller.signal }).then(async response => {
        if (!response.ok) throw Error('Web companion unavailable.');
        const web = await response.json();
        if (controller === mcp.controller) mcp.web = web;
        return { mcp: mcpState() };
      });
    }
    return { mcp: mcpState() };
  }
  if (message.type === 'mcp-connect') return connectMcp(message).then(state => ({ mcp: state }));
  if (message.type === 'mcp-disconnect') return disconnectMcp(true).then(state => ({ mcp: state }));
  const current = jobs.get(message.tabId);
  if (message.type === 'status') return current?.status ?? savedStatus(message.tabId);
  if (message.type === 'report') return handleReport(message);
  if (message.type === 'pause') {
    if (!current?.status.running || current.status.runId !== message.runId || current.controller.signal.aborted) {
      throw Error('This fill has ended.');
    }
    current.status.paused = message.paused === true;
    return current.status;
  }
  if (message.type === 'web-scan') {
    if (message.full) return fullQuestions(message.tabId, message.url);
    return runInTab(message.tabId, scanFields, [null, null, null, false, false, message.url]);
  }
  if (message.type === 'export-form') return exportForm(message.tabId);
  if (message.type === 'cancel') {
    if (current?.status.running) {
      current.status.cancelling = true;
      current.status.message = 'Cancelling…';
      current.controller.abort();
    }
    return current?.status ?? null;
  }
  if (message.type !== 'start') return undefined;
  if (current?.status.running) return { error: 'A fill is already in progress for this tab.' };

  const status = { running: true, runId: crypto.randomUUID(), message: 'Reading questions…' };
  const controller = new AbortController();
  jobs.set(message.tabId, { status, controller });
  if (message.mode === 'web') {
    void applyWebReply(message, status, controller.signal);
  } else {
    void fill(message, status, controller.signal);
  }
  return status;
}

async function fullQuestions(tabId, url) {
  if (!GOOGLE_FORM_RE.test(url)) throw Error('Open a Google Form to read all sections.');
  const current = await runInTab(tabId, googleSection, []);
  if (current?.url !== url || !/^\d+$/.test(current.section)) {
    throw Error('Cannot identify this section. Turn off Auto-next to use the current page.');
  }
  const template = await exportForm(tabId, url);
  const visible = await runInTab(tabId, scanFields, [null, current, null, false, false, url]);
  const remaining = template.questions.filter(q => q.section > Number(current.section) + 1
    && !['file', 'unsupported'].includes(q.type));
  return [...visible, ...remaining];
}

async function savedStatus(tabId) {
  const key = statusKey(tabId);
  const saved = (await session.get(key))[key];
  return saved?.running ? { running: false, message: 'Fill interrupted. Review the form before trying again.' } : saved ?? null;
}

async function exportForm(tabId, sharedUrl = null) {
  const tab = await browser.tabs.get(tabId);
  const google = /^https:\/\/docs\.google\.com\/forms\//.test(tab.url);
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
  if (frame?.result === null && (func === scanFields || func === applyFields || func === reviewFields)) {
    throw Error('Could not verify the form. Check for changes and scan again.');
  }
  if (frame?.result === undefined) throw new Error('Cannot access this tab. Open a regular form page.');
  return frame.result;
}

const scans = new Map();

async function refreshBadge(tabId, currentTab) {
  if (!browser.action?.setBadgeText) return;
  const scan = Symbol();
  scans.set(tabId, scan);
  let count;
  try {
    const tab = currentTab ?? await browser.tabs.get(tabId);
    const site = sitePattern(tab.url);
    const key = 'detect:' + site;
    if (site && tab.status === 'complete' && (await browser.storage.local.get(key))[key]
        && await browser.permissions.contains({ origins: [site] })) {
      count = await runInTab(tabId, scanFields, [null, null, null, false, false, tab.url, false, true]);
    }
  } catch {
    // Navigation, inaccessible pages and ambiguous forms have no count.
  }
  if (scans.get(tabId) !== scan) return;
  scans.delete(tabId);
  const reviewing = mcp.review && mcp.tab?.id === tabId;
  await browser.action.setBadgeText({ tabId, text: reviewing ? '!' : count ? String(count) : null }).catch(() => {});
}

browser.tabs.onUpdated?.addListener((tabId, change, tab) => {
  if (change.status || change.url) void refreshBadge(tabId, tab);
});
browser.tabs.onActivated?.addListener(({ tabId }) => void refreshBadge(tabId));
browser.storage.onChanged?.addListener(async (changes, area) => {
  if (area !== 'local') return;
  for (const key of Object.keys(changes)) {
    if (!key.startsWith('detect:')) continue;
    const tabs = await browser.tabs.query(changes[key].newValue ? { url: key.slice(7) } : {});
    for (const tab of tabs) {
      if (!tab.url || key === 'detect:' + sitePattern(tab.url)) void refreshBadge(tab.id, tab);
    }
  }
});

browser.permissions?.onRemoved?.addListener(async ({ origins }) => {
  if (origins?.length) await browser.storage.local.remove(origins.map(site => 'detect:' + site));
});

async function notifyCompletion(filled, total) {
  if (!browser.notifications?.create || !await browser.permissions.contains({ permissions: ['notifications'] })) return;
  await browser.notifications.create({
    type: 'basic', iconUrl: browser.runtime.getURL('icon.png'),
    title: filled === total ? 'AutoQuiz finished' : 'AutoQuiz finished with unanswered questions',
    message: `Filled ${filled} of ${total} detected questions. Review the form before submitting.`,
  });
}

browser.tabs.onRemoved.addListener(tabId => {
  scans.delete(tabId);
  jobs.get(tabId)?.controller.abort();
  if (mcp.tab?.id === tabId) {
    if (mcp.links) mcp.tab = null;
    else void disconnectMcp();
  }
  jobs.delete(tabId);
  void session.remove('hybrid:' + tabId).catch(console.error);
  void session.remove('followup:' + tabId).catch(console.error);
  void session.remove(statusKey(tabId)).catch(console.error);
});

async function fill({ tabId, mode, model, apiKey, autoNext, answers: suppliedAnswers, review, automatic, webQuestions, url, profile, memory, smart, batch }, job, signal) {
  const saveStatus = () => {
    if (jobs.get(tabId)?.status === job) void session.set({ [statusKey(tabId)]: job }).catch(console.error);
  };
  saveStatus();
  // Extension API calls keep the background context active during long model requests and retries.
  const checkpoint = setInterval(saveStatus, 10_000);
  let total = 0;
  let filled = 0;
  try {
    const supplied = mode === 'file';
    if (supplied && suppliedAnswers === undefined) throw Error('Choose a JSON answer file or a profile first.');
    const lookup = savedLookup(suppliedAnswers, memory, smart);
    const scoped = profile || memory?.length || (!supplied && suppliedAnswers);
    if (scoped && (!formScope(url) || (await browser.tabs.get(tabId)).url !== url)) throw Error('Reopen AutoQuiz on the original form.');
    const config = supplied ? null : validateModelOptions({ provider: mode, model, apiKey });
    const script = async (func, ...args) => {
      await resumePoint(job, signal);
      if (scoped && func === scanFields) {
        const tab = await browser.tabs.get(tabId);
        if (formScope(tab.url) !== formScope(url)) throw Error('The form changed. Scan again.');
        args.push(false, tab.url);
      }
      if (review || automatic) {
        const tab = await sharedTab();
        if (func === scanFields) args.push(false, tab.url, true);
        if (func === googleSection && !args.length) args.push(tab.url.match(/\/([\w-]+)\/(?:viewform|formResponse)/)[1]);
      }
      signal.throwIfAborted();
      const result = await runInTab(tabId, func, args);
      if (func === applyFields || (func === scanFields && args[2])) {
        recordSection(job, result);
        for (const row of result.skipped) {
          if (row.reason === 'No answer supplied') row.reason = signal.aborted ? 'Fill cancelled'
            : supplied ? (webQuestions ? 'Skipped in review' : 'No matching answer in key') : 'Model supplied no answer';
        }
      }
      signal.throwIfAborted();
      return result;
    };
    if (webQuestions) {
      const actual = await fullQuestions(tabId, url);
      const signature = rows => rows.map(row => JSON.stringify(row, Object.keys(row).sort())).join('\n');
      if (signature(actual) !== signature(webQuestions)) throw Error('Form changed. Copy a fresh prompt from this form.');
    }
    let current = autoNext ? await script(googleSection) : null;
    if (webQuestions && current?.url !== url) throw Error('The form changed. Scan again.');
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
      const section = current?.history && /^\d+$/.test(current.section) ? Number(current.section) + 1 : undefined;
      if (review || automatic) {
        Object.assign(job, { section: section ?? questions[0]?.section, sectionTotal: questions.length, checked: 0, total, filled });
      }
      if (questions.length > MAX_QUESTIONS) throw new Error('This section exceeds the 80-question limit.');
      const answers = [];
      const prefix = section ? `Section ${section}. ` : '';
      const pending = [];
      for (const [index, data] of questions.entries()) {
        const value = profileValue(data, profile) || lookup(data);
        if (value !== undefined) {
          answers.push([index, validateAnswer(answerByLabel(value, data), data)]);
        } else if (supplied || personalType(data)) {
          continue;
        } else if (data.type === 'date' && /^(?:(?:enter|provide) )?(?:what is )?today['’]s date[.?]?$/.test(questionKey(data.question))) {
          const now = new Date();
          answers.push([index, [now.getFullYear(), now.getMonth() + 1, now.getDate()]
            .map(value => String(value).padStart(2, '0')).join('-')]);
        } else pending.push(index);
      }
      const size = batch ? 5 : 1;
      if (review || automatic) job.checked = questions.length - pending.length;
      for (let offset = 0; offset < pending.length; offset += size) {
        await resumePoint(job, signal);
        const indexes = pending.slice(offset, offset + size);
        const end = offset + indexes.length;
        const progress = `${prefix}Checking question${indexes.length > 1 ? 's' : ''} ${offset + 1}${indexes.length > 1 ? '–' + end : ''} of ${pending.length}…`;
        job.message = progress;
        const raw = await askBatch(config, indexes.map(i => questions[i]), {
          signal, beforeSend: () => resumePoint(job, signal),
          onRetry(seconds) {
            job.message = `${progress} Groq rate limit. Retrying at ${new Date(Date.now() + seconds * 1000).toLocaleTimeString()}.`;
          },
        });
        signal.throwIfAborted();
        indexes.forEach((index, i) => {
          const answer = validateAnswer(raw[i], questions[index]);
          if (answer !== null) answers.push([index, answer]);
        });
        if (review || automatic) job.checked += indexes.length;
      }
      answers.sort(([a], [b]) => a - b);
      if (review && (answers.length || autoNext)) {
        job.message = 'Open AutoQuiz on the shared tab to review this section.';
        await review(answers.map(([index, value]) => {
          const { question, choices } = questions[index];
          return { question, answer: Array.isArray(value) ? value.map(i => choices[i]).join(', ') : String(value) };
        }), autoNext);
        signal.throwIfAborted();
      }
      job.message = `${prefix}Applying answers…`;
      const applied = (current || review || automatic)
        ? await script(scanFields, token, current, { questions, answers }, true)
        : await script(applyFields, token, answers);
      if (!supplied) for (const row of applied.skipped) {
        if (personalType(questions[row.index]) && row.reason === 'Model supplied no answer') row.reason = 'Personal field left for you';
      }
      filled += applied.filled;
      if (review || automatic) job.filled = filled;
      if (!autoNext) break;
      const result = await script(googleSection, current.formId, current.section);
      if (result.stopped) throw new Error(`Filled ${filled} of ${total} detected questions. ${result.stopped}`);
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
    void notifyCompletion(filled, total).catch(console.error);
    return { ok: true, message: job.message, filled, total };
  } catch (error) {
    job.message = signal.aborted ? 'Cancelled. Review any answers already filled.'
      : error.message === 'Ollama returned HTTP 403'
      ? `Ollama blocked this extension. Add this origin to OLLAMA_ORIGINS and restart Ollama.\n${browser.runtime.getURL('/').replace(/\/$/, '')}`
      : error.message;
    return { ok: false, message: job.message, filled: Math.max(filled, job.filled ?? 0), total };
  } finally {
    clearInterval(checkpoint);
    void refreshBadge(tabId);
    job.running = job.paused = false;
    job.cancelling = false;
    saveStatus();
  }
}

function mcpState() {
  return {
    retrying: mcp.retrying, connected: mcp.connected, connecting: mcp.connecting, url: mcp.url, error: mcp.error,
    web: mcp.web, links: mcp.links, tabId: mcp.tab?.id, title: mcp.tab?.title, autoNext: mcp.autoNext,
    review: mcp.review?.data, lastResponse: mcp.lastResponse, retryAt: mcp.retryAt,
    job: mcp.job && { ...mcp.job.status, scanId: undefined, id: mcp.job.id },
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
    headers: { Authorization: `Bearer ${mcp.token}`, 'X-AutoQuiz-Session': mcp.sessionId, ...options.headers },
  });
}

async function pingMcp(signal) {
  const response = await mcpFetch('/ping', {
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  });
  if (response.status === 401) throw Error('Pairing code did not match. Check the code from your local setup.');
  if (response.status === 409) throw Error('Another browser is sharing. Stop sharing there first or wait 20 seconds after closing it.');
  if (!response.ok) throw Error(`MCP bridge returned HTTP ${response.status}.`);
  if (!(await response.json()).sessions) throw Error('Update the AutoQuiz companion to 1.7.1 or later and restart it.');
  signal.throwIfAborted();
  mcp.lastResponse = Date.now();
}

async function connectMcp({ url, token, tabId, autoNext, links = false, webProvider }) {
  await disconnectMcp(true);
  if (webProvider && (!['claude', 'chatgpt'].includes(webProvider) || !links || !/^http:\/\/127\.0\.0\.1:\d+$/.test(url))) {
    throw Error('Web connections require the web companion and link mode.');
  }
  const tab = links ? null : await browser.tabs.get(tabId);
  if (!links && (!tab.url || !/^https?:/.test(tab.url))) throw new Error('Open a web form before sharing.');
  const origin = parseBridgeUrl(url);
  const secret = token?.trim();
  if (!secret) throw new Error('Enter the MCP bridge token.');
  const controller = new AbortController();
  mcp.url = origin;
  mcp.token = secret;
  mcp.sessionId = crypto.randomUUID();
  mcp.connecting = true;
  mcp.connected = false;
  mcp.error = null;
  mcp.controller = controller;
  let paired = false;
  try {
    await pingMcp(controller.signal);
    paired = true;
    controller.signal.throwIfAborted();
    if (webProvider) {
      const started = await mcpFetch('/start/' + webProvider, { method: 'POST', signal: controller.signal });
      if (!started.ok) throw Error('Start the AutoQuiz web companion first.');
      const web = await started.json();
      controller.signal.throwIfAborted();
      mcp.web = web;
    }
    mcp.links = links;
    mcp.tab = links ? null : { id: tabId, title: tab.title, url: tab.url };
    mcp.autoNext = links || Boolean(autoNext && GOOGLE_FORM_RE.test(tab.url));
    mcp.connected = true;
    mcp.connecting = false;
    void pollMcp(controller);
    return mcpState();
  } catch (error) {
    if (error instanceof TypeError) error = Error(webProvider
      ? 'Start the web companion and paste its current pairing code.'
      : 'Start your desktop assistant and check the port in Advanced settings.');
    if (mcp.controller === controller) {
      await disconnectMcp(paired);
      if (!mcp.controller) mcp.error = error.message || 'Could not reach MCP bridge.';
    }
    throw error;
  }
}

async function disconnectMcp(notify = true) {
  const wasConnected = mcp.connected || mcp.connecting;
  const prevSession = mcp.sessionId;
  mcp.retrying = false;
  mcp.retryWait = mcp.retryAt = mcp.lastResponse = null;
  const prevUrl = mcp.url;
  const prevToken = mcp.token;
  mcp.controller?.abort();
  mcp.job?.controller.abort();
  mcp.job = null;
  mcp.web = null;
  mcp.links = false;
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
      headers: { Authorization: `Bearer ${prevToken}`, 'X-AutoQuiz-Session': prevSession },
      signal: AbortSignal.timeout(2000),
    }).catch(() => {});
  }
  return mcpState();
}

// Only retry the idle poll. Never replay a command or its result.
async function pollWithRetry(signal) {
  for (let attempt = 0; ; attempt++) {
    try {
      if (attempt) {
        await pingMcp(signal);
        signal.throwIfAborted();
        mcp.retrying = false;
      }
      const response = await mcpFetch('/poll', {
        signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
      });
      signal.throwIfAborted();
      return response;
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof TypeError || error.name === 'TimeoutError')) throw error;
      if (attempt === 4) throw Error('Lost connection. Restart the companion and reconnect AutoQuiz.');
      mcp.retrying = true;
      mcp.job?.controller.abort();
      const pause = 1000 * 2 ** attempt;
      const retry = mcp.retryWait = new AbortController();
      mcp.retryAt = Date.now() + pause;
      await wait(pause, AbortSignal.any([signal, retry.signal])).catch(() => signal.throwIfAborted());
      signal.throwIfAborted();
      mcp.retryWait = mcp.retryAt = null;
    }
  }
}

async function pollMcp(controller) {
  try {
    while (!controller.signal.aborted && mcp.controller === controller) {
      const response = await pollWithRetry(controller.signal);
      controller.signal.throwIfAborted();
      if (response.ok) mcp.lastResponse = Date.now();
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
      controller.signal.throwIfAborted();
      mcp.lastResponse = Date.now();
    }
  } catch (error) {
    if (!controller.signal.aborted && mcp.controller === controller) {
      await disconnectMcp();
      if (!mcp.controller) mcp.error = error.message || 'MCP bridge disconnected.';
    }
  }
}

async function scanLink(url) {
  if (mcp.job?.status.running) throw new Error('A fill is running. Check autoquiz_status.');
  const short = /^https:\/\/forms\.gle\/[\w-]+(?:[?#].*)?$/.test(url);
  if (typeof url !== 'string' || !(short || (GOOGLE_FORM_RE.test(url) && new URL(url).pathname.endsWith('/viewform')))) {
    throw new Error('Pass a Google Forms respondent link from the user.');
  }
  const { signal } = mcp.controller;
  mcp.tab = null;
  mcp.job = null;
  const opened = await browser.tabs.create({ url, active: true });
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    const tab = await browser.tabs.get(opened.id);
    if (tab.status === 'complete' && GOOGLE_FORM_RE.test(tab.url) && new URL(tab.url).pathname.endsWith('/viewform')) {
      const template = await exportForm(tab.id, tab.url);
      signal.throwIfAborted();
      const scanId = crypto.randomUUID();
      mcp.tab = { id: tab.id, title: tab.title, url: tab.url, requested: url, scanId, template };
      return { scanId, url: tab.url, ...template };
    }
    await wait(250, signal);
  }
  throw new Error('Could not open a respondent form. Check sign-in and access, then scan again.');
}

async function handleMcpCommand(action, params = {}) {
  if (mcp.links) {
    if (action === 'scan') return scanLink(params.url);
    if (action === 'tab-info' && !mcp.tab) return { readyForLinks: true };
    if (action === 'fill') {
      if (!mcp.tab?.scanId || params.scanId !== mcp.tab.scanId || params.answers === undefined) {
        throw new Error('Scan the Google Forms link first, then supply its scanId and answers.');
      }
      if (params.url !== undefined && ![mcp.tab.requested, mcp.tab.url].includes(params.url)) {
        throw new Error('This URL does not match the scanned form.');
      }
      const target = await sharedTab();
      const template = await exportForm(target.id, target.url);
      if (target.url !== mcp.tab?.url || JSON.stringify(template) !== JSON.stringify(mcp.tab.template)) {
        throw new Error('The scanned form changed. Scan the link again.');
      }
    }
  } else if (params.url !== undefined || params.scanId !== undefined) {
    throw new Error('Select Google Forms links in AutoQuiz and connect, or omit the URL for the shared tab.');
  }
  const tab = await sharedTab();
  if (action === 'tab-info') {
    return { id: tab.id, title: tab.title, url: tab.url, status: mcp.job && { ...mcp.job.status, reports: undefined, runId: undefined } };
  }
  if (action === 'scan') {
    if (params.exportAll) {
      const template = await exportForm(tab.id, tab.url);
      return { url: tab.url ?? '', title: tab.title ?? '', ...template };
    }
    const questions = await runInTab(tab.id, scanFields, [null, null, null, false, false, tab.url]);
    return { url: tab.url ?? '', title: tab.title ?? '', questions };
  }
  if (action === 'fill') {
    if (jobs.get(tab.id)?.status.running) throw new Error('A fill is already in progress for this tab.');
    const mode = params.answers !== undefined ? 'file' : (params.provider || 'ollama');
    const automatic = mcp.links;
    const sections = mcp.tab.template?.sections?.length;
    if (automatic) {
      delete mcp.tab.scanId;
      delete mcp.tab.template;
    }
    const autoNext = mcp.autoNext && (params.autoNext ?? automatic);
    if (params.autoNext && !autoNext) throw new Error('Auto-next was not authorized when sharing this form.');
    const status = { running: true, runId: crypto.randomUUID(), message: 'Reading questions…', scanId: params.scanId, sections };
    const controller = new AbortController();
    const job = { status, controller, id: crypto.randomUUID() };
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
        void browser.action?.setBadgeText?.({ text: '' });
        void refreshBadge(tab.id);
        if (approved) resolve();
        else reject(new Error('Review declined or expired. No further answers applied.'));
      }
      const cancel = () => finish(false);
      const timer = setTimeout(cancel, 300_000);
      signal.addEventListener('abort', cancel, { once: true });
      mcp.review = { id, finish, data: { id, items, advance, provider } };
      void browser.action?.setBadgeText?.({ text: '!' });
      void browser.action?.setBadgeText?.({ tabId: tab.id, text: '!' });
    });
    async function start() {
      if (mode !== 'file') {
        status.message = 'Approve the model request in AutoQuiz.';
        await review([], autoNext, mode);
      }
      const outcome = await fill({
        tabId: tab.id, mode, model: params.model, apiKey: params.apiKey,
        autoNext, answers: params.answers, automatic, review: automatic ? undefined : review,
      }, status, signal);
      Object.assign(status, outcome);
    }
    void start().catch(error => Object.assign(status, { running: false, ok: false, message: error.message }));
    if (automatic) return { pending: true, message: 'Filling automatically. Poll autoquiz_status for the final result.' };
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

async function applyWebReply({ tabId, url, questions, answers }, status, signal) {
  const token = crypto.randomUUID();
  jobs.get(tabId).token = token;
  try {
    signal.throwIfAborted();
    const result = await runInTab(tabId, scanFields, [token, null, { questions, answers }, true, false, url]);
    const filled = recordSection(status, result);
    signal.throwIfAborted();
    void notifyCompletion(filled, questions.length).catch(console.error);
    status.message = `Filled ${filled} of ${questions.length} questions. Review the page before continuing.`;
  } catch (error) {
    status.message = signal.aborted ? 'Cancelled. Review any answers already filled.' : error.message;
  } finally {
    void refreshBadge(tabId);
    status.running = status.paused = status.cancelling = false;
    if (jobs.get(tabId)?.status === status) await session.set({ [statusKey(tabId)]: status }).catch(console.error);
  }
}
