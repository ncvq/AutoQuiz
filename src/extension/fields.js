// Firefox serializes this function into the active tab's isolated extension world.
export function scanFields(token, expectedPage, pending, cancellable = false, exportOnly = false, sharedUrl = null, watch = false, countOnly = false) {
  if (sharedUrl && location.href !== sharedUrl) throw new Error('The shared page changed. Scan again.');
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
  const history = location.origin === 'https://docs.google.com' && root.querySelector('[name="pageHistory"]')?.value;
  const lastSection = history && history.split(',').at(-1);
  const section = /^\d+$/.test(lastSection) ? Number(lastSection) + 1 : 1;
  const unavailable = ':disabled, [readonly], [inert], [inert] *, [aria-disabled=true], [aria-disabled=true] *';
  const dropdown = '[role="listbox"], [role="combobox"]:not(input):not(textarea):not([contenteditable])';
  const fields = [...root.querySelectorAll(`input, textarea, select, [role="radio"], [role="checkbox"], ${dropdown}`)]
    .filter((field) => visible(field) && !field.matches(unavailable))
    .filter((field) => !field.matches('input') || [
      'text', 'search', 'email', 'tel', 'url', 'number', 'date', 'time', 'datetime-local', 'month', 'week', 'radio', 'checkbox',
    ].includes(field.type))
    .filter((field) => !field.matches(dropdown) || !field.parentElement?.closest(dropdown))
    .filter((field) => !field.matches('[role]') || !field.querySelector('input'));
  const label = (node) => [...(node.labels || [])].find(visible)?.innerText.trim()
    || node.getAttribute('aria-label') || node.getAttribute('data-answer-value') || node.getAttribute('data-value') || '';
  // Google Forms nests a list item for each checkbox inside the question's list item.
  const questionItem = '[data-automation-id="questionItem"], [role="listitem"]:has([role="heading"])';
  const group = (field) => field.closest(`${questionItem}, fieldset, [role="radiogroup"], [role="group"]`);
  const typeOf = (field) => field.type || field.getAttribute('role');
  const checked = (node) => node.checked || node.getAttribute('aria-checked') === 'true';
  const columnLabel = (node) => node.getAttribute('data-answer-value') || node.getAttribute('data-value') || label(node);
  const optionLabel = (node) => node.getAttribute('aria-label') || node.textContent.trim() || label(node);
  function dropdownOptions(field) {
    const popup = document.getElementById(field.getAttribute('aria-controls'));
    return [...new Set([
      ...field.querySelectorAll('[role="option"]'),
      ...(popup?.querySelectorAll('[role="option"]') ?? []),
    ])].filter(option => !option.matches(`${unavailable}, [data-value=""]`) && optionLabel(option)
      && (option.hasAttribute('data-value') || !/^(choose|select)( an option)?[.…]*$/i.test(optionLabel(option))));
  }
  // shortcut: choices must be present in the widget or its linked popup, add discovery for lazy-loaded menus when their markup is available.
  const dropdownMenu = '[jsname="V68bde"], .exportSelectPopup';
  function selectedOption(field) {
    const trigger = field.querySelector('[jsname="LgbsSe"]');
    if (trigger) return trigger.querySelector('[data-value]:not([data-value=""])[aria-selected="true"]');
    return dropdownOptions(field).find(option => option.matches('[aria-selected="true"]') && !option.closest(dropdownMenu));
  }
  const delay = () => new Promise(resolve => setTimeout(resolve, 40));
  async function chooseDropdown(field, target, previous) {
    const trigger = field.querySelector('[jsname="LgbsSe"], [aria-haspopup="listbox"]')
      || [...field.querySelectorAll('[role="option"]')].find(visible) || field;
    const menu = field.querySelector(dropdownMenu);
    const googleMenu = menu?.matches('[jsname="V68bde"]');
    const open = () => dropdownOptions(field)
      .filter(option => visible(option) && optionLabel(option) === target && (!menu || menu.contains(option)));
    if (!open().length) {
      trigger.click();
      // Google populates the menu before its opening transition finishes.
      if (googleMenu) await new Promise(resolve => setTimeout(resolve, 200));
    }
    // Firefox throttles timers when the toolbar or another tab has focus.
    const deadline = Date.now() + 3000;
    while (field.isConnected && Date.now() < deadline) {
      const selected = selectedOption(field);
      if (selected && optionLabel(selected) !== previous) return optionLabel(selected) === target;
      const [option, duplicate] = open();
      if (option && !duplicate) {
        if (googleMenu) {
          const rect = option.getBoundingClientRect();
          for (const type of ['mousedown', 'mouseup']) {
            option.dispatchEvent(new MouseEvent(type, {
              bubbles: true, cancelable: true, view: window, button: 0,
              buttons: type === 'mousedown' ? 1 : 0, detail: 1,
              clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2,
            }));
            await delay();
          }
          if (field.getAttribute('aria-expanded') === 'true') option.click();
        } else option.click();
        const selectionDeadline = Date.now() + 5000;
        while (field.isConnected) {
          const selected = selectedOption(field);
          if ((selected && optionLabel(selected) !== previous && field.getAttribute('aria-expanded') !== 'true')
              || Date.now() >= selectionDeadline) break;
          await delay();
        }
        break;
      }
      await delay();
    }
    const selected = selectedOption(field);
    if (field.getAttribute('aria-expanded') === 'true') {
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
      return false;
    }
    return Boolean(selected && optionLabel(selected) === target);
  }
  const seen = new Set();
  const entries = [];
  for (const field of fields) {
    if (seen.has(field)) continue;
    const customDropdown = field.matches(dropdown);
    const type = customDropdown ? 'select-one' : typeOf(field);
    const container = field.closest(questionItem) || group(field);
    const heading = container?.querySelector('legend, [role="heading"], [data-automation-id="questionTitle"]');
    const linked = (field.getAttribute('aria-labelledby') || '').split(/\s+/)
      .map((id) => document.getElementById(id)).find(visible);
    const choice = type === 'radio' || type === 'checkbox';
    const nativeDateTime = ['date', 'time', 'datetime-local'].includes(type);
    const headingText = visible(heading) ? heading.innerText : '';
    const dateWidget = field.closest('[jscontroller="lLliLe"]');
    const timeWidget = field.closest('[jscontroller="OZjhxc"]');
    const widget = dateWidget || timeWidget;
    if (widget && (field.matches('input[role="combobox"]') || customDropdown)) {
      // Google Forms uses stable component identifiers even when the visible labels are localized.
      const names = dateWidget ? ['livHne', 'bhSbLe', 'cASped'] : ['MKaSrf', 'QbtXXe'];
      const parts = names.map(name => widget.querySelector(`[jsname="${name}"] input[role="combobox"]`));
      const periodMenu = timeWidget?.querySelector('[role="listbox"]');
      const meridiem = visible(periodMenu) ? periodMenu : null;
      if (parts.slice(-2).every(Boolean)) {
        const controls = [...parts.filter(Boolean), ...(meridiem ? [meridiem] : [])];
        controls.forEach(node => seen.add(node));
        const question = headingText.replace(/\s+/g, ' ').replace(/\s*\*\s*$/, '').trim();
        if (question && question.length <= 4000 && controls.every(node => fields.includes(node))
            && (exportOnly || !parts.some(node => node?.value))) {
          entries.push({
            data: { question, type: dateWidget ? 'date' : 'time', choices: [], multiple: false, maxLength: -1 },
            controls, options: [], temporal: { parts, meridiem },
          });
        }
        continue;
      }
    }
    const owner = group(field);
    // Google Forms uses row groups inside a grid controller without an ARIA grid role.
    const googleGrid = field.closest('[jscontroller="tjSPQb"]');
    const row = (googleGrid || field.closest('[role="grid"], [role="table"], table')) && owner;
    const rowLabel = row?.getAttribute('aria-label')
      || row?.closest('[role="row"], tr')?.querySelector('[role="rowheader"], th[scope="row"]')?.innerText
      || (googleGrid && row?.querySelector('.V4d7Ke.wzWPxe')?.innerText);
    if (row && (!choice || !rowLabel || row === container)) continue;
    let question = choice || customDropdown || nativeDateTime ? headingText || linked?.innerText || label(field)
      : linked?.innerText || label(field) || headingText || field.placeholder;
    let choices = [];
    let multiple = false;
    let controls = [field];
    let options = [];
    const choiceLabel = row ? columnLabel : label;
    if (choice) {
      if ((owner && headingText) || (type === 'radio' && field.name)) {
        controls = fields.filter((other) => typeOf(other) === type && group(other) === owner
          && (!owner?.matches('fieldset') || other.name === field.name)
          && (type !== 'radio' || other.name === field.name));
      }
      controls.forEach((node) => seen.add(node));
      if (!exportOnly && controls.some(checked)) continue;
      if (type === 'checkbox' && controls.length === 1 && !heading) {
        choices = ['Yes', 'No'];
      } else {
        if (!heading && !linked) continue;
        choices = controls.map(choiceLabel);
        multiple = type === 'checkbox';
      }
    } else if (customDropdown) {
      if (!exportOnly && selectedOption(field)) continue;
      options = dropdownOptions(field);
      choices = [...new Set(options.map(optionLabel))];
      if (!choices.length) continue;
    } else if (field.matches('select')) {
      if (!exportOnly && [...field.selectedOptions].some(option =>
        option.value && (field.multiple || option.defaultSelected || option.index > 0))) continue;
      options = [...field.options].filter((option) => option.value && !option.matches(':disabled, [hidden]'));
      choices = options.map((option) => option.label);
      multiple = field.multiple;
      if (!choices.length) continue;
    } else if ((!exportOnly && field.value) || (!nativeDateTime && field.getAttribute('role') === 'combobox')) continue;
    question = question?.replace(/\s+/g, ' ').replace(/\s*\*\s*$/, '').trim();
    if (question && rowLabel) question += ` / ${rowLabel.trim()}`;
    if (!choice && !customDropdown && headingText && container?.querySelectorAll('input:not([type="hidden"])').length > 1
        && field.matches('input') && label(field) && !field.closest('[role="radio"], [role="checkbox"]')
        && !question.includes(headingText)) {
      question = `${headingText.replace(/\s*\*\s*$/, '').trim()} / ${label(field)}`;
    }
    if (!question || question.length > 4000 || choices.some((value) => !value.trim())) continue;
    const data = { question, type, choices, multiple, maxLength: field.maxLength ?? -1 };
    entries.push({ data, controls, options, choice, choiceLabel, customDropdown, initialValue: field.value });
  }
  async function applyTemporal({ parts, meridiem }, type, answer) {
    if (parts.some(node => node?.value)) return false;
    const match = (type === 'date' ? /^(\d{4})-(\d{2})-(\d{2})$/ : /^(\d{2}):(\d{2})$/).exec(answer);
    if (!match) return false;
    const values = match.slice(1);
    if (type === 'date') {
      const date = new Date(answer + 'T00:00:00Z');
      if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== answer) return false;
    } else if (Number(values[0]) > 23 || Number(values[1]) > 59) return false;
    const hour = meridiem ? Number(values[0]) : null;
    if (meridiem) values[0] = String(hour % 12 || 12);
    if (parts.some((node, i) => node && (
      (node.min && Number(values[i]) < Number(node.min)) || (node.max && Number(values[i]) > Number(node.max))
    ))) return false;
    if (meridiem) {
      const period = hour >= 12 ? 'PM' : 'AM';
      const selected = selectedOption(meridiem);
      const previous = selected && optionLabel(selected);
      if (previous !== period && !await chooseDropdown(meridiem, period, previous)) return false;
      if (location.href !== scannedUrl || parts.some(node => node?.value || !node?.isConnected)) return false;
    }
    parts.forEach((node, i) => {
      if (!node) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(node, values[i]);
      node.dispatchEvent(new Event('input', { bubbles: true }));
      node.dispatchEvent(new Event('change', { bubbles: true }));
    });
    return parts.every((node, i) => !node || (node.value && Number(node.value) === Number(values[i])));
  }
  const currentPage = () => location.href === scannedUrl && root.isConnected
    && (!history || root.querySelector('[name="pageHistory"]')?.value === history);
  function state({ controls, choice, customDropdown, temporal }) {
    if (choice) return controls.map(checked);
    if (controls[0].matches('select')) return [...controls[0].options].map(option => option.selected);
    if (customDropdown) return [selectedOption(controls[0])?.textContent ?? null];
    if (temporal) return controls.map(node => node === temporal.meridiem ? selectedOption(node)?.textContent : node.value);
    return [controls[0].value];
  }
  function identity({ controls, choice, choiceLabel, customDropdown, options }) {
    const field = controls[0];
    const heading = (field.closest(questionItem) || group(field))?.querySelector('legend, [role="heading"], [data-automation-id="questionTitle"]');
    const labels = choice ? controls.map(choiceLabel) : customDropdown ? dropdownOptions(field).map(optionLabel)
      : options.length ? [...field.options].map(option => option.label) : [label(field)];
    return JSON.stringify([heading?.innerText, field.name, heading ? '' : field.placeholder, labels]);
  }
  function available(entry) {
    return currentPage() && entry.controls.every(node => node.isConnected && visible(node) && !node.matches(unavailable))
      && identity(entry) === entry.identity;
  }
  function changed(node) {
    node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
  }
  async function restore(entry) {
    if (!available(entry) || JSON.stringify(state(entry)) !== entry.after) return false;
    const { controls, before, choice, options, temporal } = entry;
    const field = controls[0];
    if (choice) {
      controls.forEach((node, i) => {
        if (checked(node) === before[i]) return;
        if (!node.matches('input')) {
          node.click();
          return;
        }
        node.checked = before[i];
        changed(node);
      });
      if (field.matches('[role=checkbox]')) {
        const deadline = Date.now() + 1000;
        while (controls.some(checked) && Date.now() < deadline) await delay();
      }
    } else if (options.length) {
      [...field.options].forEach((option, i) => { option.selected = before[i]; });
      if (!before.some(Boolean)) field.selectedIndex = -1;
      changed(field);
    } else {
      controls.forEach((node, i) => {
        if (node === temporal?.meridiem) return;
        const prototype = node.matches('textarea') ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, 'value').set.call(node, before[i]);
        changed(node);
      });
    }
    return JSON.stringify(state(entry)) === JSON.stringify(before);
  }
  const committed = new Set();
  const attempted = new Map();
  function report() {
    const skipped = [];
    let undoable = 0;
    entries.forEach((entry, index) => {
      if (committed.has(index)) {
        if (entry.after) undoable++;
        return;
      }
      const unchanged = available(entry) && JSON.stringify(state(entry)) === JSON.stringify(entry.before);
      const retry = attempted.has(index) && unchanged;
      skipped.push({ index, question: entry.data.question, retry, reason: entry.reason ??
        (!unchanged ? 'Field changed or unavailable' : attempted.has(index) ? 'Control rejected the answer' : 'No answer supplied') });
    });
    return { token, section, total: entries.length, filled: committed.size, undoable, skipped };
  }
  async function apply(answers) {
    if (cancellable) globalThis.autoQuizLast = { token, act };
    for (const [index, answer] of answers) {
      if (cancellable && !await (globalThis.browser ?? globalThis.chrome).runtime.sendMessage({ type: 'continue-fill', token })) break;
      const entry = entries[index];
      const { controls, options, choice, choiceLabel, customDropdown, data, initialValue, temporal } = entry;
      const field = controls[0];
      if (!available(entry) || JSON.stringify(state(entry)) !== JSON.stringify(entry.before)) {
        entry.reason = 'Field changed or unavailable';
        continue;
      }
      attempted.set(index, answer);
      if (temporal) {
        if (!await applyTemporal(temporal, data.type, answer)) continue;
      } else if (customDropdown) {
        if (selectedOption(field) || !await chooseDropdown(field, data.choices[answer[0]])) continue;
      } else if (choice) {
        if (controls.some(checked)) continue;
        if (data.multiple || data.type === 'radio') {
          if (controls.some((node, i) => choiceLabel(node) !== data.choices[i])) continue;
        }
        if (!data.multiple && data.type === 'checkbox' && answer[0] === 1) {
          attempted.delete(index);
          entry.reason = 'Left unchecked as requested';
          continue;
        }
        const selected = answer.map(position => controls[position]);
        selected.forEach(node => node.click());
        // Hosted choice widgets can update their checked state after the click handler returns.
        if (field.matches('[role="radio"], [role="checkbox"]')) {
          const deadline = Date.now() + 2000;
          while (Date.now() < deadline && selected.every(node => node.isConnected) && !selected.every(checked)) {
            await delay();
          }
        }
        if (!selected.every(node => node.isConnected && checked(node))) continue;
      } else {
        if (field.value !== initialValue) continue;
        let value = answer;
        if (options.length) {
          if (options.some((option, i) => !option.isConnected || option.label !== data.choices[i])) continue;
          options.forEach((option, i) => { option.selected = answer.includes(i); });
        } else {
          const prototype = field.matches('textarea') ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const candidate = field.cloneNode();
          candidate.value = answer;
          if (!candidate.value || !candidate.validity.valid) {
            entry.reason = 'Answer fails field validation';
            continue;
          }
          Object.getOwnPropertyDescriptor(prototype, 'value').set.call(field, candidate.value);
          value = candidate.value;
        }
        changed(field);
        if (options.length ? answer.some((i) => !options[i].selected) : field.value !== value) continue;
      }
      committed.add(index);
      attempted.delete(index);
      const after = state(entry);
      // Hosted radios and dropdowns may have no way to return to an empty selection.
      if (!customDropdown && (!choice || controls.every(node => node.matches('input, [role=checkbox]')))
          && (!temporal?.meridiem || after.at(-1) === entry.before.at(-1))) entry.after = JSON.stringify(after);
      if (watch && !document.hidden) {
        field.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        const runtime = (globalThis.browser ?? globalThis.chrome).runtime;
        if (!await runtime.sendMessage({ type: 'continue-fill', token, applied: true })) break;
        await new Promise(resolve => setTimeout(resolve, 400));
      }
    }
    return cancellable ? report() : committed.size;
  }
  async function act(action, index) {
    if (!currentPage()) throw Error('This section is no longer open.');
    if (action === 'jump') {
      const entry = entries[index];
      if (!entry || !available(entry)) throw Error('This question is no longer available.');
      const field = entry.controls[0];
      field.scrollIntoView({ block: 'center', behavior: 'instant' });
      field.focus({ preventScroll: true });
      return true;
    }
    if (action === 'retry') {
      const retry = report().skipped.filter(row => row.retry).map(row => [row.index, attempted.get(row.index)]);
      return apply(retry);
    }
    if (action === 'undo') {
      let restored = 0;
      for (const index of committed) {
        const entry = entries[index];
        if (entry.after && await restore(entry)) restored++;
        entry.after = null;
      }
      const result = report();
      for (const row of result.skipped) row.retry = false;
      attempted.clear();
      return { ...result, restored };
    }
    throw Error('Unknown fill action.');
  }
  if (countOnly) return entries.length;
  const questions = entries.map(({ data, controls }) => ({
    ...data, section,
    ...(exportOnly ? { required: controls.some(node => node.required || node.closest('[aria-required="true"]')) } : {}),
  }));
  if (exportOnly) return questions;
  if (token && (!expectedPage || pending)) {
    for (const entry of entries) {
      entry.before = state(entry);
      entry.identity = identity(entry);
    }
  }
  if (pending) {
    // Chromium reorders object keys during script injection. Question and choice order still matter.
    const signature = row => JSON.stringify(row, Object.keys(row).sort());
    if (questions.length !== pending.questions.length ||
        questions.some((row, i) => signature(row) !== signature(pending.questions[i]))) {
      throw new Error('Questions or choices changed during filling. Review the current section.');
    }
    return apply(pending.answers);
  }
  if (token && !expectedPage) globalThis.formSiftRun = { token, isCurrent: () => location.href === scannedUrl, apply };
  return questions;
}

// Google Forms sends the respondent-visible definitions for all sections in one JSON assignment.
export function exportGoogleForm(sharedUrl = null) {
  if (sharedUrl && location.href !== sharedUrl) throw new Error('The shared page changed. Scan again.');
  for (const script of document.scripts) {
    const source = script.textContent.match(/^\s*(?:var\s+)?FB_PUBLIC_LOAD_DATA_\s*=\s*(\[[\s\S]*\])\s*;?\s*$/)?.[1];
    if (!source) continue;
    const [, form] = JSON.parse(source);
    const items = form?.[1];
    if (!Array.isArray(items)) break;
    const types = ['text', 'textarea', 'radio', 'select-one', 'checkbox', 'scale'];
    const otherTypes = { 9: 'date', 10: 'time', 13: 'file', 18: 'rating' };
    const sections = [{ number: 1, title: '' }];
    const questions = [];
    for (const [, title, description, kind, fields] of items) {
      if (kind === 8) {
        sections.push({ number: sections.length + 1, title: title ?? '' });
        continue;
      }
      if (!Array.isArray(fields) || !fields.length || typeof title !== 'string') continue;
      for (const field of fields) {
        const [, options, required, row] = field;
        const grid = kind === 7 && typeof row?.[0] === 'string';
        const multiple = kind === 4 || (grid && field[11]?.[0] === 1);
        const choices = (Array.isArray(options) ? options : [])
          .map(option => option?.[0]).filter(label => typeof label === 'string' && label.trim());
        questions.push({
          section: sections.length,
          question: grid ? `${title} / ${row[0]}` : title,
          ...(description ? { description } : {}),
          type: grid ? (multiple ? 'checkbox' : 'radio')
            : kind === 9 && field[7]?.[0] === 1 ? 'datetime-local'
            : kind === 10 && field[6]?.[0] === 1 ? 'duration'
            : types[kind] ?? otherTypes[kind] ?? 'unsupported',
          choices, multiple, required: Boolean(required), answer: null,
        });
      }
    }
    return { version: 1, title: document.title, sections, questions };
  }
  return null;
}

export function applyFields(token, answers) {
  const run = globalThis.formSiftRun;
  if (!run || run.token !== token || !run.isCurrent()) throw new Error('Tab changed. Scan again.');
  delete globalThis.formSiftRun;
  return run.apply(answers);
}

export function reviewFields(token, action, index) {
  const last = globalThis.autoQuizLast;
  if (!last || last.token !== token) throw Error('The form was reloaded or changed. Start a new fill.');
  return last.act(action, index);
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
    const missing = node => {
      if (!visible(node) || node.matches(':disabled, [aria-disabled=true]')) return false;
      if (node.matches(':invalid')) return true;
      if (node.matches('input[type=radio]')) return !node.checked && (!node.name ||
        ![...form.querySelectorAll('input[type=radio]:checked')].some(other => other.name === node.name));
      if (node.matches('input[type=checkbox]')) return !node.checked;
      if (node.matches('input, textarea, select')) return !node.value.trim();
      if (node.matches('[role=radio], [role=checkbox]')) return node.getAttribute('aria-checked') !== 'true';
      if (node.querySelector(':checked, [aria-checked=true], [aria-selected=true]:not([data-value=""])')) return false;
      const fields = [...node.querySelectorAll('input, textarea, select')].filter(visible);
      return !fields.length || fields.some(missing);
    };
    const required = [...form.querySelectorAll('input:required, textarea:required, select:required, [aria-required=true]')].find(missing)
      || [...form.querySelectorAll('[role=listitem] [role=heading]')]
        .filter(node => visible(node) && /\*\s*$/.test(node.innerText))
        .map(node => node.closest('[role=listitem]'))
        .find(node => node.querySelector('input,textarea,select,[role=checkbox],[role=radio],[role=listbox]') && missing(node));
    if (required) {
      required.scrollIntoView({ block: 'center' });
      required.focus({ preventScroll: true });
      return { stopped: 'Required answer missing or invalid. Check the highlighted answers before continuing.' };
    }
    next.click();
    return { advanced: true };
  }
  return { formId, section, history, invalid, url: location.href };
}

export function sitePattern(url) {
  if (!/^https?:\/\//.test(url)) return null;
  const { protocol, hostname } = new URL(url);
  return protocol + '//' + hostname + '/*';
}
