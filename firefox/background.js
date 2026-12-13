const jobs = new Map();
const session = browser.storage.session;
const statusKey = tabId => `fill:${tabId}`;

browser.runtime.onMessage.addListener((message, sender) => {
  if (message.type === 'continue-fill') {
    const job = jobs.get(sender.tab?.id);
    return Promise.resolve(Boolean(job?.status.running && job.token === message.token && !job.controller.signal.aborted));
  }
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

async function exportForm(tabId) {
  const tab = await browser.tabs.get(tabId);
  const google = /^https:\/\/docs\.google\.com\/forms\//.test(tab.url);
  const { scanFields, exportGoogleForm } = await import('./fields.js');
  const result = await runInTab(tabId, google ? exportGoogleForm : scanFields, google ? [] : [null, null, null, false, true]);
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
  jobs.delete(tabId);
  void session.remove(statusKey(tabId)).catch(console.error);
});

async function fill({ tabId, mode, model, apiKey, autoNext, answers: suppliedAnswers }, job, signal) {
  const saveStatus = () => {
    if (jobs.get(tabId)?.status === job) void session.set({ [statusKey(tabId)]: job }).catch(console.error);
  };
  saveStatus();
  // Extension API calls keep Firefox's event page active during long model requests and retries.
  const checkpoint = setInterval(saveStatus, 10_000);
  try {
    const { MAX_QUESTIONS, ask, wait, validateAnswer, validateModelOptions, indexAnswers, questionKey, sectionQuestionKey, answerByLabel } =
      await import('./answers.js');
    const { scanFields, applyFields, googleSection } = await import('./fields.js');
    const supplied = mode === 'file' ? indexAnswers(suppliedAnswers, { matchSection: true }) : null;
    const config = supplied ? null : validateModelOptions({ provider: mode, model, apiKey });
    const script = async (func, ...args) => {
      signal.throwIfAborted();
      const result = await runInTab(tabId, func, args);
      signal.throwIfAborted();
      return result;
    };
    let current = autoNext ? await script(googleSection) : null;
    if (autoNext && !current?.formId) throw new Error(current?.stopped || 'Wait for the Google Form to load.');
    const visited = new Set();
    let total = 0;
    let filled = 0;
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
      job.message = `${prefix}Applying answers…`;
      filled += current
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
  } catch (error) {
    job.message = signal.aborted ? 'Cancelled. Review any answers already filled.'
      : error.message === 'Ollama returned HTTP 403'
      ? `Ollama blocked this extension. Add this origin to OLLAMA_ORIGINS and restart Ollama.\n${new URL(browser.runtime.getURL('/')).origin}`
      : error.message;
  } finally {
    clearInterval(checkpoint);
    job.running = false;
    job.cancelling = false;
    saveStatus();
  }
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
