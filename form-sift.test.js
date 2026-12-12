import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { chromium } from 'playwright';
import { fillForm } from './form-sift.js';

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
  const { scanFields, applyFields } = await import('./firefox/fields.js');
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
  let listener;
  let normalizedUrl = false;
  let changeSection = false;
  let changeQuestion = false;
  const original = globalThis.browser;
  t.after(() => { globalThis.browser = original; });
  globalThis.browser = {
    runtime: { onMessage: { addListener(fn) { listener = fn; } } },
    tabs: { onRemoved: { addListener() {} } },
    scripting: { async executeScript({ func, args }) {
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
      const handle = await page.evaluateHandle(func => (0, eval)(`(${func})`), func.toString());
      const result = await handle.evaluate((fn, args) => fn(...args), args);
      return [{ result }];
    } },
  };
  await import('./firefox/background.js');
  async function fill(answers) {
    await page.goto(base + 'viewform');
    const job = await listener({ type: 'start', tabId: 1, mode: 'file', autoNext: true, answers });
    const deadline = Date.now() + 5000;
    while (job.running && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(job.running, false, job.message);
    return job.message;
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
  const { ask, validateModelOptions } = await import('./firefox/answers.js');
  const config = validateModelOptions({ provider: 'groq', model: 'test', apiKey: 'test' });
  const waits = [];
  const run = () => ask(config, 'Capital of France?', { choices: [] }, seconds => waits.push(seconds));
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

test('popup requests authentication only for Cloud and respects permission denial', async t => {
  const browser = await chromium.launch({ executablePath: process.env.FORM_SIFT_CHROMIUM });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://popup.test/*', route => route.fulfill({ path: 'firefox' + new URL(route.request().url()).pathname }));
  await page.addInitScript(() => {
    window.requests = [];
    window.browser = {
      tabs: { query: async () => [{ id: 1, url: 'https://example.org/' }] },
      storage: { local: { get: async () => ({}) } },
      permissions: { request: async data => { requests.push(data); return false; } },
      runtime: { sendMessage: async msg => { if (msg.type === 'start') throw Error('Unexpected fill'); } },
    };
  });
  await page.goto('https://popup.test/panel.html');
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
