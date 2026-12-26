import { memoryKey, profileValue, rememberAnswers, savedLookup } from './saved.js';
import { answerLabel, checkedAnswers, editAnswers } from './editor.js';
import { sitePattern } from './fields.js';
import { acceptDrops, saveAnswerFile } from './answer-file.js';
import { makePrompt, parseReply, personalType } from './web-chat.js';
import { CLOUD_PROVIDERS, indexAnswers, validateAnswer, validateModelOptions } from './answers.js';

const browser = globalThis.browser ?? globalThis.chrome;

async function sendMessage(message) {
  const result = await browser.runtime.sendMessage(message);
  if (result?.autoQuizError) throw new Error(result.autoQuizError);
  return result;
}

function requestAccess(permissions) {
  if (location.protocol === 'chrome-extension:' || location.protocol === 'safari-web-extension:') {
    return browser.permissions.request({ origins: permissions.origins });
  }
  return browser.permissions.request(permissions);
}

const form = document.querySelector('form');
const status = document.querySelector('[role=status]');
const button = form.querySelector('[type=submit]');
const cancel = document.querySelector('#cancel');
const pause = document.querySelector('#pause');
const report = document.querySelector('#report');
const undo = document.querySelector('#undo');
const retryFields = document.querySelector('#retryFields');
const next = document.querySelector('#next');
const chooseFile = document.querySelector('#chooseFile');
const removeFile = document.querySelector('#removeFile');
const mcpUrl = document.querySelector('#mcpUrl');
const mcpToken = document.querySelector('#mcpToken');
const mcpToggle = document.querySelector('#mcpToggle');
const mcpState = document.querySelector('#mcpState');
const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
const tabId = tab?.id;
let localError = false;
let job;
let starting = false;
let mcp = { connected: false, connecting: false, url: 'http://127.0.0.1:39481', error: null };
const googleForm = /^https:\/\/docs\.google\.com\/forms\/(?:u\/\d+\/)?d\/(?:e\/)?[\w-]+\/(?:viewform|formResponse)(?:[?#]|$)/.test(tab?.url);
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
const { cloudPresets, groqPresets = [], selectedPreset, answerMode = 'file', autoNext = true, answerFile: savedFile, webAssistant, keySource = 'json', mcpClient = 'codex' } =
  await storage.get(['cloudPresets', 'groqPresets', 'selectedPreset', 'answerMode', 'autoNext', 'answerFile', 'webAssistant', 'keySource', 'mcpClient']);
const scopeKey = await memoryKey(tab?.url);
const hybridKey = 'hybrid:' + tabId;
const { profiles = [], [scopeKey]: savedMemory, smart = false, batch = true, localModel } =
  await storage.get(['profiles', scopeKey, 'smart', 'batch', 'localModel']);
const settings = { smart, batch, hybrid: Boolean(scopeKey) && (await browser.storage.session?.get(hybridKey))?.[hybridKey] === scopeKey };
const optionsDialog = document.querySelector('#options');
const fillOptions = document.querySelector('#fillOptions');
const activeProfile = document.querySelector('#activeProfile');
const remember = document.querySelector('#remember');
let profile;
let memory = savedMemory ?? [];
const modelInput = document.querySelector('#model');
if (localModel) modelInput.value = localModel;
const detectModels = document.querySelector('#detectModels');
const ollamaAccess = { origins: ['http://127.0.0.1/*'] };
async function loadModels(request) {
  if (detectModels.disabled) return;
  detectModels.disabled = true;
  const note = document.querySelector('#modelStatus');
  try {
    if (request) {
      if (!await requestAccess(ollamaAccess)) throw Error('Allow local access to list models.');
    } else if (!await browser.permissions?.contains?.(ollamaAccess)) return;
    note.textContent = 'Finding installed models…';
    const response = await fetch('http://127.0.0.1:11434/api/tags', { redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw Error(`Ollama returned HTTP ${response.status}. Check its allowed origins.`);
    const { models } = await response.json();
    const names = models.map(row => row.name).filter(name => typeof name === 'string' && name.trim());
    document.querySelector('#localModels').replaceChildren(...names.map(name => new Option(name, name)));
    if (names.length && !localModel && modelInput.value === modelInput.defaultValue && !names.includes(modelInput.value)) modelInput.value = names[0];
    note.textContent = names.length ? `${names.length} installed. Choose a model or enter a name.` : 'No installed models found.';
  } catch (error) {
    note.textContent = error instanceof TypeError ? 'Cannot reach Ollama. Start it or enter a model manually.' : error.message;
  } finally { detectModels.disabled = false; }
}
detectModels.onclick = () => loadModels(true);
modelInput.onchange = () => storage.set({ localModel: modelInput.value.trim() }).catch(showError);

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

const { os } = await browser.runtime.getPlatformInfo?.() ?? { os: navigator.platform.startsWith('Mac') ? 'mac' : 'linux' };
function openTab(url) {
  const options = { url };
  if (os !== 'android' && location.protocol !== 'safari-web-extension:') options.openerTabId = tabId;
  return browser.tabs.create(options).catch(showError);
}
const openTerminal = os === 'win' ? 'Press the Windows key, type PowerShell and press Enter.'
  : os === 'mac' ? 'Press ⌘ Space, type Terminal and press Return.'
  : 'Open the apps menu and search for Terminal.';
const paste = os === 'win' ? 'Ctrl+V' : os === 'mac' ? '⌘V' : 'Ctrl+Shift+V';
document.querySelector('#terminalHelp').textContent =
  `If autoquiz-main is in Downloads, click Copy. ${openTerminal} Paste with ${paste} and press Enter.`;
document.querySelector('#folderHelp').textContent = os === 'win'
  ? 'Copy the shorter command below. In File Explorer, open the AutoQuiz folder containing package.json. Click the address bar, type powershell and press Enter. Paste with Ctrl+V and press Enter.'
  : 'Copy the shorter command below. Find the AutoQuiz folder containing package.json. In Terminal, type cd followed by a space, drag that folder into Terminal and press Enter. Then paste the command and press Enter.';

const browserInfo = await browser.runtime.getBrowserInfo?.();
document.querySelector('#browserName').textContent = browserInfo?.name ||
  (location.protocol === 'safari-web-extension:' ? 'Safari' : location.protocol === 'moz-extension:' ? 'Firefox family' : 'Chromium family');
const reconnect = document.querySelector('#reconnect');
const cancelMcp = document.querySelector('#cancelMcp');
reconnect.addEventListener('click', async () => {
  reconnect.disabled = true;
  try {
    await sendMessage({ type: 'mcp-reconnect' });
    await refresh();
  } catch (error) { showError(error); }
});
cancelMcp.addEventListener('click', async () => {
  cancelMcp.disabled = true;
  try {
    await sendMessage({ type: 'mcp-cancel', id: mcp.job.id });
    await refresh();
  } catch (error) { showError(error); }
});

function showSession() {
  const session = document.querySelector('#session');
  session.hidden = !mcp.connected;
  const progress = document.querySelector('#formProgress');
  const fill = mcp.job;
  progress.hidden = !mcp.connected || !(mcp.title || fill);
  if (!mcp.connected) return;
  session.classList.toggle('waiting', Boolean(mcp.retrying));
  document.querySelector('#bridgeState').textContent = mcp.retrying ? 'Reconnecting…' : 'Bridge connected';
  document.querySelector('#activity').textContent = mcp.retryAt
    ? `Retry in ${Math.max(0, Math.ceil((mcp.retryAt - Date.now()) / 1000))}s`
    : mcp.web?.authorized ? `${Math.max(0, Math.ceil((mcp.web.expires - Date.now()) / 60000))} min left` : '';
  document.querySelector('#access').textContent = mcp.links ? 'Google Forms links · Automatic fill' : 'Shared tab · Review each section';
  document.querySelector('#bridgeAddress').textContent = mcp.url || 'Unavailable';
  document.querySelector('#lastResponse').textContent = mcp.lastResponse
    ? `${Math.max(0, Math.floor((Date.now() - mcp.lastResponse) / 1000))}s ago` : 'Waiting';
  reconnect.hidden = !mcp.retrying;
  reconnect.disabled = !mcp.retryAt;
  if (progress.hidden) return;
  document.querySelector('#formTitle').textContent = mcp.title || 'Shared form';
  const section = fill?.section ? `Section ${fill.section}${fill.sections ? ' of ' + fill.sections : ''}` : 'Current section';
  document.querySelector('#sectionCount').textContent = fill?.sectionTotal
    ? `${section} · ${fill.checked} of ${fill.sectionTotal} checked` : '';
  const bar = document.querySelector('#checked');
  bar.hidden = !fill?.sectionTotal;
  if (!bar.hidden) {
    bar.max = fill.sectionTotal;
    bar.value = fill.checked;
  }
  document.querySelector('#fillCount').textContent = fill?.total != null
    ? `${fill.filled} of ${fill.total} detected questions filled` : '';
  cancelMcp.hidden = !fill?.running || Boolean(mcp.review && mcp.tabId === tabId);
  cancelMcp.disabled = Boolean(fill?.cancelling);
}

function showMcp() {
  showSession();
  assistant.disabled = mcp.connected || mcp.connecting;
  document.querySelector('#pair').hidden = mcp.connected;
  if (mcp.connected) scope.value = mcp.links ? "links" : "tab";
  const remote = isRemote();
  const links = remote || (mcp.connected ? mcp.links : scope.value === 'links');
  for (const id of ['advancedBridge', 'scopeLabel', 'scope']) document.getElementById(id).hidden = remote;
  const local = !remote && !['codex', 'desktop'].includes(assistant.value);
  const name = assistant.value === 'other' ? 'your local client' : assistant.selectedOptions[0].textContent;
  document.querySelector('#setupTitle').textContent = remote ? '1. Run the web companion' : `1. Set up ${name}`;
  document.querySelector('#setupHelp').textContent = remote
    ? 'Requires Node.js 22.12+. Keep the terminal open.'
    : local ? 'Requires Node.js 22.12+. Follow the terminal instructions, enable autoquiz in your client and keep this folder in place.'
    : 'Requires Node.js 22.12+ and Codex CLI. Restart Codex after setup and keep the folder in place.';
  const launch = remote ? 'node tools/web-companion.js'
    : local ? `node tools/setup-mcp.js ${assistant.value}` : 'node tools/setup-codex.js';
  document.querySelector('#launchCommand').textContent = launch;
  document.querySelector('#setupCommand').textContent = os === 'win'
    ? `cd "$HOME/Downloads/autoquiz-main"; if ($?) { ${launch} }`
    : `cd "$HOME/Downloads/autoquiz-main" && ${launch}`;
  document.querySelector('#scopeNote').textContent = remote
    ? 'Your tunnel provider (Cloudflare by default) relays form data. Your assistant can open and fill Google Forms links until you stop sharing. Submission stays manual.'
    : links
    ? 'The assistant can open and fill Google Forms links without approval until you disconnect. Submission stays manual.'
    : 'Only this tab is shared. Review each section before filling.';
  if (form.elements.mode.value === 'mcp') document.querySelector('#navigation').hidden = !googleForm || links;
  document.querySelector('#desktopGuide').hidden = assistant.value !== 'desktop';
  document.querySelector('#codexGuide').hidden = assistant.value === 'desktop';
  mcpUrl.disabled = mcpToken.disabled = mcp.connected || mcp.connecting;
  mcpToggle.disabled = mcp.connecting;
  mcpToggle.textContent = mcp.connected ? 'Stop sharing' : mcp.connecting ? 'Connecting…' : remote ? 'Start web connection' : links ? 'Connect for automatic filling' : 'Share this form';
  if (form.elements.mode.value === 'mcp') next.disabled = mcp.connected;
  mcpState.textContent = mcp.error ? 'Disconnected. ' + mcp.error : '';
  showConnector(mcp.retrying ? null : mcp.web);
  if (mcp.connected && !mcp.web) {
    mcpState.textContent = mcp.job ? '' : !links ? 'Ask your assistant to scan this tab. Return here to approve answers.'
      : mcp.tabId ? 'Scan complete. Waiting for answers.' : 'Send your assistant a Google Forms link to begin.';
  }
  if (mcp.job?.running && !mcp.review && !mcp.web) mcpState.textContent = 'Keep the form tab visible to watch each answer.';
  if (mcp.retrying) mcpState.textContent = 'Restart the local companion if needed. Check any answers already filled.';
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

const assistant = document.querySelector('#assistant');
const reply = document.querySelector('#reply');
const copyPrompt = document.querySelector('#copyPrompt');
const preview = document.querySelector('#preview');
const webSteps = document.querySelector('#webSteps');
const webReview = document.querySelector('#webReview');
const manualPrompt = document.querySelector('#manualPrompt');
const chatLinks = { gemini: 'https://gemini.google.com/app', chatgpt: 'https://chatgpt.com/', claude: 'https://claude.ai/new' };
const openChat = document.querySelector('#openChat');
const scope = document.querySelector('#scope');
scope.addEventListener('change', showMcp);
const isRemote = () => ['claude', 'chatgpt'].includes(assistant.value);
function showConnector(web) {
  document.querySelector('#connector').hidden = web?.phase !== 'ready';
  document.querySelector('#connectorSetup').hidden = Boolean(web?.authorized);
  if (web?.phase !== 'ready') document.querySelector('#connectorUrl').textContent = '';
  if (!web) return;
  if (web.phase !== 'ready') {
    mcpState.textContent = web.error || (web.phase === 'preparing'
      ? 'Preparing cloudflared. The first download can take a few minutes.'
      : web.phase === 'checking' ? 'Verifying the public connector URL…'
      : web.phase === 'retrying' ? 'Retrying the tunnel connection…' : 'Waiting for the tunnel to connect…');
    return;
  }
  const claude = web.provider === 'claude';
  const name = claude ? 'Claude' : 'ChatGPT';
  document.querySelector('#connectorTitle').textContent = '3. Add AutoQuiz in ' + name;
  document.querySelector('#connectorHelp').textContent = (claude ? 'Customize → Connectors → Add → Custom → Web. Choose OAuth and automatic registration.'
      : 'In a supported workspace, create an MCP connection with OAuth in plugin settings.')
      + ' Paste the URL below. On the AutoQuiz sign-in page, check the hostname and enter the one-time code. Never paste codes in chat.';
  document.querySelector('#connectorUrl').textContent = web.url;
  document.querySelector('#copyPin').hidden = !web.pin;
  document.querySelector('#openProvider').textContent = 'Open ' + name;
  mcpState.textContent = web.authorized
    ? (web.lastCall ? 'Assistant connected.' : 'Waiting for the first MCP request.') + ' Access ends at ' + new Date(web.expires).toLocaleTimeString() + '.'
    : 'Tunnel ready. Complete sign-in within 15 minutes. Temporary URLs change on restart.';
}
document.querySelector('#copyUrl').addEventListener('click', () =>
  copyField(document.querySelector('#connectorUrl'), 'Connector URL copied.'));
document.querySelector('#copyPin').addEventListener('click', async () => {
  try {
    if (!mcp.web?.pin) return;
    await navigator.clipboard.writeText(mcp.web.pin);
    localError = true;
    status.textContent = 'Code copied. Use only on the matching AutoQuiz sign-in page.';
  } catch { showError(new Error('Allow clipboard access and retry.')); }
});
document.querySelector('#openProvider').addEventListener('click', () =>
  browser.tabs.create({ url: chatLinks[mcp.web.provider] }).catch(showError));
const source = document.querySelector('#keySource');
const legacyChat = ['chatgpt', 'claude', 'other'].includes(webAssistant) && ['web', 'mcp'].includes(answerMode);
source.value = legacyChat ? webAssistant : keySource;
assistant.value = webAssistant === 'desktop' ? 'desktop' : mcpClient;
const usingChat = () => form.elements.mode.value === 'file' && source.value !== 'json';
let web;
const followKey = 'followup:' + tabId;
const resetPrompt = document.querySelector('#resetPrompt');
const retryMissing = document.querySelector('#retryMissing');
const quick = document.querySelector('#quick');
let scanId = 0;

function showOptions() {
  const enabled = Boolean(profile || settings.hybrid);
  fillOptions.classList.toggle('active', enabled);
  fillOptions.textContent = enabled ? 'Fill options •' : 'Fill options';
  fillOptions.title = [profile?.label, settings.hybrid ? 'Saved answers first' : ''].filter(Boolean).join(' · ');
}
fillOptions.onclick = () => {
  activeProfile.replaceChildren(new Option('No profile', ''), ...profiles.map(p => new Option(p.label, p.id)));
  activeProfile.value = profile?.id ?? '';
  for (const name of Object.keys(settings)) document.getElementById(name).checked = settings[name];
  document.querySelector('#hybrid').disabled = !scopeKey;
  document.querySelector('#savedHint').textContent = `${answerFile?.name ?? 'No JSON file'} · ${memory.length} remembered answers. Only unmatched questions go to AI.`;
  optionsDialog.showModal();
};
optionsDialog.querySelector('form').onsubmit = async event => {
  if (event.submitter?.value !== 'save') return;
  event.preventDefault();
  try {
    const { hybrid, batch, smart } = event.target.elements;
    const refresh = hybrid.checked !== settings.hybrid || (hybrid.checked && smart.checked !== settings.smart);
    await storage.set({ batch: batch.checked, smart: smart.checked });
    await browser.storage.session?.set({ [hybridKey]: hybrid.checked ? scopeKey : null });
    Object.assign(settings, { batch: batch.checked, smart: smart.checked, hybrid: hybrid.checked });
    profile = profiles.find(p => p.id === activeProfile.value);
    optionsDialog.close();
    showOptions();
    showJob();
    if (refresh && usingChat()) await prepareChat();
  } catch (error) { optionsDialog.close(); showError(error); }
};
showOptions();

function updateChat() {
  const name = source.selectedOptions[0].textContent.replace(' (web)', '');
  const localOnly = web?.subset.length === 0;
  openChat.hidden = !chatLinks[source.value] || localOnly;
  copyPrompt.hidden = localOnly;
  reply.hidden = reply.labels[0].hidden = localOnly;
  document.querySelector('#transfer').hidden = localOnly;
  openChat.textContent = `Copy & open ${name}`;
  openChat.disabled = copyPrompt.disabled = !web;
  preview.disabled = !web || (!localOnly && !reply.value.trim());
}

async function prepareChat() {
  const id = ++scanId;
  const full = googleForm && next.checked;
  web = null;
  webReview.hidden = resetPrompt.hidden = true;
  document.querySelector('#webItems').replaceChildren();
  if (usingChat()) next.disabled = false;
  webSteps.hidden = false;
  reply.value = manualPrompt.value = '';
  manualPrompt.placeholder = 'Reading unanswered questions…';
  updateChat();
  try {
    const questions = await sendMessage({ type: 'web-scan', tabId, url: tab.url, full });
    if (id !== scanId) return;
    if (!questions.length) {
      manualPrompt.placeholder = 'No unanswered questions on this page.';
      return;
    }
    const original = await makePrompt(tab, questions, full ? 'full' : '');
    const saved = (await browser.storage.session?.get(followKey))?.[followKey];
    const follow = saved?.ref === original.ref;
    if (saved && !follow) await browser.storage.session.remove(followKey);
    const lookup = settings.hybrid && savedLookup(answerFile?.answers, memory, settings.smart);
    const values = follow ? saved.values : questions.map(q => lookup && !personalType(q) ? lookup(q) ?? null : null);
    const indexes = questions.map((_, i) => i).filter(i => values[i] == null && (!(follow || settings.hybrid) || !personalType(questions[i])));
    const subset = indexes.map(i => questions[i]);
    const prompt = !subset.length ? { prompt: 'No chat needed. Review local answers and personal details.' }
      : follow || settings.hybrid ? await makePrompt(tab, subset, original.ref + ':' + indexes.join(',')) : original;
    if (id !== scanId) return;
    web = { questions, full, values, indexes, subset, original, ...prompt };
    resetPrompt.hidden = !follow;
    manualPrompt.value = web.prompt;
    manualPrompt.scrollTop = 0;
    const scope = follow || settings.hybrid ? 'Missing answers' : full ? 'Remaining sections + branches' : 'This page';
    document.querySelector('#promptLabel').textContent = `1. ${scope} · ${subset.length} question${subset.length === 1 ? '' : 's'}`;
    updateChat();
  } catch (error) {
    if (id !== scanId) return;
    manualPrompt.placeholder = 'Questions unavailable. Reopen AutoQuiz on your form.';
    showError(error);
  }
}

resetPrompt.onclick = async () => {
  try {
    await browser.storage.session.remove(followKey);
    await prepareChat();
  } catch (error) { showError(error); }
};

retryMissing.onclick = async () => {
  try {
    checkedAnswers(web.questions, web.values);
    const values = web.values.map((value, i) => personalType(web.questions[i]) ? null : value);
    await browser.storage.session.set({ [followKey]: { ref: web.original.ref, values } });
    await prepareChat();
    if (!web) return;
    localError = true;
    status.textContent = resetPrompt.hidden ? 'Form changed. Review the new prompt.'
      : 'Copy the follow-up. Re-enter any personal details at final review.';
  } catch (error) { showError(error); }
};

assistant.addEventListener('change', () => {
  mcpToken.value = '';
  mcpUrl.value = 'http://127.0.0.1:39481';
  localError = false;
  showSource();
  showJob();
  storage.set({ mcpClient: assistant.value, webAssistant: null }).catch(showError);
});
source.addEventListener('change', () => {
  localError = false;
  showSource();
  showJob();
  storage.set({ keySource: source.value, webAssistant: null }).catch(showError);
});
reply.addEventListener('input', updateChat);
async function copyField(field, message) {
  const text = field.value ?? field.textContent;
  if (!text) return;
  localError = true;
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = message;
    return true;
  } catch {
    if (field.select) {
      field.focus();
      field.select();
    } else {
      window.getSelection().selectAllChildren(field);
    }
    status.textContent = 'Copy failed. Press Ctrl+C or ⌘C to copy the selected text.';
  }
}
copyPrompt.addEventListener('click', () => copyField(manualPrompt, 'Prompt copied. Paste it into a new chat and send it.'));
document.querySelector('#copyCommand').addEventListener('click', () =>
  copyField(document.querySelector('#setupCommand'), `Command copied. Paste with ${paste} and press Enter.`));
document.querySelector('#copyLaunch').addEventListener('click', () =>
  copyField(document.querySelector('#launchCommand'), 'Command copied. Run it in the AutoQuiz folder.'));
openChat.addEventListener('click', async () => {
  const url = chatLinks[source.value];
  if (url && await copyField(manualPrompt, 'Prompt copied. Paste it into your chat.')) openTab(url);
});
async function askPersonal(questions, exporting) {
  const dialog = document.querySelector('#personal');
  const fields = document.querySelector('#personalFields');
  const inputs = new Map();
  const lookup = web && !exporting && settings.hybrid ? savedLookup(answerFile?.answers) : null;
  questions.forEach((question, index) => {
    const type = personalType(question);
    if (!type) return;
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = type;
    const value = profileValue(question, profile) || lookup?.(question);
    if (typeof value === 'string') input.value = value;
    input.maxLength = question.maxLength >= 0 ? Math.min(4000, question.maxLength) : 4000;
    label.append(question.section ? 'Section ' + question.section + ' · ' : '', question.question, input);
    fields.append(label);
    inputs.set(index, input);
  });
  const answers = [];
  if (!inputs.size) return answers;
  document.querySelector('#personalNote').textContent = exporting
    ? 'Optional. Anyone you share this JSON file with can read these details. Download a blank copy for AI chats.'
    : 'Optional. These details stay out of the chat prompt. Review them before applying to the form.';
  dialog.querySelector('[value=include]').textContent = exporting ? 'Download with details' : 'Review with details';
  dialog.querySelector('[value=skip]').textContent = exporting ? 'Download blank' : 'Skip details';
  dialog.returnValue = 'cancel';
  dialog.showModal();
  await new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
  fields.replaceChildren();
  if (dialog.returnValue === 'cancel') return null;
  if (dialog.returnValue === 'include') {
    for (const [index, input] of inputs) {
      if (input.value.trim()) answers.push([index, validateAnswer(input.value, questions[index])]);
    }
  }
  return answers;
}

function updateReview() {
  const { values, questions } = web;
  const count = values.filter(value => value != null).length;
  const missing = questions.filter((q, i) => values[i] == null && !personalType(q)).length;
  document.querySelector('#webCount').textContent = `Review ${count} of ${questions.length} answers`;
  document.querySelector('#applyWeb').disabled = !count;
  retryMissing.hidden = !missing || !browser.storage.session;
  retryMissing.textContent = `Ask about ${missing} missing answer${missing === 1 ? '' : 's'}`;
}

reply.addEventListener('input', event => {
  if (event.inputType === 'insertFromPaste' && !preview.disabled) preview.click();
});
preview.addEventListener('click', async () => {
  try {
    const answers = web.subset.length ? parseReply(reply.value, web.ref, web.subset) : [];
    const details = await askPersonal(web.questions, false);
    if (!details) return;
    const { questions, values } = web;
    for (const index of web.indexes) values[index] = null;
    questions.forEach((q, index) => { if (personalType(q)) values[index] = null; });
    remember.checked = false;
    document.querySelector('#rememberOption').hidden = document.querySelector('#memoryNote').hidden = !scopeKey;
    for (const [i, answer] of answers) values[web.indexes[i]] = answerLabel(answer, web.subset[i]);
    for (const [index, answer] of details) values[index] = answer;
    editAnswers(document.querySelector('#webItems'), questions, values, updateReview);
    updateReview();
    webSteps.hidden = true;
    webReview.hidden = false;
    next.disabled = true;
    showJob();
    localError = true;
    status.textContent = web.full ? 'Auto-next follows your form’s path. Submission stays manual.'
      : 'Only the answers shown will be applied to this page.';
  } catch (error) { showError(error); }
});
document.querySelector('#editReply').addEventListener('click', () => {
  webReview.hidden = true;
  next.disabled = false;
  webSteps.hidden = false;
  localError = false;
  showJob();
});
document.querySelector('#applyWeb').addEventListener('click', async () => {
  starting = true;
  showJob();
  try {
    const answers = checkedAnswers(web.questions, web.values);
    let message = { type: 'start', mode: 'web', tabId, url: tab.url, questions: web.questions, answers };
    if (web.full) {
      const key = { version: 1, questions: web.questions.map((q, i) => ({ ...q, answer: web.values[i] })) };
      indexAnswers(key, { matchSection: true });
      if (!await requestAccess({ origins: ['https://docs.google.com/*'] })) {
        throw Error('Allow Google Forms access to fill across sections.');
      }
      message = { type: 'start', mode: 'file', tabId, url: tab.url, autoNext: true, answers: key, webQuestions: web.questions };
    }
    const approved = remember.checked && scopeKey ? rememberAnswers(memory, web.questions, web.values) : null;
    const started = await sendMessage(message);
    if (started.error) throw new Error(started.error);
    job = started;
    localError = false;
    webReview.hidden = true;
    webSteps.hidden = false;
    reply.value = manualPrompt.value = '';
    manualPrompt.placeholder = 'Reading unanswered questions…';
    web = null;
    document.querySelector('#webItems').replaceChildren();
    void browser.storage.session?.remove(followKey).catch(console.error);
    updateChat();
    if (approved && (memory.length || approved.length)) {
      await storage.set({ [scopeKey]: approved });
      memory = approved;
    }
  } catch (error) { showError(error); }
  finally {
    starting = false;
    showJob();
  }
});
document.querySelector('#newCode').addEventListener('click', async () => {
  const code = crypto.randomUUID();
  try {
    await navigator.clipboard.writeText(code);
    mcpToken.value = code;
    localError = true;
    status.textContent = 'Code copied. Paste into Claude Desktop settings, then paste it here again if you close this popup.';
  } catch { showError(new Error('Allow clipboard access to copy a new code.')); }
});

let renderedReport;
function showReport(busy) {
  const sections = job?.reports;
  report.hidden = busy || !sections?.length;
  if (report.hidden) return;
  const signature = JSON.stringify(sections);
  if (signature === renderedReport) return;
  renderedReport = signature;
  const last = sections.at(-1);
  const skipped = sections.reduce((sum, part) => sum + part.skipped.length, 0);
  const filled = sections.reduce((sum, part) => sum + part.filled, 0);
  report.querySelector('summary').textContent = `Fill report · ${filled} filled · ${skipped} skipped`;
  report.open = skipped > 0;
  undo.hidden = !last.undoable;
  retryFields.hidden = !last.skipped.some(row => row.retry);
  document.querySelector('#sectionResults').replaceChildren(...sections.map(part => {
    const section = document.createElement('section');
    const heading = document.createElement('strong');
    heading.textContent = `Section ${part.section} · ${part.filled} of ${part.total} filled`
      + (part.restored ? ` · ${part.restored} undone` : '');
    section.append(heading);
    for (const row of part.skipped) {
      const item = document.createElement('div');
      const text = document.createElement('p');
      text.textContent = `${row.question} — ${row.reason}`;
      item.append(text);
      if (part === last) {
        const jump = document.createElement('button');
        jump.textContent = 'Jump';
        jump.setAttribute('aria-label', 'Jump to ' + row.question);
        jump.onclick = () => reportAction('jump', row.index);
        item.append(jump);
      }
      section.append(item);
    }
    return section;
  }));
}

async function reportAction(action, index) {
  const token = job.reports.at(-1).token;
  localError = false;
  try {
    const result = await sendMessage({ type: 'report', tabId, token, action, index });
    if (action === 'jump') {
      window.close();
      return;
    }
    job = result;
    showJob();
  } catch (error) { showError(error); }
}
undo.onclick = () => reportAction('undo');
retryFields.onclick = () => reportAction('retry');
pause.onclick = async () => {
  pause.disabled = true;
  try {
    job = await sendMessage({ type: 'pause', tabId, runId: job.runId, paused: !job.paused });
    showJob();
  } catch (error) { showError(error); }
  finally { pause.disabled = false; }
};

function showJob() {
  const busy = starting || Boolean(job?.running);
  const mode = form.elements.mode.value;
  const sharing = mode === 'mcp' && mcp.connected;
  const visibleJob = sharing ? mcp.job : job;
  if (visibleJob?.running || !localError) {
    const message = visibleJob?.paused && !visibleJob.cancelling
      ? 'Paused. An answer already in progress may finish.' : visibleJob?.message || (sharing ? 'Submission stays manual.' : 'Ready. Review answers before submitting.');
    if (status.textContent !== message) status.textContent = message;
  }
  quick.hidden = !answerFile || mode === 'mcp' || !tab || (usingChat() && !webReview.hidden);
  quick.disabled = busy;
  quick.title = answerFile ? 'Fill unanswered fields from ' + answerFile.name : '';
  button.hidden = mode === 'mcp' || usingChat();
  fillOptions.hidden = mode === 'mcp';
  fillOptions.disabled = usingChat() && !webReview.hidden;
  button.disabled = busy || button.hidden || (mode === 'file' && !answerFile && !profile && !(settings.hybrid && memory.length));
  cancel.hidden = !job?.running || job.undoing || (mcp.tabId === tabId && (mcp.review || (sharing && mcp.job?.running)));
  cancel.disabled = Boolean(job?.cancelling);
  pause.hidden = !job?.running || job.undoing || !job.runId || job.cancelling || Boolean(mcp.review);
  pause.textContent = job?.paused ? 'Resume' : 'Pause';
  showReport(busy);
  form.querySelector('fieldset').disabled = busy && !sharing;
  for (const option of form.elements.mode) option.disabled = busy && sharing;
}

cancel.addEventListener('click', async () => {
  cancel.disabled = true;
  try {
    job = await sendMessage({ type: 'cancel', tabId });
    showJob();
  } catch (error) {
    status.textContent = error.message;
    cancel.disabled = false;
  }
});

document.querySelector('#editKey').onclick = () => {
  const original = answerFile;
  const key = structuredClone(original.answers);
  const versioned = key.version === 1;
  const rows = versioned ? key.questions : Object.entries(key).map(([question, answer]) =>
    ({ question, answer, multiple: Array.isArray(answer) }));
  if (versioned && rows.some(row => row.choices != null && (!Array.isArray(row.choices)
      || !row.choices.every(choice => typeof choice === 'string')))) {
    showError(Error('Cannot edit this key. Each choices list must contain text labels.'));
    return;
  }
  const values = rows.map(row => row.answer ?? null);
  const dialog = document.querySelector('#keyEditor');
  const error = dialog.querySelector('[role=alert]');
  const list = document.querySelector('#keyItems');
  error.textContent = '';
  editAnswers(list, rows, values);
  dialog.onclose = () => {
    list.replaceChildren();
    dialog.querySelector('form').onsubmit = null;
  };
  dialog.querySelector('form').onsubmit = async event => {
    if (event.submitter?.value !== 'save') return;
    event.preventDefault();
    try {
      if (original !== answerFile) throw Error('Saved file changed. Close and reopen the editor.');
      if (versioned) {
        checkedAnswers(rows.map(row => ({ ...row, choices: row.choices ?? [] })), values);
        rows.forEach((row, i) => { row.answer = values[i]; });
      } else {
        rows.forEach((row, i) => {
          if (values[i] === null) delete key[row.question];
          else key[row.question] = values[i];
        });
      }
      indexAnswers(key);
      await storage.set({ answerFile: { ...original, answers: key } });
      dialog.close();
      localError = true;
      status.textContent = 'Saved changes to the browser copy.';
    } catch (err) { error.textContent = err.message; }
  };
  dialog.showModal();
};

function showAnswerFile() {
  document.querySelector('#savedFile').hidden = !answerFile;
  document.querySelector('#filename').textContent = answerFile?.name ?? '';
  chooseFile.textContent = answerFile ? 'Replace JSON file' : 'Choose JSON file';
}

function showSource() {
  if (['ollama', 'mcp'].includes(form.elements.mode.value)) document.querySelector('#advanced').open = true;
  for (const section of form.querySelectorAll('fieldset fieldset')) {
    section.disabled = section.hidden = section.id !== form.elements.mode.value;
  }
  const webMode = usingChat();
  document.querySelector('#jsonKey').hidden = webMode;
  document.querySelector('#web').hidden = !webMode;
  document.querySelector('#navigation').hidden = !googleForm;
  if (webMode) {
    updateChat();
    if (!web || web.full !== (googleForm && next.checked)) void prepareChat();
  }
  next.disabled = webMode && !webReview.hidden;
  if (form.elements.mode.value === 'ollama') void loadModels(false);
  if (form.elements.mode.value === 'mcp') showMcp();
}

function showError(error) {
  localError = true;
  status.textContent = error.message;
}

form.elements.mode.value = legacyChat || answerMode === 'web' ? 'file' : answerMode;
next.checked = autoNext;
if (tab) showSource();
showAnswerFile();

(storage.onChanged ?? browser.storage.onChanged).addListener(changes => {
  if (!changes.answerFile) return;
  answerFile = changes.answerFile.newValue;
  showAnswerFile();
  showJob();
});

document.querySelector('#setup').onclick = () => openTab('welcome.html');
acceptDrops(document.querySelector('.dropzone'), async files => {
  if (chooseFile.matches(':disabled')) return;
  chooseFile.disabled = true;
  try {
    answerFile = await saveAnswerFile(files);
    showAnswerFile();
    showJob();
    localError = true;
    status.textContent = 'Answer key saved. Ready to fill.';
  } catch (error) { showError(error); }
  finally { chooseFile.disabled = false; }
});
chooseFile.addEventListener('click', () => openTab('import.html'));
removeFile.addEventListener('click', () => storage.remove('answerFile').then(() => chooseFile.focus()).catch(showError));
next.addEventListener('change', () => {
  storage.set({ autoNext: next.checked }).catch(showError);
  if (usingChat()) void prepareChat();
});
form.addEventListener('change', event => {
  if (event.target.name !== 'mode') return;
  localError = false;
  showSource();
  showJob();
  const mode = form.elements.mode.value;
  storage.set({ answerMode: mode, webAssistant: null, keySource: source.value, mcpClient: assistant.value }).catch(showError);
});

const exportButton = document.querySelector('#export');
exportButton.addEventListener('click', async () => {
  exportButton.disabled = true;
  localError = true;
  status.textContent = 'Reading form structure…';
  try {
    const template = await sendMessage({ type: 'export-form', tabId });
    const details = await askPersonal(template.questions, true);
    if (!details) {
      status.textContent = 'Export cancelled.';
      return;
    }
    for (const [index, answer] of details) template.questions[index].answer = answer;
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
        if (!await requestAccess({ origins: [origin + '/*'], data_collection: ['websiteContent', 'authenticationInfo'] })) {
          throw new Error('Cloud permission declined.');
        }
      }
      await sendMessage({ type: 'mcp-review', id: pending.id, tabId, approve: id === 'approve' });
      await refresh();
    } catch (error) { showError(error); }
  });
}

mcpToggle.addEventListener('click', async () => {
  localError = true;
  try {
    if (mcp.connected) {
      const res = await sendMessage({ type: 'mcp-disconnect' });
      if (res?.mcp) mcp = res.mcp;
      showMcp();
      status.textContent = 'Disconnected from MCP bridge.';
      return;
    }
    const pairing = mcpToken.value.trim();
    const webCode = isRemote() && /^(\d{1,5})\.([0-9a-f]{64})$/.exec(pairing);
    const localCode = !isRemote() && /^(\d{1,5})\.([\w-]{24})$/.exec(pairing);
    const paired = webCode || localCode;
    if (isRemote() && !webCode) throw new Error('Paste the full pairing code printed by the web companion.');
    let parsed;
    try {
      parsed = new URL(paired ? 'http://127.0.0.1:' + paired[1] : mcpUrl.value.trim());
    } catch {
      throw new Error('Enter a valid local MCP bridge URL (http://127.0.0.1:PORT).');
    }
    if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1') {
      throw new Error('MCP bridge URL must use http://127.0.0.1.');
    }
    const token = paired ? paired[2] : pairing;
    if (!token) throw new Error('Paste your pairing code first.');
    const granted = await requestAccess({
      origins: ['http://127.0.0.1/*', ...(isRemote() || scope.value === 'links' || (googleForm && next.checked) ? ['https://docs.google.com/*'] : [])],
      data_collection: ['websiteContent'],
    });
    if (!granted) throw new Error('Permission required for the local MCP bridge.');
    mcp = { ...mcp, connecting: true, error: null };
    showMcp();
    const res = await sendMessage({ type: 'mcp-connect', webProvider: isRemote() ? assistant.value : undefined, links: isRemote() || scope.value === 'links', tabId, autoNext: next.checked, url: parsed.origin, token });
    if (res?.mcp) mcp = res.mcp;
    showMcp();
    mcpToken.value = '';
    localError = false;
    status.textContent = mcp.web ? 'Local companion paired.' : 'Connected. You can close this popup.';
  } catch (error) {
    mcp = { ...mcp, connected: false, connecting: false, error: error.message };
    showMcp();
    showError(error);
  }
});

async function refresh() {
  try {
    const [tabStatus, mcpStatus] = await Promise.all([
      sendMessage({ type: 'status', tabId }),
      sendMessage({ type: 'mcp-status' }).catch(() => null),
    ]);
    if (job?.running && !tabStatus?.running && usingChat()) void prepareChat();
    job = tabStatus;
    if (mcpStatus?.mcp) {
      const changed = mcp.connected !== mcpStatus.mcp.connected;
      mcp = mcpStatus.mcp;
      if (changed) showSource();
      if (mcp.connected && !mcp.web && mcp.url) mcpUrl.value = mcp.url;
      showMcp();
    }
    showJob();
  } catch (error) {
    status.textContent = error.message;
  }
}
quick.onclick = () => startFill(true);
form.addEventListener('submit', event => {
  event.preventDefault();
  if (!usingChat()) void startFill(false);
});
async function startFill(useKey) {
  if (starting || job?.running || form.elements.mode.value === 'mcp') return;
  const cloud = !useKey && form.elements.mode.value === 'cloud';
  const mode = useKey ? 'file' : cloud ? provider.value : form.elements.mode.value;
  localError = false;
  starting = true;
  showJob();
  const autoNext = googleForm && next.checked;
  const origins = autoNext ? ['https://docs.google.com/*'] : [];
  try {
    const answers = mode === 'file' ? answerFile?.answers ?? {} : settings.hybrid ? answerFile?.answers : undefined;
    let model;
    let apiKey;
    if (mode === 'file') {
      if (!answerFile && !profile && !(settings.hybrid && memory.length)) throw new Error('Choose a JSON answer file or a profile first.');
    } else {
      model = cloud ? cloudModel.value || customModel.value.trim() : modelInput.value.trim();
      apiKey = cloud ? keyInput.value.trim() : undefined;
      if (cloud && !apiKey) throw new Error('Enter the API key for the selected provider.');
      const config = validateModelOptions({ provider: mode, model, apiKey });
      origins.push(cloud ? new URL(config.cloud.url).origin + '/*' : 'http://127.0.0.1/*');
    }
    if (origins.length) {
      const permissions = { origins };
      if (mode !== 'file') permissions.data_collection = cloud ? ['websiteContent', 'authenticationInfo'] : ['websiteContent'];
      if (!await requestAccess(permissions)) throw new Error('Permission required for the selected fill options.');
    }
    const started = await sendMessage({
      type: 'start', tabId, mode, model, apiKey, answers, autoNext, url: tab.url, smart: settings.smart,
      profile: useKey ? undefined : profile, memory: !useKey && settings.hybrid ? memory : undefined, batch: settings.batch,
    });
    if (started.error) throw new Error(started.error);
    job = started;
  } catch (error) {
    showError(error);
  } finally {
    starting = false;
    showJob();
  }
}
const site = sitePattern(tab?.url);
if (site && browser.permissions?.contains && browser.action?.setBadgeText) {
  const key = 'detect:' + site;
  const access = { origins: [site] };
  const detect = document.querySelector('#detect');
  document.querySelector('#detectOption span').textContent = new URL(tab.url).hostname;
  detect.checked = Boolean((await storage.get(key))[key] && await browser.permissions.contains(access));
  document.querySelector('#detectOption').hidden = false;
  detect.onchange = async () => {
    detect.disabled = true;
    try {
      if (detect.checked) {
        if (!await requestAccess(access)) throw Error('Site permission required to count unanswered questions.');
        await storage.set({ [key]: true });
      } else {
        await storage.remove(key);
        // Auto-next, cloud providers and local clients share some host grants.
        if (!browser.runtime.getManifest().optional_host_permissions.includes(site)) await browser.permissions.remove(access);
      }
      localError = true;
      status.textContent = detect.checked ? 'Detection on. Counts refresh when you load or revisit this tab.' : 'Detection off for this site.';
    } catch (error) {
      detect.checked = Boolean((await storage.get(key))[key] && await browser.permissions.contains(access));
      showError(error);
    } finally { detect.disabled = false; }
  };
}
if (tab) {
  await refresh();
  setInterval(refresh, 1000);
} else {
  form.hidden = true;
  status.textContent = 'Open a form and launch AutoQuiz from the Extensions menu on that tab.';
}
