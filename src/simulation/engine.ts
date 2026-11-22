import {AISLE_Z,BENCHES,FRIDGE,INSTRUMENT,WASTE,type Point} from './layout';
export {BENCHES,FRIDGE,INSTRUMENT} from './layout';
export type {Point} from './layout';
import {DEFAULT_CONFIG,validateConfig,type ScenarioConfig} from './config';
export type Policy = 'manual' | 'qr';

export type Stage = 'idle'|'walking'|'searching'|'operator'|'preparing'|'queued'|'processing'|'returning';
export interface Vial { id:string; name:string; target:string; lot:string; slot:string; actualSlot:string; recordedSlot:string; volume:number; recordedVolume:number; location:string; recordedLocation:string; holder:string|null; reservedBy:string|null }
export interface Scientist { id:string; name:string; role:string; color:string; stage:Stage; task:string; vialId:string|null; position:Point; from:Point; destination:Point; route:Point[]; travelStart:number; travelEnd:number; experiments:number }
export interface CustodyEvent { id:number; time:number; actor:string; vialId:string|null; action:string; recorded:boolean }
export interface OperatorAction { id:number; scientistId:string; vialId:string; kind:'checkout'|'usage'|'return'|'discard'; expected:string }
export interface Snapshot { time:number; policy:Policy; config:ScenarioConfig; misplacedReturns:number; operatorSeconds:number; manualUpdates:number; scientists:Scientist[]; vials:Vial[]; events:CustodyEvent[]; pending:OperatorAction[]; completed:number; searches:number; searchSeconds:number; queueSeconds:number; scans:number; skipped:number; discarded:number; accuracy:number; instrument:string[]; instrumentQueue:string[]; fridgeQueue:string[] }
interface Scheduled { time:number; order:number; kind:string; scientistId:string }
const distance=(a:Point,b:Point)=>Math.abs(b[0]-a[0])+Math.abs(b[1]-a[1]);

function aisleRoute(from:Point,to:Point):Point[] {
  // Route between station approach points along the open wet-lab aisle.
  const fromAisle:Point=[from[0],AISLE_Z];
  const toAisle:Point=[to[0],AISLE_Z];
  return [from,fromAisle,toAisle,to].filter((point,i,points)=>i===0||distance(point,points[i-1])>0);
}

function positionOnRoute(route:Point[],fraction:number):Point {
  const lengths=route.slice(1).map((end,i)=>distance(route[i],end));
  let remaining=lengths.reduce((total,length)=>total+length,0)*fraction;
  for(const [i,length] of lengths.entries()){
    if(remaining<=length){
      const [x,z]=route[i];
      const [nextX,nextZ]=route[i+1];
      return [x+(nextX-x)*remaining/length,z+(nextZ-z)*remaining/length];
    }
    remaining-=length;
  }
  return route[route.length-1];
}

/** The rendering layer never advances or mutates this model. All time is simulated seconds. */
export class LabSimulation {
  time=0; policy:Policy; scientists:Scientist[]; vials:Vial[]; events:CustodyEvent[]=[]; pending:OperatorAction[]=[];
  completed=0; searches=0; searchSeconds=0; queueSeconds=0; scans=0; skipped=0; discarded=0;
  instrument:string[]=[]; instrumentQueue:string[]=[]; fridgeQueue:string[]=[];
  private fridge:string|null=null; private agenda:Scheduled[]=[]; private order=0; private sequence=0; private seed:number; readonly config:ScenarioConfig; misplacedReturns=0; operatorSeconds=0; manualUpdates=0;
  private waitingSince=new Map<string,number>();
  constructor(policy:Policy='manual', seed=42, config:ScenarioConfig=DEFAULT_CONFIG) {
    this.policy=policy; this.seed=seed; this.config=validateConfig({...config,seed});
    this.scientists=['Maya Chen','Alex Rivera','Sam Okafor'].map((name,i)=>({id:`s${i}`,name,role:['Research scientist','Research associate','Senior scientist'][i],color:['#ce7e43','#4d8ba8','#9c73a1'][i],stage:'idle',task:'Planning experiment',vialId:null,position:BENCHES[i],from:BENCHES[i],destination:BENCHES[i],route:[],travelStart:0,travelEnd:0,experiments:0}));
    this.vials=Array.from({length:9},(_,i)=>({id:`AB-${String(i+1).padStart(3,'0')}`,name:['Anti-CD3','Anti-CD19','Anti-CD4'][i%3],target:['CD3','CD19','CD4'][i%3],lot:`LT-${240+i}`,slot:`${String.fromCharCode(65+Math.floor(i/3))}${i%3+1}`,actualSlot:`${String.fromCharCode(65+Math.floor(i/3))}${i%3+1}`,recordedSlot:`${String.fromCharCode(65+Math.floor(i/3))}${i%3+1}`,volume:i<3?25:100,recordedVolume:i<3?25:100,location:'fridge',recordedLocation:'fridge',holder:null,reservedBy:null}));
    this.scientists.forEach((s,i)=>this.schedule(i*16+2,'start',s.id));
    this.log('System',null,`Scenario initialized · seed ${seed}`,true);
  }
  // Keyed draws pair the same scientist/task across policies, independent of event ordering.
  private draw(key:string){let h=this.seed>>>0;for(let i=0;i<key.length;i++)h=Math.imul(h^key.charCodeAt(i),16777619)>>>0;h=Math.imul(h^(h>>>16),2246822507)>>>0;return ((h^(h>>>13))>>>0)/4294967296;}
  private taskDraw(s:Scientist,kind:string){return this.draw(`${s.id}:${s.experiments}:${kind}`);}
  private schedule(delay:number,kind:string,scientistId:string){this.agenda.push({time:this.time+delay,order:++this.order,kind,scientistId});this.agenda.sort((a,b)=>a.time-b.time||a.order-b.order);}
  private log(actor:string,vialId:string|null,action:string,recorded:boolean){this.events.push({id:++this.sequence,time:this.time,actor,vialId,action,recorded});}
  private vial(s:Scientist){return this.vials.find(v=>v.id===s.vialId)!;}
  private bench(s:Scientist){return BENCHES[this.scientists.indexOf(s)];}
  private walk(s:Scientist,to:Point,next:string){
    s.stage='walking';
    s.from=[...s.position];
    s.destination=[...to];
    s.route=aisleRoute(s.from,s.destination);
    s.travelStart=this.time;
    const routeLength=s.route.slice(1).reduce((total,point,i)=>total+distance(s.route[i],point),0);
    s.travelEnd=this.time+routeLength*2.5+3;
    this.schedule(s.travelEnd-this.time,next,s.id);
  }

  private acquireFridge(s:Scientist){
    if(this.fridge){s.stage='queued';s.task='Waiting for fridge access';this.fridgeQueue.push(s.id);s.position=[FRIDGE[0]+this.fridgeQueue.length*.7,FRIDGE[1]];this.waitingSince.set(s.id,this.time);return;}
    s.position=[...FRIDGE];
    this.fridge=s.id;s.stage='searching';s.task=`Finding ${this.vial(s).name} · ${this.vial(s).slot}`;this.searches++;
    const c=this.config;const [min,max]=this.policy==='qr'?[c.qrSearchMin,c.qrSearchMax]:[c.manualSearchMin,c.manualSearchMax];const duration=min+this.taskDraw(s,'search')*(max-min)+(this.vial(s).actualSlot!==this.vial(s).recordedSlot?c.misplacedSearchSeconds:0);this.searchSeconds+=duration;this.schedule(duration,'found',s.id);
  }
  private releaseFridge(){this.fridge=null;const id=this.fridgeQueue.shift();if(id){this.queueSeconds+=this.time-(this.waitingSince.get(id)??this.time);this.waitingSince.delete(id);this.acquireFridge(this.scientists.find(s=>s.id===id)!);}}
  private request(s:Scientist,kind:OperatorAction['kind']){
    s.stage='operator';s.task=`Opening ${kind==='usage'?'phone app':`${kind} scanner`}`;
    const duration=kind==='usage'?this.config.appSeconds:this.config.scanSeconds;this.operatorSeconds+=duration;this.schedule(duration,`prompt-${kind}`,s.id);
  }
  resolve(actionId:number,performed:boolean){
    const action=this.pending.find(a=>a.id===actionId);if(!action)return;
    this.pending=this.pending.filter(a=>a.id!==actionId);const s=this.scientists.find(s=>s.id===action.scientistId)!;const v=this.vial(s);
    if(performed)this.scans++;else this.skipped++;
    if(action.kind==='checkout'){
      if(performed){v.recordedLocation=s.id;this.log(s.name,v.id,'Checkout scan · custody assigned',true);}else this.log(s.name,v.id,'Checkout scan skipped',false);
      this.takeToBench(s);
    } else if(action.kind==='usage'){
      if(performed){v.recordedVolume=v.volume;this.log(s.name,v.id,'Phone app · consumption recorded',true);}else this.log(s.name,v.id,'Consumption update skipped',false);
      this.returnMaterial(s);
    } else {
      if(performed){v.recordedLocation=v.location;v.recordedVolume=v.volume;v.recordedSlot=v.actualSlot;this.log(s.name,v.id,action.kind==='discard'?'Disposal confirmed':'Return scan · location verified',true);}else this.log(s.name,v.id,`${action.kind} scan skipped`,false);
      this.finish(s);
    }
  }
  private manualAction(s:Scientist,kind:OperatorAction['kind']){
    if(this.taskDraw(s,`manual-${kind}`)<this.config.manualUpdateProbability){s.stage='operator';s.task='Updating inventory manually';this.operatorSeconds+=this.config.manualEntrySeconds;this.schedule(this.config.manualEntrySeconds,`manual-${kind}`,s.id);}
    else this.continueAfterAction(s,kind);
  }
  private completeManual(s:Scientist,kind:OperatorAction['kind']){
    const v=this.vial(s);if(kind!=='usage')v.recordedLocation=v.location;if(kind!=='checkout')v.recordedVolume=v.volume;if(kind==='return')v.recordedSlot=v.actualSlot;
    this.manualUpdates++;this.log(s.name,v.id,`Manual ${kind} update recorded`,true);this.continueAfterAction(s,kind);
  }
  private continueAfterAction(s:Scientist,kind:OperatorAction['kind']){if(kind==='checkout')this.takeToBench(s);else if(kind==='usage')this.returnMaterial(s);else this.finish(s);}
  private takeToBench(s:Scientist){this.releaseFridge();s.task='Carrying antibody to bench';this.walk(s,this.bench(s),'bench');}
  private beginProcessing(s:Scientist){this.instrument.push(s.id);s.stage='processing';s.task='Plate reader · assay in progress';this.log(s.name,s.vialId,'Assay started · plate reader slot acquired',true);this.schedule(this.config.processingSeconds,'processed',s.id);}
  private returnMaterial(s:Scientist){s.task=this.vial(s).volume===0?'Taking empty vial to waste':'Returning antibody to storage';this.walk(s,this.vial(s).volume===0?WASTE:FRIDGE,'returned');}
  private finish(s:Scientist){const v=this.vial(s);v.reservedBy=null;s.vialId=null;s.experiments++;this.completed++;s.task='Documenting experiment';this.walk(s,this.bench(s),'finished');}
  private handle(e:Scheduled){
    const s=this.scientists.find(s=>s.id===e.scientistId)!;
    if(s.stage==='walking')s.position=[...s.destination];
    if(e.kind.startsWith('manual-')){this.completeManual(s,e.kind.slice(7) as OperatorAction['kind']);return;}
    if(e.kind.startsWith('prompt-')){
      const kind=e.kind.slice(7) as OperatorAction['kind'];
      s.task=`Awaiting ${kind==='usage'?'phone app update':`${kind} scan`}`;
      this.pending.push({id:++this.sequence,scientistId:s.id,vialId:s.vialId!,kind,expected:kind==='return'?`FRIDGE-01 / ${this.vial(s).actualSlot}`:s.vialId!});return;
    }
    switch(e.kind){
      case 'start':{
        const target=['CD3','CD19','CD4'][this.scientists.indexOf(s)];const v=this.vials.find(v=>v.target===target&&v.location==='fridge'&&v.volume>=25&&!v.reservedBy);
        if(!v){s.stage='idle';s.task='No available antibody · retrying';this.schedule(40,'start',s.id);break;}
        v.reservedBy=s.id;s.vialId=v.id;s.task=`Retrieve ${v.name}`;this.log(s.name,v.id,'Experiment requested · 25 µL required',true);this.walk(s,FRIDGE,'fridge');break;
      }
      case 'fridge':this.acquireFridge(s);break;
      case 'found':{
        const v=this.vial(s);v.location=s.id;v.holder=s.id;this.log(s.name,v.id,`Retrieved from fridge · slot ${v.actualSlot}`,false);
        if(this.policy==='qr')this.request(s,'checkout');else this.manualAction(s,'checkout');break;
      }
      case 'bench':s.stage='preparing';s.task='Preparing assay at bench';this.schedule(this.config.preparationSeconds,'prepared',s.id);break;
      case 'prepared':s.task='Taking assay plate to reader';this.walk(s,INSTRUMENT,'reader');break;
      case 'reader':if(this.instrument.length<this.config.readerCapacity)this.beginProcessing(s);else{s.stage='queued';s.task='Queued for plate reader';this.instrumentQueue.push(s.id);this.waitingSince.set(s.id,this.time);}break;
      case 'processed':{
        this.instrument=this.instrument.filter(id=>id!==s.id);const next=this.instrumentQueue.shift();if(next){this.queueSeconds+=this.time-(this.waitingSince.get(next)??this.time);this.waitingSince.delete(next);this.beginProcessing(this.scientists.find(s=>s.id===next)!);}
        const v=this.vial(s);v.volume-=25;this.log(s.name,v.id,`Experiment used 25 µL · ${v.volume} µL remaining`,false);
        if(this.policy==='qr')this.request(s,'usage');else this.manualAction(s,'usage');break;
      }
      case 'returned':{
        const v=this.vial(s);if(v.volume>0){const occupied=new Set(this.vials.filter(other=>other.id!==v.id&&other.location==='fridge').map(other=>other.actualSlot));const wrong=this.taskDraw(s,'return')<this.config.misplacedReturnProbability;const alternatives=['A1','A2','A3','B1','B2','B3','C1','C2','C3','D1','D2','D3'].filter(slot=>slot!==v.slot&&!occupied.has(slot));v.actualSlot=wrong||occupied.has(v.slot)?alternatives[0]:v.slot;if(v.actualSlot!==v.slot)this.misplacedReturns++;}v.location=v.volume===0?'discarded':'fridge';v.holder=null;if(v.volume===0)this.discarded++;
        this.log(s.name,v.id,v.volume===0?'Empty vial physically discarded':`Vial physically returned · slot ${v.actualSlot}`,false);
        if(this.policy==='qr')this.request(s,v.volume===0?'discard':'return');else this.manualAction(s,v.volume===0?'discard':'return');break;
      }
      case 'finished':s.stage='idle';this.schedule(20,'start',s.id);break;
    }
  }
  advance(seconds:number,autoResolve=false,compliance=this.config.qrCompliance){
    if(!Number.isFinite(seconds)||seconds<0)throw new Error('Advance requires nonnegative finite seconds');
    if(autoResolve)for(const action of [...this.pending])this.resolve(action.id,this.taskDraw(this.scientists.find(s=>s.id===action.scientistId)!,`confirm-${action.kind}`)<compliance);
    const end=this.time+seconds;
    while(this.agenda.length&&this.agenda[0].time<=end){const event=this.agenda.shift()!;this.time=event.time;this.handle(event);if(autoResolve){for(const action of [...this.pending])this.resolve(action.id,this.taskDraw(this.scientists.find(s=>s.id===action.scientistId)!,`confirm-${action.kind}`)<compliance);}}
    this.time=end;
  }
  snapshot():Snapshot{
    const accuracy=this.vials.filter(v=>v.location===v.recordedLocation&&v.volume===v.recordedVolume&&(v.location!=='fridge'||v.actualSlot===v.recordedSlot)).length/this.vials.length;
    const scientists=this.scientists.map(s=>{let position:Point=[...s.position];if(s.stage==='walking'){const t=Math.min(1,Math.max(0,(this.time-s.travelStart)/(s.travelEnd-s.travelStart)));position=positionOnRoute(s.route,t);}return {...s,position};});
    return structuredClone({time:this.time,policy:this.policy,config:this.config,misplacedReturns:this.misplacedReturns,operatorSeconds:this.operatorSeconds,manualUpdates:this.manualUpdates,scientists,vials:this.vials,events:this.events,pending:this.pending,completed:this.completed,searches:this.searches,searchSeconds:this.searchSeconds,queueSeconds:this.queueSeconds,scans:this.scans,skipped:this.skipped,discarded:this.discarded,accuracy,instrument:this.instrument,instrumentQueue:this.instrumentQueue,fridgeQueue:this.fridgeQueue});
  }
}
export function comparePolicies(seed=42,config:ScenarioConfig=DEFAULT_CONFIG){return (['manual','qr'] as Policy[]).map(policy=>{const sim=new LabSimulation(policy,seed,config);sim.advance(config.durationMinutes*60,true);return sim.snapshot();});}
