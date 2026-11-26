export const FRIDGE_ID = 'FRIDGE-01';
export const SLOT_PATTERN = /^[A-Z][1-9][0-9]?$/;
export const VIAL_PATTERN = /^[A-Z0-9][A-Z0-9-]{0,39}$/;

export type VialStatus = 'stored' | 'checked-out' | 'discarded';
export type VialAction = 'checkout' | 'usage' | 'return' | 'discard';
export type StorageTemp = '4C' | '-20C';
export type ReagentFormat = 'tandem-conjugate' | 'conjugate' | 'purified' | 'purified-carrier-free';
export type StabilitySeverity = 'ok' | 'warning' | 'alarm';
export type StabilityAlertCode =
  | 'rt-warning'
  | 'rt-exceeded'
  | 'ft-warning'
  | 'ft-exceeded'
  | 'freeze-prohibited'
  | 'wrong-temp-zone';

export const DEFAULT_RT_WARNING_FRACTION = 0.75;
export const DEFAULT_PILOT_THAW_SECONDS = 300;
export const FREEZER_RACKS = new Set(['C', 'E']);

export function slotStorageTemp(slot: string): StorageTemp {
  return FREEZER_RACKS.has(slot.trim().toUpperCase()[0] ?? '') ? '-20C' : '4C';
}

export function storageTempLabel(temp: StorageTemp): string {
  return temp === '-20C' ? '−20 °C freezer' : '4 °C fridge';
}

export function storageTempShort(temp: StorageTemp): string {
  return temp === '-20C' ? '−20 °C' : '4 °C';
}

export const formatLabels: Record<ReagentFormat, string> = {
  'tandem-conjugate': 'Tandem conjugate (flow)',
  conjugate: 'Fluorochrome conjugate (flow)',
  purified: 'Purified IgG',
  'purified-carrier-free': 'Purified IgG (carrier-free)',
};

export const alertLabels: Record<StabilityAlertCode, string> = {
  'rt-warning': 'Approaching room-temp exposure limit',
  'rt-exceeded': 'Room-temp exposure limit exceeded',
  'ft-warning': 'Approaching freeze-thaw cycle limit',
  'ft-exceeded': 'Freeze-thaw cycle limit exceeded',
  'freeze-prohibited': 'Freeze-prohibited conjugate frozen',
  'wrong-temp-zone': 'Stored in wrong temperature zone',
};

export interface VialStabilityFields {
  format: ReagentFormat;
  storageTemp: StorageTemp;
  initialVolume: number;
  assayVolume: number;
  maxRtSeconds: number;
  maxFreezeThaw: number;
  rtSeconds: number;
  freezeThawCycles: number;
  checkedOutAt: string | null;
}

export interface VialRecord extends VialStabilityFields {
  id: string;
  name: string;
  target: string;
  vendor: string;
  lot: string;
  slot: string;
  volume: number;
  status: VialStatus;
  holder: string | null;
  revision: number;
}

export interface StabilityEvaluation {
  severity: StabilitySeverity;
  alerts: StabilityAlertCode[];
  effectiveRtSeconds: number;
  rtFraction: number;
  ftFraction: number | null;
  wrongZone: boolean;
  quarantined: boolean;
}

export function defaultStabilityForTemp(storageTemp: StorageTemp): Pick<VialStabilityFields, 'format' | 'storageTemp' | 'assayVolume' | 'maxRtSeconds' | 'maxFreezeThaw'> {
  return storageTemp === '-20C'
    ? {format: 'purified', storageTemp: '-20C', assayVolume: 20, maxRtSeconds: 24 * 3600, maxFreezeThaw: 5}
    : {format: 'conjugate', storageTemp: '4C', assayVolume: 5, maxRtSeconds: 24 * 3600, maxFreezeThaw: 0};
}

export function evaluateVialStability(
  vial: Pick<VialRecord, 'status' | 'slot' | 'storageTemp' | 'maxRtSeconds' | 'maxFreezeThaw' | 'rtSeconds' | 'freezeThawCycles' | 'checkedOutAt'>,
  options: {nowMs?: number; activeOutSeconds?: number; warnFraction?: number} = {},
): StabilityEvaluation {
  const warnFraction = options.warnFraction ?? DEFAULT_RT_WARNING_FRACTION;
  let activeOutSeconds = options.activeOutSeconds;
  if (activeOutSeconds === undefined) {
    if (vial.status === 'checked-out' && vial.checkedOutAt) {
      const parsed = Date.parse(vial.checkedOutAt);
      const nowMs = options.nowMs ?? Date.now();
      activeOutSeconds = Number.isFinite(parsed) ? Math.max(0, (nowMs - parsed) / 1000) : 0;
    } else {
      activeOutSeconds = 0;
    }
  }
  const effectiveRtSeconds = Math.max(0, vial.rtSeconds + Math.max(0, activeOutSeconds));
  const rtFraction = vial.maxRtSeconds > 0 ? effectiveRtSeconds / vial.maxRtSeconds : 0;
  const ftFraction = vial.maxFreezeThaw > 0 ? vial.freezeThawCycles / vial.maxFreezeThaw : null;
  const wrongZone = vial.status === 'stored' && slotStorageTemp(vial.slot) !== vial.storageTemp;

  const alerts: StabilityAlertCode[] = [];
  let alarm = false;
  let warning = false;

  if (vial.maxRtSeconds > 0) {
    if (effectiveRtSeconds >= vial.maxRtSeconds) {
      alerts.push('rt-exceeded');
      alarm = true;
    } else if (effectiveRtSeconds >= vial.maxRtSeconds * warnFraction) {
      alerts.push('rt-warning');
      warning = true;
    }
  }

  if (vial.maxFreezeThaw === 0) {
    if (vial.freezeThawCycles > 0 || (wrongZone && slotStorageTemp(vial.slot) === '-20C')) {
      alerts.push('freeze-prohibited');
      alarm = true;
    }
  } else {
    if (vial.freezeThawCycles > vial.maxFreezeThaw) {
      alerts.push('ft-exceeded');
      alarm = true;
    } else if (vial.freezeThawCycles >= Math.max(1, vial.maxFreezeThaw - 1)) {
      alerts.push('ft-warning');
      warning = true;
    }
  }

  if (wrongZone && !alerts.includes('freeze-prohibited')) {
    alerts.push('wrong-temp-zone');
    warning = true;
  }

  const severity: StabilitySeverity = alarm ? 'alarm' : warning ? 'warning' : 'ok';
  return {
    severity,
    alerts,
    effectiveRtSeconds,
    rtFraction,
    ftFraction,
    wrongZone,
    quarantined: alarm && vial.status !== 'discarded',
  };
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  if (hours === 0) return `${minutes}m`;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

export interface ActionDetails {
  amount?: number;
  experiment?: string;
  slot?: string;
}

export interface InventoryEvent {
  id: number;
  action: VialAction | 'import';
  actor: string;
  at: string;
  amount: number | null;
  experiment: string | null;
  slot: string;
  volume: number;
  rtDeltaSeconds: number | null;
  ftDelta: number | null;
  alerts: StabilityAlertCode[];
}

export const actionLabels: Record<VialAction, string> = {
  checkout: 'Check out',
  usage: 'Log experiment use',
  return: 'Check in',
  discard: 'Discard vial',
};

export const statusLabels: Record<VialStatus, string> = {
  stored: 'In fridge', 'checked-out': 'Checked out', discarded: 'Discarded',
};

export function createDemoInventory(): VialRecord[] {
  const specs: Array<{
    id: string; name: string; target: string; vendor: string; lot: string; slot: string;
    format: ReagentFormat; storageTemp: StorageTemp; volume: number; assayVolume: number;
    maxRtHours: number; maxFreezeThaw: number;
  }> = [
    // Rack A (4 °C): Tandem fluorochrome conjugates — DO NOT FREEZE, strict 8h cumulative RT
    {id: 'AB-001', name: 'Anti-CD3 PE-Cy7', target: 'CD3', vendor: 'BioLegend', lot: 'LT-240', slot: 'A1', format: 'tandem-conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-002', name: 'Anti-CD19 APC-Cy7', target: 'CD19', vendor: 'BD Biosciences', lot: 'LT-241', slot: 'A2', format: 'tandem-conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-003', name: 'Anti-CD4 PE-Cy7', target: 'CD4', vendor: 'Thermo Fisher (eBioscience)', lot: 'LT-242', slot: 'A3', format: 'tandem-conjugate', storageTemp: '4C', volume: 125, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    // Rack B (4 °C): Standard fluorochrome conjugates — DO NOT FREEZE, 24h cumulative RT
    {id: 'AB-004', name: 'Anti-CD3 FITC', target: 'CD3', vendor: 'BioLegend', lot: 'LT-243', slot: 'B1', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-005', name: 'Anti-CD19 APC', target: 'CD19', vendor: 'Miltenyi Biotec', lot: 'LT-244', slot: 'B2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-006', name: 'Anti-CD4 FITC', target: 'CD4', vendor: 'BD Biosciences', lot: 'LT-245', slot: 'B3', format: 'conjugate', storageTemp: '4C', volume: 2000, assayVolume: 20, maxRtHours: 24, maxFreezeThaw: 0},
    // Rack C (−20 °C): Purified functional-grade stocks — freeze-thaw tracked
    {id: 'AB-007', name: 'Anti-CD3 Purified', target: 'CD3', vendor: 'Bio X Cell', lot: 'LT-246', slot: 'C1', format: 'purified-carrier-free', storageTemp: '-20C', volume: 200, assayVolume: 20, maxRtHours: 16, maxFreezeThaw: 3},
    {id: 'AB-008', name: 'Anti-CD19 Purified', target: 'CD19', vendor: 'Abcam', lot: 'LT-247', slot: 'C2', format: 'purified', storageTemp: '-20C', volume: 500, assayVolume: 25, maxRtHours: 24, maxFreezeThaw: 5},
    {id: 'AB-009', name: 'Anti-CD4 Purified', target: 'CD4', vendor: 'R&D Systems', lot: 'LT-248', slot: 'C3', format: 'purified', storageTemp: '-20C', volume: 200, assayVolume: 20, maxRtHours: 24, maxFreezeThaw: 5},
  ];
  return specs.map(spec => ({
    id: spec.id,
    name: spec.name,
    target: spec.target,
    vendor: spec.vendor,
    lot: spec.lot,
    slot: spec.slot,
    volume: spec.volume,
    initialVolume: spec.volume,
    assayVolume: spec.assayVolume,
    format: spec.format,
    storageTemp: spec.storageTemp,
    maxRtSeconds: spec.maxRtHours * 3600,
    maxFreezeThaw: spec.maxFreezeThaw,
    rtSeconds: 0,
    freezeThawCycles: 0,
    checkedOutAt: null,
    status: 'stored',
    holder: null,
    revision: 0,
  }));
}

export function vialIdFromCode(text: string) {
  let id = text.trim();
  try {
    const link = new URL(id);
    if (!['http:', 'https:'].includes(link.protocol) || !link.pathname.endsWith('/fridge.html')) return null;
    id = link.searchParams.get('vial') ?? '';
  } catch {
    // Raw vial IDs also work when the URL on a printed label has changed.
  }
  id = id.toUpperCase();
  return VIAL_PATTERN.test(id) ? id : null;
}

export type FridgeMode = 'simulation' | 'pilot';

export function isLoopback(url: URL) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

export function fridgeMode(url: URL): FridgeMode {
  const mode = url.searchParams.get('mode');
  if (mode === 'simulation' || mode === 'pilot') return mode;
  // The original Wi-Fi pilot labels link to the bare page on a LAN address.
  return isLoopback(url) ? 'simulation' : 'pilot';
}

export function vialUrl(id: string, base = window.location.href) {
  const url = new URL('./fridge.html', base);
  url.searchParams.set('mode', fridgeMode(new URL(base)));
  url.searchParams.set('vial', id);
  return url.href;
}

export function vialLabelTarget(id: string, base: string, phoneOrigin: string | null, rehearsal = false) {
  const page = new URL(base);
  const url = new URL(vialUrl(id, base));
  if (rehearsal) url.searchParams.set('mode', 'simulation');
  if (isLoopback(page) && url.searchParams.get('mode') === 'simulation' && phoneOrigin) {
    const phone = new URL(phoneOrigin);
    if (['http:', 'https:'].includes(phone.protocol) && !isLoopback(phone)) {
      return new URL(url.pathname + url.search, phone).href;
    }
  }
  return rehearsal && isLoopback(url) ? id : url.href;
}

export function matchesVial(vial: Pick<VialRecord, 'id' | 'name' | 'target' | 'lot' | 'slot'> & Partial<Pick<VialRecord, 'vendor' | 'storageTemp' | 'format'>>, query: string, context = '') {
  const terms = [
    vial.id, vial.name, vial.target, vial.vendor ?? '', vial.lot, vial.slot, 'rack ' + vial.slot[0],
    vial.storageTemp ? storageTempLabel(vial.storageTemp) : '',
    vial.format ? formatLabels[vial.format] : '',
    context,
  ].join(' ').toLowerCase();
  return query.toLowerCase().trim().split(/\s+/).every(token => terms.includes(token));
}

export function custodyConflict(
  vial: Pick<VialRecord, 'status' | 'holder' | 'volume'> & {quarantined?: boolean},
  action: VialAction,
  actor: string,
  options: {blockQuarantined?: boolean} = {},
) {
  const blockQuarantined = options.blockQuarantined ?? true;
  if (action === 'checkout') {
    if (vial.status !== 'stored' || vial.volume <= 0) return 'Only stored vials with remaining stock can be checked out.';
    if (blockQuarantined && vial.quarantined) return 'This vial is quarantined due to a stability alarm and cannot be checked out.';
    return null;
  }
  if (action === 'discard' && vial.status === 'stored' && (vial.quarantined || vial.volume <= 0)) {
    return null;
  }
  if (vial.status !== 'checked-out') return 'Check out this vial first.';
  if (vial.holder?.toLowerCase() !== actor.toLowerCase()) return `This vial is checked out to ${vial.holder}.`;
  if (action === 'return' && vial.volume <= 0) return 'Discard the empty vial.';
  return null;
}

export interface SimulationInventoryUpdate {
  vialId: string;
  action: VialAction;
  actor: string;
  amount: number | null;
  experiment: string | null;
  slot: string;
  volume: number;
  status: VialStatus;
  holder: string | null;
  rtSeconds?: number;
  freezeThawCycles?: number;
  checkedOutAt?: string | null;
  rtDeltaSeconds?: number | null;
  ftDelta?: number | null;
  alerts?: StabilityAlertCode[];
}

export const SIMULATION_INVENTORY_QUERY = 'mode=simulation';

export interface SimulationInventoryPrompt {
  id: number;
  vialId: string;
  action: VialAction;
  actor: string;
  experiment: string;
  slot: string;
  amount?: number;
  rejection: string | null;
}

export interface SimulationInventoryState {
  runId: string | null;
  prompts: SimulationInventoryPrompt[];
  submitted: number[];
}

export function simulationActionError(prompt: SimulationInventoryPrompt, details: ActionDetails) {
  const expectedAmount = prompt.amount ?? 25;
  if (prompt.action === 'usage' && (details.amount !== expectedAmount || details.experiment !== prompt.experiment)) {
    return `Enter the assigned experiment ID and ${expectedAmount} µL.`;
  }
  if (prompt.action === 'return' && details.slot !== prompt.slot) return 'Enter the slot where the vial was placed.';
  return null;
}
