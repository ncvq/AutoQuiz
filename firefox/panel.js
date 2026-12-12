import { indexAnswers, validateModelOptions } from './answers.js';

const form = document.querySelector('form');
const status = document.querySelector('[role=status]');
const button = form.querySelector('[type=submit]');
const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
const tabId = tab.id;
let localError = false;
const googleForm = /^https:\/\/docs\.google\.com\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?[\w-]+\/(?:viewform|formResponse)(?:[?#]|$)/.test(tab.url);
document.querySelector('#navigation').hidden = !googleForm;

const preset = document.querySelector('#preset');
const presetName = document.querySelector('#presetName');
const keyInput = document.querySelector('#key');
const remove = document.querySelector('#remove');
const { groqPresets = [], selectedPreset = '' } = await browser.storage.local.get(['groqPresets', 'selectedPreset']);
const presets = new Map(groqPresets);

function selectPreset(name) {
  preset.value = name;
  presetName.value = name;
  keyInput.value = presets.get(name) || '';
  remove.hidden = !name;
  document.querySelector('#save').textContent = name ? 'Update' : 'Save';
}
for (const name of presets.keys()) preset.add(new Option(name, name));
selectPreset(presets.has(selectedPreset) ? selectedPreset : '');

preset.addEventListener('change', () => {
  selectPreset(preset.value);
  browser.storage.local.set({ selectedPreset: preset.value });
});

async function changePreset(deleting) {
  localError = true;
  const name = presetName.value.trim();
  const key = keyInput.value.trim();
  const updated = new Map(presets);
  if (!deleting) {
    if (!name || !key) {
      status.textContent = 'Enter a preset name and API key.';
      return;
    }
    if (updated.has(name) && name !== preset.value) {
      status.textContent = 'That name is in use. Select it to update the key.';
      return;
    }
  }
  updated.delete(preset.value);
  if (!deleting) updated.set(name, key);
  const selected = deleting ? '' : name;
  try {
    await browser.storage.local.set({ groqPresets: [...updated], selectedPreset: selected });
    if (preset.value) {
      presets.delete(preset.value);
      preset.remove(preset.selectedIndex);
    }
    if (!deleting) {
      presets.set(name, key);
      preset.add(new Option(name, name));
    }
    selectPreset(selected);
    status.textContent = deleting ? 'Preset deleted.' : 'Preset saved.';
  } catch (error) {
    status.textContent = error.message;
  }
}
document.querySelector('#save').addEventListener('click', () => changePreset(false));
remove.addEventListener('click', () => changePreset(true));

function showJob(job) {
  status.textContent = job?.message || 'Ready. Review answers before submitting.';
  button.disabled = Boolean(job?.running);
  form.querySelector('fieldset').disabled = Boolean(job?.running);
}

async function refresh() {
  try {
    const job = await browser.runtime.sendMessage({ type: 'status', tabId });
    if (job?.running || !localError) showJob(job);
  } catch (error) {
    status.textContent = error.message;
  }
}
await refresh();
setInterval(refresh, 1000);

form.addEventListener('change', () => {
  for (const section of form.querySelectorAll('section')) {
    section.hidden = section.id !== form.elements.mode.value;
    section.querySelector('input').disabled = section.hidden;
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const mode = form.elements.mode.value;
  const cloud = mode === 'groq';
  localError = false;
  button.disabled = true;
  const autoNext = googleForm && document.querySelector('#next').checked;
  const origins = autoNext ? ['https://docs.google.com/*'] : [];
  try {
    let answers;
    let model;
    let apiKey;
    if (mode !== 'file') {
      model = cloud ? 'openai/gpt-oss-120b' : document.querySelector('#model').value.trim();
      apiKey = cloud ? document.querySelector('#key').value.trim() : undefined;
      validateModelOptions({ provider: mode, model, apiKey });
      origins.push(cloud ? 'https://api.groq.com/*' : 'http://127.0.0.1/*');
    }
    if (origins.length) {
      const permissions = { origins };
      if (mode !== 'file') permissions.data_collection = cloud ? ['websiteContent', 'authenticationInfo'] : ['websiteContent'];
      if (!await browser.permissions.request(permissions)) throw new Error('Permission required for the selected fill options.');
    }
    if (mode === 'file') {
      answers = JSON.parse((await document.querySelector('#fileInput').files[0].text()).replace(/^\uFEFF/, ''));
      indexAnswers(answers);
    }
    const job = await browser.runtime.sendMessage({ type: 'start', tabId, mode, model, apiKey, answers, autoNext });
    if (job.error) throw new Error(job.error);
    showJob(job);
  } catch (error) {
    localError = true;
    status.textContent = error.message;
    button.disabled = false;
  }
});
