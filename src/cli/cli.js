import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { chromium } from 'playwright';
import { fillForm, validateModelOptions } from './form-sift.js';
import { CLOUD_PROVIDERS } from '../extension/answers.js';

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean' }, model: { type: 'string' }, provider: { type: 'string' }, form: { type: 'string' },
      endpoint: { type: 'string' }, language: { type: 'string' }, wait: { type: 'boolean' },
      answers: { type: 'string' },
    },
  });
  if (values.help) {
    console.log(`Usage: npm start -- <form-url> (--answers <answers.json> | --model <model-name> [--provider ollama|${[...CLOUD_PROVIDERS.keys()].join('|')}] [--endpoint <ollama-url>]) [--form <css-selector>] [--language <tesseract-code>] [--wait]`);
    return;
  }
  if (positionals.length !== 1 || (!values.answers && !values.model?.trim())) {
    throw new Error('Provide one form URL and either --answers or --model. Run npm start -- --help for usage.');
  }
  if (values.answers && [values.model, values.provider, values.endpoint].some((value) => value !== undefined)) {
    throw new Error('--answers cannot be combined with model options');
  }
  const url = new URL(positionals[0]);
  if (!['http:', 'https:', 'file:'].includes(url.protocol)) throw new Error('Use an HTTP, HTTPS, or file URL');
  const answers = values.answers ? JSON.parse((await readFile(values.answers, 'utf8')).replace(/^\uFEFF/, '')) : undefined;
  if (answers === undefined) validateModelOptions(values);
  const browserEnv = { ...process.env };
  for (const { key } of CLOUD_PROVIDERS.values()) delete browserEnv[key];
  const browser = await chromium.launch({
    headless: false, executablePath: process.env.FORM_SIFT_CHROMIUM, env: browserEnv,
  });
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const page = await browser.newPage({ deviceScaleFactor: 2 });
    page.setDefaultTimeout(10_000);
    await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    if (values.wait) await input.question('Open the form in Chromium, then press Enter to scan. ');
    await page.locator(values.form || 'form').filter({ visible: true }).first().waitFor();
    const result = await fillForm(page, {
      answers, model: values.model, provider: values.provider, endpoint: values.endpoint,
      language: values.language, selector: values.form,
    });
    console.log(`Filled ${result.filled} question(s). ${result.skipped.length} skipped.`);
    for (const message of result.skipped) console.log(message);
    await input.question('Review or edit the form in Chromium. Press Enter to close. ');
  } finally {
    input.close();
    await browser.close();
  }
}

main().catch((error) => {
  console.error(`AutoQuiz: ${error.message}${error.cause ? ` (${error.cause.message})` : ''}`);
  process.exitCode = 1;
});
