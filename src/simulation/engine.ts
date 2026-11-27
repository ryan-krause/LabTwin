import {
  createDemoInventory, custodyConflict, evaluateVialStability, parseSlot, slotStorageTemp,
  STORAGE_SLOTS,
  type ReagentFormat, type SimulationInventoryUpdate, type SimulationSchedule,
  type StabilityEvaluation, type StorageTemp, type VialAction,
} from '../fridge/model';
import {reserveDeparture} from './traffic';
import {aisleRoute, distance, specimenRoute, BAY_WORKSTATIONS, BENCHES, FRIDGE, INSTRUMENT, WASTE, CHEMISTRY_WASTE, type Point, type SpecimenStop} from './layout';
export {BENCHES, FRIDGE, INSTRUMENT} from './layout';
export type {Point} from './layout';
import {DEFAULT_CONFIG, validateConfig, type ScenarioConfig} from './config';
import {createSpecimens, SPECIMEN_EQUIPMENT, SPECIMEN_EXPERIMENTS, SPECIMEN_FRIDGE, HISTOLOGY, SLIDE_RACK, DISPOSITION_QUARANTINE, ANTIBODY_WORKFLOW_STEPS, QUARANTINE_WORKFLOW_STEPS, type ExperimentRequest, type AntibodyTarget, type Specimen, type SpecimenEquipment, type EquipmentUse} from './specimens';

export type Stage = 'idle' | 'walking' | 'searching' | 'operator' | 'preparing' | 'queued' | 'processing' | 'returning';

export interface Vial {
  id: string;
  name: string;
  target: string;
  vendor: string;
  leadTimeDays: number;
  lot: string;
  slot: string;
  actualSlot: string;
  recordedSlot: string;
  volume: number;
  recordedVolume: number;
  initialVolume: number;
  assayVolume: number;
  format: ReagentFormat;
  storageTemp: StorageTemp;
  maxRtSeconds: number;
  maxFreezeThaw: number;
  rtSeconds: number;
  recordedRtSeconds: number;
  freezeThawCycles: number;
  recordedFreezeThawCycles: number;
  removedAt: number | null;
  recordedCheckedOutAt: number | null;
  physicalStability: StabilityEvaluation;
  recordedStability: StabilityEvaluation;
  location: string;
  recordedLocation: string;
  holder: string | null;
  reservedBy: string | null;
}

export interface Scientist { id: string; name: string; role: string; color: string; bay?: number; requestId?: string; specimenId?: string; stage: Stage; task: string; vialId: string | null; position: Point; from: Point; destination: Point; route: Point[]; travelStart: number; travelEnd: number; experiments: number }
export interface CustodyEvent { id: number; time: number; actor: string; vialId: string | null; action: string; recorded: boolean }
export interface OperatorAction { id: number; scientistId: string; vialId: string; kind: VialAction; expected: string; experimentId: string; amount: number; rejection: string | null }
export interface Snapshot {
  time: number; config: ScenarioConfig; misplacedReturns: number; operatorSeconds: number;
  scientists: Scientist[]; vials: Vial[]; specimens: Specimen[]; requests: ExperimentRequest[];
  histologyReagentBatches: number; histologyWasteBatches: number; antibodyStockouts: number;
  specimenEquipment: Record<SpecimenEquipment, EquipmentUse>; events: CustodyEvent[]; pending: OperatorAction[];
  completed: number; searches: number; searchSeconds: number; queueSeconds: number;
  scans: number; skipped: number; rejected: number; discarded: number; accuracy: number;
  activeWarnings: number; activeAlarms: number; physicalAlarms: number; falseAlarms: number;
  quarantinedVials: number; quarantineDisposed: number; compromisedAssays: number;
  lowVolumeSkips: number; abortedPlates: number;
  schedule: SimulationSchedule;
  instrument: string[]; instrumentQueue: string[]; fridgeQueue: string[];
}
interface Scheduled { time: number; order: number; kind: string; scientistId: string }

function positionOnRoute(route: Point[], fraction: number): Point {
  const lengths = route.slice(1).map((end, i) => distance(route[i], end));
  let remaining = lengths.reduce((total, length) => total + length, 0) * fraction;
  for (const [i, length] of lengths.entries()) {
    if (remaining <= length) {
      const [x, z] = route[i];
      const [nextX, nextZ] = route[i + 1];
      return [x + (nextX - x) * remaining / length, z + (nextZ - z) * remaining / length];
    }
    remaining -= length;
  }
  return route[route.length - 1];
}

const SPECIMEN_RATE_KEYS = {
  'Flow cytometry': 'flowArrivalRate', ddPCR: 'ddpcrArrivalRate', Microscopy: 'microscopyArrivalRate', [HISTOLOGY]: 'histologyArrivalRate',
} as const;
const ANTIBODY_TARGETS: AntibodyTarget[] = ['CD3', 'CD19', 'CD4'];

/** The rendering layer never advances or mutates this model. All time is simulated seconds. */
export class LabSimulation {
  time = 0; scientists: Scientist[]; vials: Vial[]; events: CustodyEvent[] = []; pending: OperatorAction[] = [];
  private histologyReagentBatches = 2;
  private histologyWasteBatches = 0;
  private requests: ExperimentRequest[] = [];
  private antibodyStockouts = 0;
  private specimens = createSpecimens();
  private specimenEquipment: Record<SpecimenEquipment, EquipmentUse> = {
    centrifuge: {active: null, queue: []}, 'centrifuge-2': {active: null, queue: []}, 'flow-analyzer': {active: null, queue: []},
    ddpcr: {active: null, queue: []}, scope: {active: null, queue: []}, 'image-review': {active: null, queue: []},
    'chem-hood': {active: null, queue: []}, 'external-scan': {active: null, queue: []},
  };
  private centrifugeAssignments = new Map<string, SpecimenEquipment>();
  private specimenStep = new Map<string, number>();
  private physicalRtAlarmed = new Set<string>();
  private recordedRtAlarmed = new Set<string>();
  private abortedRequests = new Set<string>();
  private physicallyShortVials = new Set<string>();
  readonly inventoryUpdates: SimulationInventoryUpdate[] = [];
  completed = 0; searches = 0; searchSeconds = 0; queueSeconds = 0; scans = 0; rejected = 0; skipped = 0; discarded = 0;
  quarantineDisposed = 0; compromisedAssays = 0; lowVolumeSkips = 0; abortedPlates = 0;
  instrument: string[] = []; instrumentQueue: string[] = []; fridgeQueue: string[] = [];
  private fridge: string | null = null; private agenda: Scheduled[] = []; private order = 0; private sequence = 0; private seed: number; readonly config: ScenarioConfig; misplacedReturns = 0; operatorSeconds = 0;
  private waitingSince = new Map<string, number>();

  constructor(seed = 42, config: ScenarioConfig = DEFAULT_CONFIG) {
    this.seed = seed; this.config = validateConfig({...config, seed});
    this.scientists = ['Maya Chen', 'Alex Rivera', 'Sam Okafor'].map((name, i) => ({id: `s${i}`, name, role: ['Research scientist', 'Research associate', 'Senior scientist'][i], color: ['#ce7e43', '#4d8ba8', '#9c73a1'][i], stage: 'idle', task: 'Available for experiment requests', vialId: null, position: BENCHES[i], from: BENCHES[i], destination: BENCHES[i], route: [], travelStart: 0, travelEnd: 0, experiments: 0}));
    const bayStaff = [
      {id: 's3', name: 'Priya Shah', role: 'Research associate', color: '#477d66'},
      {id: 's4', name: 'Jordan Lee', role: 'Research technician', color: '#576f9a'},
    ];
    for (const [index, staff] of bayStaff.entries()) {
      const position = BAY_WORKSTATIONS[index].desk;
      this.scientists.push({
        ...staff, bay: index + 1, stage: 'idle', task: 'Available for experiment requests',
        vialId: null, position, from: position, destination: position, route: [],
        travelStart: 0, travelEnd: 0, experiments: 0,
      });
    }
    this.vials = createDemoInventory().map(v => {
      const base: Vial = {
        id: v.id, name: v.name, target: v.target, vendor: v.vendor, leadTimeDays: v.leadTimeDays, lot: v.lot, slot: v.slot,
        actualSlot: v.slot, recordedSlot: v.slot,
        volume: v.volume, recordedVolume: v.volume,
        initialVolume: v.initialVolume, assayVolume: v.assayVolume,
        format: v.format, storageTemp: v.storageTemp,
        maxRtSeconds: v.maxRtSeconds, maxFreezeThaw: v.maxFreezeThaw,
        rtSeconds: v.rtSeconds, recordedRtSeconds: v.rtSeconds,
        freezeThawCycles: v.freezeThawCycles, recordedFreezeThawCycles: v.freezeThawCycles,
        removedAt: null, recordedCheckedOutAt: null,
        location: 'fridge', recordedLocation: 'fridge', holder: null, reservedBy: null,
        physicalStability: {severity: 'ok', alerts: [], effectiveRtSeconds: 0, rtFraction: 0, ftFraction: v.maxFreezeThaw > 0 ? 0 : null, wrongZone: false, quarantined: false},
        recordedStability: {severity: 'ok', alerts: [], effectiveRtSeconds: 0, rtFraction: 0, ftFraction: v.maxFreezeThaw > 0 ? 0 : null, wrongZone: false, quarantined: false},
      };
      this.refreshStability(base);
      return base;
    });
    for (const stream of [...ANTIBODY_TARGETS, ...Object.keys(SPECIMEN_RATE_KEYS), DISPOSITION_QUARANTINE] as (AntibodyTarget | Specimen['experiment'] | typeof DISPOSITION_QUARANTINE)[]) {
      this.scheduleArrival(stream);
    }
    this.log('System', null, `Scenario initialized · seed ${seed}`, true);
  }

  private evalPhysical(v: Vial): StabilityEvaluation {
    const status = v.location === 'fridge' ? 'stored' : v.location === 'discarded' ? 'discarded' : 'checked-out';
    const activeOutSeconds = v.removedAt !== null ? Math.max(0, this.time - v.removedAt) : 0;
    return evaluateVialStability({
      status, slot: v.actualSlot, storageTemp: v.storageTemp,
      maxRtSeconds: v.maxRtSeconds, maxFreezeThaw: v.maxFreezeThaw,
      rtSeconds: v.rtSeconds, freezeThawCycles: v.freezeThawCycles, checkedOutAt: null,
    }, {activeOutSeconds, warnFraction: this.config.rtWarningFraction});
  }

  private evalRecorded(v: Vial): StabilityEvaluation {
    const status = v.recordedLocation === 'fridge' ? 'stored' : v.recordedLocation === 'discarded' ? 'discarded' : 'checked-out';
    const activeOutSeconds = v.recordedCheckedOutAt !== null ? Math.max(0, this.time - v.recordedCheckedOutAt) : 0;
    return evaluateVialStability({
      status, slot: v.recordedSlot, storageTemp: v.storageTemp,
      maxRtSeconds: v.maxRtSeconds, maxFreezeThaw: v.maxFreezeThaw,
      rtSeconds: v.recordedRtSeconds, freezeThawCycles: v.recordedFreezeThawCycles, checkedOutAt: null,
    }, {activeOutSeconds, warnFraction: this.config.rtWarningFraction});
  }

  private refreshStability(v: Vial) {
    v.physicalStability = this.evalPhysical(v);
    v.recordedStability = this.evalRecorded(v);
  }

  private requiredPlateVolume(v: Vial) {
    return Math.max(v.assayVolume, this.config.plateRequiredVolume);
  }

  private isVialUsable(v: Vial) {
    if (v.location === 'discarded' || this.physicallyShortVials.has(v.id)) return false;
    if (this.config.blockAlarmedVials && this.evalRecorded(v).quarantined) return false;
    if (this.config.checkVolumeBeforePlate) {
      return v.recordedVolume >= this.requiredPlateVolume(v);
    }
    return v.volume > 0;
  }

  // Keyed draws keep scientist/task randomness independent of event ordering.
  private draw(key: string) { let h = this.seed >>> 0; for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619) >>> 0; h = Math.imul(h ^ (h >>> 16), 2246822507) >>> 0; return ((h ^ (h >>> 13)) >>> 0) / 4294967296; }
  private taskDraw(s: Scientist, kind: string) { return this.draw(`${s.id}:${s.experiments}:${kind}`); }
  private schedule(delay: number, kind: string, scientistId: string) { this.agenda.push({time: this.time + delay, order: ++this.order, kind, scientistId}); this.agenda.sort((a, b) => a.time - b.time || a.order - b.order); }
  private log(actor: string, vialId: string | null, action: string, recorded: boolean) { this.events.push({id: ++this.sequence, time: this.time, actor, vialId, action, recorded}); }
  private vial(s: Scientist) { return this.vials.find(v => v.id === s.vialId)!; }
  private bench(s: Scientist) { return BENCHES[this.scientists.indexOf(s)]; }
  private walk(s: Scientist, to: Point, next: string, route = aisleRoute(s.position, to)) {
    s.stage = 'walking';
    s.from = [...s.position];
    s.destination = [...to];
    s.route = route;
    const routeLength = s.route.slice(1).reduce((total, point, i) => total + distance(s.route[i], point), 0);
    const duration = routeLength * 2.5 + 3;
    const walks = this.scientists.filter(other => other !== s && other.stage === 'walking');
    s.travelStart = reserveDeparture(this.time, s.route, duration, walks);
    s.travelEnd = s.travelStart + duration;
    this.schedule(s.travelEnd - this.time, next, s.id);
  }

  private acquireFridge(s: Scientist) {
    if (this.fridge) { s.stage = 'queued'; s.task = 'Waiting for fridge access'; this.fridgeQueue.push(s.id); s.position = [FRIDGE[0], FRIDGE[1] + this.fridgeQueue.length * .65]; this.waitingSince.set(s.id, this.time); return; }
    s.position = [...FRIDGE];
    const isQuarantine = this.activeRequest(s).kind === 'quarantine';
    this.fridge = s.id; s.stage = 'searching'; s.task = `${isQuarantine ? 'Finding quarantined' : 'Finding'} ${this.vial(s).name} · ${this.vial(s).recordedSlot}`; this.searches++;
    const c = this.config; const [min, max] = [c.qrSearchMin, c.qrSearchMax]; const duration = min + this.taskDraw(s, 'search') * (max - min) + (this.vial(s).actualSlot !== this.vial(s).recordedSlot ? c.misplacedSearchSeconds : 0); this.searchSeconds += duration; this.schedule(duration, 'found', s.id);
  }
  private releaseFridge() { this.fridge = null; const id = this.fridgeQueue.shift(); if (id) { this.queueSeconds += this.time - (this.waitingSince.get(id) ?? this.time); this.waitingSince.delete(id); this.acquireFridge(this.scientists.find(s => s.id === id)!); } }
  private request(s: Scientist, kind: OperatorAction['kind']) {
    s.stage = 'operator'; s.task = `Opening ${kind === 'usage' ? 'phone app' : `${kind} scanner`}`;
    const duration = kind === 'usage' ? this.config.appSeconds : this.config.scanSeconds; this.operatorSeconds += duration; this.schedule(duration, `prompt-${kind}`, s.id);
  }
  private recordedCustody(v: Vial): Pick<SimulationInventoryUpdate, 'status' | 'holder'> {
    if (v.recordedLocation === 'fridge') return {status: 'stored', holder: null};
    if (v.recordedLocation === 'discarded') return {status: 'discarded', holder: null};
    return {status: 'checked-out', holder: this.scientists.find(person => person.id === v.recordedLocation)!.name};
  }
  private recordInventory(s: Scientist, action: VialAction, previousVolume: number, rtDeltaSeconds: number | null = null, ftDelta: number | null = null) {
    const v = this.vial(s);
    const rec = this.evalRecorded(v);
    this.inventoryUpdates.push({
      vialId: v.id, action, actor: s.name, ...this.recordedCustody(v),
      slot: v.recordedSlot, volume: v.recordedVolume,
      amount: action === 'usage' || action === 'discard' ? Number((previousVolume - v.recordedVolume).toPrecision(12)) : null,
      experiment: action === 'usage' ? this.experimentId(s) : null,
      rtSeconds: Number(rec.effectiveRtSeconds.toFixed(3)),
      freezeThawCycles: v.recordedFreezeThawCycles,
      checkedOutAt: null,
      rtDeltaSeconds,
      ftDelta,
      alerts: rec.alerts,
    });
  }
  private activeRequest(s: Scientist) { return this.requests.find(request => request.id === s.requestId)!; }
  private experimentId(s: Scientist) { return this.activeRequest(s).id; }
  private setRequestStep(s: Scientist, step: number) { this.activeRequest(s).step = step; }
  private inventoryRejection(s: Scientist, kind: VialAction) {
    const v = this.vial(s);
    const rec = this.evalRecorded(v);
    const conflict = custodyConflict({...this.recordedCustody(v), volume: v.recordedVolume, quarantined: rec.quarantined}, kind, s.name, {blockQuarantined: this.config.blockAlarmedVials});
    if (conflict) return conflict;
    if (kind === 'usage' && v.recordedVolume < this.requiredPlateVolume(v)) return 'Volume used exceeds the recorded stock.';
    if (kind === 'return' && this.vials.some(other => other.id !== v.id && other.recordedLocation === 'fridge' && other.recordedSlot === v.actualSlot)) {
      return `Slot ${v.actualSlot} is occupied in the inventory record.`;
    }
    return null;
  }
  resolve(actionId: number, performed: boolean) {
    const action = this.pending.find(a => a.id === actionId); if (!action) return;
    this.pending = this.pending.filter(a => a.id !== actionId); const s = this.scientists.find(s => s.id === action.scientistId)!; const v = this.vial(s);
    const rejection = performed ? this.inventoryRejection(s, action.kind) : null;
    if (rejection) {
      this.rejected++;
      this.log(s.name, v.id, `Inventory rejected ${action.kind} · ${rejection}`, false);
    } else if (!performed) {
      this.skipped++;
      this.log(s.name, v.id, `${action.kind} update skipped`, false);
    } else {
      this.scans++;
      const previousVolume = v.recordedVolume;
      let rtDeltaSeconds: number | null = null;
      let ftDelta: number | null = null;
      if (action.kind === 'checkout') {
        v.recordedLocation = s.id;
        v.recordedCheckedOutAt = this.time;
        const remaining = v.maxRtSeconds - v.recordedRtSeconds;
        if (remaining > 0 && !this.recordedRtAlarmed.has(v.id)) {
          this.schedule(remaining, 'recorded-rt-alarm', v.id);
        }
      }
      if (action.kind === 'usage') {
        const used = this.requiredPlateVolume(v);
        v.recordedVolume = Math.max(0, Number((v.recordedVolume - used).toPrecision(12)));
      }
      if (action.kind === 'return') {
        const elapsed = v.recordedCheckedOutAt !== null ? Math.max(0, this.time - v.recordedCheckedOutAt) : 0;
        rtDeltaSeconds = Number(elapsed.toFixed(3));
        v.recordedRtSeconds = Number((v.recordedRtSeconds + rtDeltaSeconds).toFixed(3));
        v.recordedCheckedOutAt = null;
        v.recordedLocation = 'fridge';
        v.recordedSlot = v.actualSlot;
        const targetZone = slotStorageTemp(v.recordedSlot);
        if (targetZone === '-20C') {
          if (v.maxFreezeThaw === 0 || elapsed >= this.config.thawThresholdSeconds) {
            ftDelta = 1;
            v.recordedFreezeThawCycles += 1;
          } else {
            ftDelta = 0;
          }
        } else {
          ftDelta = 0;
        }
        const recAfter = this.evalRecorded(v);
        if (recAfter.alerts.includes('freeze-prohibited')) {
          this.log(s.name, v.id, `Stability alarm · freeze-prohibited vial returned to ${v.recordedSlot} (−20 °C)`, true);
        } else if (recAfter.alerts.includes('ft-exceeded')) {
          this.log(s.name, v.id, `Stability alarm · freeze-thaw limit exceeded (${v.recordedFreezeThawCycles}/${v.maxFreezeThaw})`, true);
        } else if (recAfter.alerts.includes('rt-exceeded') && !this.recordedRtAlarmed.has(v.id)) {
          this.recordedRtAlarmed.add(v.id);
          this.log(s.name, v.id, `Stability alarm · cumulative RT exposure limit exceeded`, true);
        }
      }
      if (action.kind === 'discard') {
        if (v.recordedCheckedOutAt !== null) {
          const elapsed = Math.max(0, this.time - v.recordedCheckedOutAt);
          rtDeltaSeconds = Number(elapsed.toFixed(3));
          v.recordedRtSeconds = Number((v.recordedRtSeconds + rtDeltaSeconds).toFixed(3));
          v.recordedCheckedOutAt = null;
        }
        v.recordedLocation = 'discarded'; v.recordedVolume = 0;
      }
      this.refreshStability(v);
      this.recordInventory(s, action.kind, previousVolume, rtDeltaSeconds, ftDelta);
      this.log(s.name, v.id, `Fridge app · ${action.kind} recorded`, true);
    }
    this.continueAfterAction(s, action.kind);
  }
  private continueAfterAction(s: Scientist, kind: OperatorAction['kind']) {
    if (kind === 'checkout') this.takeToBench(s);
    else if (kind === 'usage') {
      if (this.config.benchReturnDelaySeconds > 0 && this.vial(s).volume > 0) {
        s.stage = 'preparing';
        s.task = 'Vial sitting on bench before return';
        this.schedule(this.config.benchReturnDelaySeconds, 'return-delay', s.id);
      } else {
        this.returnMaterial(s);
      }
    } else this.finish(s);
  }
  private takeToBench(s: Scientist) { this.setRequestStep(s, 2); this.releaseFridge(); s.task = 'Carrying antibody to bench'; this.walk(s, this.bench(s), 'bench'); }
  private beginProcessing(s: Scientist) { this.setRequestStep(s, 3); this.instrument.push(s.id); s.stage = 'processing'; s.task = 'Plate reader · 96-well assay in progress'; this.log(s.name, s.vialId, 'Assay started · plate reader slot acquired', true); this.schedule(this.config.processingSeconds, 'processed', s.id); }
  private returnMaterial(s: Scientist) { this.setRequestStep(s, 5); s.task = this.vial(s).volume === 0 ? 'Taking empty vial to waste' : 'Returning antibody to storage'; const closestWaste = distance(s.position, WASTE) <= distance(s.position, CHEMISTRY_WASTE) ? WASTE : CHEMISTRY_WASTE; this.walk(s, this.vial(s).volume === 0 ? closestWaste : FRIDGE, 'returned'); }
  private finish(s: Scientist) {
    const request = this.activeRequest(s);
    request.completedAt = this.time;
    request.step = request.kind === 'quarantine' ? QUARANTINE_WORKFLOW_STEPS.length : ANTIBODY_WORKFLOW_STEPS.length;
    s.requestId = undefined;
    const v = this.vial(s);
    v.reservedBy = null;
    s.vialId = null;
    if (request.kind === 'antibody') {
      if (this.abortedRequests.has(request.id)) {
        s.task = 'Returning to bench after aborted 96-well plate';
      } else {
        s.experiments++;
        this.completed++;
        s.task = 'Documenting experiment';
      }
    } else {
      s.task = 'Returning to bench after quarantine disposal';
    }
    this.walk(s, this.bench(s), 'finished');
    this.dispatchRequests();
  }
  private walkSpecimen(s: Scientist, bay: number, from: SpecimenStop, to: SpecimenStop, event: string) {
    const route = specimenRoute(bay, from, to);
    this.walk(s, route[route.length - 1], event, route);
  }

  private startSpecimenEquipment(s: Scientist, instrument: SpecimenEquipment) {
    const state = this.specimenEquipment[instrument];
    const {name, seconds} = SPECIMEN_EQUIPMENT[instrument];
    const specimen = this.specimens.find(item => item.id === s.specimenId)!;
    if (state.active) {
      state.queue.push(s.id);
      s.stage = 'queued';
      s.task = `Waiting for ${name}`;
      this.log(s.name, specimen.id, s.task, false);
      return;
    }
    state.active = s.id;
    if (instrument === 'chem-hood') {
      this.histologyReagentBatches--;
      this.markSpecimenStockouts(HISTOLOGY);
    }
    specimen.location = name;
    s.stage = 'processing';
    s.task = `${name} · in use`;
    this.log(s.name, specimen.id, `${name} started`, true);
    this.schedule(seconds, 'specimen-equipment-done', s.id);
  }

  private scheduleArrival(stream: AntibodyTarget | Specimen['experiment'] | typeof DISPOSITION_QUARANTINE) {
    if (stream === DISPOSITION_QUARANTINE) {
      if (this.config.quarantineDispositionPerDay > 0) this.schedule(86400 / this.config.quarantineDispositionPerDay, 'request-arrival', stream);
      return;
    }
    const rate = ANTIBODY_TARGETS.includes(stream as AntibodyTarget)
      ? this.config.antibodyArrivalRate : this.config[SPECIMEN_RATE_KEYS[stream as Specimen['experiment']]];
    if (rate > 0) this.schedule(3600 / rate, 'request-arrival', stream);
  }

  private receiveRequest(stream: AntibodyTarget | Specimen['experiment'] | typeof DISPOSITION_QUARANTINE) {
    if (stream === DISPOSITION_QUARANTINE) {
      for (const v of this.vials) this.refreshStability(v);
      const pendingIds = new Set(this.requests.filter(r => r.kind === 'quarantine' && r.completedAt === null && r.vialId).map(r => r.vialId!));
      const quarantined = this.vials.filter(v => v.location === 'fridge' && v.recordedStability.quarantined && !pendingIds.has(v.id));
      if (quarantined.length === 0) {
        this.log('System', null, `${DISPOSITION_QUARANTINE} check · no quarantined vials in fridge`, true);
        return;
      }
      for (const v of quarantined) {
        const request: ExperimentRequest = {
          id: `REQ-${String(this.requests.length + 1).padStart(3, '0')}`,
          kind: 'quarantine', experiment: DISPOSITION_QUARANTINE, target: null, vialId: v.id,
          specimenId: null, stockout: false, arrivedAt: this.time, technicianId: null, assignedAt: null, completedAt: null, step: 0,
        };
        this.requests.push(request);
        this.log('System', v.id, `${request.id} arrived · ${DISPOSITION_QUARANTINE} · ${v.name}`, true);
      }
      this.dispatchRequests();
      return;
    }
    const lifecycle = {
      id: `REQ-${String(this.requests.length + 1).padStart(3, '0')}`, specimenId: null, stockout: false,
      arrivedAt: this.time, technicianId: null, assignedAt: null, completedAt: null, step: 0,
    };
    const request: ExperimentRequest = ANTIBODY_TARGETS.includes(stream as AntibodyTarget)
      ? {...lifecycle, kind: 'antibody', experiment: 'Antibody assay', target: stream as AntibodyTarget, vialId: null}
      : {...lifecycle, kind: 'specimen', experiment: stream as Specimen['experiment'], target: null, vialId: null};
    this.requests.push(request);
    this.log('System', null, `${request.id} arrived · ${request.experiment}${request.target ? ` · Anti-${request.target}` : ''}`, true);
    this.dispatchRequests();
  }

  private dispatchRequests() {
    for (const experiment of Object.keys(SPECIMEN_RATE_KEYS) as Specimen['experiment'][]) this.markSpecimenStockouts(experiment);
    for (const request of this.requests) {
      if (request.kind === 'antibody' && request.technicianId === null && !request.stockout &&
        !this.vials.some(v => v.target === request.target && this.isVialUsable(v))) {
        request.stockout = true;
        this.antibodyStockouts++;
        const hasPartial = this.vials.some(v => v.target === request.target && v.location !== 'discarded' && v.recordedVolume > 0 && (!this.config.blockAlarmedVials || !this.evalRecorded(v).quarantined));
        if (this.config.checkVolumeBeforePlate && hasPartial) {
          this.log('System', null, `Pre-plate volume check blocked ${request.id} · no Anti-${request.target} vial has ≥ ${this.config.plateRequiredVolume} µL for 96-well plate`, true);
        }
      }
      if (request.kind === 'quarantine' && request.technicianId === null && request.completedAt === null) {
        const v = this.vials.find(item => item.id === request.vialId);
        if (!v || v.location === 'discarded') {
          request.completedAt = this.time;
          request.step = QUARANTINE_WORKFLOW_STEPS.length;
        }
      }
    }
    for (const scientist of this.scientists) {
      if (scientist.stage === 'idle') this.assignNextRequest(scientist);
    }
  }

  // One arrival-ordered queue, with eligibility and material availability checked at assignment.
  private assignNextRequest(s: Scientist) {
    const request = this.requests.find(item => item.technicianId === null && item.completedAt === null && !item.stockout && (
      s.bay !== undefined
        ? item.kind === 'specimen' && this.specimens.some(sample => sample.experiment === item.experiment && sample.status === 'ready' && sample.remaining > 0)
        : (
          (item.kind === 'antibody' && this.vials.some(v => v.target === item.target && v.location === 'fridge' && !v.reservedBy && this.isVialUsable(v))) ||
          (item.kind === 'quarantine' && this.vials.some(v => v.id === item.vialId && v.location === 'fridge' && !v.reservedBy))
        )
    ));
    if (!request) { s.task = 'Available for experiment requests'; return; }
    request.technicianId = s.id;
    request.assignedAt = this.time;
    s.requestId = request.id;
    if (request.kind === 'antibody') {
      if (this.config.checkVolumeBeforePlate) {
        const insufficient = this.vials.filter(v =>
          v.target === request.target && v.location === 'fridge' && !v.reservedBy &&
          v.recordedVolume > 0 && v.recordedVolume < this.requiredPlateVolume(v) &&
          (!this.config.blockAlarmedVials || !this.evalRecorded(v).quarantined),
        );
        for (const shortVial of insufficient) {
          this.lowVolumeSkips++;
          this.log(s.name, shortVial.id, `Pre-plate volume check · skipped ${shortVial.id} (${shortVial.recordedVolume} µL < ${this.requiredPlateVolume(shortVial)} µL for 96-well plate)`, true);
        }
      }
      const candidates = this.vials.filter(v => v.target === request.target && v.location === 'fridge' && !v.reservedBy && this.isVialUsable(v));
      const vial = candidates.find(v => !parseSlot(v.slot)?.backup) ?? candidates[0]!;
      const required = this.requiredPlateVolume(vial);
      request.vialId = vial.id;
      vial.reservedBy = s.id;
      s.vialId = vial.id;
      this.setRequestStep(s, 1);
      s.task = `Retrieve ${vial.name}`;
      this.log(
        s.name, vial.id,
        this.config.checkVolumeBeforePlate
          ? `${request.id} assigned · volume check passed (${vial.recordedVolume} µL ≥ ${required} µL for 96-well plate)`
          : `${request.id} assigned · ${required} µL required for 96-well plate`,
        true,
      );
      this.walk(s, FRIDGE, 'fridge');
    } else if (request.kind === 'quarantine') {
      const vial = this.vials.find(v => v.id === request.vialId)!;
      vial.reservedBy = s.id;
      s.vialId = vial.id;
      s.task = `Retrieve quarantined ${vial.name}`;
      this.log(s.name, vial.id, `${request.id} assigned · ${DISPOSITION_QUARANTINE}`, true);
      this.walk(s, FRIDGE, 'fridge');
    } else {
      const specimen = this.specimens.find(item => item.experiment === request.experiment && item.status === 'ready' && item.remaining > 0)!;
      request.specimenId = specimen.id;
      specimen.status = 'in progress';
      s.specimenId = specimen.id;
      this.specimenStep.set(s.id, 0);
      s.task = `Registering ${specimen.id} at inventory`;
      this.log(s.name, specimen.id, `${request.id} assigned`, true);
      this.walkSpecimen(s, s.bay!, 'desk', 'inventory', 'specimen-accession');
    }
  }

  private markSpecimenStockouts(experiment: Specimen['experiment']) {
    const hasMaterial = this.specimens.some(item => item.experiment === experiment && item.remaining > 0);
    const hasReagents = experiment !== HISTOLOGY || this.histologyReagentBatches > 0;
    if (hasMaterial && hasReagents) return;
    for (const request of this.requests) {
      if (request.kind === 'specimen' && request.experiment === experiment && request.technicianId === null) request.stockout = true;
    }
  }

  private handleBayWork(s: Scientist, bay: number, kind: string) {
    if (kind === 'specimen-start') {
      s.stage = 'idle';
      this.dispatchRequests();
      return;
    }
    const specimen = this.specimens.find(item => item.id === s.specimenId)!;
    const request = this.activeRequest(s);
    const workflow = SPECIMEN_EXPERIMENTS[specimen.experiment];
    const histology = specimen.experiment === HISTOLOGY;
    const storageId = histology ? SLIDE_RACK : SPECIMEN_FRIDGE;
    const storage: SpecimenStop = histology ? 'chem-prep-worktop' : 'fridge';
    const preparation: SpecimenStop = histology ? 'chem-prep-worktop' : 'cabinet';
    const step = this.specimenStep.get(s.id)!;
    const instrument = this.centrifugeAssignments.get(s.id) ?? workflow[step];
    switch (kind) {
      case 'specimen-accession':
        request.step++;
        this.log(s.name, specimen.id, `Barcode registered at inventory · ${specimen.experiment}`, true);
        s.task = `Retrieving ${specimen.id} · ${storageId} / ${specimen.slot}`;
        this.walkSpecimen(s, bay, 'inventory', storage, 'specimen-checkout');
        break;
      case 'specimen-checkout':
        request.step++;
        specimen.location = s.id;
        specimen.holder = s.id;
        this.log(s.name, specimen.id, `Checked out from ${storageId} / ${specimen.slot}`, true);
        if (histology) {
          this.handleBayWork(s, bay, 'specimen-prep');
        } else {
          s.task = `Carrying ${specimen.id} to Bay ${bay}`;
          this.walkSpecimen(s, bay, storage, preparation, 'specimen-prep');
        }
        break;
      case 'specimen-prep':
        s.stage = 'preparing';
        s.task = histology ? `Staging ${specimen.id} at chemistry worktop` : `Bay ${bay} · preparing ${specimen.id}`;
        this.schedule(this.config.preparationSeconds, 'specimen-prepared', s.id);
        break;
      case 'specimen-prepared': {
        request.step++;
        let station = instrument;
        if (instrument === 'centrifuge') {
          const assignments = [...this.centrifugeAssignments.values()];
          if (assignments.includes('centrifuge') && !assignments.includes('centrifuge-2')) station = 'centrifuge-2';
          this.centrifugeAssignments.set(s.id, station);
        }
        s.task = `Taking ${specimen.id} to ${SPECIMEN_EQUIPMENT[station].name}`;
        this.walkSpecimen(s, bay, preparation, station, 'specimen-equipment');
        break;
      }
      case 'specimen-equipment':
        this.startSpecimenEquipment(s, instrument);
        break;
      case 'specimen-equipment-done': {
        request.step++;
        const state = this.specimenEquipment[instrument];
        this.log(s.name, specimen.id, `${SPECIMEN_EQUIPMENT[instrument].name} finished`, true);
        if (instrument === 'chem-hood') {
          this.histologyWasteBatches++;
          this.log(s.name, specimen.id, 'Chemical waste logged at fume hood', true);
        }
        state.active = null;
        this.centrifugeAssignments.delete(s.id);
        const waiting = state.queue.shift();
        if (waiting) this.startSpecimenEquipment(this.scientists.find(person => person.id === waiting)!, instrument);
        specimen.location = s.id;
        const next = workflow[step + 1];
        this.specimenStep.set(s.id, step + 1);
        s.task = next ? `Taking ${specimen.id} to ${SPECIMEN_EQUIPMENT[next].name}` : `Returning ${specimen.id} to ${storageId}`;
        this.walkSpecimen(s, bay, instrument, next ?? storage, next ? 'specimen-equipment' : 'specimen-return');
        break;
      }
      case 'specimen-return':
        request.step++;
        request.completedAt = this.time;
        specimen.location = storageId;
        specimen.holder = null;
        specimen.status = 'archived';
        specimen.remaining = 0;
        this.markSpecimenStockouts(specimen.experiment);
        s.requestId = undefined;
        s.specimenId = undefined;
        this.specimenStep.delete(s.id);
        s.experiments++;
        this.log(s.name, specimen.id, `Returned to ${storageId} / ${specimen.slot} · ${specimen.experiment} complete`, true);
        s.task = 'Returning to the bay workbench';
        this.walkSpecimen(s, bay, storage, 'desk', 'specimen-start');
        break;
    }
  }

  private handle(e: Scheduled) {
    if (e.kind === 'request-arrival') {
      const stream = e.scientistId as AntibodyTarget | Specimen['experiment'] | typeof DISPOSITION_QUARANTINE;
      this.receiveRequest(stream);
      this.scheduleArrival(stream);
      return;
    }
    if (e.kind === 'physical-rt-alarm' || e.kind === 'recorded-rt-alarm') {
      const v = this.vials.find(item => item.id === e.scientistId);
      if (!v) return;
      this.refreshStability(v);
      if (e.kind === 'physical-rt-alarm' && v.removedAt !== null && v.physicalStability.alerts.includes('rt-exceeded') && !this.physicalRtAlarmed.has(v.id)) {
        this.physicalRtAlarmed.add(v.id);
        this.log('System', v.id, 'Physical thermal alarm · cumulative room-temp limit exceeded', false);
      }
      if (e.kind === 'recorded-rt-alarm' && v.recordedCheckedOutAt !== null && v.recordedStability.alerts.includes('rt-exceeded') && !this.recordedRtAlarmed.has(v.id)) {
        this.recordedRtAlarmed.add(v.id);
        this.log('System', v.id, 'Stability alarm · cumulative room-temp limit exceeded', true);
      }
      return;
    }
    const s = this.scientists.find(s => s.id === e.scientistId)!;
    if (s.stage === 'walking') s.position = [...s.destination];
    if (s.bay !== undefined) { this.handleBayWork(s, s.bay, e.kind); return; }
    if (e.kind.startsWith('prompt-')) {
      const kind = e.kind.slice(7) as OperatorAction['kind'];
      const v = this.vial(s);
      s.task = `Awaiting ${kind === 'usage' ? 'phone app update' : `${kind} scan`}`;
      this.pending.push({
        id: ++this.sequence, scientistId: s.id, vialId: s.vialId!, kind,
        expected: kind === 'return' ? v.actualSlot : s.vialId!,
        experimentId: this.experimentId(s), amount: this.requiredPlateVolume(v),
        rejection: this.inventoryRejection(s, kind),
      });
      return;
    }
    switch (e.kind) {
      case 'fridge': this.acquireFridge(s); break;
      case 'found': {
        const v = this.vial(s);
        v.location = s.id; v.holder = s.id; v.removedAt = this.time;
        if (this.activeRequest(s).kind === 'quarantine') {
          this.refreshStability(v);
          this.log(s.name, v.id, `Removed quarantined vial from fridge · slot ${v.actualSlot}`, false);
          this.setRequestStep(s, 1);
          this.releaseFridge();
          s.task = `Taking quarantined ${v.name} to waste`;
          const closestWaste = distance(s.position, WASTE) <= distance(s.position, CHEMISTRY_WASTE) ? WASTE : CHEMISTRY_WASTE;
          this.walk(s, closestWaste, 'quarantine-disposed');
          break;
        }
        const remaining = v.maxRtSeconds - v.rtSeconds;
        if (remaining > 0 && !this.physicalRtAlarmed.has(v.id)) {
          this.schedule(remaining, 'physical-rt-alarm', v.id);
        }
        this.refreshStability(v);
        this.log(s.name, v.id, `Retrieved from fridge · slot ${v.actualSlot}`, false);
        this.request(s, 'checkout'); break;
      }
      case 'quarantine-disposed': {
        const v = this.vial(s);
        const elapsed = v.removedAt !== null ? Math.max(0, this.time - v.removedAt) : 0;
        v.rtSeconds = Number((v.rtSeconds + elapsed).toFixed(3));
        v.removedAt = null;
        const disposedVolume = v.volume;
        v.volume = 0;
        v.location = 'discarded';
        v.holder = null;
        this.discarded++;
        this.quarantineDisposed++;
        this.refreshStability(v);
        this.setRequestStep(s, 2);
        this.log(s.name, v.id, `Quarantined vial physically discarded (${disposedVolume} µL)`, false);
        this.request(s, 'discard');
        break;
      }
      case 'bench': {
        const v = this.vial(s);
        const required = this.requiredPlateVolume(v);
        if (v.volume < required) {
          this.abortedPlates++;
          this.abortedRequests.add(this.activeRequest(s).id);
          this.physicallyShortVials.add(v.id);
          this.log(s.name, v.id, `96-well plate aborted · ${v.id} has only ${v.volume} µL (< ${required} µL required; recorded ${v.recordedVolume} µL)`, false);
          this.returnMaterial(s);
          break;
        }
        s.stage = 'preparing'; s.task = 'Preparing 96-well plate at bench'; this.schedule(this.config.preparationSeconds, 'prepared', s.id); break;
      }
      case 'prepared': s.task = 'Taking 96-well plate to reader'; this.walk(s, INSTRUMENT, 'reader'); break;
      case 'reader': if (this.instrument.length < this.config.readerCapacity) this.beginProcessing(s); else { s.stage = 'queued'; s.task = 'Queued for plate reader'; this.instrumentQueue.push(s.id); this.waitingSince.set(s.id, this.time); } break;
      case 'processed': {
        this.setRequestStep(s, 4);
        this.instrument = this.instrument.filter(id => id !== s.id); const next = this.instrumentQueue.shift(); if (next) { this.queueSeconds += this.time - (this.waitingSince.get(next) ?? this.time); this.waitingSince.delete(next); this.beginProcessing(this.scientists.find(s => s.id === next)!); }
        const v = this.vial(s);
        this.refreshStability(v);
        if (v.physicalStability.quarantined) {
          this.compromisedAssays++;
          this.log(s.name, v.id, 'Compromised assay · vial had exceeded physical stability limits', false);
        }
        const used = this.requiredPlateVolume(v);
        v.volume = Math.max(0, Number((v.volume - used).toPrecision(12)));
        this.log(s.name, v.id, `Experiment used ${used} µL (96-well plate) · ${v.volume} µL remaining`, false);
        this.request(s, 'usage'); break;
      }
      case 'return-delay':
        this.returnMaterial(s);
        break;
      case 'returned': {
        const v = this.vial(s);
        const elapsed = v.removedAt !== null ? Math.max(0, this.time - v.removedAt) : 0;
        v.rtSeconds = Number((v.rtSeconds + elapsed).toFixed(3));
        v.removedAt = null;
        if (v.volume > 0) {
          const occupied = new Set(this.vials.filter(other => other.id !== v.id && other.location === 'fridge').map(other => other.actualSlot));
          const wrong = this.taskDraw(s, 'return') < this.config.misplacedReturnProbability;
          const alternatives = STORAGE_SLOTS.filter(slot => slot !== v.slot && !occupied.has(slot));
          if (wrong || occupied.has(v.slot)) {
            const home = parseSlot(v.slot);
            const sameBox = home ? alternatives.filter(slot => parseSlot(slot)?.boxKey === home.boxKey) : [];
            const sameZoneOtherBox = home ? alternatives.filter(slot => {
              const p = parseSlot(slot);
              return p !== null && p.boxKey !== home.boxKey && p.storageTemp === home.storageTemp;
            }) : [];
            const wrongZone = home ? alternatives.filter(slot => parseSlot(slot)?.storageTemp !== home.storageTemp) : [];
            const tier = this.taskDraw(s, 'return-tier');
            const pool =
              tier < 0.65 ? (sameBox.length ? sameBox : sameZoneOtherBox.length ? sameZoneOtherBox : alternatives) :
              tier < 0.90 ? (sameZoneOtherBox.length ? sameZoneOtherBox : sameBox.length ? sameBox : alternatives) :
              (wrongZone.length ? wrongZone : alternatives);
            v.actualSlot = pool[Math.floor(this.taskDraw(s, 'return-slot') * pool.length)] ?? v.slot;
          } else {
            v.actualSlot = v.slot;
          }
          if (v.actualSlot !== v.slot) this.misplacedReturns++;
          const targetZone = slotStorageTemp(v.actualSlot);
          if (targetZone === '-20C') {
            if (v.maxFreezeThaw === 0) {
              v.freezeThawCycles += 1;
              this.log(s.name, v.id, `Physical thermal alarm · 4 °C conjugate frozen in ${v.actualSlot}`, false);
            } else if (elapsed >= this.config.thawThresholdSeconds) {
              v.freezeThawCycles += 1;
              if (v.freezeThawCycles > v.maxFreezeThaw) {
                this.log(s.name, v.id, `Physical thermal alarm · freeze-thaw limit exceeded (${v.freezeThawCycles}/${v.maxFreezeThaw})`, false);
              }
            }
          }
        }
        v.location = v.volume === 0 ? 'discarded' : 'fridge'; v.holder = null;
        if (v.volume === 0) this.discarded++;
        this.refreshStability(v);
        this.log(s.name, v.id, v.volume === 0 ? 'Empty vial physically discarded' : `Vial physically returned · slot ${v.actualSlot}`, false);
        this.request(s, v.volume === 0 ? 'discard' : 'return'); break;
      }
      case 'finished': s.stage = 'idle'; this.dispatchRequests(); break;
    }
  }

  advance(seconds: number, autoResolve = false, compliance = this.config.qrCompliance) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Advance requires nonnegative finite seconds');
    if (autoResolve) for (const action of [...this.pending]) this.resolve(action.id, this.taskDraw(this.scientists.find(s => s.id === action.scientistId)!, `confirm-${action.kind}`) < compliance);
    const end = this.time + seconds;
    while (this.agenda.length && this.agenda[0].time <= end) {
      const event = this.agenda.shift()!;
      this.time = event.time;
      this.handle(event);
      if (autoResolve) {
        for (const action of [...this.pending]) this.resolve(action.id, this.taskDraw(this.scientists.find(s => s.id === action.scientistId)!, `confirm-${action.kind}`) < compliance);
      }
    }
    this.time = end;
  }

  upcomingSchedule(): SimulationSchedule {
    const horizonDays = this.config.scheduleHorizonDays;
    const futurePerTarget = Math.floor(this.config.antibodyArrivalRate * 24 * horizonDays);
    const targets = ANTIBODY_TARGETS.map(target => {
      const queued = this.requests.filter(r =>
        r.kind === 'antibody' && r.target === target && r.completedAt === null && !r.stockout,
      ).length;
      const scheduledAssays = queued + futurePerTarget;
      return {
        target,
        scheduledAssays,
        requiredVolumeUl: this.config.plateRequiredVolume,
        assaysPerDay: Number((scheduledAssays / horizonDays).toFixed(2)),
      };
    });
    return {
      simTimeSeconds: this.time,
      horizonDays,
      plateRequiredVolume: this.config.plateRequiredVolume,
      targets,
    };
  }

  snapshot(): Snapshot {
    for (const v of this.vials) this.refreshStability(v);
    const accuracy = this.vials.filter(v => v.location === v.recordedLocation && v.volume === v.recordedVolume && (v.location !== 'fridge' || v.actualSlot === v.recordedSlot)).length / this.vials.length;
    const activeWarnings = this.vials.filter(v => v.recordedLocation !== 'discarded' && v.recordedStability.severity === 'warning').length;
    const activeAlarms = this.vials.filter(v => v.recordedStability.quarantined).length;
    const physicalAlarms = this.vials.filter(v => v.physicalStability.quarantined).length;
    const falseAlarms = this.vials.filter(v => v.recordedStability.quarantined && !v.physicalStability.quarantined).length;
    const quarantinedVials = activeAlarms;
    const scientists = this.scientists.map(s => {
      let position: Point = [...s.position];
      if (s.stage === 'walking') {
        const t = Math.min(1, Math.max(0, (this.time - s.travelStart) / (s.travelEnd - s.travelStart)));
        position = s.route.length > 1 ? positionOnRoute(s.route, t) : position;
      }
      return {...s, position};
    });
    return structuredClone({
      time: this.time, config: this.config, misplacedReturns: this.misplacedReturns, operatorSeconds: this.operatorSeconds,
      scientists, vials: this.vials, specimens: this.specimens, requests: this.requests,
      histologyReagentBatches: this.histologyReagentBatches, histologyWasteBatches: this.histologyWasteBatches,
      antibodyStockouts: this.antibodyStockouts, specimenEquipment: this.specimenEquipment,
      events: this.events, pending: this.pending, completed: this.completed,
      searches: this.searches, searchSeconds: this.searchSeconds, queueSeconds: this.queueSeconds,
      scans: this.scans, skipped: this.skipped, rejected: this.rejected, discarded: this.discarded, accuracy,
      activeWarnings, activeAlarms, physicalAlarms, falseAlarms, quarantinedVials, quarantineDisposed: this.quarantineDisposed, compromisedAssays: this.compromisedAssays,
      lowVolumeSkips: this.lowVolumeSkips, abortedPlates: this.abortedPlates,
      schedule: this.upcomingSchedule(),
      instrument: this.instrument, instrumentQueue: this.instrumentQueue, fridgeQueue: this.fridgeQueue,
    });
  }
}
