import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {test, type TestContext} from 'node:test';
import {createApiServer} from './api.js';

async function fixture(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'labtwin-api-'));
  const options = {databasePath: join(directory, 'pilot.sqlite'), simulationDatabasePath: join(directory, 'simulation.sqlite')};
  const servers: ReturnType<typeof createApiServer>[] = [];
  t.after(async () => {
    for (const server of servers) if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    rmSync(directory, {recursive: true, force: true});
  });
  async function start() {
    const server = createApiServer(options);
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const origin = `http://127.0.0.1:${address.port}`;
    const request = (path: string, body?: object) => fetch(origin + path, body === undefined ? undefined : {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
    });
    return {server, origin, request};
  }
  return {start};
}

test('standalone HTTP API serves JSON, validates actions and preserves custody across restarts', async t => {
  const {start} = await fixture(t);
  let api = await start();
  assert.deepEqual(await (await api.request('/api/health')).json(), {status: 'ok'});
  for (const path of ['/', '/api/unknown', '/api/fridge/missing']) {
    const response = await api.request(path);
    assert.equal(response.status, 404);
    assert.match(response.headers.get('content-type')!, /application\/json/);
  }
  const list = await api.request('/api/fridge/vials');
  assert.equal(list.status, 200);
  assert.equal((await list.json()).vials.length, 80);
  const path = '/api/fridge/vials/AB-004/actions';
  const malformed = await fetch(api.origin + path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{'});
  assert.equal(malformed.status, 400);
  assert.equal((await fetch(api.origin + path, {method: 'POST', body: '{}'})).status, 415);
  const checkout = await api.request(path, {action: 'checkout', actor: 'Maya Chen', revision: 0});
  assert.equal(checkout.status, 200);
  assert.equal((await checkout.json()).vial.holder, 'Maya Chen');
  assert.equal((await api.request(path, {action: 'checkout', actor: 'Alex Rivera', revision: 0})).status, 409);
  const use = await api.request(path, {action: 'usage', actor: 'Maya Chen', revision: 1, amount: 25, experiment: 'REQ-001'});
  assert.equal(use.status, 200);
  assert.equal((await use.json()).vial.volume, 475);
  await new Promise<void>((resolve, reject) => api.server.close(error => error ? reject(error) : resolve()));
  api = await start();
  const persisted = await (await api.request('/api/fridge/vials/AB-004')).json();
  assert.equal(persisted.vial.volume, 475);
  assert.equal(persisted.vial.holder, 'Maya Chen');
  assert.ok(persisted.events.some((event: {experiment: string}) => event.experiment === 'REQ-001'));
});

test('standalone HTTP API shares simulation confirmations while isolating pilot inventory', async t => {
  const {start} = await fixture(t);
  const api = await start();
  const {runId} = await (await api.request('/api/fridge/simulation/reset', {})).json();
  const prompt = {id: 42, vialId: 'AB-004', actor: 'Maya Chen', action: 'checkout', slot: 'S1-R1-B1-A2', experiment: 'REQ-001', rejection: null};
  assert.equal((await api.request('/api/fridge/simulation/sync', {runId, start: 0, updates: [], prompts: [prompt]})).status, 200);
  assert.equal((await api.request('/api/fridge/simulation/confirm', {runId, id: 42})).status, 202);
  const sync = await (await api.request('/api/fridge/simulation/sync', {runId, start: 0, updates: [], prompts: [prompt]})).json();
  assert.deepEqual(sync.submitted, [42]);
  const checkout = {vialId: 'AB-004', actor: 'Maya Chen', action: 'checkout', holder: 'Maya Chen', status: 'checked-out', slot: 'S1-R1-B1-A2', volume: 100, amount: null, experiment: null};
  assert.equal((await api.request('/api/fridge/simulation/sync', {runId, start: 0, updates: [checkout], prompts: []})).status, 200);
  assert.equal((await (await api.request('/api/fridge/simulation/vials/AB-004')).json()).vial.holder, 'Maya Chen');
  assert.equal((await (await api.request('/api/fridge/vials/AB-004')).json()).vial.holder, null);
  await api.request('/api/fridge/simulation/reset', {});
  assert.equal((await api.request('/api/fridge/simulation/confirm', {runId, id: 42})).status, 409);
});
