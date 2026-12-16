// Existing MCP clients register this file by absolute path.
import { pathToFileURL } from 'node:url';
import { main } from './src/mcp/server.js';

export * from './src/mcp/server.js';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`AutoQuiz MCP: ${error.message}\n`);
    process.exitCode = 1;
  });
}
