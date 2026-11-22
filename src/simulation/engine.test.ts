import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LabSimulation,comparePolicies,FRIDGE,INSTRUMENT} from './engine';
import {DEFAULT_CONFIG,validateConfig} from './config';
import {runExperiment,estimate} from './experiment';
import {aisleRoute,BENCHES,OPEN_LAB_AISLE_Z,OPEN_LAB_ENTRY_Z,READER_DOOR_X} from './layout';

test('same configuration reproduces the same complete event history',()=>{
  const a=new LabSimulation('qr',42),b=new LabSimulation('qr',42);
  a.advance(1800,true);b.advance(1800,true);assert.deepEqual(a.snapshot(),b.snapshot());
});
test('small interactive advances and one batch advance agree',()=>{
  const a=new LabSimulation('manual',42),b=new LabSimulation('manual',42);
  a.advance(1000);for(let i=0;i<1000;i++)b.advance(1);assert.deepEqual(a.snapshot(),b.snapshot());
});
test('material is conserved, custody stays consistent and reader capacity is respected',()=>{
  const sim=new LabSimulation('qr',42);const initial=sim.vials.reduce((sum,v)=>sum+v.volume,0);
  for(let t=0;t<7200&&sim.completed<27;t++){
    sim.advance(1,true);const s=sim.snapshot();assert.ok(s.instrument.length<=2);assert.equal(new Set(s.instrument).size,s.instrument.length);
    for(const v of s.vials){assert.ok(v.volume>=0);if(v.holder)assert.equal(v.location,v.holder);if(v.location==='discarded')assert.equal(v.volume,0);}
    const uses=s.events.filter(e=>e.action.startsWith('Experiment used')).length;
    assert.equal(s.vials.reduce((sum,v)=>sum+v.volume,0)+uses*25,initial);
  }
  assert.equal(sim.completed,27);assert.equal(sim.discarded,9);assert.equal(sim.snapshot().accuracy,1);
});
test('QR checkout waits for the operator and skipping leaves an incorrect record',()=>{
  const sim=new LabSimulation('qr');sim.advance(100);
  assert.ok(sim.pending.length>0);const action=sim.pending[0];assert.equal(action.kind,'checkout');
  const vial=sim.vials.find(v=>v.id===action.vialId)!;assert.notEqual(vial.location,vial.recordedLocation);
  sim.resolve(action.id,false);assert.equal(sim.skipped,1);assert.equal(vial.recordedLocation,'fridge');
});
test('manual moves do not silently update inventory; QR confirmations reconcile it',()=>{
  const [manual,qr]=comparePolicies();assert.ok(manual.completed>0);assert.ok(qr.completed>0);assert.ok(manual.accuracy<qr.accuracy);assert.ok(qr.scans>0);
  // A fixed comparison horizon can fall between a physical move and its scan.
  const settled=new LabSimulation('qr',42);settled.advance(7200,true);assert.equal(settled.snapshot().accuracy,1);
});
test('enabling automation resolves already waiting operator prompts',()=>{
  const sim=new LabSimulation('qr');sim.advance(100);assert.ok(sim.pending.length>0);
  sim.advance(500,true);assert.equal(sim.pending.length,0);assert.ok(sim.completed>0);
});
test('invalid calibration inputs fail before a scenario starts',()=>{
  for(const patch of [{readerCapacity:0},{scanSeconds:NaN},{qrCompliance:1.1},{manualSearchMin:80,manualSearchMax:20},{replications:2},{processingSeconds:0}])assert.throws(()=>validateConfig({...DEFAULT_CONFIG,...patch}));
});
test('missed steps preserve incorrect inventory and completion rate endpoints are honored',()=>{
  const missed=new LabSimulation('qr',42,{...DEFAULT_CONFIG,qrCompliance:0});missed.advance(7200,true);
  assert.equal(missed.scans,0);assert.equal(missed.skipped,81);assert.equal(missed.snapshot().accuracy,0);
  const recorded=new LabSimulation('manual',42,{...DEFAULT_CONFIG,manualUpdateProbability:1});recorded.advance(7200,true);
  assert.equal(recorded.manualUpdates,81);assert.equal(recorded.snapshot().accuracy,1);assert.equal(recorded.operatorSeconds,81*DEFAULT_CONFIG.manualEntrySeconds);
});
test('misplaced returns keep physical slots unique and scans record actual slots',()=>{
  const config={...DEFAULT_CONFIG,misplacedReturnProbability:1,qrCompliance:1};const sim=new LabSimulation('qr',42,config);let sawMisplacement=false;
  for(let i=0;i<1800;i++){
    sim.advance(1,true);const stored=sim.vials.filter(v=>v.location==='fridge');assert.equal(new Set(stored.map(v=>v.actualSlot)).size,stored.length);
    for(const v of stored)if(v.actualSlot!==v.slot){sawMisplacement=true;const awaiting=sim.scientists.some(s=>s.vialId===v.id);if(!awaiting)assert.equal(v.recordedSlot,v.actualSlot);}
  }
  assert.ok(sawMisplacement);assert.ok(sim.misplacedReturns>0);
});
test('changing reader capacity is honored and long processing creates contention',()=>{
  const sim=new LabSimulation('qr',42,{...DEFAULT_CONFIG,readerCapacity:1,processingSeconds:500});let sawQueue=false;
  for(let i=0;i<1200;i++){sim.advance(1,true);assert.ok(sim.instrument.length<=1);if(sim.instrumentQueue.length)sawQueue=true;}assert.ok(sawQueue);
});
test('automatic QR advances remain independent of interactive chunk size with missed steps',()=>{
  const config={...DEFAULT_CONFIG,qrCompliance:.6};const a=new LabSimulation('qr',5,config),b=new LabSimulation('qr',5,config);a.advance(1800,true);for(let i=0;i<1800;i++)b.advance(1,true);assert.deepEqual(a.snapshot(),b.snapshot());
});
test('identical policies have zero paired difference even when task ordering changes',()=>{
  const result=runExperiment({...DEFAULT_CONFIG,replications:5,manualSearchMin:5,manualSearchMax:10,manualUpdateProbability:1,manualEntrySeconds:8,misplacedReturnProbability:0});
  for(const row of result.rows)for(const key of ['completed','accuracy','searchSeconds','operatorSeconds'] as const)assert.equal(row.manual[key],row.qr[key]);
  assert.equal(result.difference.completed.mean,0);assert.equal(result.difference.completed.low,0);assert.equal(result.difference.completed.high,0);
});
test('repeated experiments reproduce raw runs, and interval calculation covers a known sample',()=>{
  const config={...DEFAULT_CONFIG,replications:5};assert.deepEqual(runExperiment(config),runExperiment(config));const e=estimate([1,2,3,4,5]);assert.equal(e.mean,3);assert.ok(Math.abs(e.low-1.03707)<.001);assert.ok(Math.abs(e.high-4.96293)<.001);
});

test('operators start at the open lab islands and use its aisle to reach the fridge',()=>{
  const sim = new LabSimulation();
  assert.deepEqual(sim.snapshot().scientists.map(s=>s.position), BENCHES);
  sim.advance(2);
  const scientist = sim.snapshot().scientists[0];
  assert.deepEqual(scientist.route, [scientist.from, [scientist.from[0], OPEN_LAB_AISLE_Z], FRIDGE]);
});

test('operator paths to and from the reader pass through the wet lab doorway',()=>{
  const doorway = [READER_DOOR_X, OPEN_LAB_ENTRY_Z];
  const outbound = aisleRoute(BENCHES[0], INSTRUMENT);
  assert.ok(outbound.some(([x,z])=>x===doorway[0]&&z===doorway[1]));
  assert.deepEqual(aisleRoute(INSTRUMENT, BENCHES[0]), [...outbound].reverse());
});
