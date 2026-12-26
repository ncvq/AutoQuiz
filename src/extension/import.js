import { acceptDrops, saveAnswerFile } from './answer-file.js';

const browser = globalThis.browser ?? globalThis.chrome;
const input = document.querySelector('#fileInput');
const close = document.querySelector('#close');
const status = document.querySelector('[role=status]');
const closeTab = async () => browser.tabs.remove((await browser.tabs.getCurrent()).id);

function showError(error) {
  status.textContent = error.message;
  status.hidden = false;
}

close.addEventListener('click', () => closeTab().catch(showError));
input.addEventListener('change', () => importFiles(input.files));
acceptDrops(document.querySelector('.dropzone'), importFiles);
input.disabled = false;

async function importFiles(files) {
  if (!files.length || input.disabled) return;
  input.disabled = close.disabled = true;
  status.hidden = true;
  try {
    await saveAnswerFile(files);
    await closeTab();
  } catch (error) {
    showError(error);
  } finally {
    input.value = '';
    input.disabled = close.disabled = false;
  }
}
