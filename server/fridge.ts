import {mkdirSync, readFileSync, statSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {dirname, resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {parse} from 'csv-parse/sync';
import {actionLabels, createDemoInventory, custodyConflict, simulationActionError, SLOT_PATTERN, VIAL_PATTERN, type SimulationInventoryPrompt, type SimulationInventoryState, type SimulationInventoryUpdate, type VialAction, type VialRecord} from '../src/fridge/model.js';

class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const csvColumns = ['id', 'name', 'target', 'lot', 'slot', 'volume_ul'];
const fields = 'id, name, target, lot, slot, volume, status, holder, revision';

function field(value: unknown, label: string, max = 100) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new RequestError(400, `Enter ${label} (up to ${max} characters).`);
  }
  return value.trim();
}

function amount(value: unknown, label: string, min: number) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > 1000000) {
    throw new RequestError(400, `Enter a valid ${label} in µL (minimum ${min}).`);
  }
  return value;
}

function storageSlot(value: unknown) {
  const slot = field(value, 'a slot', 3).toUpperCase();
  if (!SLOT_PATTERN.test(slot)) throw new RequestError(400, 'Use a rack letter and position, such as A1 or B12.');
  return slot;
}

export function openFridge(path = resolve(process.env.FRIDGE_DB ?? 'data/fridge.sqlite'), seed = process.env.FRIDGE_SEED !== 'empty', simulation = false) {
  mkdirSync(dirname(path), {recursive: true});
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS vials (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, target TEXT NOT NULL, lot TEXT NOT NULL,
      slot TEXT NOT NULL, volume REAL NOT NULL CHECK(volume >= 0),
      status TEXT NOT NULL CHECK(status IN ('stored','checked-out','discarded')),
      holder TEXT, revision INTEGER NOT NULL DEFAULT 0,
      CHECK ((status = 'checked-out' AND holder IS NOT NULL) OR (status != 'checked-out' AND holder IS NULL))
    );

    CREATE TABLE IF NOT EXISTS inventory_events (
      id INTEGER PRIMARY KEY, vial_id TEXT NOT NULL REFERENCES vials(id), action TEXT NOT NULL,
      actor TEXT NOT NULL, at TEXT NOT NULL, amount REAL, experiment TEXT,
      slot TEXT NOT NULL, volume REAL NOT NULL
    );
  `);
  if (simulation) db.exec(`
    CREATE TABLE IF NOT EXISTS simulation_run (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), run_id TEXT NOT NULL,
      cursor INTEGER NOT NULL, prompts TEXT NOT NULL, submitted TEXT NOT NULL
    );
  `);
  else db.exec("CREATE UNIQUE INDEX IF NOT EXISTS one_vial_per_slot ON vials(slot) WHERE status = 'stored';");
  const get = db.prepare(`SELECT ${fields} FROM vials WHERE id = ?`);
  const getVial = (id: string) => get.get(id) as VialRecord | undefined;
  const insert = db.prepare("INSERT INTO vials(id,name,target,lot,slot,volume,status) VALUES(?,?,?,?,?,?,'stored')");
  const audit = db.prepare('INSERT INTO inventory_events(vial_id,action,actor,at,amount,experiment,slot,volume) VALUES(?,?,?,?,?,?,?,?)');
  const occupied = db.prepare("SELECT id FROM vials WHERE slot = ? AND status = 'stored'");
  const update = db.prepare('UPDATE vials SET slot=?,volume=?,status=?,holder=?,revision=revision+1 WHERE id=?');

  function transaction<T>(work: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function add(vial: Pick<VialRecord, 'id' | 'name' | 'target' | 'lot' | 'slot' | 'volume'>, actor: string) {
    if (getVial(vial.id)) throw new RequestError(409, `Vial ${vial.id} already exists.`);
    if (occupied.get(vial.slot)) throw new RequestError(409, `Slot ${vial.slot} already contains a vial.`);
    insert.run(vial.id, vial.name, vial.target, vial.lot, vial.slot, vial.volume);
    audit.run(vial.id, 'import', actor, new Date().toISOString(), null, null, vial.slot, vial.volume);
  }

  transaction(() => {
    const version = db.prepare('PRAGMA user_version').get()?.user_version;
    if (version !== 0) return;
    if (seed && !(db.prepare('SELECT 1 FROM vials LIMIT 1').get())) {
      createDemoInventory().forEach(vial => add(vial, 'Demo inventory'));
    }
    db.exec('PRAGMA user_version=1');
  });

  function details(id: string) {
    const vial = getVial(id);
    if (!vial) throw new RequestError(404, `Vial ${id} was not found.`);
    const events = db.prepare('SELECT id,action,actor,at,amount,experiment,slot,volume FROM inventory_events WHERE vial_id=? ORDER BY id DESC').all(id);
    return {vial, events};
  }

  function list() {
    return db.prepare(`SELECT ${fields} FROM vials ORDER BY name COLLATE NOCASE, id`).all();
  }

  function record(id: string, input: Record<string, unknown>) {
    return transaction(() => {
      const {vial} = details(id);
      const actor = field(input.actor, 'your name', 80);
      if (input.revision !== vial.revision) throw new RequestError(409, 'This vial changed. Review its current state before trying again.');
      if (typeof input.action !== 'string' || !Object.hasOwn(actionLabels, input.action)) throw new RequestError(400, 'Unknown vial action.');
      const action = input.action as VialAction;
      const conflict = custodyConflict(vial, action, actor);
      if (conflict) throw new RequestError(409, conflict);
      let {status, slot, volume, holder} = vial;
      let used: number | null = null;
      let experiment: string | null = null;
      if (action === 'checkout') {
        status = 'checked-out';
        holder = actor;
      } else {
        switch (action) {
          case 'usage':
            used = amount(input.amount, 'volume used', 0.01);
            if (used > volume) throw new RequestError(409, 'Volume used exceeds the remaining stock.');
            experiment = field(input.experiment, 'an experiment ID');
            volume = Math.max(0, Number((volume - used).toPrecision(12)));
            break;
          case 'return':
            slot = storageSlot(input.slot);
            if (occupied.get(slot)) throw new RequestError(409, `Slot ${slot} already contains a vial.`);
            status = 'stored';
            holder = null;
            break;
          case 'discard':
            used = volume;
            volume = 0;
            status = 'discarded';
            holder = null;
            break;
        }
      }
      update.run(slot, volume, status, holder, id);
      audit.run(id, action, actor, new Date().toISOString(), used, experiment, slot, volume);
      return details(id);
    });
  }

  function importCsv(input: Record<string, unknown>) {
    const actor = field(input.actor, 'your name', 80);
    if (typeof input.csv !== 'string') throw new RequestError(400, 'Choose a CSV file.');
    let rows: string[][];
    try {
      rows = parse(input.csv, {bom: true, skip_empty_lines: true, trim: true});
    } catch {
      throw new RequestError(400, 'Could not read the CSV. Check that each row matches the template.');
    }
    const header = rows.shift()?.map(value => value.toLowerCase());
    if (header?.join(',') !== csvColumns.join(',') || rows.length === 0) {
      throw new RequestError(400, 'Use the template headers and include at least one vial.');
    }
    return transaction(() => {
      rows.forEach(([id, name, target, lot, slot, volume], index) => {
        try {
          id = id.toUpperCase();
          if (!VIAL_PATTERN.test(id)) throw new RequestError(400, 'Use a unique vial ID with letters, numbers or hyphens.');
          const quantity = amount(volume === '' ? NaN : Number(volume), 'starting volume', 0);
          add({id, name: field(name, 'an antibody name'), target: field(target, 'a target'), lot: field(lot, 'a lot'), slot: storageSlot(slot), volume: quantity}, actor);
        } catch (error) {
          if (error instanceof RequestError) throw new RequestError(error.status, `CSV row ${index + 2}: ${error.message}`);
          throw error;
        }
      });
      return {count: rows.length};
    });
  }

  function readRun() {
    if (!simulation) throw new RequestError(404, 'Simulation inventory is unavailable.');
    return db.prepare('SELECT run_id,cursor,prompts,submitted FROM simulation_run WHERE singleton=1').get() as
      {run_id: string; cursor: number; prompts: string; submitted: string} | undefined;
  }

  function simulationState(): SimulationInventoryState {
    const run = readRun();
    return {runId: run?.run_id ?? null, prompts: JSON.parse(run?.prompts ?? '[]'), submitted: JSON.parse(run?.submitted ?? '[]')};
  }

  function resetSimulation() {
    return transaction(() => {
      readRun();
      db.exec('DELETE FROM inventory_events; DELETE FROM vials; DELETE FROM simulation_run;');
      createDemoInventory().forEach(vial => add(vial, 'LabTwin baseline'));
      const runId = randomUUID();
      db.prepare("INSERT INTO simulation_run VALUES(1,?,0,'[]','[]')").run(runId);
      return {runId};
    });
  }

  function syncSimulation(input: Record<string, unknown>) {
    return transaction(() => {
      const run = readRun();
      if (!run || run.run_id !== input.runId) throw new RequestError(409, 'Another LabTwin tab reset this inventory. Reset this tab to start a new run.');
      const start = input.start;
      const updates = input.updates as SimulationInventoryUpdate[];
      const prompts = input.prompts as SimulationInventoryPrompt[];
      if (typeof start !== 'number' || !Number.isSafeInteger(start) || start < 0 || start > run.cursor ||
          !Array.isArray(updates) || !Array.isArray(prompts) || updates.length > 250 || prompts.length > 10) {
        throw new RequestError(400, 'Invalid simulation inventory batch.');
      }
      if (start + updates.length < run.cursor) throw new RequestError(409, 'This inventory batch is out of date.');
      for (const entry of updates.slice(run.cursor - start)) {
        if (!entry || !Object.hasOwn(actionLabels, entry.action) || !getVial(entry.vialId)) {
          throw new RequestError(400, 'Invalid simulated vial action.');
        }
        const slot = storageSlot(entry.slot);
        const volume = amount(entry.volume, 'remaining volume', 0);
        const actor = field(entry.actor, 'an operator name', 80);
        const holder = entry.status === 'checked-out' ? field(entry.holder, 'a vial holder', 80) : null;
        if (!['stored', 'checked-out', 'discarded'].includes(entry.status)) throw new RequestError(400, 'Invalid simulated vial status.');
        update.run(slot, volume, entry.status, holder, entry.vialId);
        audit.run(entry.vialId, entry.action, actor, new Date().toISOString(), entry.amount, entry.experiment, slot, volume);
      }
      if (prompts.some(item => !item || !Number.isSafeInteger(item.id) || !getVial(item.vialId) || !Object.hasOwn(actionLabels, item.action))) {
        throw new RequestError(400, 'Invalid simulation operator prompt.');
      }
      const submitted: number[] = JSON.parse(run.submitted);
      const active = submitted.filter(id => prompts.some(prompt => prompt.id === id));
      const cursor = start + updates.length;
      db.prepare('UPDATE simulation_run SET cursor=?,prompts=?,submitted=? WHERE singleton=1').run(cursor, JSON.stringify(prompts), JSON.stringify(active));
      return {cursor, submitted: active};
    });
  }

  function confirmSimulation(input: Record<string, unknown>) {
    return transaction(() => {
      const state = simulationState();
      if (!state.runId || state.runId !== input.runId) throw new RequestError(409, 'The simulation restarted. Refresh the task and try again.');
      const prompt = state.prompts.find(item => item.id === input.id);
      if (!prompt) throw new RequestError(409, 'This task is no longer pending.');
      const error = prompt.rejection ? null : simulationActionError(prompt, input);
      if (error) throw new RequestError(400, error);
      if (!state.submitted.includes(prompt.id)) {
        state.submitted.push(prompt.id);
        db.prepare('UPDATE simulation_run SET submitted=? WHERE singleton=1').run(JSON.stringify(state.submitted));
      }
      return state;
    });
  }

  return {details, list, record, importCsv, simulationState, resetSimulation, syncSimulation, confirmSimulation, close: () => db.close()};

}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new RequestError(415, 'Expected JSON.');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new RequestError(413, 'File exceeds 1 MB.');
    chunks.push(chunk);
  }
  try {
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (input && typeof input === 'object' && !Array.isArray(input)) return input;
  } catch {
    // Return the same validation error for malformed JSON and non-object payloads.
  }
  throw new RequestError(400, 'Expected a JSON object.');
}

function phoneOrigin() {
  try {
    const configured = process.env.FRIDGE_PHONE_ORIGIN ?? readFileSync(resolve('data/fridge-phone-origin.txt'), 'utf8');
    const url = new URL(configured.trim());
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.origin;
  } catch {
    // Without an explicit Wi-Fi address, labels use the page's address.
  }
  return null;
}

export interface FridgeOptions {
  databasePath?: string;
  simulationDatabasePath?: string;
  seed?: boolean;
}

export function fridgeMiddleware(options: FridgeOptions = {}) {
  const pilotPath = resolve(options.databasePath ?? process.env.FRIDGE_DB ?? 'data/fridge.sqlite');
  const simulationPath = resolve(options.simulationDatabasePath ?? process.env.FRIDGE_SIMULATION_DB ?? 'data/simulation-fridge.sqlite');
  const seed = options.seed ?? process.env.FRIDGE_SEED !== 'empty';
  let store: ReturnType<typeof openFridge> | undefined;
  let simulationStore: ReturnType<typeof openFridge> | undefined;
  function connectedSimulation() {
    if (simulationStore) return simulationStore;
    const path = simulationPath;
    const pilot = pilotPath;
    const simFile = statSync(path, {throwIfNoEntry: false});
    const pilotFile = statSync(pilot, {throwIfNoEntry: false});
    if (pilot === path || (simFile && pilotFile && simFile.dev === pilotFile.dev && simFile.ino === pilotFile.ino)) {
      throw new RequestError(500, 'The pilot and simulation must use separate inventory databases.');
    }
    simulationStore = openFridge(path, true, true);
    return simulationStore;
  }
  function handle(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const pathname = req.url?.split('?')[0] ?? '';
    if (pathname !== '/api/fridge' && !pathname.startsWith('/api/fridge/')) return next();
    function send(status: number, body: unknown) {
      res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'});
      res.end(JSON.stringify(body));
    }
    async function dispatch() {
      if (req.method === 'GET' && pathname === '/api/fridge/label-origin') return send(200, {origin: phoneOrigin()});
      if (pathname.startsWith('/api/fridge/simulation/')) {
        const sim = connectedSimulation();
        const endpoint = pathname.slice('/api/fridge/simulation/'.length);
        if (req.method === 'GET' && endpoint === 'vials') return send(200, {vials: sim.list(), ...sim.simulationState()});
        if (req.method === 'GET' && /^vials\/[A-Z0-9-]{1,40}$/.test(endpoint)) return send(200, {...sim.details(endpoint.slice(6)), ...sim.simulationState()});
        if (req.method === 'POST' && endpoint === 'reset') {
          await readJson(req);
          return send(200, sim.resetSimulation());
        }
        if (req.method === 'POST' && endpoint === 'sync') return send(200, sim.syncSimulation(await readJson(req)));
        if (req.method === 'POST' && endpoint === 'confirm') return send(202, sim.confirmSimulation(await readJson(req)));
        throw new RequestError(404, 'Unknown simulation inventory endpoint.');
      }
      store ??= openFridge(pilotPath, seed);
      const match = /^\/api\/fridge\/vials\/([A-Z0-9-]{1,40})(\/actions)?$/.exec(pathname);
      if (req.method === 'GET' && pathname === '/api/fridge/vials') return send(200, {vials: store.list()});
      if (req.method === 'GET' && match && !match[2]) return send(200, store.details(match[1]));
      if (req.method === 'POST' && pathname === '/api/fridge/import') return send(201, store.importCsv(await readJson(req)));
      if (req.method === 'POST' && match?.[2]) return send(200, store.record(match[1], await readJson(req)));
      throw new RequestError(404, 'Unknown inventory endpoint.');
    }
    void dispatch().catch(error => {
      if (error instanceof RequestError) send(error.status, {error: error.message});
      else {
        console.error(error);
        send(500, {error: 'The inventory database is unavailable.'});
      }
    });
  }
  return {handle, close: () => {store?.close(); simulationStore?.close();}};
}
