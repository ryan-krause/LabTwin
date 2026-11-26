import type {SpecimenStation} from './layout';

export const SPECIMEN_FRIDGE = 'FRIDGE-02';
export const HISTOLOGY = 'H&E staining';
export const SLIDE_RACK = 'CHEM-RACK';
export const SLIDE_SLOTS = ['S1','S2'];
export const SPECIMEN_SLOTS = ['A1','A2','A3','B1','B2','B3','C1','C2','C3'];
export const SPECIMEN_EXPERIMENTS = {
  'Flow cytometry': ['centrifuge','flow-analyzer'],
  'ddPCR': ['centrifuge','ddpcr'],
  'Microscopy': ['scope','image-review'],
  [HISTOLOGY]: ['chem-hood','external-scan','image-review'],
} satisfies Record<string, Exclude<SpecimenStation,'inventory'|'fridge'>[]>;

export interface Specimen {
  id: string;
  experiment: keyof typeof SPECIMEN_EXPERIMENTS;
  slot: string;
  remaining: number;
  location: string;
  holder: string | null;
  status: 'ready' | 'in progress' | 'archived';
}

export function createSpecimens(): Specimen[] {
  const experiments = Object.keys(SPECIMEN_EXPERIMENTS) as Specimen['experiment'][];
  const chilled:Specimen[]=SPECIMEN_SLOTS.slice(0,6).map((slot,index)=>({
    id:`SP-00${index+1}`, experiment:experiments[Math.floor(index/2)], slot,
    location:SPECIMEN_FRIDGE, remaining:1, holder:null, status:'ready',
  }));
  return [...chilled,...SLIDE_SLOTS.map((slot,index):Specimen=>({
    id:`SL-00${index+1}`, experiment:HISTOLOGY, slot,
    location:SLIDE_RACK, remaining:1, holder:null, status:'ready',
  }))];
}

export const SPECIMEN_EQUIPMENT = {
  centrifuge: {name:'Centrifuge 1', seconds:180},
  'centrifuge-2': {name:'Centrifuge 2', seconds:180},
  'flow-analyzer': {name:'Flow cytometer', seconds:240},
  ddpcr: {name:'ddPCR machine', seconds:420},
  scope: {name:'Inverted microscope', seconds:150},
  'image-review': {name:'Slide review', seconds:90},
  'chem-hood': {name:'H&E staining and coverslipping', seconds:360},
  'external-scan': {name:'External slide scanning', seconds:300},
} as const;

export type SpecimenEquipment = keyof typeof SPECIMEN_EQUIPMENT;
export interface EquipmentUse { active: string | null; queue: string[] }

export type AntibodyTarget = 'CD3' | 'CD19' | 'CD4';
export const DISPOSITION_QUARANTINE = 'Disposition quarantine';
export type Workflow = Specimen['experiment'] | 'Antibody assay' | typeof DISPOSITION_QUARANTINE;

interface RequestLifecycle {
  id:string;
  specimenId:string | null;
  stockout:boolean;
  arrivedAt:number;
  assignedAt:number | null;
  completedAt:number | null;
  technicianId:string | null;
  step:number;
}

export type ExperimentRequest = RequestLifecycle & (
  | {kind:'specimen'; experiment:Specimen['experiment']; target:null; vialId:null}
  | {kind:'antibody'; experiment:'Antibody assay'; target:AntibodyTarget; vialId:string | null}
  | {kind:'quarantine'; experiment:typeof DISPOSITION_QUARANTINE; target:null; vialId:string | null}
);

export function workflowSteps(experiment:Workflow){
  if(experiment==='Antibody assay') return ANTIBODY_WORKFLOW_STEPS;
  if(experiment===DISPOSITION_QUARANTINE) return QUARANTINE_WORKFLOW_STEPS;
  if(experiment===HISTOLOGY) return [
    'Register slides at inventory','Collect slides from chemistry rack','Stage slide batch at chemistry worktop',
    ...SPECIMEN_EXPERIMENTS[experiment].map(id=>SPECIMEN_EQUIPMENT[id].name),'Archive slides in chemistry rack',
  ];
  return ['Register specimen at inventory','Collect specimen from fridge','Prepare specimen in bay',
    ...SPECIMEN_EXPERIMENTS[experiment].map(id=>id==='centrifuge'?'Centrifuge':SPECIMEN_EQUIPMENT[id].name),'Return specimen to rack'];
}

export const ANTIBODY_WORKFLOW_STEPS = [
  'Verify adequate vial volume for 96-well plate',
  'Retrieve and check out antibody',
  'Prepare 96-well plate at bench',
  'Run assay at plate reader',
  'Record antibody consumption',
  'Return remaining antibody or discard empty vial',
];

export const QUARANTINE_WORKFLOW_STEPS = [
  'Retrieve quarantined vial from fridge',
  'Take quarantined vial to waste',
  'Record quarantine disposal in fridge app',
];
