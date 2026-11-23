import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {defineConfig, type Plugin} from 'vite';
import react from '@vitejs/plugin-react';
import {fridgeMiddleware} from './server/fridge';

function inventoryApi(): Plugin {
  return {
    name: 'fridge-inventory',
    configureServer(server) {
      const api = fridgeMiddleware();
      server.middlewares.use(api.handle);
      server.httpServer?.once('close', api.close);
    },
    configurePreviewServer(server) {
      const api = fridgeMiddleware();
      server.middlewares.use(api.handle);
      server.httpServer.once('close', api.close);
    },
  };
}

const host = process.env.FRIDGE_HOST ?? '127.0.0.1';
const key = process.env.FRIDGE_TLS_KEY;
const cert = process.env.FRIDGE_TLS_CERT;
if (Boolean(key) !== Boolean(cert)) throw new Error('Set both FRIDGE_TLS_KEY and FRIDGE_TLS_CERT.');
const https = key && cert ? {key: readFileSync(key), cert: readFileSync(cert)} : undefined;
const databasePath = resolve(process.env.FRIDGE_DB ?? 'data/fridge.sqlite');
const deny = [
  '.env', '.env.*', '*.{crt,pem,key}', '**/.git/**', '**/data/**', '**/*.sqlite*',
  databasePath, databasePath + '-wal', databasePath + '-shm', databasePath + '-journal',
  ...(key && cert ? [resolve(key), resolve(cert)] : []),
];

export default defineConfig({
  plugins: [react(), inventoryApi()],
  server: {host, https, fs: {deny}},
  preview: {host, https},
  build: {rollupOptions: {input: {
    simulator: resolve('index.html'),
    fridge: resolve('fridge.html'),
  }}},
});
