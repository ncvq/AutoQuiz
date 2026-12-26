import { indexAnswers } from './answers.js';

const browser = globalThis.browser ?? globalThis.chrome;

export async function saveAnswerFile(files) {
  if (files.length !== 1) throw Error('Choose one JSON answer file at a time.');
  const [file] = files;
  let answers;
  try {
    answers = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error instanceof SyntaxError) throw Error('Choose a valid JSON answer file.');
    throw error;
  }
  indexAnswers(answers);
  const answerFile = { name: file.name, answers };
  await browser.storage.local.set({ answerFile, answerMode: 'file', keySource: 'json', webAssistant: null });
  return answerFile;
}

export function acceptDrops(zone, onFiles) {
  document.addEventListener('dragover', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    const inside = zone.contains(event.target);
    zone.classList.toggle('dragging', inside);
    event.dataTransfer.dropEffect = inside ? 'copy' : 'none';
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('dragging'));
  document.addEventListener('drop', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    zone.classList.remove('dragging');
    if (zone.contains(event.target)) onFiles(event.dataTransfer.files);
  });
}
