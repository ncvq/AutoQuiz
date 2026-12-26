import { answerByLabel, validateAnswer } from './answers.js';
import { personalType } from './web-chat.js';

export function answerLabel(answer, { choices, multiple }) {
  if (!Array.isArray(answer)) return answer;
  const labels = answer.map(i => choices[i]);
  return multiple ? labels : labels[0];
}

// Edit labels in the UI. Only convert to control indexes when applying a reply.
export function editAnswers(list, rows, values, onChange) {
  list.replaceChildren(...rows.map((row, index) => {
    const item = document.createElement('li');
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    const value = document.createElement('strong');
    const title = (row.section ? 'Section ' + row.section + ' · ' : '') + row.question;
    summary.append(title, value);
    details.append(summary);
    item.append(details);
    const render = () => {
      const current = values[index];
      value.textContent = Array.isArray(current) ? current.join(', ') : current ?? 'Unanswered';
    };
    function set(answer) {
      values[index] = answer;
      render();
      onChange?.();
    }
    render();
    if (row.choices?.length && row.multiple) {
      for (const choice of row.choices) {
        const label = document.createElement('label');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = Array.isArray(values[index]) && values[index].includes(choice);
        label.append(box, choice);
        details.append(label);
      }
      details.onchange = () => {
        const boxes = details.querySelectorAll('input');
        const selected = row.choices.filter((_, i) => boxes[i].checked);
        set(selected.length ? selected : null);
      };
    } else if (row.choices?.length) {
      const select = document.createElement('select');
      select.setAttribute('aria-label', title);
      select.add(new Option('Unanswered', ''));
      for (const choice of row.choices) select.add(new Option(choice, choice));
      select.value = values[index] ?? '';
      select.onchange = () => set(select.value || null);
      details.append(select);
    } else {
      const input = document.createElement('textarea');
      input.setAttribute('aria-label', title);
      input.autocomplete = 'off';
      input.rows = 2;
      input.value = Array.isArray(values[index]) ? values[index].join('\n') : values[index] ?? '';
      if (row.multiple) details.append('One answer per line');
      input.oninput = () => {
        const text = input.value.trim();
        set(!text ? null : row.multiple ? text.split(/\n+/).map(line => line.trim()) : text);
      };
      details.append(input);
    }
    return item;
  }));
}

export function checkedAnswers(rows, values) {
  const answers = [];
  values.forEach((value, i) => {
    if (value == null) return;
    const row = rows[i];
    try {
      if (personalType(row) === 'email') {
        const email = document.createElement('input');
        email.type = 'email';
        email.value = value;
        if (!email.validity.valid || email.value !== value) throw Error('Enter a valid email address');
      }
      answers.push([i, validateAnswer(answerByLabel(value, row), row)]);
    } catch (error) {
      throw Error(`Question ${i + 1}: ${error.message}`);
    }
  });
  return answers;
}
