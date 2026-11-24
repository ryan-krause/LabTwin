import {createApiServer} from './api.js';

const host = process.env.FRIDGE_API_HOST ?? '127.0.0.1';
const port = Number(process.env.FRIDGE_API_PORT ?? process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Set FRIDGE_API_PORT (or PORT) to an integer between 1 and 65535.');
}

const server = createApiServer();
server.once('error', error => {
  console.error('Inventory API failed to start:', error.message);
  process.exitCode = 1;
});
server.listen(port, host, () => {
  console.log(`Inventory API listening on http://${host.includes(':') ? `[${host}]` : host}:${port}`);
});

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  const timeout = setTimeout(() => server.closeAllConnections(), 10_000);
  timeout.unref();
  server.close(error => {
    clearTimeout(timeout);
    if (error) {
      console.error('Inventory API shutdown failed:', error.message);
      process.exitCode = 1;
    }
  });
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
