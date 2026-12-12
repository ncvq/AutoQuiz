const jobs = new Map();

browser.runtime.onMessage.addListener((message) => {
  if (message.type === 'status') return Promise.resolve(jobs.get(message.tabId) || null);
  if (message.type !== 'start') return undefined;
  if (jobs.get(message.tabId)?.running) return Promise.resolve({ error: 'A fill is already in progress for this tab.' });

  const job = { running: true, message: 'Reading questions…' };
  jobs.set(message.tabId, job);
  void fill(message, job);
  return Promise.resolve(job);
});

browser.tabs.onRemoved.addListener((tabId) => jobs.delete(tabId));

async function fill({ tabId, mode, model, apiKey, autoNext, answers: suppliedAnswers }, job) {
  try {
    const { MAX_QUESTIONS, ask, validateAnswer, validateModelOptions, indexAnswers, questionKey, answerByLabel } =
      await import('./answers.js');
    const { scanFields, applyFields, googleSection } = await import('./fields.js');
    const supplied = mode === 'file' ? indexAnswers(suppliedAnswers) : null;
    const config = supplied ? null : validateModelOptions({ provider: mode, model, apiKey });
    const runInTab = async (func, ...args) => {
      const [frame] = await browser.scripting.executeScript({ target: { tabId }, func, args });
      if (frame?.error) throw new Error(frame.error.message || String(frame.error));
      if (frame?.result === undefined) throw new Error('Cannot access this tab. Open a regular form page.');
      return frame.result;
    };
    let current = autoNext ? await runInTab(googleSection) : null;
    if (autoNext && !current?.formId) throw new Error(current?.stopped || 'Wait for the Google Form to load.');
    const visited = new Set();
    let total = 0;
    let filled = 0;
    while (true) {
      if (current) visited.add(current.section);
      const token = crypto.randomUUID();
      const questions = await runInTab(scanFields, token, current);
      if (!questions.length && !autoNext) throw new Error('No supported unanswered fields found. Open the form’s respondent page.');
      total += questions.length;
      if (questions.length > MAX_QUESTIONS) throw new Error('This section exceeds the 80-question limit.');
      const answers = [];
      for (const [index, data] of questions.entries()) {
        const prefix = autoNext ? `Section ${visited.size}. ` : '';
        const progress = `${prefix}Checking question ${index + 1} of ${questions.length}…`;
        job.message = progress;
        const key = questionKey(data.question);
        if (supplied && !supplied.has(key)) continue;
        const raw = supplied ? answerByLabel(supplied.get(key), data) : await ask(config, data.question, data, seconds => {
          job.message = `${progress} Groq rate limit. Retrying at ${new Date(Date.now() + seconds * 1000).toLocaleTimeString()}.`;
        });
        const answer = validateAnswer(raw, data);
        if (answer !== null) answers.push([index, answer]);
      }
      filled += current
        ? await runInTab(scanFields, token, current, { questions, answers })
        : await runInTab(applyFields, token, answers);
      if (!autoNext) break;
      const result = await runInTab(googleSection, current.formId, current.section);
      if (result.stopped) throw new Error(result.stopped);
      if (result.invalid) throw new Error('Check the highlighted answers before continuing.');
      if (!result.advanced) break;
      job.message = 'Waiting for the next section…';
      current = await waitForSection(runInTab, googleSection, current);
      if (visited.has(current.section)) throw new Error('This section was already visited. Review the form.');
    }
    job.message = `Filled ${filled} of ${total} detected questions. Review the form before submitting.`;
  } catch (error) {
    job.message = error.message === 'Ollama returned HTTP 403'
      ? `Ollama blocked this extension. Add this origin to OLLAMA_ORIGINS and restart Ollama.\n${new URL(browser.runtime.getURL('/')).origin}`
      : error.message;
  } finally {
    job.running = false;
  }
}

async function waitForSection(runInTab, googleSection, previous) {
  const deadline = Date.now() + 15000;
  let candidate;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    // The previous document may disappear while Firefox injects the check.
    const page = await runInTab(googleSection, previous.formId).catch(() => null);
    if (!page) continue;
    if (page.stopped) throw new Error(page.stopped);
    if (page.invalid) throw new Error('Check the highlighted answers before continuing.');
    // Next can update pageHistory before the new document arrives.
    if (page.section !== previous.section && page.section === candidate?.section
        && page.history === candidate.history && page.url === candidate.url) return page;
    candidate = page;
  }
  throw new Error('Next section did not load. Check required answers and try again.');
}
