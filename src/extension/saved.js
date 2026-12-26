import { answerByLabel, indexAnswers, normalizeLabel, questionKey, sectionQuestionKey, validateAnswer } from './answers.js';
import { personalType } from './web-chat.js';

export function formScope(url) {
  if (!/^https?:\/\//.test(url)) return '';
  const { origin, pathname, search, hash } = new URL(url);
  return origin + (origin === 'https://docs.google.com' && /^\/forms\/.*\/(viewform|formResponse)$/.test(pathname)
    ? pathname.replace(/\/(viewform|formResponse)$/, '') : pathname + search + hash);
}

export async function memoryKey(url) {
  const scope = formScope(url);
  if (!scope) return '';
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope));
  return 'memory:' + Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
}

export function profileValue(row, profile) {
  const kind = personalType(row);
  if (!profile || !kind) return;
  if (kind === 'email') return profile.email;
  if (kind === 'tel') return profile.phone;
  const name = questionKey(row.question).replace(/[:*?\s]+$/, '').replace(/\s*\([^)]*\)$/, '');
  if (/\bsection$/.test(name)) return profile.section;
  if (/\b(student (id|number)|learner reference number|lrn)$/.test(name)) return profile.studentId;
  if (!/\b(first|last|middle|given|family|surname)\b/.test(name)) return profile.fullName;
}

// Keep numbers, operators and negation intact. Reject collisions instead of guessing.
function looseKey(text) {
  return text.replace(/^please\s+/, '').replace(/^(enter|provide|type) (your |the )?/, '')
    .replace(/[’‘]/g, "'").replace(/[?:.]+$/, '').trim();
}

export function savedLookup(key, memory = [], smart = false) {
  const exact = key !== undefined ? indexAnswers(key, { matchSection: true }) : new Map();
  const similar = new Map();
  if (smart) {
    for (const [name, value] of exact) {
      const match = /^(\d+\n)(.*)$/s.exec(name);
      const alias = match ? match[1] + looseKey(match[2]) : looseKey(name);
      similar.set(alias, similar.has(alias) ? undefined : value);
    }
  }
  return row => {
    const { question, section } = row;
    const direct = exact.get(sectionQuestionKey(question, section)) ?? exact.get(questionKey(question));
    if (direct !== undefined) return direct;
    if (personalType(row)) return;
    const candidates = memory.filter(old => old.section === section && old.type === row.type &&
      old.multiple === row.multiple && old.choices.length === row.choices.length &&
      old.choices.every(choice => row.choices.includes(choice)));
    const same = candidates.filter(old => sectionQuestionKey(old.question, section) === sectionQuestionKey(question, section));
    if (same.length === 1) return same[0].answer;
    if (!smart) return;
    const name = looseKey(normalizeLabel(question));
    const matched = candidates.filter(old => looseKey(normalizeLabel(old.question)) === name);
    const alias = similar.has(section + '\n' + name) ? section + '\n' + name : name;
    const value = similar.has(alias) ? similar.get(alias) : matched.length === 1 ? matched[0].answer : undefined;
    if (value === undefined) return;
    try {
      validateAnswer(answerByLabel(value, row), row);
      return value;
    } catch { return; }
  };
}

export function rememberAnswers(memory, rows, values) {
  const updated = new Map(memory.map(row => [sectionQuestionKey(row.question, row.section), row]));
  const keys = rows.map(row => sectionQuestionKey(row.question, row.section));
  rows.forEach((row, i) => {
    const answer = values[i];
    if (personalType(row)) return;
    if (answer == null || keys.indexOf(keys[i]) !== keys.lastIndexOf(keys[i])) {
      updated.delete(keys[i]);
      return;
    }
    validateAnswer(answerByLabel(answer, row), row);
    const { question, section, choices, multiple, type } = row;
    updated.set(keys[i], { question, section, choices, multiple, type, answer });
  });
  return [...updated.values()];
}
