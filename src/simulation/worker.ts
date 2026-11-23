import type {SimulationInventoryPrompt} from '../fridge/model';
import {LabSimulation, type Policy} from './engine';
import {runExperiment} from './experiment';
import type {ScenarioConfig} from './config';

type Command =
  | {type: 'reset'; policy: Policy; config: ScenarioConfig; inventoryUrl: string}
  | {type: 'advance'; seconds: number; autoResolve: boolean}
  | {type: 'resolve'; id: number; performed: boolean}
  | {type: 'compare'; config: ScenarioConfig}
  | {type: 'poll'};

let sim = new LabSimulation();
let inventoryUrl = '';
let runId: string | null = null;
let cursor = 0;
let lastPrompts = '[]';
let initialized = false;
let queue = Promise.resolve();
let tickQueued = false;
let pollQueued = false;

async function inventory<T>(endpoint: string, payload: object): Promise<T | null> {
  const response = await fetch(inventoryUrl + endpoint, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5000),
  });
  if (endpoint === 'reset' && [404, 405].includes(response.status)) return null;
  if (!response.headers.get('content-type')?.includes('application/json')) {
    if (endpoint === 'reset' && response.ok) return null;
    throw new Error('LabSim inventory API unavailable.');
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'LabSim inventory sync failed.');
  return data;
}

function publish(resetCompleted = false) {
  self.postMessage({type: 'snapshot', snapshot: sim.snapshot(), inventoryConnected: Boolean(runId), resetCompleted});
}

async function syncInventory(poll = false) {
  if (!runId) return false;
  const prompts: SimulationInventoryPrompt[] = sim.pending.map(action => ({
    id: action.id,
    vialId: action.vialId,
    action: action.kind,
    actor: sim.scientists.find(person => person.id === action.scientistId)!.name,
    experiment: action.experimentId,
    slot: action.kind === 'return' ? action.expected : sim.vials.find(vial => vial.id === action.vialId)!.recordedSlot,
    rejection: action.rejection,
  }));
  const signature = JSON.stringify(prompts);
  const changed = cursor !== sim.inventoryUpdates.length || signature !== lastPrompts;
  if (!poll && !changed) return false;
  const result = await inventory<{cursor: number; submitted: number[]}>('sync', {
    runId, start: cursor, updates: sim.inventoryUpdates.slice(cursor), prompts,
  });
  if (!result) throw new Error('LabSim inventory response was empty.');
  cursor = result.cursor;
  lastPrompts = signature;
  for (const id of result.submitted) sim.resolve(id, true);
  if (result.submitted.length) {
    await syncInventory();
    return true;
  }
  return changed;
}

async function handle(command: Command) {
  if (command.type === 'reset') {
    initialized = false;
    const next = new LabSimulation(command.policy, command.config.seed, command.config);
    inventoryUrl = command.inventoryUrl;
    const result = await inventory<{runId: string}>('reset', {});
    runId = result?.runId ?? null;
    sim = next;
    cursor = 0;
    lastPrompts = '[]';
    initialized = true;
    publish(true);
    return;
  }
  if (command.type === 'compare') {
    self.postMessage({type: 'comparison', results: runExperiment(command.config)});
    return;
  }
  if (!initialized) return;
  if (command.type === 'poll') {
    if (await syncInventory(true)) publish();
    return;
  }
  if (command.type === 'advance') sim.advance(command.seconds, command.autoResolve);
  if (command.type === 'resolve') {
    if (sim.pending.length) await syncInventory(true);
    sim.resolve(command.id, command.performed);
  }
  await syncInventory();
  publish();
}

function enqueue(command: Command) {
  queue = queue.then(() => handle(command)).catch(error => {
    self.postMessage({type: 'error', message: error instanceof Error ? error.message : 'Simulation failed', resetFailed: !initialized});
  }).finally(() => {
    if (command.type === 'advance') tickQueued = false;
    if (command.type === 'poll') pollQueued = false;
  });
}

self.onmessage = ({data}: MessageEvent<Command>) => {
  if (data.type === 'advance') {
    if (tickQueued) return;
    tickQueued = true;
  }
  enqueue(data);
};

setInterval(() => {
  if (initialized && runId && (sim.pending.length || cursor !== sim.inventoryUpdates.length || lastPrompts !== '[]') && !pollQueued) {
    pollQueued = true;
    enqueue({type: 'poll'});
  }
}, 750);
