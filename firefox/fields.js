// Firefox serializes this function into the active tab's isolated extension world.
export function scanFields(token, expectedPage, pending) {
  const scannedUrl = location.href;
  if (expectedPage) {
    const form = document.querySelector('form[action*="/formResponse"]');
    const formPath = path => path.replace(/\/viewform$/, '/formResponse');
    if (!form || location.origin !== 'https://docs.google.com'
        || formPath(location.pathname) !== formPath(new URL(expectedPage.url).pathname)) {
      throw new Error('The tab left the original Google Form.');
    }
    if (form.querySelector('[name="pageHistory"]')?.value !== expectedPage.history) {
      throw new Error('The Google Forms section changed during filling. Review the current section.');
    }
  }
  const visible = (node) => node?.getClientRects().length && getComputedStyle(node).visibility === 'visible';
  const forms = [...document.forms].filter(visible);
  const hosted = document.querySelector('#question-list');
  if (!hosted && forms.length > 1) throw new Error('Multiple forms found. Open the form on its own page.');
  const root = hosted || forms[0] || document.body;
  const fields = [...root.querySelectorAll('input, textarea, select, [role="radio"], [role="checkbox"]')]
    .filter((field) => visible(field) && !field.matches(':disabled, [readonly], [inert] *, [aria-disabled=true], [aria-disabled=true] *'))
    .filter((field) => !field.matches('input') || ['text', 'number', 'radio', 'checkbox'].includes(field.type))
    .filter((field) => !field.matches('[role]') || !field.querySelector('input'));
  const label = (node) => [...(node.labels || [])].find(visible)?.innerText.trim()
    || node.getAttribute('aria-label') || node.getAttribute('data-value') || '';
  const group = (field) => field.closest('[data-automation-id="questionItem"], [role="listitem"], fieldset, [role="radiogroup"], [role="group"]');
  const typeOf = (field) => field.type || field.getAttribute('role');
  const checked = (node) => node.checked || node.getAttribute('aria-checked') === 'true';
  const seen = new Set();
  const entries = [];
  for (const field of fields) {
    if (seen.has(field) || field.closest('table,[role="grid"],[role="table"]')) continue;
    const type = typeOf(field);
    const container = field.closest('[data-automation-id="questionItem"], [role="listitem"]') || group(field);
    const heading = container?.querySelector('legend, [role="heading"], [data-automation-id="questionTitle"]');
    const linked = (field.getAttribute('aria-labelledby') || '').split(/\s+/)
      .map((id) => document.getElementById(id)).find(visible);
    const choice = type === 'radio' || type === 'checkbox';
    const headingText = visible(heading) ? heading.innerText : '';
    let question = choice ? headingText || linked?.innerText || label(field)
      : linked?.innerText || label(field) || headingText || field.placeholder;
    let choices = [];
    let multiple = false;
    let controls = [field];
    let options = [];
    if (choice) {
      const owner = group(field);
      if ((owner && headingText) || (type === 'radio' && field.name)) {
        controls = fields.filter((other) => typeOf(other) === type && group(other) === owner
          && (!owner?.matches('fieldset') || other.name === field.name)
          && (type !== 'radio' || other.name === field.name));
      }
      controls.forEach((node) => seen.add(node));
      if (controls.some(checked)) continue;
      if (type === 'checkbox' && controls.length === 1 && !heading) {
        choices = ['Yes', 'No'];
      } else {
        if (!heading && !linked) continue;
        choices = controls.map(label);
        multiple = type === 'checkbox';
      }
    } else if (field.matches('select')) {
      if ([...field.selectedOptions].some((option) => option.value && (field.multiple || option.defaultSelected || option.index > 0))) continue;
      options = [...field.options].filter((option) => option.value && !option.matches(':disabled, [hidden]'));
      choices = options.map((option) => option.label);
      multiple = field.multiple;
      if (!choices.length) continue;
    } else if (field.value || field.getAttribute('role') === 'combobox') continue;
    question = question?.replace(/\s+/g, ' ').replace(/\s*\*\s*$/, '').trim();
    if (!question || question.length > 4000 || choices.some((value) => !value.trim())) continue;
    const data = { question, type, choices, multiple, maxLength: field.maxLength ?? -1 };
    entries.push({ data, controls, options, choice, initialValue: field.value });
  }
  function apply(answers) {
    let filled = 0;
    for (const [index, answer] of answers) {
      const { controls, options, choice, data, initialValue } = entries[index];
      const field = controls[0];
      if (controls.some((node) => !node.isConnected || !visible(node) || node.matches(':disabled,[readonly]'))) continue;
      if (choice) {
        if (controls.some(checked)) continue;
        if (data.multiple || data.type === 'radio') {
          if (controls.some((node, i) => label(node) !== data.choices[i])) continue;
        }
        if (!data.multiple && data.type === 'checkbox' && answer[0] === 1) continue;
        for (const position of answer) controls[position].click();
        if (answer.some((position) => !checked(controls[position]))) continue;
      } else {
        if (field.value !== initialValue) continue;
        if (options.length) {
          if (options.some((option, i) => !option.isConnected || option.label !== data.choices[i])) continue;
          options.forEach((option, i) => { option.selected = answer.includes(i); });
        } else {
          const prototype = field.matches('textarea') ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(prototype, 'value').set.call(field, answer);
        }
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
        if (options.length ? answer.some((i) => !options[i].selected) : field.value !== answer) continue;
      }
      filled++;
    }
    return filled;
  }
  const questions = entries.map(({ data }) => data);
  if (pending) {
    // A Google Forms reload can discard the original document while the model answers.
    if (JSON.stringify(questions) !== JSON.stringify(pending.questions)) {
      throw new Error('Questions or choices changed during filling. Review the current section.');
    }
    return apply(pending.answers);
  }
  if (!expectedPage) globalThis.formSiftRun = { token, isCurrent: () => location.href === scannedUrl, apply };
  return questions;
}

export function applyFields(token, answers) {
  const run = globalThis.formSiftRun;
  if (!run || run.token !== token || !run.isCurrent()) throw new Error('Tab changed. Scan again.');
  delete globalThis.formSiftRun;
  return run.apply(answers);
}

// Google can replace the document or update the section in place.
export function googleSection(expectedForm, advanceFrom) {
  const formId = location.pathname.match(/^\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?([\w-]+)\/(?:viewform|formResponse)$/)?.[1];
  if (location.origin !== 'https://docs.google.com' || !formId || (expectedForm && formId !== expectedForm)) {
    return { stopped: 'The tab left the original Google Form.' };
  }
  const form = document.querySelector('form[action*="/formResponse"]');
  if (!form || document.readyState === 'loading') return null;
  const visible = (node) => node.getClientRects().length && getComputedStyle(node).visibility === 'visible';
  const history = form.querySelector('[name="pageHistory"]')?.value;
  const section = history?.split(',').at(-1) || [...form.querySelectorAll('[role="heading"], [data-params]')]
    .map((node) => node.innerText || node.getAttribute('data-params')).join('\n');
  const invalid = [...form.querySelectorAll('[aria-invalid="true"], [role="alert"]')]
    .some((node) => visible(node) && (node.matches('[aria-invalid="true"]') || node.innerText.trim()));
  const next = [...form.querySelectorAll('[role="button"], button[type="button"]')].find((node) =>
    visible(node) && !node.matches('[type="submit"], [jsname="M2UYVd"], :disabled, [aria-disabled="true"]')
    && /^(next|susunod)$/i.test(node.innerText.trim()));
  if (advanceFrom !== undefined) {
    if (advanceFrom !== section) return { stopped: 'The section changed during filling.' };
    if (!next || invalid) return { invalid, advanced: false };
    next.click();
    return { advanced: true };
  }
  return { formId, section, history, invalid, url: location.href };
}
