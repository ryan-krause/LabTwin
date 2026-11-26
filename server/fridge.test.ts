import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import {openFridge} from './fridge';
import {evaluateVialStability, fridgeMode, matchesVial, vialIdFromCode, vialLabelTarget, vialUrl} from '../src/fridge/model';

test('vial lifecycle is atomic, auditable and persistent across restarts', t => {
  const dir = mkdtempSync(join(tmpdir(), 'labtwin-fridge-'));
  const path = join(dir, 'fridge.sqlite');
  let store = openFridge(path);
  t.after(() => {store.close(); rmSync(dir, {recursive: true, force: true});});
  const id = 'AB-004';
  const actor = 'Maya Chen';
  assert.equal(store.list().length, 9);
  assert.ok(store.list().every(item => item.vendor.length > 0));
  assert.equal(store.details('AB-001').vial.vendor, 'BioLegend');
  assert.equal(store.details('AB-007').vial.vendor, 'Bio X Cell');
  assert.ok(matchesVial(store.details('AB-001').vial, 'biolegend'));
  assert.equal(store.details(id).vial.volume, 500);
  const checkout = store.record(id, {action: 'checkout', actor, revision: 0});
  assert.equal(checkout.vial.holder, actor);
  assert.ok(checkout.vial.checkedOutAt);
  assert.throws(() => store.record(id, {action: 'checkout', actor, revision: 0}), /changed/);
  assert.throws(() => store.record(id, {action: 'usage', actor: 'Alex', revision: 1, amount: 10}), /checked out to Maya/);
  assert.throws(() => store.record(id, {action: 'usage', actor, revision: 1, amount: 501}), /exceeds/);
  assert.equal(store.details(id).events.length, 2);
  const use = store.record(id, {action: 'usage', actor, revision: 1, amount: 22.5, experiment: 'ASSAY-21'});
  assert.equal(use.vial.volume, 477.5);
  assert.equal(use.events[0].experiment, 'ASSAY-21');
  assert.throws(() => store.record(id, {action: 'return', actor, revision: 2, slot: 'A1'}), /contains a vial/);
  const returned = store.record(id, {action: 'return', actor, revision: 2, slot: 'D2'});
  assert.equal(returned.vial.slot, 'D2');
  assert.equal(returned.vial.status, 'stored');
  assert.equal(returned.vial.volume, 477.5);
  assert.equal(returned.vial.checkedOutAt, null);
  store.record(id, {action: 'checkout', actor, revision: 3});
  store.record(id, {action: 'usage', actor, revision: 4, amount: 477.5, experiment: 'ASSAY-22'});
  assert.throws(() => store.record(id, {action: 'return', actor, revision: 5, slot: 'D2'}), /empty vial/);
  store.record(id, {action: 'discard', actor, revision: 5});
  store.close();
  store = openFridge(path);
  const {vial, events} = store.details(id);
  assert.equal(vial.status, 'discarded');
  assert.equal(vial.volume, 0);
  assert.deepEqual(events.map(event => event.action), ['discard', 'usage', 'checkout', 'return', 'usage', 'checkout', 'import']);
});

test('cumulative RT exposure, freeze-thaw cycles and dual-zone freeze violations quarantine vials and block checkout', t => {
  const dir = mkdtempSync(join(tmpdir(), 'labtwin-thermal-'));
  const path = join(dir, 'fridge.sqlite');
  let now = Date.parse('2026-11-25T09:00:00.000Z');
  const store = openFridge(path, true, false, {now: () => new Date(now), thawThresholdSeconds: 300});
  t.after(() => {store.close(); rmSync(dir, {recursive: true, force: true});});

  // 1) 4C conjugate returned to -20C slot E1 triggers immediate freeze-prohibited quarantine
  const conjugate = store.details('AB-001').vial;
  assert.equal(conjugate.storageTemp, '4C');
  assert.equal(conjugate.maxFreezeThaw, 0);
  store.record('AB-001', {action: 'checkout', actor: 'Maya Chen', revision: 0});
  now += 60_000; // 1 min out
  const frozen = store.record('AB-001', {action: 'return', actor: 'Maya Chen', revision: 1, slot: 'E1'});
  assert.equal(frozen.vial.freezeThawCycles, 1);
  assert.equal(frozen.vial.rtSeconds, 60);
  assert.equal(evaluateVialStability(frozen.vial, {nowMs: now}).quarantined, true);
  assert.throws(() => store.record('AB-001', {action: 'checkout', actor: 'Maya Chen', revision: 2}), /quarantined/);
  // Quarantined stored vial can be discarded directly
  const disposed = store.record('AB-001', {action: 'discard', actor: 'Maya Chen', revision: 2});
  assert.equal(disposed.vial.status, 'discarded');

  // 2) -20C purified vial AB-007 (maxFreezeThaw = 3): quick <300s return does not increment F/T; >=300s increments F/T and quarantines on 4th cycle
  let rev = 0;
  store.record('AB-007', {action: 'checkout', actor: 'Sam Okafor', revision: rev++});
  now += 120_000; // 2 min (< 300s thaw threshold)
  const quick = store.record('AB-007', {action: 'return', actor: 'Sam Okafor', revision: rev++, slot: 'C1'});
  assert.equal(quick.vial.freezeThawCycles, 0);
  for (let cycle = 1; cycle <= 4; cycle++) {
    store.record('AB-007', {action: 'checkout', actor: 'Sam Okafor', revision: rev++});
    now += 600_000; // 10 min (>= 300s thaw threshold)
    const ret = store.record('AB-007', {action: 'return', actor: 'Sam Okafor', revision: rev++, slot: 'C1'});
    assert.equal(ret.vial.freezeThawCycles, cycle);
  }
  assert.equal(evaluateVialStability(store.details('AB-007').vial, {nowMs: now}).quarantined, true);
  assert.throws(() => store.record('AB-007', {action: 'checkout', actor: 'Sam Okafor', revision: rev}), /quarantined/);

  // 3) Tandem conjugate AB-003 (maxRtSeconds = 8h): exceeding 8h cumulative RT quarantines vial
  store.record('AB-003', {action: 'checkout', actor: 'Alex Rivera', revision: 0});
  now += 9 * 3600_000; // 9h out
  const cooked = store.record('AB-003', {action: 'return', actor: 'Alex Rivera', revision: 1, slot: 'A3'});
  assert.equal(cooked.vial.rtSeconds, 9 * 3600);
  assert.equal(evaluateVialStability(cooked.vial, {nowMs: now}).alerts.includes('rt-exceeded'), true);
  assert.throws(() => store.record('AB-003', {action: 'checkout', actor: 'Alex Rivera', revision: 2}), /quarantined/);
});

test('SQLite v1 database migrates cleanly to v2 without losing existing pilot records', t => {
  const dir = mkdtempSync(join(tmpdir(), 'labtwin-migrate-'));
  const path = join(dir, 'legacy.sqlite');
  t.after(() => rmSync(dir, {recursive: true, force: true}));

  const raw = new DatabaseSync(path);
  raw.exec(`
    CREATE TABLE vials (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, target TEXT NOT NULL, lot TEXT NOT NULL,
      slot TEXT NOT NULL, volume REAL NOT NULL CHECK(volume >= 0),
      status TEXT NOT NULL CHECK(status IN ('stored','checked-out','discarded')),
      holder TEXT, revision INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE inventory_events (
      id INTEGER PRIMARY KEY, vial_id TEXT NOT NULL REFERENCES vials(id), action TEXT NOT NULL,
      actor TEXT NOT NULL, at TEXT NOT NULL, amount REAL, experiment TEXT,
      slot TEXT NOT NULL, volume REAL NOT NULL
    );
    INSERT INTO vials VALUES ('LEGACY-1','Anti-CD3','CD3','L1','A1',250,'stored',NULL,2);
    INSERT INTO inventory_events VALUES (1,'LEGACY-1','import','Admin','2026-11-20T10:00:00Z',NULL,NULL,'A1',250);
    PRAGMA user_version=1;
  `);
  raw.close();

  const store = openFridge(path, false);
  t.after(() => store.close());
  const {vial, events} = store.details('LEGACY-1');
  assert.equal(vial.volume, 250);
  assert.equal(vial.initialVolume, 250);
  assert.equal(vial.vendor, '');
  assert.equal(vial.rtSeconds, 0);
  assert.equal(vial.freezeThawCycles, 0);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].alerts, []);
});

test('Excel CSV imports both legacy 6-column and extended stability headers and rolls back on conflict', t => {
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
  assert.equal(vial.storageTemp, '4C');
  assert.ok(matchesVial(vial, 'CD3 a1'));

  const extHeader = 'id,name,target,lot,slot,volume_ul,storage_temp,format,assay_volume_ul,max_rt_hours,max_freeze_thaw,prior_rt_hours,prior_freeze_thaw\r\n';
  assert.deepEqual(store.importCsv({
    actor: 'Inventory lead',
    csv: extHeader + 'PILOT-EXT,Anti-CD3 OKT3,CD3,L-9,C2,200,-20C,purified-carrier-free,20,16,3,1.5,1\r\n',
  }), {count: 1});
  const ext = store.details('PILOT-EXT').vial;
  assert.equal(ext.storageTemp, '-20C');
  assert.equal(ext.format, 'purified-carrier-free');
  assert.equal(ext.assayVolume, 20);
  assert.equal(ext.maxRtSeconds, 16 * 3600);
  assert.equal(ext.maxFreezeThaw, 3);
  assert.equal(ext.rtSeconds, 1.5 * 3600);
  assert.equal(ext.freezeThawCycles, 1);

  const extV3Header = 'id,name,target,vendor,lot,slot,volume_ul,storage_temp,format,assay_volume_ul,max_rt_hours,max_freeze_thaw,prior_rt_hours,prior_freeze_thaw\r\n';
  assert.deepEqual(store.importCsv({
    actor: 'Inventory lead',
    csv: extV3Header + 'PILOT-V3,Anti-CD4 BV421,CD4,BioLegend,L-10,A2,500,4C,conjugate,5,24,0,0,0\r\n',
  }), {count: 1});
  const extV3 = store.details('PILOT-V3').vial;
  assert.equal(extV3.vendor, 'BioLegend');
  assert.ok(matchesVial(extV3, 'biolegend cd4'));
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
  const prompt = {id: 42, vialId, actor, action: 'checkout', slot: 'B1', amount: 5, experiment: 'ASSAY-S0-1', rejection: null};
  lab.syncSimulation({runId, start: 0, prompts: [prompt], updates: []});
  assert.equal(phone.simulationState().prompts[0].id, 42);
  phone.confirmSimulation({runId, id: 42});
  phone.confirmSimulation({runId, id: 42});
  assert.deepEqual(lab.syncSimulation({runId, start: 0, prompts: [prompt], updates: []}).submitted, [42]);

  const checkout = {vialId, actor, action: 'checkout', holder: actor, status: 'checked-out', slot: 'B1', volume: 500, amount: null, experiment: null, rtSeconds: 0, freezeThawCycles: 0, checkedOutAt: null};
  const usagePrompt = {...prompt, id: 43, action: 'usage'};
  const batch = {runId, start: 0, prompts: [usagePrompt], updates: [checkout]};
  lab.syncSimulation(batch);
  lab.syncSimulation(batch);
  assert.equal(phone.details(vialId).vial.holder, actor);
  assert.equal(phone.details(vialId).events.length, 2);
  assert.throws(() => phone.confirmSimulation({runId, id: 43, experiment: prompt.experiment, amount: 25}), /5 µL/);
  phone.confirmSimulation({runId, id: 43, experiment: prompt.experiment, amount: 5});
  lab.syncSimulation({runId, start: 1, prompts: [], updates: [
    {...checkout, action: 'usage', amount: 5, experiment: prompt.experiment, volume: 495},
    {...checkout, action: 'return', holder: null, status: 'stored', slot: 'D1', volume: 495, rtSeconds: 180, rtDeltaSeconds: 180, ftDelta: 0},
  ]});
  assert.equal(phone.details(vialId).vial.slot, 'D1');
  assert.equal(phone.details(vialId).vial.volume, 495);
  assert.equal(phone.details(vialId).vial.rtSeconds, 180);

  lab.resetSimulation();
  assert.throws(() => phone.confirmSimulation({runId, id: 43}), /restarted/);
  assert.throws(() => lab.syncSimulation(batch), /reset/);
  assert.equal(phone.list().length, 9);
  assert.equal(phone.details(vialId).vial.slot, 'B1');
  assert.equal(phone.details(vialId).vial.volume, 500);
  assert.equal(phone.details(vialId).vial.rtSeconds, 0);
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
