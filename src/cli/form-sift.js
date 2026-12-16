import { spawn } from 'node:child_process';
import { MAX_QUESTIONS, validateModelOptions, ask, validateAnswer, questionKey, indexAnswers, answerByLabel } from '../extension/answers.js';

export { validateModelOptions };

async function scrollToEnd(form) {
  await form.evaluate(async (root) => {
    const canScroll = (node) => /(auto|scroll)/.test(getComputedStyle(node).overflowY)
      && node.scrollHeight > node.clientHeight + 2;
    let scroller = root;
    while (scroller && !canScroll(scroller)) scroller = scroller.parentElement;
    scroller ??= document.scrollingElement;
    let previous = '';
    let stable = 0;
    for (let step = 0; step < 150; step++) {
      const remaining = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
      const state = [scroller.scrollHeight, root.querySelectorAll('input,textarea,select').length].join(':');
      stable = remaining <= 2 && previous === state ? stable + 1 : 0;
      if (stable === 4) return;
      previous = state;
      scroller.scrollBy({ top: Math.max(100, scroller.clientHeight * 0.8), behavior: 'instant' });
      await new Promise((resolve) => setTimeout(resolve, remaining <= 2 ? 250 : 40));
    }
    throw new Error('Form did not reach a stable bottom within 150 scroll steps');
  });
}

async function readPixels(element, language) {
  const screenshot = await element.screenshot({ animations: 'disabled', timeout: 10_000 });
  const child = spawn('tesseract', ['stdin', 'stdout', '-l', language, '--psm', '6'], {
    signal: AbortSignal.timeout(15_000),
  });
  let result = '';
  let errors = '';
  child.stdout.setEncoding('utf8').on('data', (part) => { result += part; });
  child.stderr.setEncoding('utf8').on('data', (part) => { errors += part; });
  const completed = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.stdin.on('error', (error) => {
      if (error.code !== 'EPIPE') reject(error);
    });
    child.on('close', (code) => {
      if (code === 0) resolve(result.replace(/\s+/g, ' ').trim());
      else reject(new Error(`Tesseract exited with code ${code}: ${errors.trim()}`));
    });
  });
  child.stdin.end(screenshot);
  return completed;
}

async function discover(form) {
  return form.evaluateHandle((root) => {
    const visible = (element) => element && element.getClientRects().length
      && getComputedStyle(element).visibility === 'visible';
    const fields = [...root.querySelectorAll('input, textarea, select')]
      .filter((field) => visible(field) && !field.matches(':disabled, [readonly], [inert] *'));
    const seen = new Set();
    const questions = [];
    for (const field of fields) {
      if (seen.has(field)) continue;
      const type = field.type;
      if (!['text', 'search', 'number', 'textarea', 'select-one', 'select-multiple', 'radio', 'checkbox'].includes(type)) continue;
      const legend = field.closest('fieldset')?.querySelector(':scope > legend');
      const labelledBy = (field.getAttribute('aria-labelledby') || '').split(/\s+/)
        .map((id) => document.getElementById(id)).find(visible);
      const label = [...(field.labels || [])].find(visible);
      const previous = field.previousElementSibling;
      let prompt = labelledBy || label || (previous?.matches('p, span, h2, h3, h4') && visible(previous) ? previous : null)
        || (visible(legend) ? legend : null) || (field.placeholder ? field : null);
      let controls = [field];
      let choices = [];
      let values = [];
      let multiple = false;
      let filled = Boolean(field.value);
      if (type === 'radio' || type === 'checkbox') {
        const fieldset = field.closest('fieldset');
        const grouped = field.name && (type === 'radio' || fieldset);
        controls = grouped ? fields.filter((other) => other.type === type
          && other.name === field.name && other.form === field.form
          && (type === 'radio' || other.closest('fieldset') === fieldset)) : [field];
        controls.forEach((control) => seen.add(control));
        filled = controls.some((control) => control.checked);
        if (type === 'checkbox' && controls.length === 1) {
          choices = ['Yes', 'No'];
        } else {
          prompt = labelledBy || (visible(legend) ? legend : null);
          choices = controls.map((control) => [...(control.labels || [])]
            .map((element) => element.innerText.trim()).filter(Boolean).join(' '));
          multiple = type === 'checkbox';
        }
      }
      if (type.startsWith('select-')) {
        const options = [...field.options].filter((option) =>
          option.value && !option.disabled && !option.hidden && !option.closest('optgroup[disabled]'));
        choices = options.map((option) => option.label);
        values = options.map((option) => option.index);
        multiple = field.multiple;
        filled = [...field.selectedOptions].some((option) => options.includes(option)
          && (field.multiple || option.defaultSelected));
      }
      questions.push({
        controls, prompt, type, choices, values, multiple, filled, maxLength: field.maxLength ?? -1,
      });
    }
    return questions;
  });
}

async function applyAnswer(controls, data, answer) {
  const field = controls[0];
  const { type, choices, values } = data;
  if (type.startsWith('select-')) await field.selectOption(answer.map((i) => ({ index: values[i] })));
  else if (type === 'radio') await controls[answer[0]].check();
  else if (type === 'checkbox') {
    if (controls.length === 1 && choices.length === 2) await field.setChecked(answer[0] === 0);
    else for (const index of answer) await controls[index].check();
  } else await field.fill(answer);
}

async function openFormRecords(page, selector) {
  const form = page.locator(selector).filter({ visible: true });
  const forms = await form.count();
  if (forms !== 1) throw new Error(`Found ${forms} visible forms for "${selector}". Use --form to select one.`);
  await scrollToEnd(form);
  const records = await discover(form);
  try {
    const count = await records.evaluate((items) => items.length);
    if (!count) throw new Error('No supported controls found in the form');
    if (count > MAX_QUESTIONS) throw new Error(`Form exceeds the ${MAX_QUESTIONS}-question limit`);
    return { form, records, count };
  } catch (error) {
    await records.dispose();
    throw error;
  }
}

async function readRecordPrompt(record, language, { readDomLabel = false, supplied = null } = {}) {
  const prompt = (await record.getProperty('prompt')).asElement();
  if (!prompt) return '';
  if (readDomLabel || supplied) {
    const label = await prompt.evaluate((element) => element.innerText || element.getAttribute('placeholder') || '');
    if (readDomLabel ? label.trim() : supplied?.has(questionKey(label))) return label.trim();
  }
  return readPixels(prompt, language);
}

export async function scanForm(page, { selector = 'form', language = 'eng' } = {}) {
  const { records, count } = await openFormRecords(page, selector);
  const questions = [];
  const skipped = [];
  try {
    for (let index = 0; index < count; index++) {
      const record = await records.getProperty(String(index));
      const data = await record.evaluate(({ controls, prompt, ...rest }) => rest);
      if (data.filled) continue;
      const question = await readRecordPrompt(record, language, { readDomLabel: true });
      if (!question || data.choices.some((choice) => !choice)) {
        skipped.push(`Field ${index + 1}: missing readable question or choices`);
        continue;
      }
      if (question.length > 4000) throw new Error(`Question ${index + 1} exceeds the OCR text limit`);
      questions.push({
        question, type: data.type, choices: data.choices, multiple: data.multiple, maxLength: data.maxLength,
      });
    }
    return { questions, skipped };
  } finally {
    await records.dispose();
  }
}

export async function fillForm(page, {
  answers, model, provider, endpoint, language = 'eng', selector = 'form', apiKey,
}) {
  const supplied = answers === undefined ? null : indexAnswers(answers);
  const modelOptions = supplied ? null : validateModelOptions({ model, provider, endpoint, apiKey });
  const { form, records, count } = await openFormRecords(page, selector);
  const actions = [];
  const skipped = [];
  try {
    for (let index = 0; index < count; index++) {
      const record = await records.getProperty(String(index));
      const data = await record.evaluate(({ controls, prompt, ...rest }) => rest);
      if (data.filled) continue;
      const question = await readRecordPrompt(record, language, { supplied });
      if (!question || data.choices.some((choice) => !choice)) {
        skipped.push(`Field ${index + 1}: missing readable question or choices`);
        continue;
      }
      if (question.length > 4000) throw new Error(`Question ${index + 1} exceeds the OCR text limit`);
      const key = supplied ? questionKey(question) : '';
      if (supplied && !supplied.has(key)) {
        skipped.push(`Field ${index + 1}: no matching answer in file`);
        continue;
      }
      const rawAnswer = supplied ? answerByLabel(supplied.get(key), data)
        : await ask(modelOptions, question, data);
      const answer = validateAnswer(rawAnswer, data);
      if (answer === null) skipped.push(`Field ${index + 1}: model did not supply an answer`);
      else actions.push({ record, data, answer });
    }
    for (const { record, data, answer } of actions) {
      const group = await record.getProperty('controls');
      const controls = [...(await group.getProperties()).values()].map((handle) => handle.asElement());
      await applyAnswer(controls, data, answer);
    }
    await scrollToEnd(form);
    return { filled: actions.length, skipped };
  } finally {
    await records.dispose();
  }
}
