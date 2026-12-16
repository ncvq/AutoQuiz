import { showPairingCode } from './pairing.js';
import { createBridge } from '../src/mcp/server.js';
import { createTunnel } from '../src/mcp/tunnel.js';

const index = process.argv.indexOf('--public-url');
if (index !== -1 && !process.argv[index + 1]) throw new Error('Specify an HTTPS origin after --public-url.');
const tunnel = createTunnel(() => bridge, undefined, index === -1 ? null : process.argv[index + 1]);
const bridge = await createBridge({ port: 0, tunnel });
const code = new URL(bridge.url).port + '.' + bridge.token;
if (process.argv.includes('--print-code')) {
  console.log(code);
} else {
  console.log('AutoQuiz web companion is ready locally. Keep this window open.');
  console.log('Click Start web connection in AutoQuiz to start the tunnel. Press Ctrl+C to quit.');
  showPairingCode(code);
}
for (const event of ['SIGINT', 'SIGTERM']) {
  process.once(event, async () => { await bridge.close(); process.exit(0); });
}
