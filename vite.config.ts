import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

const host = process.env.FRIDGE_HOST ?? '127.0.0.1';
const key = process.env.FRIDGE_TLS_KEY;
const cert = process.env.FRIDGE_TLS_CERT;
if (Boolean(key) !== Boolean(cert)) throw new Error('Set both FRIDGE_TLS_KEY and FRIDGE_TLS_CERT.');
const https = key && cert ? {key: readFileSync(key), cert: readFileSync(cert)} : undefined;
const databasePath = resolve(process.env.FRIDGE_DB ?? 'data/fridge.sqlite');
const simulationPath = resolve(process.env.FRIDGE_SIMULATION_DB ?? 'data/simulation-fridge.sqlite');
const proxy = {'/api': {target: process.env.FRIDGE_API_ORIGIN ?? `http://127.0.0.1:${process.env.FRIDGE_API_PORT ?? process.env.PORT ?? 3001}`}};
const deny = [
  '.env', '.env.*', '*.{crt,pem,key}', '**/.git/**', '**/data/**', '**/*.sqlite*',
  ...[databasePath, simulationPath].flatMap(path => [path, path + '-wal', path + '-shm', path + '-journal']),
  ...(key && cert ? [resolve(key), resolve(cert)] : []),
];

export default defineConfig({
  plugins: [react()],
  server: {host, https, proxy, fs: {deny}},
  preview: {host, https, proxy},
  build: {rollupOptions: {input: {
    simulator: resolve('index.html'),
    fridge: resolve('fridge.html'),
  }}},
});
