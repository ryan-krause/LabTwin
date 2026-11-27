export interface ScenarioConfig {
  qrSearchMin: number; qrSearchMax: number;
  scanSeconds: number; appSeconds: number; qrCompliance: number;
  misplacedReturnProbability: number; misplacedSearchSeconds: number;
  preparationSeconds: number; processingSeconds: number; readerCapacity: number;
  plateRequiredVolume: number; checkVolumeBeforePlate: boolean;
  antibodyArrivalRate: number; flowArrivalRate: number; ddpcrArrivalRate: number; microscopyArrivalRate: number; histologyArrivalRate: number;
  quarantineDispositionPerDay: number;
  scheduleHorizonDays: number;
  thawThresholdSeconds: number; rtWarningFraction: number; benchReturnDelaySeconds: number; blockAlarmedVials: boolean;
  seed: number; evidenceNote: string;
}

export const DEFAULT_CONFIG: ScenarioConfig = {
  qrSearchMin: 5, qrSearchMax: 10,
  scanSeconds: 8, appSeconds: 8, qrCompliance: 1,
  misplacedReturnProbability: .1, misplacedSearchSeconds: 45,
  preparationSeconds: 45, processingSeconds: 85, readerCapacity: 2,
  plateRequiredVolume: 50, checkVolumeBeforePlate: true,
  seed: 42, evidenceNote: '',
  antibodyArrivalRate: 60, flowArrivalRate: 30, ddpcrArrivalRate: 20, microscopyArrivalRate: 15, histologyArrivalRate: 6,
  quarantineDispositionPerDay: 1,
  scheduleHorizonDays: 7,
  thawThresholdSeconds: 120, rtWarningFraction: .75, benchReturnDelaySeconds: 0, blockAlarmedVials: true,
};

export type NumericConfigKey = Exclude<keyof ScenarioConfig, 'evidenceNote' | 'blockAlarmedVials' | 'checkVolumeBeforePlate'>;

export const CONFIG_FIELDS: {key: NumericConfigKey; label: string; unit: string; min: number; max: number; step: number; group: string}[] = [
  {key: 'qrSearchMin', label: 'QR search minimum', unit: 'sec', min: 0, max: 3600, step: 1, group: 'Search and retrieval'},
  {key: 'qrSearchMax', label: 'QR search maximum', unit: 'sec', min: 0, max: 3600, step: 1, group: 'Search and retrieval'},
  {key: 'misplacedSearchSeconds', label: 'Extra search for misplaced vial', unit: 'sec', min: 0, max: 3600, step: 1, group: 'Search and retrieval'},
  {key: 'scanSeconds', label: 'Each QR scan', unit: 'sec', min: 0, max: 600, step: 1, group: 'Operator effort and behavior'},
  {key: 'appSeconds', label: 'Phone consumption update', unit: 'sec', min: 0, max: 600, step: 1, group: 'Operator effort and behavior'},
  {key: 'qrCompliance', label: 'QR actions completed', unit: 'fraction (0–1)', min: 0, max: 1, step: .05, group: 'Operator effort and behavior'},
  {key: 'misplacedReturnProbability', label: 'Returns to incorrect slot', unit: 'fraction (0–1)', min: 0, max: 1, step: .05, group: 'Operator effort and behavior'},
  {key: 'preparationSeconds', label: 'Assay preparation', unit: 'sec', min: 1, max: 7200, step: 1, group: 'Equipment and experiment'},
  {key: 'processingSeconds', label: 'Plate reader processing', unit: 'sec', min: 1, max: 7200, step: 1, group: 'Equipment and experiment'},
  {key: 'readerCapacity', label: 'Plate reader capacity', unit: 'slots', min: 1, max: 3, step: 1, group: 'Equipment and experiment'},
  {key: 'plateRequiredVolume', label: '96-well plate required volume', unit: 'µL', min: 5, max: 500, step: 5, group: 'Equipment and experiment'},
  {key: 'thawThresholdSeconds', label: 'Minimum thaw duration (−20 °C)', unit: 'sec', min: 0, max: 3600, step: 1, group: 'Thermal stability and quarantine'},
  {key: 'rtWarningFraction', label: 'RT warning threshold', unit: 'fraction (0.5–0.95)', min: .5, max: .95, step: .05, group: 'Thermal stability and quarantine'},
  {key: 'benchReturnDelaySeconds', label: 'Extra bench dwell before return', unit: 'sec', min: 0, max: 7200, step: 1, group: 'Thermal stability and quarantine'},
  {key: 'antibodyArrivalRate', label: 'Antibody assay per target', unit: 'requests/hour', min: 0, max: 120, step: .5, group: 'Workflow arrival rates'},
  {key: 'flowArrivalRate', label: 'Flow cytometry', unit: 'requests/hour', min: 0, max: 120, step: .5, group: 'Workflow arrival rates'},
  {key: 'ddpcrArrivalRate', label: 'ddPCR', unit: 'requests/hour', min: 0, max: 120, step: .5, group: 'Workflow arrival rates'},
  {key: 'microscopyArrivalRate', label: 'Microscopy', unit: 'requests/hour', min: 0, max: 120, step: .5, group: 'Workflow arrival rates'},
  {key: 'histologyArrivalRate', label: 'H&E staining', unit: 'requests/hour', min: 0, max: 120, step: .5, group: 'Workflow arrival rates'},
  {key: 'quarantineDispositionPerDay', label: 'Disposition quarantine', unit: 'runs/day', min: 0, max: 48, step: .5, group: 'Workflow arrival rates'},
  {key: 'scheduleHorizonDays', label: 'Visible experiment schedule horizon', unit: 'days', min: 1, max: 14, step: 1, group: 'Workflow arrival rates'},
  {key: 'seed', label: 'Random seed', unit: 'integer', min: 0, max: 4294967195, step: 1, group: 'Simulation'},
];

const OPTIONAL_GROUPS = new Set(['Workflow arrival rates', 'Thermal stability and quarantine']);

export function validateConfig(value: unknown): ScenarioConfig {
  if (!value || typeof value !== 'object') throw new Error('Scenario must be a JSON object.');
  const c = {...(value as Partial<ScenarioConfig>)};
  for (const field of CONFIG_FIELDS) {
    if (OPTIONAL_GROUPS.has(field.group) && !(field.key in c)) c[field.key] = DEFAULT_CONFIG[field.key];
  }
  if (!('plateRequiredVolume' in c)) c.plateRequiredVolume = DEFAULT_CONFIG.plateRequiredVolume;
  if (!('blockAlarmedVials' in c)) c.blockAlarmedVials = DEFAULT_CONFIG.blockAlarmedVials;
  if (!('checkVolumeBeforePlate' in c)) c.checkVolumeBeforePlate = DEFAULT_CONFIG.checkVolumeBeforePlate;
  for (const f of CONFIG_FIELDS) {
    const n = c[f.key];
    if (typeof n !== 'number' || !Number.isFinite(n) || n < f.min || n > f.max || (f.step === 1 && !Number.isInteger(n))) {
      throw new Error(`${f.label} must be ${f.step === 1 ? 'an integer' : 'a number'} between ${f.min} and ${f.max}.`);
    }
  }
  if (typeof c.blockAlarmedVials !== 'boolean') throw new Error('Quarantine enforcement must be true or false.');
  if (typeof c.checkVolumeBeforePlate !== 'boolean') throw new Error('Pre-plate volume check must be true or false.');
  if ((c.qrSearchMin as number) > (c.qrSearchMax as number)) throw new Error('Search minimum must not exceed its maximum.');
  if (typeof c.evidenceNote !== 'string' || c.evidenceNote.length > 2000) throw new Error('Observation notes must be text, up to 2,000 characters.');
  return Object.fromEntries([
    ...CONFIG_FIELDS.map(f => [f.key, c[f.key]]),
    ['blockAlarmedVials', c.blockAlarmedVials],
    ['checkVolumeBeforePlate', c.checkVolumeBeforePlate],
    ['evidenceNote', c.evidenceNote],
  ]) as unknown as ScenarioConfig;
}
