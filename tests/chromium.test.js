import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright';
import manifest from '../src/extension/manifest.json' with { type: 'json' };

test('Chromium extension imports an answer key and fills the active tab', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'autoquiz-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync('unzip', ['-q', `releases/AutoQuiz-${manifest.version}.zip`, '-d', dir]);
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', executablePath: process.env.FORM_SIFT_CHROMIUM,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: process.env.FORM_SIFT_CHROMIUM ? ['--enable-unsafe-extension-debugging'] : [`--disable-extensions-except=${dir}`, '--enable-unsafe-extension-debugging', `--load-extension=${dir}`],
  });
  t.after(() => context.close());
  context.setDefaultTimeout(5000);
  const debug = await context.browser().newBrowserCDPSession();
  if (process.env.FORM_SIFT_CHROMIUM) await debug.send('Extensions.loadUnpacked', { path: dir });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const id = new URL(worker.url()).hostname;
  if (existsSync(join(dir, 'welcome.html'))) {
    const welcome = context.pages().find(page => page.url().endsWith('/welcome.html')) ?? await context.waitForEvent('page');
    await welcome.selectOption('#source', 'json');
    await welcome.click('[type=submit]');
    await Promise.all([welcome.waitForEvent('close'), welcome.click('#finish', { noWaitAfter: true })]);
  }
  const page = context.pages()[0];
  await page.route('https://demo.test/', route => route.fulfill({ path: 'examples/demo.html' }));
  await page.goto('https://demo.test/');
  const { targetInfos } = await debug.send('Target.getTargets', { filter: [{ type: 'tab' }] });
  // Trigger the real activeTab grant, then drive the same panel in an inactive tab.
  async function openPopup() {
    await debug.send('Extensions.triggerAction', { id, targetId: targetInfos[0].targetId });
    const popup = context.waitForEvent('page');
    await worker.evaluate(() => chrome.tabs.create({ url: 'panel.html', active: false }));
    return popup;
  }
  const panel = await openPopup();
  await panel.getByText('Answer key', { exact: true }).click();
  const picker = context.waitForEvent('page');
  await panel.locator('#chooseFile').click();
  const tab = await picker;
  await tab.waitForSelector('#fileInput:enabled');
  await tab.locator('#fileInput').setInputFiles('examples/demo.answers.json');
  if (!tab.isClosed()) await tab.waitForEvent('close');
  await panel.close();
  const reopened = await openPopup();
  await reopened.locator('[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('#files').value === 'png');
  assert.match(await page.locator('#hashing').inputValue(), /digest/);
  assert.deepEqual(await page.locator(':checked').evaluateAll(items => items.map(i => i.value)), ['https', 'python', 'rust', 'png']);

  // Exercise the same scan and recheck round trip as MCP using the activeTab grant.
  await page.reload();
  await reopened.evaluate(async () => {
    const [{ id: tabId, url }] = await chrome.tabs.query({ active: true, currentWindow: true });
    const questions = await chrome.runtime.sendMessage({ type: 'web-scan', tabId, url });
    const index = questions.findIndex(q => q.type === 'radio');
    await chrome.runtime.sendMessage({ type: 'start', mode: 'web', tabId, url, questions, answers: [[index, [1]]] });
  });
  await reopened.getByText(/Filled 1 of 4/).waitFor();
  assert.equal(await page.locator('input[value=https]').isChecked(), true);
});
