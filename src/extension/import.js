import { indexAnswers } from './answers.js';

const browser = globalThis.browser ?? globalThis.chrome;
const input = document.querySelector('#fileInput');
const close = document.querySelector('#close');
const status = document.querySelector('[role=status]');
const closeTab = async () => browser.tabs.remove((await browser.tabs.getCurrent()).id);

function showError(error) {
  status.textContent = error instanceof SyntaxError ? 'Choose a valid JSON answer file.' : error.message;
  status.hidden = false;
}

close.addEventListener('click', () => closeTab().catch(showError));
input.addEventListener('change', async () => {
  const [file] = input.files;
  if (!file) return;
  input.disabled = close.disabled = true;
  status.hidden = true;
  try {
    const answers = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
    indexAnswers(answers);
    await browser.storage.local.set({ answerFile: { name: file.name, answers }, answerMode: 'file', keySource: 'json', webAssistant: null });
    await closeTab();
  } catch (error) {
    showError(error);
  } finally {
    input.value = '';
    input.disabled = close.disabled = false;
  }
});
