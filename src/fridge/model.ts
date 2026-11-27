export const FRIDGE_ID = 'FRIDGE-01';
export const BOX_ROWS = ['A', 'B', 'C', 'D', 'E'] as const;
export const BOX_COLS = [1, 2, 3, 4, 5] as const;
export const SLOT_PATTERN = /^S[1-9][0-9]?-R[1-9][0-9]?-B[1-9][0-9]?-[A-E][1-5]$/;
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
export const DEFAULT_PLATE_VOLUME_UL = 50;

export interface BoxSpec {
  id: string;
  label: string;
  lightProtected: boolean;
  backup: boolean;
}

export interface RackSpec {
  id: string;
  label: string;
  boxes: BoxSpec[];
}

export interface ShelfSpec {
  id: string;
  label: string;
  storageTemp: StorageTemp;
  racks: RackSpec[];
}

export interface FridgeBoxInfo {
  key: string;
  shelfId: string;
  shelfLabel: string;
  storageTemp: StorageTemp;
  rackId: string;
  rackLabel: string;
  boxId: string;
  boxLabel: string;
  lightProtected: boolean;
  backup: boolean;
}

export interface ParsedSlot {
  fridgeId: string;
  slot: string;
  shelfId: string;
  shelfLabel: string;
  storageTemp: StorageTemp;
  rackId: string;
  rackLabel: string;
  boxId: string;
  boxLabel: string;
  boxKey: string;
  grid: string;
  row: (typeof BOX_ROWS)[number];
  col: (typeof BOX_COLS)[number];
  backup: boolean;
}

export const FRIDGE_TOPOLOGY: ShelfSpec[] = [
  {
    id: 'S1',
    label: 'Eye-level · Flow panels',
    storageTemp: '4C',
    racks: [
      {
        id: 'R1',
        label: 'Flow — T/B Lineage',
        boxes: [
          {id: 'B1', label: 'T-Cell Surface', lightProtected: true, backup: false},
          {id: 'B2', label: 'B-Cell & Myeloid', lightProtected: true, backup: false},
        ],
      },
      {
        id: 'R2',
        label: 'Flow — Activation & Checkpoint',
        boxes: [
          {id: 'B1', label: 'Checkpoint & Exhaustion', lightProtected: true, backup: false},
        ],
      },
    ],
  },
  {
    id: 'S2',
    label: 'Mid · Microscopy, controls & backups',
    storageTemp: '4C',
    racks: [
      {
        id: 'R1',
        label: 'Microscopy & Controls',
        boxes: [
          {id: 'B1', label: 'IF & Secondaries', lightProtected: true, backup: false},
          {id: 'B2', label: 'Isotypes & Fc Block', lightProtected: true, backup: false},
        ],
      },
      {
        id: 'R2',
        label: '4 °C Backup Stock',
        boxes: [
          {id: 'B1', label: 'Unopened 4 °C Backups', lightProtected: true, backup: true},
        ],
      },
    ],
  },
  {
    id: 'S3',
    label: 'Upper freezer · Plate assay & ELISA',
    storageTemp: '-20C',
    racks: [
      {
        id: 'R1',
        label: 'Plate Assay & ELISA',
        boxes: [
          {id: 'B1', label: 'Functional / Capture IgG', lightProtected: false, backup: false},
          {id: 'B2', label: 'ELISA / Cytokine Pairs', lightProtected: false, backup: false},
        ],
      },
    ],
  },
  {
    id: 'S4',
    label: 'Lower freezer · Aliquots & backups',
    storageTemp: '-20C',
    racks: [
      {
        id: 'R1',
        label: 'Master Aliquots & Backups',
        boxes: [
          {id: 'B1', label: 'Carrier-Free Aliquots', lightProtected: false, backup: false},
          {id: 'B2', label: 'Unopened −20 °C Backups', lightProtected: false, backup: true},
        ],
      },
    ],
  },
];

export const ALL_BOXES: FridgeBoxInfo[] = FRIDGE_TOPOLOGY.flatMap(shelf =>
  shelf.racks.flatMap(rack =>
    rack.boxes.map(box => ({
      key: `${shelf.id}-${rack.id}-${box.id}`,
      shelfId: shelf.id,
      shelfLabel: shelf.label,
      storageTemp: shelf.storageTemp,
      rackId: rack.id,
      rackLabel: rack.label,
      boxId: box.id,
      boxLabel: box.label,
      lightProtected: box.lightProtected,
      backup: box.backup,
    })),
  ),
);

const BOX_BY_KEY = new Map(ALL_BOXES.map(box => [box.key, box]));

export function boxSlots(boxKey: string): string[] {
  const slots: string[] = [];
  for (const row of BOX_ROWS) {
    for (const col of BOX_COLS) {
      slots.push(`${boxKey}-${row}${col}`);
    }
  }
  return slots;
}

export const STORAGE_SLOTS: string[] = ALL_BOXES.flatMap(box => boxSlots(box.key));
const VALID_SLOT_SET = new Set(STORAGE_SLOTS);

export function isValidSlot(slot: string): boolean {
  return VALID_SLOT_SET.has(slot.trim().toUpperCase());
}

export function parseSlot(raw: string): ParsedSlot | null {
  const slot = raw.trim().toUpperCase();
  if (!SLOT_PATTERN.test(slot)) return null;
  const [shelfId, rackId, boxId, grid] = slot.split('-');
  const boxKey = `${shelfId}-${rackId}-${boxId}`;
  const info = BOX_BY_KEY.get(boxKey);
  if (!info) return null;
  const row = grid[0] as (typeof BOX_ROWS)[number];
  const col = Number(grid.slice(1)) as (typeof BOX_COLS)[number];
  return {
    fridgeId: FRIDGE_ID,
    slot,
    shelfId: info.shelfId,
    shelfLabel: info.shelfLabel,
    storageTemp: info.storageTemp,
    rackId: info.rackId,
    rackLabel: info.rackLabel,
    boxId: info.boxId,
    boxLabel: info.boxLabel,
    boxKey,
    grid,
    row,
    col,
    backup: info.backup,
  };
}

export function slotStorageTemp(slot: string): StorageTemp {
  return parseSlot(slot)?.storageTemp ?? '4C';
}

export function storageTempLabel(temp: StorageTemp): string {
  return temp === '-20C' ? '−20 °C freezer' : '4 °C fridge';
}

export function storageTempShort(temp: StorageTemp): string {
  return temp === '-20C' ? '−20 °C' : '4 °C';
}

export function formatSlotBreadcrumb(slot: string): string {
  const parsed = parseSlot(slot);
  if (!parsed) return slot;
  return `${parsed.shelfId} › ${parsed.rackId} › ${parsed.boxId} (${parsed.boxLabel}) › ${parsed.grid}`;
}

export function formatSlotShort(slot: string): string {
  const parsed = parseSlot(slot);
  if (!parsed) return slot;
  return `${parsed.boxKey} · ${parsed.grid} (${storageTempShort(parsed.storageTemp)})`;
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
  leadTimeDays: number;
  lot: string;
  slot: string;
  volume: number;
  status: VialStatus;
  holder: string | null;
  revision: number;
}

export function defaultLeadTimeDays(vendor: string, format: ReagentFormat): number {
  const v = vendor.toLowerCase();
  if (v.includes('biolegend')) return format === 'purified-carrier-free' ? 3 : 2;
  if (v.includes('bd biosciences')) return format === 'tandem-conjugate' ? 4 : 3;
  if (v.includes('thermo fisher')) return format === 'tandem-conjugate' ? 3 : 2;
  if (v.includes('miltenyi')) return 5;
  if (v.includes('bio x cell')) return 5;
  if (v.includes('abcam')) return 4;
  if (v.includes('r&d systems')) return 4;
  if (v.includes('cell signaling')) return 2;
  return format === 'purified-carrier-free' ? 5 : 3;
}

export function formatLeadTime(days: number): string {
  return days === 1 ? '1 day' : `${days} days`;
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

interface DemoVialSpec {
  id: string;
  name: string;
  target: string;
  vendor: string;
  leadTimeDays?: number;
  lot: string;
  slot: string;
  format: ReagentFormat;
  storageTemp: StorageTemp;
  volume: number;
  assayVolume: number;
  maxRtHours: number;
  maxFreezeThaw: number;
}

export function createDemoInventory(): VialRecord[] {
  const specs: DemoVialSpec[] = [
    // ── Core 9 workflow vials (AB-001 through AB-009) ────────────────────────────
    {id: 'AB-001', name: 'Anti-CD3 PE-Cy7', target: 'CD3', vendor: 'BioLegend', lot: 'LT-240', slot: 'S1-R1-B1-A1', format: 'tandem-conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-002', name: 'Anti-CD19 APC-Cy7', target: 'CD19', vendor: 'BD Biosciences', lot: 'LT-241', slot: 'S1-R1-B2-A1', format: 'tandem-conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-003', name: 'Anti-CD4 PE-Cy7', target: 'CD4', vendor: 'Thermo Fisher (eBioscience)', lot: 'LT-242', slot: 'S1-R1-B1-B1', format: 'tandem-conjugate', storageTemp: '4C', volume: 125, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-004', name: 'Anti-CD3 FITC', target: 'CD3', vendor: 'BioLegend', lot: 'LT-243', slot: 'S1-R1-B1-A2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-005', name: 'Anti-CD19 APC', target: 'CD19', vendor: 'Miltenyi Biotec', lot: 'LT-244', slot: 'S1-R1-B2-A2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-006', name: 'Anti-CD4 FITC', target: 'CD4', vendor: 'BD Biosciences', lot: 'LT-245', slot: 'S1-R1-B1-B2', format: 'conjugate', storageTemp: '4C', volume: 2000, assayVolume: 20, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-007', name: 'Anti-CD3 Purified (OKT3)', target: 'CD3', vendor: 'Bio X Cell', lot: 'LT-246', slot: 'S3-R1-B1-A1', format: 'purified-carrier-free', storageTemp: '-20C', volume: 200, assayVolume: 20, maxRtHours: 16, maxFreezeThaw: 3},
    {id: 'AB-008', name: 'Anti-CD19 Purified', target: 'CD19', vendor: 'Abcam', lot: 'LT-247', slot: 'S3-R1-B1-A2', format: 'purified', storageTemp: '-20C', volume: 500, assayVolume: 25, maxRtHours: 24, maxFreezeThaw: 5},
    {id: 'AB-009', name: 'Anti-CD4 Purified', target: 'CD4', vendor: 'R&D Systems', lot: 'LT-248', slot: 'S3-R1-B1-A3', format: 'purified', storageTemp: '-20C', volume: 200, assayVolume: 20, maxRtHours: 24, maxFreezeThaw: 5},

    // ── S1-R1-B1: T-Cell Surface (4 °C) — remaining 8 of 12 vials ────────────────
    {id: 'AB-010', name: 'Anti-CD3 APC', target: 'CD3', vendor: 'BioLegend', lot: 'LT-249', slot: 'S1-R1-B1-A3', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-011', name: 'Anti-CD3 BV421', target: 'CD3', vendor: 'BD Biosciences', lot: 'LT-250', slot: 'S1-R1-B1-A4', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 16, maxFreezeThaw: 0},
    {id: 'AB-012', name: 'Anti-CD4 BV605', target: 'CD4', vendor: 'BioLegend', lot: 'LT-251', slot: 'S1-R1-B1-B3', format: 'tandem-conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-013', name: 'Anti-CD8a APC', target: 'CD8a', vendor: 'BioLegend', lot: 'LT-252', slot: 'S1-R1-B1-C1', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-014', name: 'Anti-CD8a PE', target: 'CD8a', vendor: 'BD Biosciences', lot: 'LT-253', slot: 'S1-R1-B1-C2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-015', name: 'Anti-CD8a PerCP-Cy5.5', target: 'CD8a', vendor: 'Thermo Fisher (eBioscience)', lot: 'LT-254', slot: 'S1-R1-B1-C3', format: 'tandem-conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-016', name: 'Anti-CD45 BV510', target: 'CD45', vendor: 'BioLegend', lot: 'LT-255', slot: 'S1-R1-B1-D1', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 16, maxFreezeThaw: 0},
    {id: 'AB-017', name: 'Anti-CD25 PE', target: 'CD25', vendor: 'BD Biosciences', lot: 'LT-256', slot: 'S1-R1-B1-D2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},

    // ── S1-R1-B2: B-Cell & Myeloid (4 °C) — remaining 8 of 10 vials ──────────────
    {id: 'AB-018', name: 'Anti-CD19 PE', target: 'CD19', vendor: 'BioLegend', lot: 'LT-257', slot: 'S1-R1-B2-A3', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-019', name: 'Anti-CD19 FITC', target: 'CD19', vendor: 'BD Biosciences', lot: 'LT-258', slot: 'S1-R1-B2-A4', format: 'conjugate', storageTemp: '4C', volume: 1000, assayVolume: 10, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-020', name: 'Anti-CD20 BV421', target: 'CD20', vendor: 'BioLegend', lot: 'LT-259', slot: 'S1-R1-B2-B1', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 16, maxFreezeThaw: 0},
    {id: 'AB-021', name: 'Anti-CD14 FITC', target: 'CD14', vendor: 'BD Biosciences', lot: 'LT-260', slot: 'S1-R1-B2-B2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-022', name: 'Anti-CD11b PE-Cy7', target: 'CD11b', vendor: 'Thermo Fisher (eBioscience)', lot: 'LT-261', slot: 'S1-R1-B2-C1', format: 'tandem-conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-023', name: 'Anti-CD56 PE', target: 'CD56', vendor: 'Miltenyi Biotec', lot: 'LT-262', slot: 'S1-R1-B2-C2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-024', name: 'Anti-HLA-DR PerCP-Cy5.5', target: 'HLA-DR', vendor: 'BioLegend', lot: 'LT-263', slot: 'S1-R1-B2-D1', format: 'tandem-conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-025', name: 'Anti-CD11c APC', target: 'CD11c', vendor: 'BD Biosciences', lot: 'LT-264', slot: 'S1-R1-B2-D2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},

    // ── S1-R2-B1: Checkpoint & Exhaustion (4 °C) — 8 vials ───────────────────────
    {id: 'AB-026', name: 'Anti-PD-1 PE-Cy7', target: 'PD-1', vendor: 'BioLegend', lot: 'LT-265', slot: 'S1-R2-B1-A1', format: 'tandem-conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-027', name: 'Anti-PD-1 BV421', target: 'PD-1', vendor: 'BD Biosciences', lot: 'LT-266', slot: 'S1-R2-B1-A2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 16, maxFreezeThaw: 0},
    {id: 'AB-028', name: 'Anti-CTLA-4 PE', target: 'CTLA-4', vendor: 'BioLegend', lot: 'LT-267', slot: 'S1-R2-B1-B1', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-029', name: 'Anti-LAG-3 APC', target: 'LAG-3', vendor: 'Thermo Fisher (eBioscience)', lot: 'LT-268', slot: 'S1-R2-B1-B2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-030', name: 'Anti-TIM-3 BV605', target: 'TIM-3', vendor: 'BioLegend', lot: 'LT-269', slot: 'S1-R2-B1-C1', format: 'tandem-conjugate', storageTemp: '4C', volume: 250, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-031', name: 'Anti-CD69 FITC', target: 'CD69', vendor: 'BD Biosciences', lot: 'LT-270', slot: 'S1-R2-B1-C2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-032', name: 'Anti-CD127 PE-Cy7', target: 'CD127', vendor: 'BioLegend', lot: 'LT-271', slot: 'S1-R2-B1-D1', format: 'tandem-conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-033', name: 'Anti-Ki-67 Alexa Fluor 647', target: 'Ki-67', vendor: 'Cell Signaling Technology', lot: 'LT-272', slot: 'S1-R2-B1-D2', format: 'conjugate', storageTemp: '4C', volume: 100, assayVolume: 2, maxRtHours: 24, maxFreezeThaw: 0},

    // ── S2-R1-B1: IF & Secondaries (4 °C) — 8 vials ──────────────────────────────
    {id: 'AB-034', name: 'Goat Anti-Mouse IgG AF488', target: 'Mouse IgG', vendor: 'Thermo Fisher (Invitrogen)', lot: 'LT-273', slot: 'S2-R1-B1-A1', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-035', name: 'Goat Anti-Mouse IgG AF594', target: 'Mouse IgG', vendor: 'Thermo Fisher (Invitrogen)', lot: 'LT-274', slot: 'S2-R1-B1-A2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-036', name: 'Goat Anti-Mouse IgG AF647', target: 'Mouse IgG', vendor: 'Thermo Fisher (Invitrogen)', lot: 'LT-275', slot: 'S2-R1-B1-A3', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-037', name: 'Goat Anti-Rabbit IgG AF488', target: 'Rabbit IgG', vendor: 'Abcam', lot: 'LT-276', slot: 'S2-R1-B1-B1', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-038', name: 'Goat Anti-Rabbit IgG AF594', target: 'Rabbit IgG', vendor: 'Abcam', lot: 'LT-277', slot: 'S2-R1-B1-B2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-039', name: 'Anti-CD3 Alexa Fluor 488', target: 'CD3', vendor: 'Cell Signaling Technology', lot: 'LT-278', slot: 'S2-R1-B1-C1', format: 'conjugate', storageTemp: '4C', volume: 100, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-040', name: 'Anti-CD4 Alexa Fluor 647', target: 'CD4', vendor: 'Abcam', lot: 'LT-279', slot: 'S2-R1-B1-C2', format: 'conjugate', storageTemp: '4C', volume: 100, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-041', name: 'Anti-CD19 Alexa Fluor 594', target: 'CD19', vendor: 'BioLegend', lot: 'LT-280', slot: 'S2-R1-B1-C3', format: 'conjugate', storageTemp: '4C', volume: 100, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},

    // ── S2-R1-B2: Isotypes & Fc Block (4 °C) — 8 vials ───────────────────────────
    {id: 'AB-042', name: 'Mouse IgG1κ Isotype FITC', target: 'Isotype', vendor: 'BioLegend', lot: 'LT-281', slot: 'S2-R1-B2-A1', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-043', name: 'Mouse IgG1κ Isotype PE', target: 'Isotype', vendor: 'BioLegend', lot: 'LT-282', slot: 'S2-R1-B2-A2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-044', name: 'Mouse IgG1κ Isotype PE-Cy7', target: 'Isotype', vendor: 'BD Biosciences', lot: 'LT-283', slot: 'S2-R1-B2-A3', format: 'tandem-conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-045', name: 'Mouse IgG1κ Isotype APC', target: 'Isotype', vendor: 'BioLegend', lot: 'LT-284', slot: 'S2-R1-B2-B1', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-046', name: 'Mouse IgG1κ Isotype APC-Cy7', target: 'Isotype', vendor: 'BD Biosciences', lot: 'LT-285', slot: 'S2-R1-B2-B2', format: 'tandem-conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-047', name: 'Mouse IgG2aκ Isotype BV421', target: 'Isotype', vendor: 'BioLegend', lot: 'LT-286', slot: 'S2-R1-B2-B3', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 16, maxFreezeThaw: 0},
    {id: 'AB-048', name: 'Rat IgG2b Isotype PE', target: 'Isotype', vendor: 'Thermo Fisher (eBioscience)', lot: 'LT-287', slot: 'S2-R1-B2-C1', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-049', name: 'Human TruStain FcX (Fc Block)', target: 'Fc Block', vendor: 'BioLegend', lot: 'LT-288', slot: 'S2-R1-B2-C2', format: 'conjugate', storageTemp: '4C', volume: 1000, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},

    // ── S2-R2-B1: Unopened 4 °C Backups — 8 vials ────────────────────────────────
    {id: 'AB-050', name: 'Anti-CD3 PE-Cy7 (Backup)', target: 'CD3', vendor: 'BioLegend', lot: 'LT-301', slot: 'S2-R2-B1-A1', format: 'tandem-conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-051', name: 'Anti-CD3 FITC (Backup)', target: 'CD3', vendor: 'BioLegend', lot: 'LT-302', slot: 'S2-R2-B1-A2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-052', name: 'Anti-CD4 PE-Cy7 (Backup)', target: 'CD4', vendor: 'Thermo Fisher (eBioscience)', lot: 'LT-303', slot: 'S2-R2-B1-B1', format: 'tandem-conjugate', storageTemp: '4C', volume: 125, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-053', name: 'Anti-CD4 FITC (Backup)', target: 'CD4', vendor: 'BD Biosciences', lot: 'LT-304', slot: 'S2-R2-B1-B2', format: 'conjugate', storageTemp: '4C', volume: 2000, assayVolume: 20, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-054', name: 'Anti-CD19 APC-Cy7 (Backup)', target: 'CD19', vendor: 'BD Biosciences', lot: 'LT-305', slot: 'S2-R2-B1-C1', format: 'tandem-conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},
    {id: 'AB-055', name: 'Anti-CD19 APC (Backup)', target: 'CD19', vendor: 'Miltenyi Biotec', lot: 'LT-306', slot: 'S2-R2-B1-C2', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-056', name: 'Anti-CD8a APC (Backup)', target: 'CD8a', vendor: 'BioLegend', lot: 'LT-307', slot: 'S2-R2-B1-D1', format: 'conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 24, maxFreezeThaw: 0},
    {id: 'AB-057', name: 'Anti-PD-1 PE-Cy7 (Backup)', target: 'PD-1', vendor: 'BioLegend', lot: 'LT-308', slot: 'S2-R2-B1-D2', format: 'tandem-conjugate', storageTemp: '4C', volume: 500, assayVolume: 5, maxRtHours: 8, maxFreezeThaw: 0},

    // ── S3-R1-B1: Functional / Capture IgG (−20 °C) — remaining 5 of 8 vials ────
    {id: 'AB-058', name: 'Anti-CD28 Purified (CD28.2)', target: 'CD28', vendor: 'BioLegend', lot: 'LT-310', slot: 'S3-R1-B1-B1', format: 'purified-carrier-free', storageTemp: '-20C', volume: 500, assayVolume: 20, maxRtHours: 16, maxFreezeThaw: 3},
    {id: 'AB-059', name: 'Anti-PD-L1 Purified (10F.9G2)', target: 'PD-L1', vendor: 'Bio X Cell', lot: 'LT-311', slot: 'S3-R1-B1-B2', format: 'purified-carrier-free', storageTemp: '-20C', volume: 500, assayVolume: 25, maxRtHours: 16, maxFreezeThaw: 3},
    {id: 'AB-060', name: 'Anti-CD8a Purified (OKT8)', target: 'CD8a', vendor: 'Bio X Cell', lot: 'LT-312', slot: 'S3-R1-B1-B3', format: 'purified-carrier-free', storageTemp: '-20C', volume: 500, assayVolume: 20, maxRtHours: 16, maxFreezeThaw: 3},
    {id: 'AB-061', name: 'Anti-CTLA-4 Purified (Ipilimumab biosim)', target: 'CTLA-4', vendor: 'Bio X Cell', leadTimeDays: 7, lot: 'LT-313', slot: 'S3-R1-B1-C1', format: 'purified-carrier-free', storageTemp: '-20C', volume: 250, assayVolume: 20, maxRtHours: 16, maxFreezeThaw: 3},
    {id: 'AB-062', name: 'Anti-CD20 Purified', target: 'CD20', vendor: 'BioLegend', lot: 'LT-314', slot: 'S3-R1-B1-C2', format: 'purified', storageTemp: '-20C', volume: 500, assayVolume: 25, maxRtHours: 24, maxFreezeThaw: 5},

    // ── S3-R1-B2: ELISA / Cytokine Pairs (−20 °C) — 6 vials ──────────────────────
    {id: 'AB-063', name: 'Anti-IFN-γ Capture IgG', target: 'IFN-γ', vendor: 'R&D Systems', lot: 'LT-320', slot: 'S3-R1-B2-A1', format: 'purified', storageTemp: '-20C', volume: 500, assayVolume: 20, maxRtHours: 24, maxFreezeThaw: 5},
    {id: 'AB-064', name: 'Anti-IFN-γ Detection Biotin', target: 'IFN-γ', vendor: 'R&D Systems', lot: 'LT-321', slot: 'S3-R1-B2-A2', format: 'purified', storageTemp: '-20C', volume: 500, assayVolume: 20, maxRtHours: 24, maxFreezeThaw: 5},
    {id: 'AB-065', name: 'Anti-TNF-α Capture IgG', target: 'TNF-α', vendor: 'BioLegend', lot: 'LT-322', slot: 'S3-R1-B2-B1', format: 'purified', storageTemp: '-20C', volume: 500, assayVolume: 20, maxRtHours: 24, maxFreezeThaw: 5},
    {id: 'AB-066', name: 'Anti-TNF-α Detection Biotin', target: 'TNF-α', vendor: 'BioLegend', lot: 'LT-323', slot: 'S3-R1-B2-B2', format: 'purified', storageTemp: '-20C', volume: 500, assayVolume: 20, maxRtHours: 24, maxFreezeThaw: 5},
    {id: 'AB-067', name: 'Anti-IL-2 Purified', target: 'IL-2', vendor: 'Abcam', lot: 'LT-324', slot: 'S3-R1-B2-C1', format: 'purified', storageTemp: '-20C', volume: 250, assayVolume: 15, maxRtHours: 24, maxFreezeThaw: 5},
    {id: 'AB-068', name: 'Anti-IL-6 Purified', target: 'IL-6', vendor: 'R&D Systems', lot: 'LT-325', slot: 'S3-R1-B2-C2', format: 'purified', storageTemp: '-20C', volume: 250, assayVolume: 15, maxRtHours: 24, maxFreezeThaw: 5},

    // ── S4-R1-B1: Carrier-Free Aliquots (−20 °C) — 6 vials ───────────────────────
    {id: 'AB-069', name: 'Anti-CD3 (OKT3) Aliquot #1', target: 'CD3', vendor: 'Bio X Cell', lot: 'LT-246', slot: 'S4-R1-B1-A1', format: 'purified-carrier-free', storageTemp: '-20C', volume: 100, assayVolume: 20, maxRtHours: 16, maxFreezeThaw: 3},
    {id: 'AB-070', name: 'Anti-CD28 Aliquot #1', target: 'CD28', vendor: 'BioLegend', lot: 'LT-310', slot: 'S4-R1-B1-A2', format: 'purified-carrier-free', storageTemp: '-20C', volume: 100, assayVolume: 20, maxRtHours: 16, maxFreezeThaw: 3},
    {id: 'AB-071', name: 'Anti-CD4 Purified Aliquot #1', target: 'CD4', vendor: 'R&D Systems', lot: 'LT-248', slot: 'S4-R1-B1-A3', format: 'purified-carrier-free', storageTemp: '-20C', volume: 100, assayVolume: 20, maxRtHours: 16, maxFreezeThaw: 3},
    {id: 'AB-072', name: 'Anti-CD19 Purified Aliquot #1', target: 'CD19', vendor: 'Abcam', lot: 'LT-247', slot: 'S4-R1-B1-B1', format: 'purified-carrier-free', storageTemp: '-20C', volume: 100, assayVolume: 20, maxRtHours: 16, maxFreezeThaw: 3},
    {id: 'AB-073', name: 'Anti-PD-1 Purified Aliquot #1', target: 'PD-1', vendor: 'Bio X Cell', lot: 'LT-330', slot: 'S4-R1-B1-B2', format: 'purified-carrier-free', storageTemp: '-20C', volume: 50, assayVolume: 10, maxRtHours: 16, maxFreezeThaw: 3},
    {id: 'AB-074', name: 'Anti-IFN-γ Aliquot #1', target: 'IFN-γ', vendor: 'R&D Systems', lot: 'LT-320', slot: 'S4-R1-B1-B3', format: 'purified-carrier-free', storageTemp: '-20C', volume: 50, assayVolume: 10, maxRtHours: 16, maxFreezeThaw: 3},

    // ── S4-R1-B2: Unopened −20 °C Backups — 6 vials ──────────────────────────────
    {id: 'AB-075', name: 'Anti-CD3 Purified (Backup)', target: 'CD3', vendor: 'Bio X Cell', lot: 'LT-340', slot: 'S4-R1-B2-A1', format: 'purified-carrier-free', storageTemp: '-20C', volume: 500, assayVolume: 20, maxRtHours: 16, maxFreezeThaw: 3},
    {id: 'AB-076', name: 'Anti-CD4 Purified (Backup)', target: 'CD4', vendor: 'R&D Systems', lot: 'LT-341', slot: 'S4-R1-B2-A2', format: 'purified', storageTemp: '-20C', volume: 200, assayVolume: 20, maxRtHours: 24, maxFreezeThaw: 5},
    {id: 'AB-077', name: 'Anti-CD19 Purified (Backup)', target: 'CD19', vendor: 'Abcam', lot: 'LT-342', slot: 'S4-R1-B2-A3', format: 'purified', storageTemp: '-20C', volume: 500, assayVolume: 25, maxRtHours: 24, maxFreezeThaw: 5},
    {id: 'AB-078', name: 'Anti-CD28 Purified (Backup)', target: 'CD28', vendor: 'BioLegend', lot: 'LT-343', slot: 'S4-R1-B2-B1', format: 'purified-carrier-free', storageTemp: '-20C', volume: 500, assayVolume: 20, maxRtHours: 16, maxFreezeThaw: 3},
    {id: 'AB-079', name: 'Anti-PD-L1 Purified (Backup)', target: 'PD-L1', vendor: 'Bio X Cell', lot: 'LT-344', slot: 'S4-R1-B2-B2', format: 'purified-carrier-free', storageTemp: '-20C', volume: 500, assayVolume: 25, maxRtHours: 16, maxFreezeThaw: 3},
    {id: 'AB-080', name: 'Anti-IFN-γ Capture (Backup)', target: 'IFN-γ', vendor: 'R&D Systems', lot: 'LT-345', slot: 'S4-R1-B2-B3', format: 'purified', storageTemp: '-20C', volume: 500, assayVolume: 20, maxRtHours: 24, maxFreezeThaw: 5},
  ];
  return specs.map(spec => ({
    id: spec.id,
    name: spec.name,
    target: spec.target,
    vendor: spec.vendor,
    leadTimeDays: spec.leadTimeDays ?? defaultLeadTimeDays(spec.vendor, spec.format),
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
  const parsed = parseSlot(vial.slot);
  const terms = [
    vial.id, vial.name, vial.target, vial.vendor ?? '', vial.lot, vial.slot,
    parsed ? `${parsed.shelfId} ${parsed.shelfLabel} ${parsed.rackId} ${parsed.rackLabel} ${parsed.boxId} ${parsed.boxLabel} ${parsed.grid}` : '',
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

export interface ScheduledTargetDemand {
  target: string;
  scheduledAssays: number;
  requiredVolumeUl: number;
  assaysPerDay: number;
}

export interface SimulationSchedule {
  simTimeSeconds: number;
  horizonDays: number;
  plateRequiredVolume: number;
  targets: ScheduledTargetDemand[];
}

export type ReorderUrgency = 'critical' | 'reorder' | 'ok';

export interface ReorderForecast {
  target: string;
  vialId: string;
  vialName: string;
  lot: string;
  vendor: string;
  leadTimeDays: number;
  vialVolumeUl: number;
  targetUsableVolumeUl: number;
  targetUsableVials: number;
  scheduledAssays: number;
  assaysPerDay: number;
  horizonDays: number;
  vialDaysUntilStockout: number | null;
  targetDaysUntilStockout: number | null;
  urgency: ReorderUrgency;
  headline: string;
}

export function formatDaysShort(days: number): string {
  if (days <= 0) return '0 days';
  if (days < 1) {
    const hours = Math.max(1, Math.round(days * 24));
    return hours === 1 ? '1 hour' : `${hours} hours`;
  }
  const rounded = days < 10 ? Number(days.toFixed(1)) : Math.round(days);
  return rounded === 1 ? '1 day' : `${rounded} days`;
}

export function computeReorderForecasts(
  vials: VialRecord[],
  schedule: SimulationSchedule,
  options: {nowMs?: number} = {},
): ReorderForecast[] {
  const nowMs = options.nowMs ?? Date.now();
  const forecasts: ReorderForecast[] = [];

  for (const demand of schedule.targets) {
    const targetVials = vials.filter(v => v.target === demand.target && v.status !== 'discarded');
    const usable = targetVials.filter(v => {
      const stability = evaluateVialStability(v, {nowMs});
      const req = Math.max(v.assayVolume, demand.requiredVolumeUl);
      return !stability.quarantined && v.volume >= req;
    });
    // Prefer active working boxes before unopened backup boxes (mirrors engine selection)
    usable.sort((a, b) => {
      const aBackup = parseSlot(a.slot)?.backup ? 1 : 0;
      const bBackup = parseSlot(b.slot)?.backup ? 1 : 0;
      return aBackup - bBackup || a.id.localeCompare(b.id);
    });

    const representative = usable[0] ?? targetVials[0];
    if (!representative) continue;

    const reqPerAssay = Math.max(representative.assayVolume, demand.requiredVolumeUl);
    const vialAssaysLeft = usable[0] ? Math.floor(usable[0].volume / reqPerAssay) : 0;
    const targetUsableVolumeUl = usable.reduce((sum, v) => sum + v.volume, 0);
    const targetAssaysLeft = usable.reduce((sum, v) => sum + Math.floor(v.volume / Math.max(v.assayVolume, demand.requiredVolumeUl)), 0);

    const assaysPerDay = demand.assaysPerDay;
    const vialDaysUntilStockout = assaysPerDay > 0 ? vialAssaysLeft / assaysPerDay : null;
    const targetDaysUntilStockout = assaysPerDay > 0 ? targetAssaysLeft / assaysPerDay : null;
    const leadTimeDays = representative.leadTimeDays;
    const horizonDays = schedule.horizonDays;

    // Only forecast stockouts that fall within the constrained visible schedule horizon!
    const visibleStockout = targetDaysUntilStockout !== null && targetDaysUntilStockout <= horizonDays;
    const vialVisibleStockout = vialDaysUntilStockout !== null && vialDaysUntilStockout <= horizonDays;

    let urgency: ReorderUrgency = 'ok';
    let headline: string;

    if (targetAssaysLeft === 0 && demand.scheduledAssays > 0) {
      urgency = 'critical';
      headline = `${representative.name} (Lot ${representative.lot}) is stocked out for ${demand.scheduledAssays} scheduled assays (${horizonDays}-day window); vendor lead time is ${formatLeadTime(leadTimeDays)}.`;
    } else if (visibleStockout && targetDaysUntilStockout! <= leadTimeDays) {
      urgency = 'critical';
      headline = `${representative.name} (Lot ${representative.lot}) will stock out in ${formatDaysShort(targetDaysUntilStockout!)} based on ${demand.scheduledAssays} scheduled assays, but vendor lead time is ${formatLeadTime(leadTimeDays)}.`;
    } else if (vialVisibleStockout && vialDaysUntilStockout! <= leadTimeDays) {
      urgency = 'reorder';
      headline = `Active vial ${representative.name} (Lot ${representative.lot}) will deplete in ${formatDaysShort(vialDaysUntilStockout!)} (${formatLeadTime(leadTimeDays)} lead time); ${usable.length - 1} backup ${usable.length - 1 === 1 ? 'vial covers' : 'vials cover'} ${formatDaysShort(targetDaysUntilStockout ?? 0)} total.`;
    } else if (visibleStockout) {
      urgency = 'reorder';
      headline = `${representative.name} (Lot ${representative.lot}) is projected to stock out in ${formatDaysShort(targetDaysUntilStockout!)} within the ${horizonDays}-day schedule (vendor lead time: ${formatLeadTime(leadTimeDays)}).`;
    } else {
      urgency = 'ok';
      headline = demand.scheduledAssays === 0
        ? `No assays scheduled for Anti-${demand.target} in the next ${horizonDays} ${horizonDays === 1 ? 'day' : 'days'}.`
        : `Adequate stock for all ${demand.scheduledAssays} scheduled assays across the visible ${horizonDays}-day horizon.`;
    }

    forecasts.push({
      target: demand.target,
      vialId: representative.id,
      vialName: representative.name,
      lot: representative.lot,
      vendor: representative.vendor,
      leadTimeDays,
      vialVolumeUl: usable[0]?.volume ?? representative.volume,
      targetUsableVolumeUl,
      targetUsableVials: usable.length,
      scheduledAssays: demand.scheduledAssays,
      assaysPerDay,
      horizonDays,
      vialDaysUntilStockout,
      targetDaysUntilStockout,
      urgency,
      headline,
    });
  }

  const rank: Record<ReorderUrgency, number> = {critical: 0, reorder: 1, ok: 2};
  return forecasts.sort((a, b) =>
    rank[a.urgency] - rank[b.urgency] ||
    (a.targetDaysUntilStockout ?? Infinity) - (b.targetDaysUntilStockout ?? Infinity) ||
    a.target.localeCompare(b.target),
  );
}

export interface SimulationInventoryState {
  runId: string | null;
  prompts: SimulationInventoryPrompt[];
  submitted: number[];
  schedule?: SimulationSchedule | null;
}

export function simulationActionError(prompt: SimulationInventoryPrompt, details: ActionDetails) {
  const expectedAmount = prompt.amount ?? 25;
  if (prompt.action === 'usage' && (details.amount !== expectedAmount || details.experiment !== prompt.experiment)) {
    return `Enter the assigned experiment ID and ${expectedAmount} µL.`;
  }
  if (prompt.action === 'return' && details.slot !== prompt.slot) return 'Enter the slot where the vial was placed.';
  return null;
}
