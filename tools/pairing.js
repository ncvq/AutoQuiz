import { styleText } from 'node:util';

export function showPairingCode(code) {
  const rule = '='.repeat(Math.max(32, code.length));
  console.log('\n' + rule);
  console.log(styleText('bold', 'AUTOQUIZ PRIVATE PAIRING CODE'));
  console.log('Copy the line below into AutoQuiz → MCP. Never share it in chat.\n');
  console.log(styleText('bold', code));
  console.log('\n' + rule + '\n');
}
