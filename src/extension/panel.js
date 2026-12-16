import { makePrompt, parseReply } from './web-chat.js';
import { CLOUD_PROVIDERS, validateModelOptions } from './answers.js';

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
const { cloudPresets, groqPresets = [], selectedPreset, answerMode = 'ollama', autoNext = true, answerFile: savedFile, webAssistant, keySource = 'json', mcpClient = 'codex' } =
  await storage.get(['cloudPresets', 'groqPresets', 'selectedPreset', 'answerMode', 'autoNext', 'answerFile', 'webAssistant', 'keySource', 'mcpClient']);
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
  next.disabled = mcp.connected && form.elements.mode.value === 'mcp';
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
const chatLinks = { chatgpt: 'https://chatgpt.com/', claude: 'https://claude.ai/new' };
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
let proposed;

function updateChat() {
  const name = source.selectedOptions[0].textContent.replace(' (web)', '');
  openChat.hidden = !chatLinks[source.value];
  openChat.textContent = `Open ${name}`;
  copyPrompt.disabled = !web;
  preview.disabled = !web || !reply.value.trim();
}

async function prepareChat() {
  try {
    const questions = await sendMessage({ type: 'web-scan', tabId, url: tab.url });
    if (!questions.length) {
      manualPrompt.placeholder = 'No unanswered questions on this page.';
      return;
    }
    web = { questions, ...await makePrompt(tab, questions) };
    manualPrompt.value = web.prompt;
    manualPrompt.scrollTop = 0;
    document.querySelector('#promptLabel').textContent = `1. Copy the prompt for ${questions.length} question${questions.length === 1 ? '' : 's'}`;
    updateChat();
  } catch (error) {
    manualPrompt.placeholder = 'Questions unavailable. Reopen AutoQuiz on your form.';
    showError(error);
  }
}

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
openChat.addEventListener('click', () => {
  const url = chatLinks[source.value];
  if (url) openTab(url);
});
preview.addEventListener('click', () => {
  try {
    proposed = parseReply(reply.value, web.ref, web.questions);
    document.querySelector('#webItems').replaceChildren(...proposed.map(([index, answer]) => {
      const { question, choices } = web.questions[index];
      const row = document.createElement('li');
      const value = document.createElement('strong');
      value.textContent = Array.isArray(answer) ? answer.map(i => choices[i]).join(', ') : answer;
      row.append(question, value);
      return row;
    }));
    document.querySelector('#webCount').textContent = `Review ${proposed.length} of ${web.questions.length} answers`;
    webSteps.hidden = true;
    webReview.hidden = false;
    localError = true;
    status.textContent = 'Only the answers shown will be applied to this page.';
  } catch (error) { showError(error); }
});
document.querySelector('#editReply').addEventListener('click', () => {
  webReview.hidden = true;
  webSteps.hidden = false;
  localError = false;
  showJob();
});
document.querySelector('#applyWeb').addEventListener('click', async () => {
  starting = true;
  showJob();
  try {
    const started = await sendMessage({
      type: 'start', mode: 'web', tabId, url: tab.url, questions: web.questions, answers: proposed,
    });
    if (started.error) throw new Error(started.error);
    job = started;
    localError = false;
    webReview.hidden = true;
    webSteps.hidden = false;
    reply.value = manualPrompt.value = '';
    manualPrompt.placeholder = 'Reading unanswered questions…';
    web = proposed = null;
    updateChat();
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

function showJob() {
  const busy = starting || Boolean(job?.running);
  const mode = form.elements.mode.value;
  const sharing = mode === 'mcp' && mcp.connected;
  const visibleJob = sharing ? mcp.job : job;
  if (visibleJob?.running || !localError) {
    const message = visibleJob?.message || (sharing ? 'Submission stays manual.' : 'Ready. Review answers before submitting.');
    if (status.textContent !== message) status.textContent = message;
  }
  button.hidden = mode === 'mcp' || usingChat();
  button.disabled = busy || button.hidden || (mode === 'file' && !answerFile);
  cancel.hidden = !job?.running || (mcp.tabId === tabId && (mcp.review || (sharing && mcp.job?.running)));
  cancel.disabled = Boolean(job?.cancelling);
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

function showAnswerFile() {
  document.querySelector('#savedFile').hidden = !answerFile;
  document.querySelector('#filename').textContent = answerFile?.name ?? '';
  chooseFile.textContent = answerFile ? 'Replace JSON file' : 'Choose JSON file';
}

function showSource() {
  for (const section of form.querySelectorAll('fieldset fieldset')) {
    section.disabled = section.hidden = section.id !== form.elements.mode.value;
  }
  const webMode = usingChat();
  document.querySelector('#jsonKey').hidden = webMode;
  document.querySelector('#web').hidden = !webMode;
  document.querySelector('#navigation').hidden = !googleForm || webMode;
  if (webMode) {
    updateChat();
    if (!web) void prepareChat();
  }
  next.disabled = false;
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

chooseFile.addEventListener('click', () => openTab('import.html'));
removeFile.addEventListener('click', () => storage.remove('answerFile').then(() => chooseFile.focus()).catch(showError));
next.addEventListener('change', () => storage.set({ autoNext: next.checked }).catch(showError));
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
      if (!await requestAccess(permissions)) throw new Error('Permission required for the selected fill options.');
    }
    const started = await sendMessage({ type: 'start', tabId, mode, model, apiKey, answers, autoNext });
    if (started.error) throw new Error(started.error);
    job = started;
  } catch (error) {
    showError(error);
  } finally {
    starting = false;
    showJob();
  }
});
if (tab) {
  await refresh();
  setInterval(refresh, 1000);
} else {
  form.hidden = true;
  status.textContent = 'Open a form and launch AutoQuiz from the Extensions menu on that tab.';
}
