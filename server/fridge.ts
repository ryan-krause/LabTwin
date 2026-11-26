import {mkdirSync, readFileSync, statSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {dirname, resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {parse} from 'csv-parse/sync';
import {
  actionLabels, createDemoInventory, custodyConflict, defaultStabilityForTemp,
  DEFAULT_PILOT_THAW_SECONDS, evaluateVialStability, simulationActionError, slotStorageTemp,
  SLOT_PATTERN, VIAL_PATTERN,
  type InventoryEvent, type ReagentFormat, type SimulationInventoryPrompt,
  type SimulationInventoryState, type SimulationInventoryUpdate, type StabilityAlertCode,
  type StorageTemp, type VialAction, type VialRecord,
} from '../src/fridge/model.js';

class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const coreCsvColumns = ['id', 'name', 'target', 'lot', 'slot', 'volume_ul'];
const extendedV2CsvColumns = [
  ...coreCsvColumns,
  'storage_temp', 'format', 'assay_volume_ul', 'max_rt_hours', 'max_freeze_thaw', 'prior_rt_hours', 'prior_freeze_thaw',
];
const extendedV3CsvColumns = [
  'id', 'name', 'target', 'vendor', 'lot', 'slot', 'volume_ul',
  'storage_temp', 'format', 'assay_volume_ul', 'max_rt_hours', 'max_freeze_thaw', 'prior_rt_hours', 'prior_freeze_thaw',
];
const validFormats = new Set<ReagentFormat>(['tandem-conjugate', 'conjugate', 'purified', 'purified-carrier-free']);
const validTemps = new Set<StorageTemp>(['4C', '-20C']);

const vialSelect = `
  id, name, target, vendor, lot, slot, volume, status, holder, revision,
  format, storage_temp AS storageTemp, initial_volume AS initialVolume, assay_volume AS assayVolume,
  max_rt_seconds AS maxRtSeconds, max_freeze_thaw AS maxFreezeThaw,
  rt_seconds AS rtSeconds, freeze_thaw_cycles AS freezeThawCycles, checked_out_at AS checkedOutAt
`;

function field(value: unknown, label: string, max = 100) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new RequestError(400, `Enter ${label} (up to ${max} characters).`);
  }
  return value.trim();
}

function amount(value: unknown, label: string, min: number, max = 1000000) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new RequestError(400, `Enter a valid ${label} in µL (minimum ${min}).`);
  }
  return value;
}

function nonNegNumber(value: unknown, label: string, min = 0, max = 1e9) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new RequestError(400, `Enter a valid ${label}.`);
  }
  return value;
}

function nonNegInt(value: unknown, label: string, max = 10000) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) {
    throw new RequestError(400, `Enter a valid ${label}.`);
  }
  return value;
}

function storageSlot(value: unknown) {
  const slot = field(value, 'a slot', 3).toUpperCase();
  if (!SLOT_PATTERN.test(slot)) throw new RequestError(400, 'Use a rack letter and position, such as A1 or B12.');
  return slot;
}

function parseAlerts(raw: unknown): StabilityAlertCode[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

interface RawEventRow {
  id: number;
  action: InventoryEvent['action'];
  actor: string;
  at: string;
  amount: number | null;
  experiment: string | null;
  slot: string;
  volume: number;
  rtDeltaSeconds: number | null;
  ftDelta: number | null;
  alerts: string | null;
}

function mapEvent(row: RawEventRow): InventoryEvent {
  return {
    id: row.id,
    action: row.action,
    actor: row.actor,
    at: row.at,
    amount: row.amount,
    experiment: row.experiment,
    slot: row.slot,
    volume: row.volume,
    rtDeltaSeconds: row.rtDeltaSeconds ?? null,
    ftDelta: row.ftDelta ?? null,
    alerts: parseAlerts(row.alerts),
  };
}

export interface OpenFridgeOptions {
  now?: () => Date;
  thawThresholdSeconds?: number;
}

export function openFridge(
  path = resolve(process.env.FRIDGE_DB ?? 'data/fridge.sqlite'),
  seed = process.env.FRIDGE_SEED !== 'empty',
  simulation = false,
  options: OpenFridgeOptions = {},
) {
  const clock = options.now ?? (() => new Date());
  const thawThresholdSeconds = options.thawThresholdSeconds ?? DEFAULT_PILOT_THAW_SECONDS;
  mkdirSync(dirname(path), {recursive: true});
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS vials (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, target TEXT NOT NULL, vendor TEXT NOT NULL DEFAULT '',
      lot TEXT NOT NULL, slot TEXT NOT NULL, volume REAL NOT NULL CHECK(volume >= 0),
      status TEXT NOT NULL CHECK(status IN ('stored','checked-out','discarded')),
      holder TEXT, revision INTEGER NOT NULL DEFAULT 0,
      format TEXT NOT NULL DEFAULT 'conjugate',
      storage_temp TEXT NOT NULL DEFAULT '4C' CHECK(storage_temp IN ('4C','-20C')),
      initial_volume REAL NOT NULL DEFAULT 500 CHECK(initial_volume >= 0),
      assay_volume REAL NOT NULL DEFAULT 25 CHECK(assay_volume > 0),
      max_rt_seconds REAL NOT NULL DEFAULT 86400 CHECK(max_rt_seconds > 0),
      max_freeze_thaw INTEGER NOT NULL DEFAULT 0 CHECK(max_freeze_thaw >= 0),
      rt_seconds REAL NOT NULL DEFAULT 0 CHECK(rt_seconds >= 0),
      freeze_thaw_cycles INTEGER NOT NULL DEFAULT 0 CHECK(freeze_thaw_cycles >= 0),
      checked_out_at TEXT,
      CHECK ((status = 'checked-out' AND holder IS NOT NULL) OR (status != 'checked-out' AND holder IS NULL))
    );

    CREATE TABLE IF NOT EXISTS inventory_events (
      id INTEGER PRIMARY KEY, vial_id TEXT NOT NULL REFERENCES vials(id), action TEXT NOT NULL,
      actor TEXT NOT NULL, at TEXT NOT NULL, amount REAL, experiment TEXT,
      slot TEXT NOT NULL, volume REAL NOT NULL,
      rt_delta_seconds REAL, ft_delta INTEGER, alerts TEXT
    );
  `);
  if (simulation) db.exec(`
    CREATE TABLE IF NOT EXISTS simulation_run (
      singleton INTEGER PRIMARY KEY CHECK(singleton=1), run_id TEXT NOT NULL,
      cursor INTEGER NOT NULL, prompts TEXT NOT NULL, submitted TEXT NOT NULL
    );
  `);
  else db.exec("CREATE UNIQUE INDEX IF NOT EXISTS one_vial_per_slot ON vials(slot) WHERE status = 'stored';");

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

  function ensureColumn(table: string, name: string, definition: string) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{name: string}>;
    if (!columns.some(col => col.name === name)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
    }
  }

  // Run schema migrations before preparing queries that reference v2/v3 columns.
  transaction(() => {
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
    if (version >= 3) return;
    if (version === 1) {
      ensureColumn('vials', 'format', "TEXT NOT NULL DEFAULT 'conjugate'");
      ensureColumn('vials', 'storage_temp', "TEXT NOT NULL DEFAULT '4C'");
      ensureColumn('vials', 'initial_volume', 'REAL NOT NULL DEFAULT 500');
      ensureColumn('vials', 'assay_volume', 'REAL NOT NULL DEFAULT 25');
      ensureColumn('vials', 'max_rt_seconds', 'REAL NOT NULL DEFAULT 86400');
      ensureColumn('vials', 'max_freeze_thaw', 'INTEGER NOT NULL DEFAULT 0');
      ensureColumn('vials', 'rt_seconds', 'REAL NOT NULL DEFAULT 0');
      ensureColumn('vials', 'freeze_thaw_cycles', 'INTEGER NOT NULL DEFAULT 0');
      ensureColumn('vials', 'checked_out_at', 'TEXT');
      ensureColumn('inventory_events', 'rt_delta_seconds', 'REAL');
      ensureColumn('inventory_events', 'ft_delta', 'INTEGER');
      ensureColumn('inventory_events', 'alerts', 'TEXT');
      db.exec('UPDATE vials SET initial_volume = volume WHERE initial_volume = 500 AND volume > 0');
    }
    if (version > 0 && version < 3) {
      ensureColumn('vials', 'vendor', "TEXT NOT NULL DEFAULT ''");
    }
    db.exec('PRAGMA user_version=3');
  });

  const get = db.prepare(`SELECT ${vialSelect} FROM vials WHERE id = ?`);
  const getVial = (id: string) => get.get(id) as VialRecord | undefined;
  const insert = db.prepare(`
    INSERT INTO vials(
      id, name, target, vendor, lot, slot, volume, status,
      format, storage_temp, initial_volume, assay_volume,
      max_rt_seconds, max_freeze_thaw, rt_seconds, freeze_thaw_cycles, checked_out_at
    ) VALUES(?,?,?,?,?,?,?,'stored',?,?,?,?,?,?,?,?,?)
  `);
  const audit = db.prepare(`
    INSERT INTO inventory_events(
      vial_id, action, actor, at, amount, experiment, slot, volume, rt_delta_seconds, ft_delta, alerts
    ) VALUES(?,?,?,?,?,?,?,?,?,?,?)
  `);
  const occupied = db.prepare("SELECT id FROM vials WHERE slot = ? AND status = 'stored'");
  const update = db.prepare(`
    UPDATE vials
    SET slot=?, volume=?, status=?, holder=?, rt_seconds=?, freeze_thaw_cycles=?, checked_out_at=?, revision=revision+1
    WHERE id=?
  `);

  type AddableVial = Pick<VialRecord, 'id' | 'name' | 'target' | 'lot' | 'slot' | 'volume'> &
    Partial<Pick<VialRecord, 'vendor' | 'format' | 'storageTemp' | 'initialVolume' | 'assayVolume' | 'maxRtSeconds' | 'maxFreezeThaw' | 'rtSeconds' | 'freezeThawCycles' | 'checkedOutAt'>>;

  function add(vial: AddableVial, actor: string) {
    if (getVial(vial.id)) throw new RequestError(409, `Vial ${vial.id} already exists.`);
    if (occupied.get(vial.slot)) throw new RequestError(409, `Slot ${vial.slot} already contains a vial.`);
    const vendor = vial.vendor?.trim() ?? '';
    const storageTemp = vial.storageTemp ?? slotStorageTemp(vial.slot);
    const defaults = defaultStabilityForTemp(storageTemp);
    const format = vial.format ?? defaults.format;
    const initialVolume = vial.initialVolume ?? vial.volume;
    const assayVolume = vial.assayVolume ?? defaults.assayVolume;
    const maxRtSeconds = vial.maxRtSeconds ?? defaults.maxRtSeconds;
    const maxFreezeThaw = vial.maxFreezeThaw ?? defaults.maxFreezeThaw;
    const rtSeconds = vial.rtSeconds ?? 0;
    const freezeThawCycles = vial.freezeThawCycles ?? 0;
    const checkedOutAt = vial.checkedOutAt ?? null;
    insert.run(
      vial.id, vial.name, vial.target, vendor, vial.lot, vial.slot, vial.volume,
      format, storageTemp, initialVolume, assayVolume,
      maxRtSeconds, maxFreezeThaw, rtSeconds, freezeThawCycles, checkedOutAt,
    );
    const evaluated = evaluateVialStability(
      {status: 'stored', slot: vial.slot, storageTemp, maxRtSeconds, maxFreezeThaw, rtSeconds, freezeThawCycles, checkedOutAt},
      {nowMs: clock().getTime()},
    );
    audit.run(
      vial.id, 'import', actor, clock().toISOString(), null, null, vial.slot, vial.volume,
      null, null, JSON.stringify(evaluated.alerts),
    );
  }

  transaction(() => {
    if (seed && !(db.prepare('SELECT 1 FROM vials LIMIT 1').get())) {
      createDemoInventory().forEach(vial => add(vial, 'Demo inventory'));
    }
  });

  function details(id: string) {
    const vial = getVial(id);
    if (!vial) throw new RequestError(404, `Vial ${id} was not found.`);
    const rows = db.prepare(`
      SELECT id, action, actor, at, amount, experiment, slot, volume,
             rt_delta_seconds AS rtDeltaSeconds, ft_delta AS ftDelta, alerts
      FROM inventory_events WHERE vial_id=? ORDER BY id DESC
    `).all(id) as unknown as RawEventRow[];
    return {vial, events: rows.map(mapEvent)};
  }

  function list() {
    return db.prepare(`SELECT ${vialSelect} FROM vials ORDER BY name COLLATE NOCASE, id`).all() as unknown as VialRecord[];
  }

  function record(id: string, input: Record<string, unknown>) {
    return transaction(() => {
      const now = clock();
      const nowIso = now.toISOString();
      const nowMs = now.getTime();
      const {vial} = details(id);
      const actor = field(input.actor, 'your name', 80);
      if (input.revision !== vial.revision) throw new RequestError(409, 'This vial changed. Review its current state before trying again.');
      if (typeof input.action !== 'string' || !Object.hasOwn(actionLabels, input.action)) throw new RequestError(400, 'Unknown vial action.');
      const action = input.action as VialAction;
      const before = evaluateVialStability(vial, {nowMs});
      const conflict = custodyConflict({...vial, quarantined: before.quarantined}, action, actor, {blockQuarantined: true});
      if (conflict) throw new RequestError(409, conflict);

      let {status, slot, volume, holder, rtSeconds, freezeThawCycles, checkedOutAt} = vial;
      let used: number | null = null;
      let experiment: string | null = null;
      let rtDeltaSeconds: number | null = null;
      let ftDelta: number | null = null;

      if (action === 'checkout') {
        status = 'checked-out';
        holder = actor;
        checkedOutAt = nowIso;
      } else {
        switch (action) {
          case 'usage':
            used = amount(input.amount, 'volume used', 0.01);
            if (used > volume) throw new RequestError(409, 'Volume used exceeds the remaining stock.');
            experiment = field(input.experiment, 'an experiment ID');
            volume = Math.max(0, Number((volume - used).toPrecision(12)));
            break;
          case 'return': {
            slot = storageSlot(input.slot);
            if (occupied.get(slot)) throw new RequestError(409, `Slot ${slot} already contains a vial.`);
            const elapsed = checkedOutAt ? Math.max(0, (nowMs - Date.parse(checkedOutAt)) / 1000) : 0;
            const deltaRt = Number(elapsed.toFixed(3));
            rtDeltaSeconds = deltaRt;
            rtSeconds = Number((rtSeconds + deltaRt).toFixed(3));
            const targetZone = slotStorageTemp(slot);
            if (targetZone === '-20C') {
              if (vial.maxFreezeThaw === 0 || elapsed >= thawThresholdSeconds) {
                ftDelta = 1;
                freezeThawCycles += 1;
              } else {
                ftDelta = 0;
              }
            } else {
              ftDelta = 0;
            }
            checkedOutAt = null;
            status = 'stored';
            holder = null;
            break;
          }
          case 'discard': {
            if (status === 'checked-out' && checkedOutAt) {
              const elapsed = Math.max(0, (nowMs - Date.parse(checkedOutAt)) / 1000);
              rtDeltaSeconds = Number(elapsed.toFixed(3));
              rtSeconds = Number((rtSeconds + rtDeltaSeconds).toFixed(3));
            }
            checkedOutAt = null;
            used = volume;
            volume = 0;
            status = 'discarded';
            holder = null;
            break;
          }
        }
      }

      const after = evaluateVialStability(
        {...vial, status, slot, rtSeconds, freezeThawCycles, checkedOutAt},
        {nowMs},
      );
      update.run(slot, volume, status, holder, rtSeconds, freezeThawCycles, checkedOutAt, id);
      audit.run(id, action, actor, nowIso, used, experiment, slot, volume, rtDeltaSeconds, ftDelta, JSON.stringify(after.alerts));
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
    const headerKey = header?.join(',');
    const isCore = headerKey === coreCsvColumns.join(',');
    const isExtendedV2 = headerKey === extendedV2CsvColumns.join(',');
    const isExtendedV3 = headerKey === extendedV3CsvColumns.join(',');
    const isExtended = isExtendedV2 || isExtendedV3;
    if ((!isCore && !isExtended) || rows.length === 0 || !header) {
      throw new RequestError(400, 'Use the template headers and include at least one vial.');
    }
    const col = new Map(header.map((name, idx) => [name, idx]));
    const cell = (row: string[], name: string) => {
      const idx = col.get(name);
      return idx === undefined ? undefined : row[idx];
    };
    return transaction(() => {
      rows.forEach((row, index) => {
        try {
          const rawId = cell(row, 'id');
          const rawName = cell(row, 'name');
          const rawTarget = cell(row, 'target');
          const rawVendor = cell(row, 'vendor');
          const rawLot = cell(row, 'lot');
          const rawSlot = cell(row, 'slot');
          const rawVolume = cell(row, 'volume_ul');
          const rawTemp = cell(row, 'storage_temp');
          const rawFormat = cell(row, 'format');
          const rawAssay = cell(row, 'assay_volume_ul');
          const rawMaxRt = cell(row, 'max_rt_hours');
          const rawMaxFt = cell(row, 'max_freeze_thaw');
          const rawPriorRt = cell(row, 'prior_rt_hours');
          const rawPriorFt = cell(row, 'prior_freeze_thaw');
          const id = (rawId ?? '').toUpperCase();
          if (!VIAL_PATTERN.test(id)) throw new RequestError(400, 'Use a unique vial ID with letters, numbers or hyphens.');
          const quantity = amount(rawVolume === '' || rawVolume === undefined ? NaN : Number(rawVolume), 'starting volume', 0);
          const slot = storageSlot(rawSlot);
          let storageTemp: StorageTemp = slotStorageTemp(slot);
          if (isExtended && rawTemp) {
            const normalized = rawTemp.toUpperCase().replace(/\s*°?C?$/, 'C') as StorageTemp;
            if (!validTemps.has(normalized)) throw new RequestError(400, 'Use 4C or -20C for storage_temp.');
            storageTemp = normalized;
          }
          const defaults = defaultStabilityForTemp(storageTemp);
          let format: ReagentFormat = defaults.format;
          if (isExtended && rawFormat) {
            const normalized = rawFormat.toLowerCase() as ReagentFormat;
            if (!validFormats.has(normalized)) throw new RequestError(400, 'Use tandem-conjugate, conjugate, purified, or purified-carrier-free for format.');
            format = normalized;
          }
          const assayVolume = isExtended && rawAssay ? amount(Number(rawAssay), 'assay volume', 0.01) : defaults.assayVolume;
          const maxRtSeconds = isExtended && rawMaxRt ? nonNegNumber(Number(rawMaxRt), 'max RT hours', 0.1, 8760) * 3600 : defaults.maxRtSeconds;
          const maxFreezeThaw = isExtended && rawMaxFt !== undefined && rawMaxFt !== '' ? nonNegInt(Number(rawMaxFt), 'max freeze-thaw cycles', 100) : defaults.maxFreezeThaw;
          const rtSeconds = isExtended && rawPriorRt ? nonNegNumber(Number(rawPriorRt), 'prior RT hours', 0, 8760) * 3600 : 0;
          const freezeThawCycles = isExtended && rawPriorFt ? nonNegInt(Number(rawPriorFt), 'prior freeze-thaw cycles', 100) : 0;
          const vendor = rawVendor ? field(rawVendor, 'a vendor') : '';

          add({
            id,
            name: field(rawName, 'an antibody name'),
            target: field(rawTarget, 'a target'),
            vendor,
            lot: field(rawLot, 'a lot'),
            slot,
            volume: quantity,
            initialVolume: quantity,
            storageTemp,
            format,
            assayVolume,
            maxRtSeconds,
            maxFreezeThaw,
            rtSeconds,
            freezeThawCycles,
          }, actor);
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
        const current = entry ? getVial(entry.vialId) : undefined;
        if (!entry || !Object.hasOwn(actionLabels, entry.action) || !current) {
          throw new RequestError(400, 'Invalid simulated vial action.');
        }
        const slot = storageSlot(entry.slot);
        const volume = amount(entry.volume, 'remaining volume', 0);
        const actor = field(entry.actor, 'an operator name', 80);
        const holder = entry.status === 'checked-out' ? field(entry.holder, 'a vial holder', 80) : null;
        if (!['stored', 'checked-out', 'discarded'].includes(entry.status)) throw new RequestError(400, 'Invalid simulated vial status.');
        const rtSeconds = entry.rtSeconds !== undefined ? nonNegNumber(entry.rtSeconds, 'cumulative RT seconds') : current.rtSeconds;
        const freezeThawCycles = entry.freezeThawCycles !== undefined ? nonNegInt(entry.freezeThawCycles, 'freeze-thaw cycles') : current.freezeThawCycles;
        const checkedOutAt = entry.checkedOutAt !== undefined
          ? (entry.checkedOutAt === null ? null : field(entry.checkedOutAt, 'checkout timestamp', 64))
          : (entry.status === 'checked-out' ? (current.checkedOutAt ?? clock().toISOString()) : null);
        const rtDeltaSeconds = entry.rtDeltaSeconds ?? null;
        const ftDelta = entry.ftDelta ?? null;
        const alerts = entry.alerts ?? evaluateVialStability(
          {...current, status: entry.status, slot, rtSeconds, freezeThawCycles, checkedOutAt},
          {nowMs: clock().getTime()},
        ).alerts;
        update.run(slot, volume, entry.status, holder, rtSeconds, freezeThawCycles, checkedOutAt, entry.vialId);
        audit.run(entry.vialId, entry.action, actor, clock().toISOString(), entry.amount, entry.experiment, slot, volume, rtDeltaSeconds, ftDelta, JSON.stringify(alerts));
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
