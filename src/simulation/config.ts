export interface ScenarioConfig {
  qrSearchMin:number; qrSearchMax:number;
  scanSeconds:number; appSeconds:number; qrCompliance:number;
  misplacedReturnProbability:number; misplacedSearchSeconds:number;
  preparationSeconds:number; processingSeconds:number; readerCapacity:number;
  antibodyArrivalRate:number; flowArrivalRate:number; ddpcrArrivalRate:number; microscopyArrivalRate:number; histologyArrivalRate:number;
  seed:number; evidenceNote:string;
}
export const DEFAULT_CONFIG:ScenarioConfig={qrSearchMin:5,qrSearchMax:10,scanSeconds:8,appSeconds:8,qrCompliance:1,misplacedReturnProbability:.1,misplacedSearchSeconds:45,preparationSeconds:45,processingSeconds:85,readerCapacity:2,seed:42,evidenceNote:'',antibodyArrivalRate:60,flowArrivalRate:30,ddpcrArrivalRate:20,microscopyArrivalRate:15,histologyArrivalRate:6};
export const CONFIG_FIELDS:{key:Exclude<keyof ScenarioConfig,'evidenceNote'>;label:string;unit:string;min:number;max:number;step:number;group:string}[]=[
  {key:'qrSearchMin',label:'QR search minimum',unit:'sec',min:0,max:3600,step:1,group:'Search and retrieval'},
  {key:'qrSearchMax',label:'QR search maximum',unit:'sec',min:0,max:3600,step:1,group:'Search and retrieval'},
  {key:'misplacedSearchSeconds',label:'Extra search for misplaced vial',unit:'sec',min:0,max:3600,step:1,group:'Search and retrieval'},
  {key:'scanSeconds',label:'Each QR scan',unit:'sec',min:0,max:600,step:1,group:'Operator effort and behavior'},
  {key:'appSeconds',label:'Phone consumption update',unit:'sec',min:0,max:600,step:1,group:'Operator effort and behavior'},
  {key:'qrCompliance',label:'QR actions completed',unit:'fraction (0–1)',min:0,max:1,step:.05,group:'Operator effort and behavior'},
  {key:'misplacedReturnProbability',label:'Returns to incorrect slot',unit:'fraction (0–1)',min:0,max:1,step:.05,group:'Operator effort and behavior'},
  {key:'preparationSeconds',label:'Assay preparation',unit:'sec',min:1,max:7200,step:1,group:'Equipment and experiment'},
  {key:'processingSeconds',label:'Plate reader processing',unit:'sec',min:1,max:7200,step:1,group:'Equipment and experiment'},
  {key:'readerCapacity',label:'Plate reader capacity',unit:'slots',min:1,max:3,step:1,group:'Equipment and experiment'},
  {key:'antibodyArrivalRate',label:'Antibody assay per target',unit:'requests/hour',min:0,max:120,step:.5,group:'Workflow arrival rates'},
  {key:'flowArrivalRate',label:'Flow cytometry',unit:'requests/hour',min:0,max:120,step:.5,group:'Workflow arrival rates'},
  {key:'ddpcrArrivalRate',label:'ddPCR',unit:'requests/hour',min:0,max:120,step:.5,group:'Workflow arrival rates'},
  {key:'microscopyArrivalRate',label:'Microscopy',unit:'requests/hour',min:0,max:120,step:.5,group:'Workflow arrival rates'},
  {key:'histologyArrivalRate',label:'H&E staining',unit:'requests/hour',min:0,max:120,step:.5,group:'Workflow arrival rates'},
  {key:'seed',label:'Random seed',unit:'integer',min:0,max:4294967195,step:1,group:'Simulation'},
];
export function validateConfig(value:unknown):ScenarioConfig{
  if(!value||typeof value!=='object')throw new Error('Scenario must be a JSON object.');
  const c={...(value as ScenarioConfig)};
  for(const field of CONFIG_FIELDS){
    if(field.group==='Workflow arrival rates' && !(field.key in c)) c[field.key]=DEFAULT_CONFIG[field.key];
  }
  for(const f of CONFIG_FIELDS){const n=c[f.key];if(typeof n!=='number'||!Number.isFinite(n)||n<f.min||n>f.max||(f.step===1&&!Number.isInteger(n)))throw new Error(`${f.label} must be ${f.step===1?'an integer':'a number'} between ${f.min} and ${f.max}.`);}
  if(c.qrSearchMin>c.qrSearchMax)throw new Error('Search minimum must not exceed its maximum.');
  if(typeof c.evidenceNote!=='string'||c.evidenceNote.length>2000)throw new Error('Observation notes must be text, up to 2,000 characters.');
  return Object.fromEntries([...CONFIG_FIELDS.map(f=>[f.key,c[f.key]]),['evidenceNote',c.evidenceNote]]) as unknown as ScenarioConfig;
}
