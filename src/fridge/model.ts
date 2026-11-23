export const FRIDGE_ID = 'FRIDGE-01';
export const SLOT_PATTERN = /^[A-Z][1-9][0-9]?$/;
export const VIAL_PATTERN = /^[A-Z0-9][A-Z0-9-]{0,39}$/;

export type VialStatus = 'stored' | 'checked-out' | 'discarded';
export type VialAction = 'checkout' | 'usage' | 'return' | 'discard';

export interface VialRecord {
  id: string;
  name: string;
  target: string;
  lot: string;
  slot: string;
  volume: number;
  status: VialStatus;
  holder: string | null;
  revision: number;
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
  const targets = ['CD3', 'CD19', 'CD4'];
  return Array.from({length: 9}, (_, i) => ({
    id: 'AB-' + String(i + 1).padStart(3, '0'),
    name: 'Anti-' + targets[i % 3],
    target: targets[i % 3],
    lot: 'LT-' + (240 + i),
    slot: String.fromCharCode(65 + Math.floor(i / 3)) + (i % 3 + 1),
    volume: i < 3 ? 25 : 100,
    status: 'stored', holder: null, revision: 0,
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

export function matchesVial(vial: Pick<VialRecord, 'id' | 'name' | 'target' | 'lot' | 'slot'>, query: string, context = '') {
  const terms = [vial.id, vial.name, vial.target, vial.lot, vial.slot, 'rack ' + vial.slot[0], context].join(' ').toLowerCase();
  return query.toLowerCase().trim().split(/\s+/).every(token => terms.includes(token));
}

export function custodyConflict(vial: Pick<VialRecord, 'status' | 'holder' | 'volume'>, action: VialAction, actor: string) {
  if (action === 'checkout') {
    return vial.status !== 'stored' || vial.volume <= 0 ? 'Only stored vials with remaining stock can be checked out.' : null;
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
}

export const SIMULATION_INVENTORY_QUERY = 'mode=simulation';

export interface SimulationInventoryPrompt {
  id: number;
  vialId: string;
  action: VialAction;
  actor: string;
  experiment: string;
  slot: string;
  rejection: string | null;
}

export interface SimulationInventoryState {
  runId: string | null;
  prompts: SimulationInventoryPrompt[];
  submitted: number[];
}

export function simulationActionError(prompt: SimulationInventoryPrompt, details: ActionDetails) {
  if (prompt.action === 'usage' && (details.amount !== 25 || details.experiment !== prompt.experiment)) {
    return 'Enter the assigned experiment ID and 25 µL.';
  }
  if (prompt.action === 'return' && details.slot !== prompt.slot) return 'Enter the slot where the vial was placed.';
  return null;
}
