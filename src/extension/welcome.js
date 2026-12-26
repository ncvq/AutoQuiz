const browser = globalThis.browser ?? globalThis.chrome;
const storage = browser.storage.local;
const source = document.querySelector('#source');
const next = document.querySelector('#auto input');
const notify = document.querySelector('#notify');
const notificationAccess = { permissions: ['notifications'] };
const form = document.querySelector('form');
const status = document.querySelector('[role=status]');
const hints = {
  json: 'Choose a JSON file or export an answer key to complete. No account required.',
  cloud: 'Choose a provider and enter your API key in Cloud. Questions go to that provider.',
  ollama: 'Open Advanced settings → Local. You need Ollama running on this computer.',
  mcp: 'Open Advanced settings → MCP to pair your assistant using a separate bridge.',
};
function showHint() {
  document.querySelector('#hint').textContent = hints[source.value] ??
    'Copy the prompt to your chat and paste the reply back for review. Auto-next includes remaining Google Forms sections.';
}
function showError(error) {
  status.hidden = false;
  status.textContent = error.message;
}
async function closeSetup() {
  try {
    await browser.tabs.remove((await browser.tabs.getCurrent()).id);
  } catch (error) { showError(error); }
}
document.querySelector('#skip').onclick = document.querySelector('#finish').onclick = closeSetup;
source.onchange = showHint;
try {
  const { answerMode, keySource, autoNext = true, webAssistant } =
    await storage.get(['answerMode', 'keySource', 'autoNext', 'webAssistant']);
  if (['web', 'mcp'].includes(answerMode) && ['chatgpt', 'claude', 'other'].includes(webAssistant)) source.value = webAssistant;
  else if (answerMode || keySource) source.value = !answerMode || answerMode === 'file' ? keySource ?? 'json' : answerMode;
  next.checked = autoNext;
  showHint();
  if (browser.permissions?.contains) {
    notify.checked = await browser.permissions.contains(notificationAccess);
    document.querySelector('#notifyOption').hidden = false;
  }
} catch (error) { showError(error); }

form.onsubmit = async event => {
  event.preventDefault();
  const value = source.value;
  const mode = ['cloud', 'ollama', 'mcp'].includes(value) ? value : 'file';
  try {
    if (notify.checked && !await browser.permissions.request(notificationAccess)) {
      notify.checked = false;
      throw Error('Notifications were blocked. Save again to continue without them.');
    }
    if (!notify.checked && await browser.permissions?.contains(notificationAccess)) {
      await browser.permissions.remove(notificationAccess);
    }
    await storage.set({ answerMode: mode, webAssistant: null,
      ...(mode === 'file' ? { keySource: value } : {}),
      autoNext: next.checked });
    form.hidden = true;
    document.querySelector('#profiles').hidden = true;
    document.querySelector('section').hidden = false;
    document.querySelector('#guide').textContent = document.querySelector('#hint').textContent;
    document.querySelector('#finish').focus();
  } catch (error) { showError(error); }
};

const profileForm = document.querySelector('#profileForm');
const profileList = document.querySelector('#profileList');
const deleteProfile = document.querySelector('#deleteProfile');
let profiles = [];
function selectProfile() {
  const selected = profiles.find(p => p.id === profileList.value);
  deleteProfile.hidden = !selected;
  for (const field of profileForm.querySelectorAll('input')) field.value = selected?.[field.name] ?? '';
}
function showProfiles(id = '') {
  profileList.replaceChildren(new Option('New profile', ''), ...profiles.map(p => new Option(p.label, p.id)));
  profileList.value = id;
  selectProfile();
}
profileList.onchange = selectProfile;
try {
  profiles = (await storage.get('profiles')).profiles ?? [];
  showProfiles();
} catch (error) { showError(error); }
async function changeProfile(remove) {
  try {
    const fields = Object.fromEntries([...new FormData(profileForm)].map(([key, value]) => [key, value.trim()]));
    const updated = profiles.filter(p => p.id !== profileList.value);
    const id = profileList.value || crypto.randomUUID();
    if (!remove) {
      if (!fields.label || updated.some(p => p.label.toLowerCase() === fields.label.toLowerCase())) throw Error('Choose a unique profile name.');
      updated.push({ id, ...fields });
    }
    await storage.set({ profiles: updated });
    profiles = updated;
    showProfiles(remove ? '' : id);
    status.hidden = false;
    status.textContent = remove ? 'Profile deleted.' : 'Profile saved. Select it in Fill options on your form.';
  } catch (error) { showError(error); }
}
profileForm.onsubmit = event => {
  event.preventDefault();
  void changeProfile(false);
};
deleteProfile.onclick = () => changeProfile(true);
document.querySelector('#clearMemory').onclick = async () => {
  try {
    const keys = Object.keys(await storage.get(null)).filter(key => key.startsWith('memory:'));
    if (keys.length) await storage.remove(keys);
    status.hidden = false;
    status.textContent = 'Remembered answers cleared.';
  } catch (error) { showError(error); }
};
