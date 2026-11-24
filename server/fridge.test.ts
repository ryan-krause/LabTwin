import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {openFridge} from './fridge';
import {fridgeMode, vialLabelTarget, matchesVial, vialIdFromCode, vialUrl} from '../src/fridge/model';

test('vial lifecycle is atomic, auditable and persistent across restarts', t => {
  const dir = mkdtempSync(join(tmpdir(), 'labtwin-fridge-'));
  const path = join(dir, 'fridge.sqlite');
  let store = openFridge(path);
  t.after(() => {store.close(); rmSync(dir, {recursive: true, force: true});});
  const id = 'AB-004';
  const actor = 'Maya Chen';
  assert.equal(store.list().length, 9);
  const checkout = store.record(id, {action: 'checkout', actor, revision: 0});
  assert.equal(checkout.vial.holder, actor);
  assert.throws(() => store.record(id, {action: 'checkout', actor, revision: 0}), /changed/);
  assert.throws(() => store.record(id, {action: 'usage', actor: 'Alex', revision: 1, amount: 10}), /checked out to Maya/);
  assert.throws(() => store.record(id, {action: 'usage', actor, revision: 1, amount: 101}), /exceeds/);
  assert.equal(store.details(id).events.length, 2);
  const use = store.record(id, {action: 'usage', actor, revision: 1, amount: 22.5, experiment: 'ASSAY-21'});
  assert.equal(use.vial.volume, 77.5);
  assert.equal(use.events[0].experiment, 'ASSAY-21');
  assert.throws(() => store.record(id, {action: 'return', actor, revision: 2, slot: 'A1'}), /contains a vial/);
  const returned = store.record(id, {action: 'return', actor, revision: 2, slot: 'D2'});
  assert.equal(returned.vial.slot, 'D2');
  assert.equal(returned.vial.status, 'stored');
  assert.equal(returned.vial.volume, 77.5);
  store.record(id, {action: 'checkout', actor, revision: 3});
  store.record(id, {action: 'usage', actor, revision: 4, amount: 77.5, experiment: 'ASSAY-22'});
  assert.throws(() => store.record(id, {action: 'return', actor, revision: 5, slot: 'D2'}), /empty vial/);
  store.record(id, {action: 'discard', actor, revision: 5});
  store.close();
  store = openFridge(path);
  const {vial, events} = store.details(id);
  assert.equal(vial.status, 'discarded');
  assert.equal(vial.volume, 0);
  assert.deepEqual(events.map(event => event.action), ['discard', 'usage', 'checkout', 'return', 'usage', 'checkout', 'import']);
});

test('Excel CSV imports quoted values and rolls back a batch on conflict', t => {
  const dir = mkdtempSync(join(tmpdir(), 'labtwin-fridge-'));
  const store = openFridge(join(dir, 'empty.sqlite'), false);
  t.after(() => {store.close(); rmSync(dir, {recursive: true, force: true});});
  const header = 'id,name,target,lot,slot,volume_ul\r\n';
  function importCsv(rows: string) {return store.importCsv({actor: 'Inventory lead', csv: '\uFEFF' + header + rows});}
  assert.deepEqual(importCsv('pilot-1,"Anti-CD3, clone X",CD3,L-1,a1,80.5\r\n'), {count: 1});
  assert.throws(() => importCsv('PILOT-2,Anti-CD4,CD4,L-1,A2,90\r\nPILOT-3,Anti-CD3,CD3,L-1,A1,20'), /CSV row 3: Slot A1/);
  assert.throws(() => store.details('PILOT-2'), /not found/);
  const vial = store.details('PILOT-1').vial;
  assert.equal(vial.name, 'Anti-CD3, clone X');
  assert.ok(matchesVial(vial, 'CD3 a1'));
});

test('QR labels resolve a vial ID without redirecting inside the scanner', () => {
  assert.equal(vialIdFromCode(vialUrl('AB-001', 'https://inventory.example/fridge.html')), 'AB-001');
  assert.equal(vialIdFromCode(' ab-002 '), 'AB-002');
  assert.equal(vialIdFromCode('https://inventory.example/other?vial=AB-001'), null);
});

test('phone and simulation share custody, and resets invalidate old confirmations', t => {
  const dir = mkdtempSync(join(tmpdir(), 'labtwin-fridge-'));
  const path = join(dir, 'sim.sqlite');
  const lab = openFridge(path, true, true);
  const phone = openFridge(path, true, true);
  const pilot = openFridge(join(dir, 'pilot.sqlite'), true);
  t.after(() => {lab.close(); phone.close(); pilot.close(); rmSync(dir, {recursive: true, force: true});});

  const {runId} = lab.resetSimulation();
  const vialId = 'AB-004';
  const actor = 'Maya Chen';
  pilot.record(vialId, {action: 'checkout', actor: 'Pilot operator', revision: 0});
  const prompt = {id: 42, vialId, actor, action: 'checkout', slot: 'B1', experiment: 'ASSAY-S0-1', rejection: null};
  lab.syncSimulation({runId, start: 0, prompts: [prompt], updates: []});
  assert.equal(phone.simulationState().prompts[0].id, 42);
  phone.confirmSimulation({runId, id: 42});
  phone.confirmSimulation({runId, id: 42});
  assert.deepEqual(lab.syncSimulation({runId, start: 0, prompts: [prompt], updates: []}).submitted, [42]);

  const checkout = {vialId, actor, action: 'checkout', holder: actor, status: 'checked-out', slot: 'B1', volume: 100, amount: null, experiment: null};
  const usagePrompt = {...prompt, id: 43, action: 'usage'};
  const batch = {runId, start: 0, prompts: [usagePrompt], updates: [checkout]};
  lab.syncSimulation(batch);
  lab.syncSimulation(batch);
  assert.equal(phone.details(vialId).vial.holder, actor);
  assert.equal(phone.details(vialId).events.length, 2);
  assert.throws(() => phone.confirmSimulation({runId, id: 43, experiment: prompt.experiment, amount: 5}), /25 µL/);
  phone.confirmSimulation({runId, id: 43, experiment: prompt.experiment, amount: 25});
  lab.syncSimulation({runId, start: 1, prompts: [], updates: [
    {...checkout, action: 'usage', amount: 25, experiment: prompt.experiment, volume: 75},
    {...checkout, action: 'return', holder: null, status: 'stored', slot: 'D1', volume: 75},
  ]});
  assert.equal(phone.details(vialId).vial.slot, 'D1');
  assert.equal(phone.details(vialId).vial.volume, 75);

  lab.resetSimulation();
  assert.throws(() => phone.confirmSimulation({runId, id: 43}), /restarted/);
  assert.throws(() => lab.syncSimulation(batch), /reset/);
  assert.equal(phone.list().length, 9);
  assert.equal(phone.details(vialId).vial.slot, 'B1');
  assert.equal(phone.details(vialId).vial.volume, 100);
  assert.equal(phone.details(vialId).events.length, 1);
  assert.equal(pilot.details(vialId).vial.holder, 'Pilot operator');
});

test('local fridge deep links show LabTwin and existing Wi-Fi labels keep their pilot inventory', () => {
  const local = 'http://127.0.0.1:5174/fridge.html?vial=AB-007';
  const wifi = 'http://192.168.86.125:5175/fridge.html?vial=AB-007';
  assert.equal(fridgeMode(new URL(local)), 'simulation');
  assert.equal(fridgeMode(new URL(wifi)), 'pilot');
  assert.equal(fridgeMode(new URL(local + '&mode=pilot')), 'pilot');
  assert.equal(fridgeMode(new URL(wifi + '&mode=simulation')), 'simulation');
  assert.equal(new URL(vialUrl('AB-007', local)).searchParams.get('mode'), 'simulation');
  assert.equal(new URL(vialUrl('AB-007', wifi)).searchParams.get('mode'), 'pilot');
});

test('labels generated in localhost LabTwin use the phone link without changing the inventory', () => {
  const local = 'http://127.0.0.1:5174/fridge.html?mode=simulation&vial=AB-005';
  const wifi = 'http://192.168.86.125:5175';
  const link = wifi + '/fridge.html?mode=simulation&vial=AB-005';
  assert.equal(vialLabelTarget('AB-005', local, wifi), link);
  assert.equal(vialLabelTarget('AB-005', 'http://127.0.0.1:5174/', wifi, true), link);
  assert.equal(vialLabelTarget('AB-005', local, null), local);
  assert.equal(vialLabelTarget('AB-005', local.replace('simulation', 'pilot'), wifi), local.replace('simulation', 'pilot'));
  assert.equal(vialLabelTarget('AB-005', local, 'https://lab.local'), link.replace(wifi, 'https://lab.local'));
});
