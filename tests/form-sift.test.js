import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { chromium } from 'playwright';
import { fillForm } from '../src/cli/form-sift.js';

test('scrolls to late-loaded questions, reads pixels, and fills the correct controls', async (t) => {
  const requests = [];
  let invalid = true;
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const payload = JSON.parse(body);
    assert.equal(request.url, '/api/generate');
    assert.equal(payload.model, 'test-model');
    const input = JSON.parse(payload.prompt);
    if (input.type === 'radio') {
      assert.deepEqual(payload.format.properties.answer.anyOf, [
        { type: 'string', enum: ['1', '2'] }, { type: 'null' },
      ]);
    }
    requests.push(input);
    const answer = /capital of france/i.test(input.question) ? 'Paris'
      : /red planet/i.test(input.question) ? (invalid ? '99' : '2')
      : /prime numbers/i.test(input.question) ? ['1', '3']
      : /stores an image/i.test(input.question) ? '2'
      : null;
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ response: JSON.stringify({ answer }) }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  await page.setContent(`
    <style>body{font:26px sans-serif;background:white;color:black}
    label,textarea,input,select{display:block}input[type=radio],input[type=checkbox]{display:inline}
    label[for=capital]::before{content:"What is the capital of France?"}</style>
    <form onsubmit="window.submitted = true; return false">
    <label for="capital"></label><textarea id="capital"></textarea>
    <label for="existing">Saved answer</label><input id="existing" value="Keep me">
    <div style="height:1800px"></div><div id="late"></div>
    <button>Submit</button></form>
    <script>
    window.addEventListener('scroll', () => {
      if (scrollY + innerHeight + 2 >= document.documentElement.scrollHeight && !late.children.length) {
        late.innerHTML = '<fieldset><legend>Which is the red planet?</legend>' +
          '<label><input type="radio" name="planet">Venus</label>' +
          '<label><input type="radio" name="planet">Mars</label></fieldset>' +
          '<fieldset><legend>Which are prime numbers?</legend>' +
          '<label><input type="checkbox" name="prime">2</label>' +
          '<label><input type="checkbox" name="prime">4</label>' +
          '<label><input type="checkbox" name="prime">7</label></fieldset>' +
          '<label for="format">Which format stores an image?</label>' +
          '<select id="format"><option value="">Choose one</option><option>TXT</option><option>PNG</option></select>' +
          '<label for="unknown">What is your home address?</label><textarea id="unknown"></textarea>';
      }
    });
    </script>`);
  const config = { model: 'test-model', endpoint: `http://127.0.0.1:${server.address().port}` };
  await assert.rejects(fillForm(page, config), /invalid choice/i);
  assert.equal(await page.locator('#capital').inputValue(), '');
  invalid = false;
  requests.length = 0;
  const result = await fillForm(page, config);
  assert.equal(result.filled, 4);
  assert.equal(result.skipped.length, 1);
  assert.equal(await page.locator('#capital').inputValue(), 'Paris');
  assert.match(requests[0].question, /capital of france/i);
  assert.equal(await page.locator('#existing').inputValue(), 'Keep me');
  assert.equal(await page.locator('#format').inputValue(), 'PNG');
  assert.equal(await page.locator('#unknown').inputValue(), '');
  assert.equal(await page.getByLabel('Mars').isChecked(), true);
  assert.equal(await page.getByLabel('2', { exact: true }).isChecked(), true);
  assert.equal(await page.getByLabel('4', { exact: true }).isChecked(), false);
  assert.equal(await page.getByLabel('7', { exact: true }).isChecked(), true);
  assert.deepEqual(requests[1].choices, ['Venus', 'Mars']);
  assert.equal(await page.evaluate(() => Boolean(window.submitted)), false);
  assert.equal(await page.evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 2), true);
});

for (const [provider, endpoint] of [
  ['openai', 'https://api.openai.com/v1/responses'],
  ['groq', 'https://api.groq.com/openai/v1/responses'],
]) {
  test(`fills ${provider} structured answers and leaves refused questions blank`, async (t) => {
    const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
    t.after(() => browser.close());
    const page = await browser.newPage({ deviceScaleFactor: 2 });
    await page.setContent(`
      <style>body{font:26px sans-serif}label,input{display:block}</style>
      <form>
        <label for="capital">What is the capital of France?</label><input id="capital">
        <label for="address">What is your home address?</label><input id="address">
      </form>`);
    const request = t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(url, endpoint);
      assert.equal(options.headers.Authorization, 'Bearer test-key');
      assert.equal(options.redirect, 'error');
      const body = JSON.parse(options.body);
      assert.equal(body.store, false);
      assert.equal(body.model, 'test-cloud-model');
      assert.equal(body.text.format.strict, true);
      assert.deepEqual(body.text.format.schema.required, ['answer']);
      const { question } = JSON.parse(body.input);
      const content = /capital of france/i.test(question)
        ? { type: 'output_text', text: '{"answer":"Paris"}' }
        : { type: 'refusal', refusal: 'Unavailable' };
      return Response.json({
        status: 'completed',
        output: [{ type: 'reasoning' }, { type: 'message', content: [content] }],
      });
    });
    const result = await fillForm(page, { provider, model: 'test-cloud-model', apiKey: 'test-key' });
    assert.equal(request.mock.callCount(), 2);
    assert.deepEqual(result, { filled: 1, skipped: ['Field 2: model did not supply an answer'] });
    assert.equal(await page.locator('#capital').inputValue(), 'Paris');
    assert.equal(await page.locator('#address').inputValue(), '');
  });
}

test('fills supplied answers by question and option label without requesting a model', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  await page.setContent(`
    <style>body{font:26px sans-serif}label[for=name]::before{content:"Full name"}</style>
    <form>
      <label for="name"></label><input id="name">
      <fieldset><legend>2. Which HTTP status code means Gone?</legend>
        <label><input type="radio" name="status">404</label>
        <label><input type="radio" name="status">410</label>
      </fieldset>
      <fieldset><legend>Which are programming languages?</legend>
        <label><input type="checkbox" name="language">Python</label>
        <label><input type="checkbox" name="language">PNG</label>
        <label><input type="checkbox" name="language">Rust</label>
      </fieldset>
      <label for="format">File format</label>
      <select id="format"><option value="">Choose one</option><option value="png-1">PNG</option></select>
      <label for="saved">Saved answer</label><input id="saved" value="Keep me">
      <label for="optional">Optional field</label><input id="optional">
    </form>`);
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Answer-file mode must work without a model');
  });
  const answers = {
    'Full name': 'Ada Lovelace',
    'Which HTTP status code means Gone?': '410',
    'Which are programming languages?': ['Python', 'Rust'],
    'File format': 'png',
    'Saved answer': 'Replace me',
  };
  await assert.rejects(fillForm(page, { answers: { ...answers, 'File format': 'PDF' } }), /invalid or ambiguous option label/i);
  assert.equal(await page.locator('#name').inputValue(), '');
  const result = await fillForm(page, { answers });
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(result, { filled: 4, skipped: ['Field 6: no matching answer in file'] });
  assert.equal(await page.locator('#name').inputValue(), 'Ada Lovelace');
  assert.equal(await page.getByLabel('410').isChecked(), true);
  assert.equal(await page.getByLabel('Python').isChecked(), true);
  assert.equal(await page.getByLabel('Rust').isChecked(), true);
  assert.equal(await page.getByRole('checkbox', { name: 'PNG' }).isChecked(), false);
  assert.equal(await page.locator('#format').inputValue(), 'png-1');
  assert.equal(await page.locator('#saved').inputValue(), 'Keep me');
});

test('extension fills hosted groups, preserves edits and rejects stale scans', async (t) => {
  const { scanFields, applyFields } = await import('../src/extension/fields.js');
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`
    <div id="question-list">
      <div data-automation-id="questionItem">
        <div role="heading">Select languages</div>
        <div role="group">
          <label><input type="checkbox">Python</label>
          <label><input type="checkbox">Rust</label>
        </div>
      </div>
      <div role="listitem">
        <div role="heading">Choose one *</div>
        <div role="radiogroup">
          <div role="radio" aria-label="A" aria-checked="false">A</div>
          <div role="radio" aria-label="B" aria-checked="false"
            onclick="this.setAttribute('aria-checked','true')">B</div>
        </div>
      </div>
      <label for="city">City</label><input id="city">
      <input type="password" aria-label="Secret">
    </div>`);
  const questions = await page.evaluate(scanFields, 'first');
  assert.deepEqual(questions.map(q => q.question), ['Select languages', 'Choose one', 'City']);
  assert.deepEqual(questions[0].choices, ['Python', 'Rust']);
  await page.evaluate(scanFields, 'second');
  await assert.rejects(page.evaluate(applyFields, 'first'), /Tab changed/);
  await page.locator('#city').fill('Manila');
  const apply = await page.evaluateHandle(() => globalThis.formSiftRun);
  const filled = await apply.evaluate(run => run.apply([[0, [0, 1]], [1, [1]], [2, 'Paris']]));
  assert.equal(filled, 2);
  assert.equal(await page.locator('input:checked').count(), 2);
  assert.equal(await page.locator('[aria-checked=true]').innerText(), 'B');
  assert.equal(await page.locator('#city').inputValue(), 'Manila');
});

async function extensionRunner(t, page, beforeExecute) {
  let listener;
  const session = {};
  const original = globalThis.browser;
  t.after(() => { globalThis.browser = original; });
  globalThis.browser = {
    runtime: { onMessage: { addListener(fn) { listener = fn; } } },
    storage: { session: {
      get: async key => ({ [key]: structuredClone(session[key]) }),
      set: async updates => Object.assign(session, structuredClone(updates)),
      remove: async key => { delete session[key]; },
    } },
    tabs: { onRemoved: { addListener() {} }, get: async id => ({ id, title: 'Demo', url: page.url() }) },
    scripting: { async executeScript({ func, args }) {
      await beforeExecute?.(func, args);
      const handle = await page.evaluateHandle(func => (0, eval)(`(${func})`), func.toString());
      const result = await handle.evaluate((fn, args) => fn(...args), args);
      return [{ result }];
    } },
  };
  const load = state => import(`../src/extension/background.js?${encodeURIComponent(t.name)}&state=${state}`);
  await load('initial');
  await page.exposeFunction('continueAutoQuizFill', message => listener(message, { tab: { id: 1 } }));
  const mockContentRuntime = () => {
    window.browser = { runtime: { sendMessage: message => window.continueAutoQuizFill(message) } };
  };
  await page.addInitScript(mockContentRuntime);
  await page.evaluate(mockContentRuntime);
  const run = async options => {
    const job = await listener({ type: 'start', tabId: 1, autoNext: true, ...options });
    const deadline = Date.now() + 5000;
    while (job.running && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(job.running, false, job.message);
    return job.message;
  };
  return Object.assign(run, { send: (...args) => listener(...args), restart: () => load('restart') });
}

test('Google Forms follows Next across documents and leaves submission and invalid sections alone', async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const base = 'https://docs.google.com/forms/d/e/fixture/';
  await page.route(base + '**', route => {
    const step = Number(new URL(route.request().url()).searchParams.get('step'));
    const labels = ['Name', 'City', 'Country', 'Language'];
    const last = step === labels.length - 1;
    return route.fulfill({ contentType: 'text/html', body: `
      <form action="${base}formResponse">
        <input type="hidden" name="pageHistory" value="${labels.map((_, i) => i).slice(0, step + 1).join(',')}">
        <label for="answer">${labels[step]}</label><input id="answer">
        <div role="alert"></div>
        <div role="button" onclick="${!last
          ? `if (answer.value) location.href='formResponse?step=${step + 1}'; else document.querySelector('[role=alert]').textContent='Required'`
          : "document.body.dataset.submitted='true'"}">${last ? 'Submit' : 'Next'}</div>
      </form>` });
  });
  let normalizedUrl = false;
  let changeSection = false;
  let changeQuestion = false;
  const run = await extensionRunner(t, page, async (func, args) => {
    const applying = func.name === 'scanFields' && args[2];
    if (applying && page.url().endsWith('?step=2')) await page.reload();
    if (applying && page.url().endsWith('viewform') && !normalizedUrl) {
      await page.evaluate(() => history.replaceState(null, '', 'viewform?usp=preview'));
      normalizedUrl = true;
    }
    if (applying && changeQuestion) await page.locator('label').evaluate(label => { label.textContent = 'Email'; });
    if (applying && changeSection) {
      await page.locator('[name="pageHistory"]').evaluate(input => { input.value = '0,3'; });
    }
  });
  async function fill(answers) {
    await page.goto(base + 'viewform');
    return run({ mode: 'file', answers });
  }
  assert.match(await fill({ Name: 'Ada', City: 'Manila', Country: 'Philippines', Language: 'Filipino' }), /Filled 4 of 4/);
  assert.equal(await page.locator('#answer').inputValue(), 'Filipino');
  assert.equal(await page.locator('body').getAttribute('data-submitted'), null);
  assert.match(await fill({ City: 'Manila' }), /highlighted answers/);
  assert.equal(page.url(), base + 'viewform');
  changeQuestion = true;
  assert.match(await fill({ Name: 'Ada' }), /Questions or choices changed/);
  assert.equal(await page.locator('#answer').inputValue(), '');
  changeQuestion = false;
  changeSection = true;
  assert.match(await fill({ Name: 'Ada' }), /section changed/);
  assert.equal(await page.locator('#answer').inputValue(), '');
});

test('Groq retries the same question after a rate limit and stops on prolonged limits', async (t) => {
  const { ask, validateModelOptions } = await import('../src/extension/answers.js');
  const config = validateModelOptions({ provider: 'groq', model: 'test', apiKey: 'test' });
  const waits = [];
  const run = () => ask(config, 'Capital of France?', { choices: [] }, { onRetry: seconds => waits.push(seconds) });
  let delay = '2';
  const request = t.mock.method(globalThis, 'fetch', async () => {
    if (delay === null) return Response.json({ status: 'completed', output: [
      { type: 'message', content: [{ type: 'output_text', text: '{"answer":"Paris"}' }] },
    ] });
    return new Response(null, { status: 429, headers: delay ? { 'Retry-After': delay } : {} });
  });
  const timers = t.mock.method(globalThis, 'setTimeout', fn => fn());
  timers.mock.mockImplementationOnce(fn => { delay = null; fn(); });
  assert.equal(await run(), 'Paris');
  assert.equal(timers.mock.calls[0].arguments[1], 2000);
  assert.equal(request.mock.calls[0].arguments[1].body, request.mock.calls[1].arguments[1].body);
  delay = '3600';
  await assert.rejects(run(), /3600/);
  delay = '';
  await assert.rejects(run(), /Groq rate limit/);
  assert.deepEqual(waits, [2, 10, 20, 40]);
});

test('narrow popup fits all modes and requests authentication only for Cloud', async t => {
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://popup.test/*', route => route.fulfill({ path: 'src/extension' + new URL(route.request().url()).pathname }));
  await page.addInitScript(() => {
    window.requests = [];
    window.browser = {
      tabs: { query: async () => [{ id: 1, url: 'https://example.org/' }] },
      storage: { local: { get: async () => ({}), set: async () => {}, onChanged: { addListener() {} } } },
      permissions: { request: async data => { requests.push(data); return false; } },
      runtime: { sendMessage: async msg => { if (msg.type === 'start') throw Error('Unexpected fill'); } },
    };
  });
  await page.goto('https://popup.test/panel.html');
  await page.setViewportSize({ width: 320, height: 640 });
  for (const mode of ['MCP', 'Answer key', 'Local', 'Cloud']) {
    await page.getByText(mode, { exact: true }).click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), mode);
  }
  await page.getByText('Local', { exact: true }).click();
  for (const cloud of [false, true]) {
    if (cloud) {
      await page.getByText('Cloud', { exact: true }).click();
      await page.locator('#key').fill('dummy');
    }
    await page.getByRole('button', { name: 'Fill unanswered fields' }).click();
    assert.match(await page.getByRole('status').textContent(), /Permission required/);
  }
  assert.deepEqual(await page.evaluate(() => requests), [
    { origins: ['http://127.0.0.1/*'], data_collection: ['websiteContent'] },
    { origins: ['https://api.groq.com/*'], data_collection: ['websiteContent', 'authenticationInfo'] },
  ]);
});

for (const [provider, endpoint] of [
  ['gemini', 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'],
  ['anthropic', 'https://api.anthropic.com/v1/messages'],
  ['openrouter', 'https://openrouter.ai/api/v1/chat/completions'],
  ['deepseek', 'https://api.deepseek.com/chat/completions'],
]) {
  test(`${provider} authenticates, returns choices and skips refusals`, async t => {
    const { ask, validateModelOptions, validateAnswer } = await import('../src/extension/answers.js');
    const config = validateModelOptions({ provider, model: 'test-model', apiKey: 'test-key' });
    const field = { choices: ['A', 'B'], multiple: true };
    const run = async () => validateAnswer(await ask(config, 'Choose both', field), field);
    let refused = false;
    const text = '{"answer":["1","2"]}';
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(url, endpoint);
      assert.equal(options.redirect, 'error');
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'test-model');
      assert.deepEqual(JSON.parse(body.messages.at(-1).content), { question: 'Choose both', ...field });
      if (provider === 'anthropic') {
        assert.equal(options.headers['x-api-key'], 'test-key');
        assert.equal(options.headers['anthropic-version'], '2023-06-01');
        assert.equal(body.output_config.format.type, 'json_schema');
        return Response.json({ stop_reason: refused ? 'refusal' : 'end_turn', content: [{ type: 'text', text }] });
      }
      assert.equal(options.headers.Authorization, 'Bearer test-key');
      if (provider === 'deepseek') assert.equal(body.response_format.type, 'json_object');
      else assert.deepEqual(body.response_format.json_schema.schema.required, ['answer']);
      return Response.json({ choices: [{ finish_reason: refused ? 'content_filter' : 'stop', message: { content: text } }] });
    });
    assert.deepEqual(await run(), [0, 1]);
    refused = true;
    assert.equal(await run(), null);
  });
}

test('Cloud restores legacy keys, isolates providers and saves the model with each preset', async t => {
  const { CLOUD_PROVIDERS } = await import('../src/extension/answers.js');
  const { default: manifest } = await import('../src/extension/manifest.json', { with: { type: 'json' } });
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 432, height: 600 } });
  await page.route('https://popup.test/*', route => route.fulfill({ path: 'src/extension' + new URL(route.request().url()).pathname }));
  await page.addInitScript(() => {
    window.browser = {
      tabs: { query: async () => [{ id: 2, url: 'https://docs.google.com/forms/d/e/demo/viewform' }] },
      storage: { local: {
        get: async () => JSON.parse(localStorage.data ?? 'null') ?? { groqPresets: [['Old', 'old-key']], selectedPreset: 'Old' },
        set: async data => { localStorage.data = JSON.stringify({ ...await browser.storage.local.get(), ...data }); },
        onChanged: { addListener() {} },
      } },
      permissions: { request: async data => { window.permission = data; return true; } },
      runtime: { sendMessage: async msg => { if (msg.type === 'start') window.job = msg; return window.job; } },
    };
  });
  await page.goto('https://popup.test/panel.html');
  const openCloud = () => page.getByText('Cloud', { exact: true }).click();
  await openCloud();
  assert.equal(await page.locator('#key').inputValue(), 'old-key');
  assert.equal(await page.locator('#cloudModel').inputValue(), 'openai/gpt-oss-120b');
  await page.locator('#next').uncheck();
  for (const [id, service] of CLOUD_PROVIDERS) {
    await page.selectOption('#provider', id);
    if (id !== 'groq') assert.equal(await page.locator('#key').inputValue(), '');
    await page.fill('#key', 'one-time');
    await page.selectOption('#cloudModel', service.models[1]);
    await page.click('[type=submit]');
    const { permission, job, data } = await page.evaluate(() => ({ permission, job, data: localStorage.data }));
    const origin = new URL(service.url).origin + '/*';
    assert.ok(manifest.optional_host_permissions.includes(origin));
    assert.deepEqual(permission.origins, [origin]);
    assert.equal(job.mode, id);
    assert.equal(job.model, service.models[1]);
    assert.equal(job.apiKey, 'one-time');
    assert.doesNotMatch(data ?? '', /one-time/);
  }
  await page.selectOption('#provider', 'gemini');
  await page.selectOption('#cloudModel', '');
  await page.fill('#customModel', 'custom-model');
  await page.fill('#key', 'gemini-key');
  await page.fill('#presetName', 'Practice');
  await page.press('#presetName', 'Enter');
  assert.equal(await page.evaluate(() => job.mode), 'deepseek');
  await page.reload();
  await page.locator('#cloud').waitFor();
  assert.equal(await page.locator('#next').isChecked(), false);
  assert.equal(await page.locator('#provider').inputValue(), 'gemini');
  assert.equal(await page.locator('#customModel').inputValue(), 'custom-model');
  assert.equal(await page.locator('#key').inputValue(), 'gemini-key');
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth && document.body.scrollHeight <= innerHeight));
  await page.fill('#key', 'updated');
  await page.click('#save');
  await page.selectOption('#preset', 'Old');
  assert.equal(await page.locator('#key').inputValue(), 'old-key');
  assert.equal(await page.locator('#provider').inputValue(), 'groq');
  await page.selectOption('#preset', 'Practice');
  assert.equal(await page.locator('#key').inputValue(), 'updated');
  await page.click('#remove');
  assert.equal(await page.locator('#key').inputValue(), '');
  assert.doesNotMatch(await page.evaluate(() => localStorage.data), /gemini-key|updated/);
});

test('Google Forms sends each nested checklist once and verifies the selected boxes', async t => {
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const base = 'https://docs.google.com/forms/d/e/checkboxes/';
  const choices = ['int', 'boolean', 'String', 'double'];
  const cards = Array.from({ length: 10 }, (_, i) => `
    <div role="listitem">
      <div role="heading">${36 + i}. Which are primitive data types in Java? *</div>
      <div role="list">${choices.map(label => `
        <div role="listitem"><div role="checkbox" aria-checked="false" data-answer-value="${label}" aria-label="${label}"
          onclick="this.setAttribute('aria-checked','true')">${label}</div></div>`).join('')}</div>
    </div>`).join('');
  await page.route(base + '**', route => route.fulfill({ contentType: 'text/html', body: `
    <form action="${base}formResponse">
      <input type="hidden" name="pageHistory" value="0,1,2,3">
      ${cards}
      <div role="alert"></div>
      <div role="button" onclick="if (document.querySelector('[role=list]:not(:has([aria-checked=true]))'))
        document.querySelector('[role=alert]').textContent='Required'">Next</div>
    </form>` }));
  await page.goto(base + 'formResponse');
  const run = await extensionRunner(t, page);
  const prompts = [];
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const prompt = JSON.parse(JSON.parse(options.body).input);
    prompts.push(prompt);
    const answer = prompt.multiple ? ['1', '2', '4'] : null;
    return Response.json({ status: 'completed', output: [
      { type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ answer }) }] },
    ] });
  });
  await page.getByText('Next').evaluate(node => { node.hidden = true; });
  const cloud = { mode: 'groq', model: 'test', apiKey: 'dummy' };
  const message = await run(cloud);
  assert.equal(prompts.length, 10);
  assert.equal(prompts[0].question, '36. Which are primitive data types in Java?');
  assert.deepEqual(prompts[0].choices, choices);
  assert.equal(prompts[0].multiple, true);
  assert.match(message, /Filled 10 of 10/);
  assert.equal(await page.locator('[aria-checked=true]').count(), 30);
  assert.deepEqual(await page.locator('[role=list]').first().locator('[aria-checked=true]').allTextContents(),
    ['int', 'boolean', 'double']);
  await page.reload();
  await page.getByRole('checkbox').first().click();
  await page.locator('[role=list]').nth(1).getByRole('checkbox').evaluateAll(nodes => {
    for (const node of nodes) node.onclick = null;
  });
  assert.match(await run(cloud), /Filled 8 of 9.*highlighted answers/);
  assert.equal(prompts.length, 19);
  assert.equal(await page.locator('[role=list]').first().locator('[aria-checked=true]').count(), 1);
});

test('extension fills hosted dropdowns, labeled grid rows and native date and time controls', async t => {
  const { scanFields, applyFields } = await import('../src/extension/fields.js');
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`
    <form onsubmit="window.submitted = true; return false">
      <div role="listitem">
        <div role="heading">Which language is primarily associated with the JVM?</div>
        <div role="listbox" id="language" aria-expanded="false">
          <div jsname="LgbsSe" onclick="setTimeout(() => {
            menu.hidden=false;
            language.setAttribute('aria-expanded','true');
            document.querySelector('#closed-java').hidden=false;
          }, 30)">
            <div role="option" data-value="" aria-selected="true">Choose</div>
            <div role="option" id="closed-java" data-value="java" aria-selected="false" hidden>Java</div>
          </div>
          <div jsname="V68bde" id="menu" hidden>
            <div role="option" data-value="java"
              onmousedown="this.dataset.pressed='true'" onmouseup="
              if (this.dataset.pressed !== 'true') return;
              language.querySelector('[aria-selected=true]').setAttribute('aria-selected','false');
              document.querySelector('#closed-java').setAttribute('aria-selected','true');
              setTimeout(() => {
                menu.hidden=true;
                language.setAttribute('aria-expanded','false');
              }, 100);"><span jsslot>Java</span></div>
            <div role="option" data-value="ruby">Ruby</div>
          </div>
        </div>
      </div>
      <div role="listitem">
        <div role="heading">Already answered</div>
        <div role="listbox"><div role="option" aria-selected="true" data-value="rust">Rust</div></div>
      </div>
      <div role="listitem">
        <div role="heading">JVM compatibility</div>
        <div role="grid">
          <div role="radiogroup" aria-label="Kotlin">
            <div role="radio" aria-checked="false" data-answer-value="Yes"
              onclick="this.setAttribute('aria-checked','true')"></div>
            <div role="radio" aria-checked="false" data-answer-value="No"></div>
          </div>
        </div>
      </div>
      <div role="listitem">
        <div role="heading">Rate the session</div>
        <div role="radiogroup">
          <div role="radio" aria-label="1" aria-checked="false">★</div>
          <div role="radio" aria-label="2" aria-checked="false"
            onclick="this.setAttribute('aria-checked','true')">★★</div>
        </div>
      </div>
      <div role="listitem">
        <div role="heading">How long is the session?</div>
        <input type="number" aria-label="Hours" min="0">
        <input type="number" aria-label="Minutes" min="0" max="59">
      </div>
      <label>Release date <input type="date"></label>
      <label>Start time <input type="time"></label>
      <label>Upload <input type="file"></label>
      <label>Password <input type="password"></label>
      <button>Submit</button>
    </form>`);
  const scan = () => page.evaluate(scanFields, 'test');
  const questions = await scan();
  assert.deepEqual(questions.map(q => [q.question, q.choices]), [
    ['Which language is primarily associated with the JVM?', ['Java', 'Ruby']],
    ['JVM compatibility / Kotlin', ['Yes', 'No']],
    ['Rate the session', ['1', '2']],
    ['How long is the session? / Hours', []],
    ['How long is the session? / Minutes', []],
    ['Release date', []],
    ['Start time', []],
  ]);
  const apply = await page.evaluateHandle(source => (0, eval)(`(${source})`), applyFields.toString());
  const filled = await apply.evaluate(fn => fn('test', [
    [0, [0]], [1, [0]], [2, [1]], [3, '1'], [4, '30'], [5, '2026-12-13'], [6, '09:30'],
  ]));
  assert.equal(filled, 7);
  assert.equal(await page.locator('#language [aria-selected=true]').textContent(), 'Java');
  assert.equal(await page.locator('#menu').isHidden(), true);
  assert.equal(await page.locator('[role=radio][aria-checked=true]').count(), 2);
  assert.equal(await page.getByLabel('Minutes').inputValue(), '30');
  assert.equal(await page.locator('[type=date]').inputValue(), '2026-12-13');
  assert.equal(await page.locator('[type=time]').inputValue(), '09:30');
  assert.equal(await page.evaluate(() => Boolean(window.submitted)), false);
  assert.deepEqual(await scan(), []);
});

test('Google Forms matches each blank grid row against its column labels', async t => {
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  const base = 'https://docs.google.com/forms/d/e/grids/';
  const technologies = ['TCP', 'PostgreSQL', 'JavaFX', 'AES', 'Git', 'DNS', 'OpenCV', 'Docker', 'Huffman coding', 'OAuth 2.0'];
  const columns = ['Networking', 'Databases', 'User interface', 'Security', 'Development tools', 'Computer vision', 'Compression', 'Authorization'];
  const expected = [0, 1, 2, 3, 4, 0, 5, 4, 6, 7];
  const existing = new Set([4, 7, 9]);
  const title = 'Match each technology with its primary area.';
  const checkboxTitle = 'Which tools belong to each workflow?';
  const checkboxRow = 'Development';
  const radios = technologies.map((technology, index) => {
    const row = `${71 + index}. ${technology}`;
    return `<div role="radiogroup" jsname="cnAzRb" aria-label="${row}">
      <div role="presentation">${row}${columns.map((column, i) => `
        <div role="radio" aria-label="${column}, response for ${row}" data-value="${column}"
          aria-checked="${existing.has(index) && i === expected[index]}"
          onclick="setTimeout(() => this.setAttribute('aria-checked','true'), 30)">${column}</div>`).join('')}
      </div>
    </div>`;
  }).join('');
  await page.route(base + '**', route => route.fulfill({ contentType: 'text/html', body: `
    <form action="${base}formResponse">
      <input type="hidden" name="pageHistory" value="0,7">
      <div role="listitem">
        <div role="heading">${title} *</div>
        <div jscontroller="tjSPQb" style="width:300px;overflow:auto">
          <div style="width:1000px">${radios}</div>
        </div>
      </div>
      <div role="listitem">
        <div role="heading">${checkboxTitle}</div>
        <div jscontroller="tjSPQb"><div role="group" jsname="IfcKPb">
          <div class="V4d7Ke wzWPxe">${checkboxRow}</div>
          ${['Git','Docker','PNG'].map(column => `<div role="checkbox" data-answer-value="${column}"
            aria-label="${column}, response for ${checkboxRow}" aria-checked="false"
            onclick="setTimeout(() => this.setAttribute('aria-checked','true'), 30)">${column}</div>`).join('')}
        </div></div>
      </div>
      <button type="submit" onclick="document.body.dataset.submitted='true';return false">Submit</button>
    </form>` }));
  await page.goto(base + 'formResponse');
  const run = await extensionRunner(t, page);
  const prompts = [];
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const prompt = JSON.parse(JSON.parse(options.body).input);
    prompts.push(prompt);
    const index = technologies.findIndex((technology, i) => prompt.question === `${title} / ${71 + i}. ${technology}`);
    let answer = null;
    if (index >= 0 && prompt.choices.join('|') === columns.join('|')) answer = String(expected[index] + 1);
    if (prompt.multiple && prompt.question === `${checkboxTitle} / ${checkboxRow}`
        && prompt.choices.join('|') === 'Git|Docker|PNG') answer = ['1', '2'];
    return Response.json({ status: 'completed', output: [
      { type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ answer }) }] },
    ] });
  });
  const message = await run({ mode: 'groq', model: 'test', apiKey: 'dummy' });
  assert.deepEqual(prompts.map(p => p.question), [
    ...technologies.flatMap((technology,i) => existing.has(i) ? [] : [`${title} / ${71 + i}. ${technology}`]),
    `${checkboxTitle} / ${checkboxRow}`,
  ]);
  assert.match(message, /Filled 8 of 8/);
  const checked = await page.locator('[role=radio][aria-checked=true]').evaluateAll(nodes => nodes.map(node => node.dataset.value));
  assert.deepEqual(checked, expected.map(index => columns[index]));
  assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 2);
  assert.equal(await page.locator('body').getAttribute('data-submitted'), null);
});

test('Google Forms fills a local date and a supplied split time while preserving partial entries', async t => {
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const base = 'https://docs.google.com/forms/d/e/temporal/';
  const part = (id, label, min, max, value = '') =>
    `<div jsname="${id}"><input role="combobox" aria-label="${label}" min="${min}" max="${max}" value="${value}"></div>`;
  const clock = (label, hour = '', meridiem = '') => `<div role="listitem">
    <div role="heading">${label} *</div><div jscontroller="OZjhxc">
      ${part('MKaSrf', 'Oras', meridiem ? 1 : 0, meridiem ? 12 : 23, hour)}
      ${part('QbtXXe', 'Minuto:', 0, 59)}
      ${meridiem || '<div role="listbox" hidden></div>'}
    </div>
  </div>`;
  const period = `<div role="listbox"><div role="option" aria-selected="true" data-value="AM">AM</div>
    <div role="option" data-value="PM" onclick="this.previousElementSibling.setAttribute('aria-selected','false');
      this.setAttribute('aria-selected','true')">PM</div></div>`;
  await page.route(base + '**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<form action="${base}formResponse">
    <input type="hidden" name="pageHistory" value="0,8">
    <div role="listitem"><div role="heading">91. Enter today’s date. *</div><div jscontroller="lLliLe">
      ${part('bhSbLe', 'Buwan', 1, 12)}${part('cASped', 'Araw ng buwan', 1, 31)}${part('livHne', 'Taon', 1800, 2200)}
    </div></div>
    <div role="listitem"><div role="heading">92. Enter today's date.</div><label>Date <input type="date"></label></div>
    ${clock('Enter the time at which you usually begin studying.', '', period)}
    ${clock('24-hour appointment')}
    ${clock('Already started', '9')}
  </form>` }));
  await page.goto(base + 'viewform');
  const run = await extensionRunner(t, page);
  assert.match(await run({ mode: 'file', answers: {
    'Enter today’s date.': '2026-02-30',
    '24-hour appointment': '24:00',
  } }), /Filled 0 of 4/);
  const prompts = [];
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const { question } = JSON.parse(JSON.parse(options.body).input);
    prompts.push(question);
    return Response.json({ status: 'completed', output: [
      { type: 'message', content: [{ type: 'output_text', text: '{"answer":null}' }] },
    ] });
  });
  const result = await run({ mode: 'groq', model: 'test', apiKey: 'dummy' });
  assert.match(result, /Filled 2 of 4/, JSON.stringify({
    prompts, inputs: await page.locator('input:not([type=hidden])').evaluateAll(nodes => nodes.map(n => n.value)),
  }));
  assert.deepEqual(prompts, ['Enter the time at which you usually begin studying.', '24-hour appointment']);
  const today = new Date();
  assert.equal(Number(await page.getByLabel('Buwan', { exact: true }).inputValue()), today.getMonth() + 1);
  assert.equal(Number(await page.getByLabel('Araw ng buwan').inputValue()), today.getDate());
  assert.equal(Number(await page.getByLabel('Taon').inputValue()), today.getFullYear());
  const expectedDate = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
    .map(value => String(value).padStart(2, '0')).join('-');
  assert.equal(await page.getByLabel('Date', { exact: true }).inputValue(), expectedDate);
  assert.equal(await page.getByLabel('Oras', { exact: true }).first().inputValue(), '');
  assert.match(await run({ mode: 'file', answers: {
    'Enter the time at which you usually begin studying.': '18:05',
    '24-hour appointment': '00:30',
    'Already started': '15:00',
  } }), /Filled 2 of 2/);
  assert.deepEqual(await page.getByLabel('Oras', { exact: true }).evaluateAll(nodes => nodes.map(node => node.value)),
    ['6', '00', '9']);
  assert.deepEqual(await page.getByLabel('Minuto:').evaluateAll(nodes => nodes.map(node => node.value)), ['05', '30', '']);
  assert.equal(await page.locator('[role=option][aria-selected=true]').getAttribute('data-value'), 'PM');
});

test('Cancel stops a request and a Groq retry, and the popup can start another fill', async t => {
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const base = 'https://docs.google.com/forms/d/e/cancel/';
  await page.route(base + '**', route => route.fulfill({ contentType: 'text/html', body: `
    <form action="${base}formResponse">
      <input type="hidden" name="pageHistory" value="0">
      <label>City <input id="city"></label>
      <label>Country <input id="country"></label>
      <button type="button" onclick="document.body.dataset.advanced='yes'">Next</button>
    </form>` }));
  await page.goto(base + 'viewform');
  const run = await extensionRunner(t, page);
  let request;
  let retry = false;
  const fetch = t.mock.method(globalThis, 'fetch', async (_, options) => {
    request = options.signal;
    if (retry) return new Response(null, { status: 429, headers: { 'Retry-After': '90' } });
    return new Promise((_, reject) => request.addEventListener('abort', () => reject(request.reason), { once: true }));
  });
  const popup = await browser.newPage();
  await popup.route('https://popup.test/*', route => route.fulfill({ path: 'src/extension' + new URL(route.request().url()).pathname }));
  await popup.exposeFunction('extensionMessage', msg => run.send(msg));
  await popup.addInitScript(url => {
    window.browser = {
      tabs: { query: async () => [{ id: 1, url }] },
      storage: { local: { get: async () => ({}), set: async () => {}, onChanged: { addListener() {} } } },
      permissions: { request: async () => true },
      runtime: { sendMessage: msg => window.extensionMessage(msg) },
    };
  }, page.url());

  const open = () => popup.goto('https://popup.test/panel.html');
  const cancel = popup.getByRole('button', { name: 'Cancel', exact: true });
  const start = popup.getByRole('button', { name: 'Fill unanswered fields' });
  const status = popup.getByRole('status');
  await open();
  assert.equal(await cancel.isVisible(), false);
  for (const waitingForRetry of [false, true]) {
    retry = waitingForRetry;
    await popup.getByText('Cloud', { exact: true }).click();
    await popup.getByLabel('API key', { exact: true }).fill('dummy');
    await start.click();
    await popup.waitForFunction(pattern => new RegExp(pattern).test(document.querySelector('[role=status]').textContent),
      waitingForRetry ? 'Retrying at' : 'Checking question');
    if (waitingForRetry) await popup.reload();
    await cancel.click();
    await popup.waitForFunction(() => document.querySelector('[role=status]').textContent.includes('Cancelled'));
    assert.equal(await cancel.isVisible(), false);
    assert.equal(await start.isEnabled(), true);
    assert.equal(request.aborted, true);
    assert.match(await status.textContent(), /Review any answers already filled/);
    assert.equal(await page.locator('#city').inputValue(), '');
    assert.equal(await page.locator('body').getAttribute('data-advanced'), null);
    assert.equal(fetch.mock.callCount(), waitingForRetry ? 2 : 1);
  }
  await page.exposeFunction('cancelAfterFirstField', () => run.send({ type: 'cancel', tabId: 1 }));
  await page.locator('#city').evaluate(field => {
    field.addEventListener('input', () => window.cancelAfterFirstField(), { once: true });
  });
  assert.match(await run({ mode: 'file', answers: { City: 'Manila', Country: 'Philippines' } }), /Cancelled/);
  assert.equal(await page.locator('#city').inputValue(), 'Manila');
  assert.equal(await page.locator('#country').inputValue(), '');
  assert.equal(await page.locator('body').getAttribute('data-advanced'), null);
});

test('exports all Google Forms sections and retains imported answer keys across popup closes', async t => {
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const base = 'https://docs.google.com/forms/d/e/export/';
  const city = n => [n, 'City', null, 0, [[n, null, true]]];
  const items = [
    city(1), [2, 'Second page', null, 8, null],
    city(3), [4, 'Language', null, 4, [[4, [['Python'], ['Rust']], false]]],
    [5, 'Match', null, 7, [[5, [['Networking'], ['Security']], true, ['TCP']]]],
  ];
  const data = JSON.stringify([null, [null, items]]);
  await page.route(base + '**', route => {
    const second = route.request().url().includes('step=2');
    return route.fulfill({ contentType: 'text/html', body: `
      <script>var FB_PUBLIC_LOAD_DATA_ = ${data};</script>
      <form action="${base}formResponse">
        <input type="hidden" name="pageHistory" value="${second ? '0,1' : '0'}">
        <label>City <input id="city">${second ? '' : '</label><button type="button" onclick="document.body.dataset.advanced=1">Next</button>'}
      </form>` });
  });
  await page.goto(base + 'viewform');
  const run = await extensionRunner(t, page);
  const file = await run.send({ type: 'export-form', tabId: 1 });
  assert.deepEqual(file.sections, [{ number: 1, title: '' }, { number: 2, title: 'Second page' }]);
  assert.deepEqual(file.questions.map(({ section, question, choices, answer }) => [section, question, choices, answer]), [
    [1, 'City', [], null], [2, 'City', [], null], [2, 'Language', ['Python', 'Rust'], null],
    [2, 'Match / TCP', ['Networking', 'Security'], null],
  ]);
  assert.equal(await page.locator('body').getAttribute('data-advanced'), null);
  file.questions[0].answer = 'Manila';
  file.questions[1].answer = 'Tokyo';
  assert.match(await run({ mode: 'file', answers: file, autoNext: false }), /Filled 1 of 1/);
  assert.equal(await page.locator('#city').inputValue(), 'Manila');
  await page.goto(base + 'formResponse?step=2');
  assert.match(await run({ mode: 'file', answers: file, autoNext: false }), /Filled 1 of 1/);
  assert.equal(await page.locator('#city').inputValue(), 'Tokyo');

  await page.route('https://example.test/form', route => route.fulfill({ contentType: 'text/html', body: `
    <form><label>Email <input type="email" value="private@example.test"></label>
      <label>Country <input></label></form>` }));
  await page.goto('https://example.test/form');
  const context = await browser.newContext();
  await context.route('https://popup.test/*', route => route.fulfill({ path: 'src/extension' + new URL(route.request().url()).pathname }));
  await context.exposeFunction('extensionMessage', msg => run.send(msg));
  await context.addInitScript(url => {
    const read = () => JSON.parse(localStorage.data ?? '{}');
    let changed;
    function update(values) {
      const previous = read();
      const next = { ...previous, ...values };
      localStorage.data = JSON.stringify(next);
      changed?.(Object.fromEntries(Object.keys(values).map(key => [key, { oldValue: previous[key], newValue: next[key] }])));
    }
    window.browser = {
      tabs: {
        query: async () => [{ id: 1, url }],
        create: async ({ url }) => { window.open(url, '_blank'); },
        getCurrent: async () => ({ id: 2 }),
        remove: async () => window.close(),
      },
      storage: { local: {
        get: async () => read(),
        set: async values => update(values),
        remove: async key => update({ [key]: undefined }),
        onChanged: { addListener(listener) { changed = listener; } },
      } },
      runtime: { sendMessage: msg => window.extensionMessage(msg) },
    };
  }, page.url());
  const popup = await context.newPage();
  const openPanel = () => popup.goto('https://popup.test/panel.html');
  const openImporter = name => Promise.all([
    popup.waitForEvent('popup'),
    popup.getByRole('button', { name }).click(),
  ]).then(([importer]) => importer);
  const upload = (importer, name, body) => importer.getByLabel('JSON answer file').setInputFiles({
    name, mimeType: 'application/json', buffer: Buffer.from(body),
  });
  await openPanel();
  await popup.getByText('Answer key', { exact: true }).click();
  const fill = popup.getByRole('button', { name: 'Fill unanswered fields' });
  assert.equal(await fill.isEnabled(), false);
  const [download] = await Promise.all([
    popup.waitForEvent('download'),
    popup.getByRole('button', { name: 'Export blank answer key' }).click(),
  ]);
  assert.equal(download.suggestedFilename(), 'autoquiz-answer-key.json');
  const parts = [];
  for await (const chunk of await download.createReadStream()) parts.push(chunk);
  const json = Buffer.concat(parts).toString();
  assert.doesNotMatch(json, /private@example/);
  const generic = JSON.parse(json);
  assert.deepEqual(generic.questions.map(q => [q.question, q.answer]), [['Email', null], ['Country', null]]);
  generic.questions[1].answer = 'Philippines';
  const importer = await openImporter('Choose JSON file');
  await popup.goto('about:blank');
  await Promise.all([
    importer.waitForEvent('close'),
    upload(importer, download.suggestedFilename(), '\uFEFF' + JSON.stringify(generic)),
  ]);
  await openPanel();
  await popup.getByText(download.suggestedFilename(), { exact: true }).waitFor();
  const replacement = await openImporter('Replace JSON file');
  await upload(replacement, 'invalid.json', '{');
  assert.match(await replacement.getByRole('status').textContent(), /Choose a valid JSON/);
  await Promise.all([
    replacement.waitForEvent('close'),
    replacement.getByRole('button', { name: 'Cancel' }).click({ noWaitAfter: true }),
  ]);
  await popup.reload();
  await popup.getByText(download.suggestedFilename(), { exact: true }).waitFor();
  await fill.click();
  await popup.waitForFunction(() => document.querySelector('[role=status]').textContent.includes('Filled 1 of 1'));
  assert.equal(await page.getByLabel('Country').inputValue(), 'Philippines');
  assert.equal(await page.getByLabel('Email').inputValue(), 'private@example.test');
  await run.restart();
  await popup.reload();
  await popup.waitForFunction(() => document.querySelector('[role=status]').textContent.includes('Filled 1 of 1'));
  await popup.getByRole('button', { name: 'Remove saved answer file' }).click();
  await popup.reload();
  await popup.getByRole('button', { name: 'Choose JSON file' }).waitFor();
  assert.equal(await fill.isEnabled(), false);
  assert.equal(await popup.evaluate(async () => (await browser.storage.local.get()).answerFile), undefined);
});

test('MCP popup shares one form, previews answers after reopening and waits for approval', async t => {
  const { createBridge } = await import('../mcp.js');
  const bridge = await createBridge({ port: 0, token: 'x'.repeat(24) });
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  const page = await browser.newPage();
  await page.route('https://form.test/', route => route.fulfill({ contentType: 'text/html',
    body: '<form style="margin-top:1600px"><label>City <input id="city"></label><button>Submit</button></form>' }));
  await page.goto('https://form.test/');
  const run = await extensionRunner(t, page);
  const popup = await browser.newPage({ viewport: { width: 432, height: 600 } });
  popup.setDefaultTimeout(6000);
  t.after(async () => {
    await bridge.close();
    await browser.close();
  });
  await popup.route('https://popup.test/*', route => route.fulfill({ path: 'src/extension' + new URL(route.request().url()).pathname }));
  await popup.exposeFunction('extensionMessage', msg => run.send(msg));
  await popup.addInitScript(url => {
    window.browser = {
      tabs: { query: async () => [{ id: 1, url, title: 'Demo' }] },
      storage: { local: {
        get: async () => ({ answerMode: 'mcp' }), set: async () => {}, onChanged: { addListener() {} },
      } },
      permissions: { request: async () => true },
      runtime: { sendMessage: msg => window.extensionMessage(msg) },
    };
  }, page.url());
  await popup.goto('https://popup.test/panel.html');
  await popup.selectOption('#assistant', 'cursor');
  await popup.selectOption('#scope', 'tab');
  await popup.fill('#mcpToken', new URL(bridge.url).port + '.' + bridge.token);
  await popup.getByText('Share this form', { exact: true }).click();
  await popup.getByText('Stop sharing').waitFor();
  assert.equal(await popup.inputValue('#mcpToken'), '');
  assert.equal((await bridge.call('scan')).questions[0].question, 'City');
  assert.equal((await bridge.call('fill', { answers: { City: 'Manila' } })).pending, true);
  await popup.reload();
  await popup.getByText('Manila', { exact: true }).waitFor();
  assert.equal(await popup.textContent('#bridgeState'), 'Bridge connected');
  assert.equal(await popup.textContent('#bridgeAddress'), bridge.url);
  assert.equal(await popup.textContent('#formTitle'), 'Demo');
  assert.equal(await popup.textContent('#fillCount'), '0 of 1 detected questions filled');
  assert.equal(await popup.isEnabled('#mcpToggle'), true);
  assert.equal(await popup.isVisible('#cancelMcp'), false);
  assert.equal(await page.inputValue('#city'), '');
  await popup.click('#approve');
  await page.waitForFunction(() => document.querySelector('#city').value === 'Manila', null, { timeout: 5000 });
  await popup.getByText(/Filled 1 of 1/).waitFor();
  assert.ok(await page.evaluate(() => scrollY > 0 && city.getBoundingClientRect().bottom <= innerHeight));
  await popup.getByText('Stop sharing').click();
  await popup.getByText('Share this form', { exact: true }).waitFor();
  assert.equal(bridge.isConnected(), false);
});

test('Manual web chat replaces stale clipboard text, opens Claude and reviews a reply after reopening without sending the form', async t => {
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://form.test/', route => route.fulfill({ contentType: 'text/html',
    body: '<form><label>City <input id="city"></label><label>Name <input value="Already answered"></label><button>Submit</button></form>' }));
  await page.goto('https://form.test/');
  const run = await extensionRunner(t, page);
  const popup = await browser.newPage({ viewport: { width: 432, height: 600 } });
  popup.setDefaultTimeout(5000);
  await popup.route('https://popup.test/*', route => route.fulfill({ path: 'src/extension' + new URL(route.request().url()).pathname }));
  await popup.exposeFunction('extensionMessage', msg => run.send(msg));
  await popup.addInitScript(url => {

    window.browser = {
      tabs: { query: async () => [{ id: 1, url }], create: async opts => { window.opened = opts.url; } },
      storage: { local: {
        get: async () => JSON.parse(localStorage.data || '{}'),
        set: async data => { localStorage.data = JSON.stringify({ ...await browser.storage.local.get(), ...data }); },
        onChanged: { addListener() {} },
      } },
      permissions: { request: async () => true },
      runtime: { sendMessage: msg => window.extensionMessage(msg) },
    };
  }, page.url());
  await popup.goto('https://popup.test/panel.html');
  await popup.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await popup.bringToFront();
  await popup.evaluate(() => navigator.clipboard.writeText('Make another set of exam'));
  assert.equal(await popup.locator('.modes label').count(), 4);
  await popup.locator('.modes').getByText('Answer key').click();
  await popup.selectOption('#keySource', 'chatgpt');
  await popup.click('#copyPrompt');
  await popup.getByText(/Prompt copied/).waitFor();
  const readClipboard = () => popup.evaluate(() => navigator.clipboard.readText());
  const prompt = await readClipboard();
  assert.equal(prompt, await popup.inputValue('#manualPrompt'));
  assert.match(prompt, /^Answer the following form questions/);
  assert.match(prompt, /"question":"City"/);
  assert.doesNotMatch(prompt, /Make another set of exam/);
  await popup.click('#openChat');
  assert.equal(await popup.evaluate(() => window.opened), 'https://chatgpt.com/');
  await popup.locator('.modes').getByText('MCP').click();
  await popup.selectOption('#assistant', 'codex');
  const { default: manifest } = await import('../src/extension/manifest.json', { with: { type: 'json' } });
  assert.ok(!manifest.permissions.includes('downloads') && !manifest.optional_permissions?.includes('downloads'));
  await popup.click('#copyCommand');
  await popup.getByText(/Command copied/).waitFor();
  const command = await readClipboard();
  assert.equal(command, await popup.textContent('#setupCommand'));
  const cd = 'cd "$HOME/Downloads/autoquiz-main" && ';
  assert.equal(command, cd + 'node tools/setup-codex.js');
  await popup.click('#otherFolder summary');
  await popup.click('#copyLaunch');
  await popup.waitForFunction(async () => await navigator.clipboard.readText() === 'node tools/setup-codex.js');
  for (const client of ['cursor', 'antigravity', 'vscode', 'claude-code', 'other']) {
    await popup.selectOption('#assistant', client);
    assert.equal(await popup.textContent('#setupCommand'), cd + 'node tools/setup-mcp.js ' + client);
    assert.ok(await popup.isVisible('#scope'));
  }
  for (const client of ['chatgpt', 'claude']) {
    await popup.selectOption('#assistant', client);
    assert.equal(await popup.textContent('#setupCommand'), cd + 'node tools/web-companion.js');
    assert.equal(await popup.textContent('#launchCommand'), 'node tools/web-companion.js');
    await popup.click('#copyCommand');
    await popup.waitForFunction(async expected => await navigator.clipboard.readText() === expected, cd + 'node tools/web-companion.js');
  }
  await popup.selectOption('#assistant', 'desktop');
  assert.ok(await popup.isHidden('#copyCommand'));
  await popup.selectOption('#assistant', 'codex');
  assert.equal(await popup.textContent('#setupCommand'), command);
  assert.equal(await popup.locator('#copyPrompt').isVisible(), false);
  await popup.locator('.modes').getByText('Answer key').click();
  await popup.selectOption('#keySource', 'claude');
  await popup.click('#copyPrompt');
  await popup.getByText(/Prompt copied/).waitFor();
  assert.equal(await readClipboard(), prompt);
  await popup.click('#openChat');
  assert.equal(await popup.evaluate(() => window.opened), 'https://claude.ai/new');
  assert.doesNotMatch(prompt, /Already answered|form.test/);
  await popup.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw Error('blocked'); } } });
  });
  await popup.click('#copyPrompt');
  await popup.getByText(/Copy failed/).waitFor();
  assert.equal(await popup.locator('#manualPrompt').evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), prompt);
  const { ref } = JSON.parse(prompt.split('\n').at(-2));
  await popup.reload();
  await popup.fill('#reply', '{"ref":"wrong","answers":["Paris"]}');
  await popup.click('#preview');
  await popup.getByText(/does not match/).waitFor();
  await popup.fill('#reply', '```json\n' + JSON.stringify({ ref, answers: ['Paris'] }) + '\n```');
  await popup.click('#preview');
  await popup.getByText('Paris', { exact: true }).waitFor();
  assert.equal(await page.inputValue('#city'), '');
  await popup.click('#applyWeb');
  await popup.getByText(/Filled 1 of 1/).waitFor();
  assert.equal(await page.inputValue('#city'), 'Paris');
});

test('web replies validate exact choices, skipped answers and form identity', async () => {
  const { makePrompt, parseReply } = await import('../src/extension/web-chat.js');
  const tab = { id: 17, url: 'https://form.test/' };
  const questions = [
    { question: 'Choose', multiple: true, choices: ['A', 'B', 'C'] },
    { question: 'Name', choices: [] },
  ];
  const { ref } = await makePrompt(tab, questions);
  const answer = JSON.stringify({ ref, answers: [['A', 'C'], null] });
  assert.deepEqual(parseReply(answer, ref, questions), [[0, [0, 2]]]);
  assert.throws(() => parseReply(answer.replace('"C"', '"D"'), ref, questions), /Invalid or ambiguous/);
  const other = await makePrompt({ ...tab, id: 18 }, questions);
  assert.throws(() => parseReply(answer, other.ref, questions), /does not match/);
});

test('MCP link mode opens the requested form, fills both sections without prompts and leaves Submit alone', async t => {
  const { createBridge } = await import('../mcp.js');
  const bridge = await createBridge({ port: 0 });
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  const page = await browser.newPage();
  const base = 'https://docs.google.com/forms/d/e/linkdemo/';
  const row = n => [n, 'City', null, 0, [[n, null, true]]];
  const definition = JSON.stringify([null, [null, [row(1), [2, 'Second', null, 8, null], row(3)]]]);
  await page.route(base + '**', route => {
    const second = route.request().url().includes('formResponse');
    return route.fulfill({ contentType: 'text/html', body: `
      <script>var FB_PUBLIC_LOAD_DATA_ = ${definition};</script>
      <form action="${base}formResponse">
        <input type="hidden" name="pageHistory" value="${second ? '0,1' : '0'}">
        <label>City <input id="city"></label>
        <button type="button" onclick="${second ? 'document.body.dataset.submitted=1' :
          "sessionStorage.first=city.value;location.href='formResponse'"}">${second ? 'Submit' : 'Next'}</button>
      </form>` });
  });
  const run = await extensionRunner(t, page);
  t.after(async () => {
    await bridge.close();
    await browser.close();
  });
  globalThis.browser.tabs.create = async ({ url }) => {
    await page.goto(url);
    return { id: 1 };
  };
  globalThis.browser.tabs.get = async id => ({ id, url: page.url(), status: 'complete' });
  await run.send({ type: 'mcp-connect', links: true, url: bridge.url, token: bridge.token });
  const { scanId, questions } = await bridge.call('scan', { url: base + 'viewform' });
  assert.equal(questions.length, 2);
  questions[0].answer = 'Manila';
  questions[1].answer = 'Tokyo';
  const accepted = await bridge.call('fill', { scanId, answers: { version: 1, questions } });
  assert.equal(accepted.pending, true);
  const deadline = Date.now() + 6000;
  let status;
  do {
    await new Promise(resolve => setTimeout(resolve, 100));
    status = (await bridge.call('tab-info')).status;
  } while (status.running && Date.now() < deadline);
  assert.equal(status.filled, 2, status.message);
  const { mcp } = await run.send({ type: 'mcp-status' });
  assert.equal(mcp.job.section, 2);
  assert.equal(mcp.job.sections, 2);
  assert.equal(mcp.job.checked, 1);
  assert.equal(mcp.job.filled, 2);
  assert.equal(mcp.job.scanId, undefined);
  assert.equal(await page.evaluate(() => sessionStorage.first), 'Manila');
  assert.equal(await page.inputValue('#city'), 'Tokyo');
  assert.equal(await page.locator('body').getAttribute('data-submitted'), null);
  await run.send({ type: 'mcp-disconnect' });
});

test('web connector popup uses the separate web port and distinguishes tunnel readiness from sign-in', async t => {
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  t.after(() => browser.close());
  const popup = await browser.newPage({ viewport: { width: 432, height: 600 } });
  popup.setDefaultTimeout(5500);
  await popup.route('https://popup.test/*', route => route.fulfill({ path: 'src/extension' + new URL(route.request().url()).pathname }));
  await popup.addInitScript(() => {
    window.browser = {
      tabs: { query: async () => [{ id: 1, url: 'about:blank' }] },
      storage: { local: { get: async () => ({ answerMode: 'mcp' }), set: async () => {}, onChanged: { addListener() {} } } },
      permissions: { request: async () => true },
      runtime: { getPlatformInfo: async () => ({ os: 'win' }), sendMessage: async msg => {
        if (msg.type === 'status') return null;
        if (msg.type === 'mcp-connect') {
          window.requested = msg;
          window.connection = { connected: true, links: true, web: {
            provider: msg.webProvider, phase: 'ready', url: 'https://demo.trycloudflare.com/mcp', pin: 'private' } };
        }
        if (msg.type === 'mcp-disconnect') window.connection = { connected: false };
        if (msg.type === 'mcp-cancel') {
          window.cancelled = msg.id;
          window.connection.job.running = false;
        }
        if (msg.type === 'mcp-reconnect') {
          window.connection.retrying = false;
          window.connection.retryAt = null;
        }
        return { mcp: window.connection };
      } },
    };
  });
  await popup.goto('https://popup.test/panel.html');
  await popup.selectOption('#assistant', 'chatgpt');
  assert.ok(await popup.isEnabled('#copyCommand'));
  assert.match(await popup.textContent('#terminalHelp'), /PowerShell/);
  assert.equal(await popup.textContent('#setupCommand'), 'cd "$HOME/Downloads/autoquiz-main"; if ($?) { node tools/web-companion.js }');
  await popup.fill('#mcpToken', '42781.' + 'a'.repeat(64));
  await popup.click('#mcpToggle');
  await popup.getByText(/Tunnel ready/).waitFor();
  const msg = await popup.evaluate(() => window.requested);
  assert.equal(msg.url, 'http://127.0.0.1:42781');
  assert.equal(msg.links, true);
  assert.equal(msg.webProvider, 'chatgpt');
  assert.equal(await popup.textContent('#connectorUrl'), 'https://demo.trycloudflare.com/mcp');
  assert.ok(!await popup.evaluate(() => document.body.innerText.includes('a'.repeat(64))));
  await popup.evaluate(() => Object.assign(window.connection.web, {
    pin: null, authorized: true, lastCall: Date.now(), expires: Date.now() + 10000,
  }));
  await popup.getByText(/Assistant connected/).waitFor();
  assert.equal(await popup.locator('#copyPin').isVisible(), false);
  assert.match(await popup.textContent('#activity'), /min left/);
  await popup.setViewportSize({ width: 320, height: 600 });
  await popup.evaluate(() => Object.assign(window.connection, {
    lastResponse: Date.now(), tabId: 42, title: 'Long'.repeat(80),
    job: { id: 'other-tab', running: true, section: 2, sections: 4, checked: 3, sectionTotal: 8, filled: 6, total: 14 },
  }));
  await popup.getByText('Section 2 of 4 · 3 of 8 checked').waitFor();
  await popup.locator('#session summary').click();
  assert.equal(await popup.evaluate(() => document.documentElement.scrollWidth), 320);
  assert.equal(await popup.locator('#checked').evaluate(bar => bar.position), 3 / 8);
  await popup.click('#cancelMcp');
  assert.equal(await popup.evaluate(() => window.cancelled), 'other-tab');
  await popup.evaluate(() => Object.assign(window.connection, { retrying: true, retryAt: Date.now() + 8000 }));
  await popup.click('#reconnect');
  await popup.getByText('Bridge connected').waitFor();
  await popup.click('#mcpToggle');
  await popup.getByText('Start web connection').waitFor();
  assert.equal(await popup.locator('#connector').isVisible(), false);
});
