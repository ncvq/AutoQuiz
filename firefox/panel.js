import { CLOUD_PROVIDERS, validateModelOptions } from './answers.js';

const form = document.querySelector('form');
const status = document.querySelector('[role=status]');
const button = form.querySelector('[type=submit]');
const cancel = document.querySelector('#cancel');
const next = document.querySelector('#next');
const chooseFile = document.querySelector('#chooseFile');
const removeFile = document.querySelector('#removeFile');
const mcpUrl = document.querySelector('#mcpUrl');
const mcpToken = document.querySelector('#mcpToken');
const mcpToggle = document.querySelector('#mcpToggle');
const mcpState = document.querySelector('#mcpState');
const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
const tabId = tab.id;
let localError = false;
let job;
let starting = false;
let mcp = { connected: false, connecting: false, url: 'http://127.0.0.1:39481', error: null };
const googleForm = /^https:\/\/docs\.google\.com\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?[\w-]+\/(?:viewform|formResponse)(?:[?#]|$)/.test(tab.url);
document.querySelector('#navigation').hidden = !googleForm;

const preset = document.querySelector('#preset');
const presetName = document.querySelector('#presetName');
const keyInput = document.querySelector('#key');
const remove = document.querySelector('#remove');
const save = document.querySelector('#save');
const provider = document.querySelector('#provider');
const cloudModel = document.querySelector('#cloudModel');
const customModel = document.querySelector('#customModel');
const storage = browser.storage.local;
const { cloudPresets, groqPresets = [], selectedPreset, answerMode = 'ollama', autoNext = true, answerFile: savedFile } =
  await storage.get(['cloudPresets', 'groqPresets', 'selectedPreset', 'answerMode', 'autoNext', 'answerFile']);
let answerFile = savedFile;
let presets = new Map(cloudPresets ?? groqPresets.map(([name, key]) =>
  [name, { provider: 'groq', model: CLOUD_PROVIDERS.get('groq').models[0], key }]));

for (const [id, service] of CLOUD_PROVIDERS) provider.add(new Option(service.name, id));

function showCustomModel() {
  customModel.hidden = customModel.labels[0].hidden = Boolean(cloudModel.value);
  customModel.disabled = customModel.hidden;
}

function selectPreset(name) {
  const saved = presets.get(name);
  preset.value = name;
  presetName.value = name;
  if (saved) provider.value = saved.provider;
  const service = CLOUD_PROVIDERS.get(provider.value);
  cloudModel.replaceChildren(...service.models.map(id => new Option(id, id)), new Option('Other model…', ''));
  const model = saved?.model ?? service.models[0];
  cloudModel.value = service.models.includes(model) ? model : '';
  customModel.value = cloudModel.value ? '' : model;
  showCustomModel();
  keyInput.value = saved?.key ?? '';
  keyInput.placeholder = `Paste your ${service.name} key`;
  document.querySelector('#recipient').textContent = provider.value === 'openrouter'
    ? 'OpenRouter shares questions and choices with the model provider.'
    : `${service.name} receives questions and choices when you fill.`;
  remove.hidden = !saved;
  save.textContent = saved ? 'Update' : 'Save preset';
}

function showPresets(selected) {
  preset.replaceChildren(new Option('New or one-time key', ''));
  for (const [name, saved] of presets) {
    preset.add(new Option(`${name} · ${CLOUD_PROVIDERS.get(saved.provider).name}`, name));
  }
  selectPreset(presets.has(selected) ? selected : '');
}
showPresets(selectedPreset);

function switchPreset(name) {
  selectPreset(name);
  localError = false;
  showJob();
  storage.set({ selectedPreset: name }).catch(error => {
    localError = true;
    status.textContent = error.message;
  });
}
preset.addEventListener('change', () => switchPreset(preset.value));
provider.addEventListener('change', () => switchPreset(''));
cloudModel.addEventListener('change', showCustomModel);

async function changePreset(deleting) {
  localError = true;
  const name = presetName.value.trim();
  const key = keyInput.value.trim();
  const model = cloudModel.value || customModel.value.trim();
  const updated = new Map(presets);
  if (!deleting) {
    if (!name || !key || !model) {
      status.textContent = 'Enter a model, API key and preset name to save.';
      return;
    }
    if (updated.has(name) && name !== preset.value) {
      status.textContent = 'That preset name is in use. Choose another name or select the preset to update it.';
      return;
    }
  }
  updated.delete(preset.value);
  if (!deleting) updated.set(name, { provider: provider.value, model, key });
  const selected = deleting ? '' : name;
  try {
    await storage.set({ cloudPresets: [...updated], groqPresets: [], selectedPreset: selected });
    presets = updated;
    showPresets(selected);
    status.textContent = deleting ? 'Preset deleted.' : 'Preset saved.';
  } catch (error) {
    status.textContent = error.message;
  }
}
save.addEventListener('click', () => changePreset(false));
presetName.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.isComposing) return;
  event.preventDefault();
  save.click();
});
remove.addEventListener('click', () => changePreset(true));

function showMcp() {
  document.querySelector('#pair').hidden = mcp.connected;
  mcpUrl.disabled = mcpToken.disabled = mcp.connected || mcp.connecting;
  mcpToggle.disabled = mcp.connecting;
  mcpToggle.textContent = mcp.connected ? 'Stop sharing' : mcp.connecting ? 'Connecting…' : 'Share this form';
  next.disabled = mcp.connected && form.elements.mode.value === 'mcp';
  mcpState.textContent = mcp.connected
    ? `Sharing “${mcp.title}”. Ask your assistant to scan and answer it. Return to this tab when the toolbar shows ! to review.`
    : mcp.error || `Ready to share “${tab.title || tab.url}”. You approve changes before they’re applied.`;
  const review = document.querySelector('#review');
  const pending = mcp.tabId === tabId && mcp.review;
  review.hidden = !pending;
  if (!pending || review.dataset.id === pending.id) return;
  review.dataset.id = pending.id;
  document.querySelector('#reviewTitle').textContent = pending.provider
    ? `Send questions and choices to ${pending.provider}?` : 'Review this section';
  const items = document.querySelector('#reviewItems');
  items.replaceChildren(...pending.items.map(({ question, answer }) => {
    const row = document.createElement('li');
    const value = document.createElement('strong');
    value.textContent = answer;
    row.append(question, value);
    return row;
  }));
  document.querySelector('#reviewNote').textContent = pending.advance
    ? 'Auto-next is enabled. Each section requires approval. Submission stays manual.'
    : 'Only this section. Submission stays manual.';
  document.querySelector('#approve').textContent = pending.provider ? 'Allow model request'
    : pending.advance ? 'Apply and continue' : 'Apply answers';
}

function showJob() {
  if (job?.running || !localError) status.textContent = job?.message || 'Ready. Review answers before submitting.';
  const busy = starting || Boolean(job?.running);
  const mode = form.elements.mode.value;
  button.hidden = mode === 'mcp';
  button.disabled = busy || mode === 'mcp' || (mode === 'file' && !answerFile);
  cancel.hidden = !job?.running || Boolean(mcp.review && mcp.tabId === tabId);
  cancel.disabled = Boolean(job?.cancelling);
  form.querySelector('fieldset').disabled = busy;
}

cancel.addEventListener('click', async () => {
  cancel.disabled = true;
  try {
    job = await browser.runtime.sendMessage({ type: 'cancel', tabId });
    showJob();
  } catch (error) {
    status.textContent = error.message;
    cancel.disabled = false;
  }
});

function showAnswerFile() {
  document.querySelector('#savedFile').hidden = !answerFile;
  document.querySelector('#filename').textContent = answerFile?.name ?? '';
  chooseFile.textContent = answerFile ? 'Replace JSON file' : 'Choose JSON file';
}

function showSource() {
  for (const section of form.querySelectorAll('fieldset fieldset')) {
    section.disabled = section.hidden = section.id !== form.elements.mode.value;
  }
  next.disabled = false;
  if (form.elements.mode.value === 'mcp') showMcp();
}

function showError(error) {
  localError = true;
  status.textContent = error.message;
}

form.elements.mode.value = answerMode;
next.checked = autoNext;
showSource();
showAnswerFile();

storage.onChanged.addListener(changes => {
  if (!changes.answerFile) return;
  answerFile = changes.answerFile.newValue;
  showAnswerFile();
  showJob();
});

chooseFile.addEventListener('click', () => browser.tabs.create({ url: 'import.html', openerTabId: tabId }).catch(showError));
removeFile.addEventListener('click', () => storage.remove('answerFile').then(() => chooseFile.focus()).catch(showError));
next.addEventListener('change', () => storage.set({ autoNext: next.checked }).catch(showError));
form.addEventListener('change', event => {
  if (event.target.name !== 'mode') return;
  showSource();
  showJob();
  storage.set({ answerMode: form.elements.mode.value }).catch(showError);
});

const exportButton = document.querySelector('#export');
exportButton.addEventListener('click', async () => {
  exportButton.disabled = true;
  localError = true;
  status.textContent = 'Reading form structure…';
  try {
    const template = await browser.runtime.sendMessage({ type: 'export-form', tabId });
    const file = new Blob([JSON.stringify(template, null, 2) + '\n'], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = 'autoquiz-answer-key.json';
    link.click();
    const url = link.href;
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    status.textContent = `Exported ${template.questions.length} questions from ${template.sections.length} section(s).`;
  } catch (error) {
    status.textContent = error.message;
  } finally {
    exportButton.disabled = false;
  }
});

for (const id of ['approve', 'decline']) {
  document.getElementById(id).addEventListener('click', async () => {
    try {
      const pending = mcp.review;
      if (!pending || mcp.tabId !== tabId) return;
      if (id === 'approve' && pending.provider && pending.provider !== 'ollama') {
        const origin = new URL(CLOUD_PROVIDERS.get(pending.provider).url).origin;
        if (!await browser.permissions.request({ origins: [origin + '/*'], data_collection: ['websiteContent', 'authenticationInfo'] })) {
          throw new Error('Cloud permission declined.');
        }
      }
      await browser.runtime.sendMessage({ type: 'mcp-review', id: pending.id, tabId, approve: id === 'approve' });
      await refresh();
    } catch (error) { showError(error); }
  });
}

mcpToggle.addEventListener('click', async () => {
  localError = true;
  try {
    if (mcp.connected) {
      const res = await browser.runtime.sendMessage({ type: 'mcp-disconnect' });
      if (res?.mcp) mcp = res.mcp;
      showMcp();
      status.textContent = 'Disconnected from MCP bridge.';
      return;
    }
    let parsed;
    try {
      parsed = new URL(mcpUrl.value.trim());
    } catch {
      throw new Error('Enter a valid local MCP bridge URL (http://127.0.0.1:PORT).');
    }
    if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1') {
      throw new Error('MCP bridge URL must use http://127.0.0.1.');
    }
    const token = mcpToken.value.trim();
    if (!token) throw new Error('Paste your pairing code first.');
    const granted = await browser.permissions.request({
      origins: ['http://127.0.0.1/*', ...(googleForm && next.checked ? ['https://docs.google.com/*'] : [])],
      data_collection: ['websiteContent'],
    });
    if (!granted) throw new Error('Permission required for the local MCP bridge.');
    mcp = { ...mcp, connecting: true, error: null };
    showMcp();
    const res = await browser.runtime.sendMessage({ type: 'mcp-connect', tabId, autoNext: next.checked, url: parsed.origin, token });
    if (res?.mcp) mcp = res.mcp;
    showMcp();
    mcpToken.value = '';
    localError = false;
    status.textContent = 'Sharing this form. You can close this popup.';
  } catch (error) {
    mcp = { ...mcp, connected: false, connecting: false, error: error.message };
    showMcp();
    showError(error);
  }
});

async function refresh() {
  try {
    const [tabStatus, mcpStatus] = await Promise.all([
      browser.runtime.sendMessage({ type: 'status', tabId }),
      browser.runtime.sendMessage({ type: 'mcp-status' }).catch(() => null),
    ]);
    job = tabStatus;
    if (mcpStatus?.mcp) {
      mcp = mcpStatus.mcp;
      if (mcp.connected && mcp.url) mcpUrl.value = mcp.url;
      showMcp();
    }
    showJob();
  } catch (error) {
    status.textContent = error.message;
  }
}
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (starting || job?.running || form.elements.mode.value === 'mcp') return;
  const cloud = form.elements.mode.value === 'cloud';
  const mode = cloud ? provider.value : form.elements.mode.value;
  localError = false;
  starting = true;
  showJob();
  const autoNext = googleForm && next.checked;
  const origins = autoNext ? ['https://docs.google.com/*'] : [];
  try {
    const answers = mode === 'file' ? answerFile?.answers : undefined;
    let model;
    let apiKey;
    if (mode === 'file') {
      if (!answers) throw new Error('Choose a JSON answer file first.');
    } else {
      model = cloud ? cloudModel.value || customModel.value.trim() : document.querySelector('#model').value.trim();
      apiKey = cloud ? keyInput.value.trim() : undefined;
      if (cloud && !apiKey) throw new Error('Enter the API key for the selected provider.');
      const config = validateModelOptions({ provider: mode, model, apiKey });
      origins.push(cloud ? new URL(config.cloud.url).origin + '/*' : 'http://127.0.0.1/*');
    }
    if (origins.length) {
      const permissions = { origins };
      if (mode !== 'file') permissions.data_collection = cloud ? ['websiteContent', 'authenticationInfo'] : ['websiteContent'];
      if (!await browser.permissions.request(permissions)) throw new Error('Permission required for the selected fill options.');
    }
    const started = await browser.runtime.sendMessage({ type: 'start', tabId, mode, model, apiKey, answers, autoNext });
    if (started.error) throw new Error(started.error);
    job = started;
  } catch (error) {
    showError(error);
  } finally {
    starting = false;
    showJob();
  }
});
await refresh();
setInterval(refresh, 1000);
