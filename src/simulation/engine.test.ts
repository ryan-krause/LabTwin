import {test} from 'node:test';
import assert from 'node:assert/strict';
import {computeReorderForecasts, slotStorageTemp} from '../fridge/model';
import {LabSimulation,FRIDGE,INSTRUMENT} from './engine';
import {DEFAULT_CONFIG,validateConfig} from './config';
import {reserveDeparture,STAFF_CLEARANCE} from './traffic';
import {aisleRoute,BAY_WORKSTATIONS,SPECIMEN_STATIONS,specimenRoute,BENCHES,OPEN_LAB_AISLE_Z,floorPlan,WASTE,CHEMISTRY_WASTE} from './layout';

test('same configuration reproduces the same complete event history',()=>{
  const a=new LabSimulation(42),b=new LabSimulation(42);
  a.advance(1800,true);b.advance(1800,true);assert.deepEqual(a.snapshot(),b.snapshot());
});
test('small interactive advances and one batch advance agree',()=>{
  const a=new LabSimulation(42),b=new LabSimulation(42);
  a.advance(1000);for(let i=0;i<1000;i++)b.advance(1);assert.deepEqual(a.snapshot(),b.snapshot());
});
test('material is conserved, custody stays consistent and reader capacity is respected',()=>{
  const sim=new LabSimulation(42);const initial=sim.vials.reduce((sum,v)=>sum+v.volume,0);
  for(let t=0;t<3600;t++){
    sim.advance(1,true);const s=sim.snapshot();assert.ok(s.instrument.length<=2);assert.equal(new Set(s.instrument).size,s.instrument.length);
    for(const v of s.vials){assert.ok(v.volume>=0);if(v.holder)assert.equal(v.location,v.holder);if(v.location==='discarded')assert.equal(v.volume,0);}
    const consumed=s.events.reduce((sum,e)=>{const m=/^Experiment used (\d+(?:\.\d+)?) µL/.exec(e.action);return sum+(m?Number(m[1]):0);},0);
    assert.equal(s.vials.reduce((sum,v)=>sum+v.volume,0)+consumed,initial);
  }
  assert.ok(sim.completed>=25);assert.equal(sim.snapshot().accuracy,1);
});
test('QR checkout waits for the operator and skipping leaves an incorrect record',()=>{
  const sim=new LabSimulation();sim.advance(100);
  assert.ok(sim.pending.length>0);const action=sim.pending[0];assert.equal(action.kind,'checkout');
  const vial=sim.vials.find(v=>v.id===action.vialId)!;assert.notEqual(vial.location,vial.recordedLocation);
  sim.resolve(action.id,false);assert.equal(sim.skipped,1);assert.equal(vial.recordedLocation,'fridge');
});

test('enabling automation resolves already waiting operator prompts',()=>{
  const sim=new LabSimulation();sim.advance(100);assert.ok(sim.pending.length>0);
  sim.advance(500,true);assert.equal(sim.pending.length,0);assert.ok(sim.completed>0);
});
test('invalid calibration inputs fail before a scenario starts',()=>{
  for(const patch of [{readerCapacity:0},{scanSeconds:NaN},{qrCompliance:1.1},{qrSearchMin:80,qrSearchMax:20},{processingSeconds:0}])assert.throws(()=>validateConfig({...DEFAULT_CONFIG,...patch}));
});
test('missed steps preserve incorrect inventory and completion rate endpoints are honored',()=>{
  const missed=new LabSimulation(42,{...DEFAULT_CONFIG,qrCompliance:0,misplacedReturnProbability:0});missed.advance(3600,true);
  assert.equal(missed.scans,0);assert.ok(missed.skipped>0);assert.ok(missed.snapshot().accuracy<1);
  const recorded=new LabSimulation(42,{...DEFAULT_CONFIG,qrCompliance:1,misplacedReturnProbability:0});recorded.advance(3600,true);
  assert.equal(recorded.skipped,0);assert.equal(recorded.rejected,0);assert.ok(recorded.scans>=recorded.completed*3);assert.equal(recorded.snapshot().accuracy,1);
});
test('misplaced returns keep physical slots unique and scans record actual slots',()=>{
  const config={...DEFAULT_CONFIG,misplacedReturnProbability:1,qrCompliance:1};const sim=new LabSimulation(42,config);let sawMisplacement=false;
  for(let i=0;i<1800;i++){
    sim.advance(1,true);const stored=sim.vials.filter(v=>v.location==='fridge');assert.equal(new Set(stored.map(v=>v.actualSlot)).size,stored.length);
    for(const v of stored)if(v.actualSlot!==v.slot){sawMisplacement=true;const awaiting=sim.scientists.some(s=>s.vialId===v.id);if(!awaiting)assert.equal(v.recordedSlot,v.actualSlot);}
  }
  assert.ok(sawMisplacement);assert.ok(sim.misplacedReturns>0);
});
test('changing reader capacity is honored and long processing creates contention',()=>{
  const sim=new LabSimulation(42,{...DEFAULT_CONFIG,readerCapacity:1,processingSeconds:500});let sawQueue=false;
  for(let i=0;i<1200;i++){sim.advance(1,true);assert.ok(sim.instrument.length<=1);if(sim.instrumentQueue.length)sawQueue=true;}assert.ok(sawQueue);
});
test('automatic QR advances remain independent of interactive chunk size with missed steps',()=>{
  const config={...DEFAULT_CONFIG,qrCompliance:.6};const a=new LabSimulation(5,config),b=new LabSimulation(5,config);a.advance(1800,true);for(let i=0;i<1800;i++)b.advance(1,true);assert.deepEqual(a.snapshot(),b.snapshot());
});



test('operators start at the open lab islands and use its aisle to reach the fridge',()=>{
  const sim = new LabSimulation();
  assert.deepEqual(sim.snapshot().scientists.filter(s=>s.bay===undefined).map(s=>s.position), BENCHES);
  sim.advance(3600/DEFAULT_CONFIG.antibodyArrivalRate);
  const scientist = sim.snapshot().scientists[0];
  assert.deepEqual(scientist.route, [scientist.from, [scientist.from[0], OPEN_LAB_AISLE_Z], [FRIDGE[0], OPEN_LAB_AISLE_Z], FRIDGE]);
});

test('approved workflow routes clear equipment and walls with operator clearance',()=>{
  for(const from of [...BENCHES,FRIDGE,INSTRUMENT,WASTE,CHEMISTRY_WASTE]){
    for(const to of [...BENCHES,FRIDGE,INSTRUMENT,WASTE,CHEMISTRY_WASTE]){
      const route=aisleRoute(from,to);
      for(const [i,a] of route.slice(0,-1).entries()){
        const b=route[i+1];
        for(const p of floorPlan){
          const dx=(p.rotated?p.depth:p.width)/2+.26;
          const dz=(p.rotated?p.width:p.depth)/2+.26;
          assert.ok(Math.max(a[0],b[0])<=p.x-dx || Math.min(a[0],b[0])>=p.x+dx ||
            Math.max(a[1],b[1])<=p.z-dz || Math.min(a[1],b[1])>=p.z+dz, p.name);
        }
      }
    }
  }
});

test('bay staff share equipment and return distinct specimens to their rack slots',()=>{
  const sim = new LabSimulation();
  const initial = sim.snapshot();
  assert.deepEqual(initial.scientists.filter(s=>s.bay).map(s=>s.position), BAY_WORKSTATIONS.map(b=>b.desk));
  let observedParallelUse=false;
  for(let i=0;i<300;i++){
    sim.advance(15,true);
    const equipment=sim.snapshot().specimenEquipment;
    observedParallelUse ||= Boolean(equipment.centrifuge.active && equipment['centrifuge-2'].active);
  }
  const result=sim.snapshot();
  assert.ok(observedParallelUse);
  const chilled=result.specimens.filter(item=>item.experiment!=='H&E staining');
  assert.equal(chilled.length,6);
  assert.ok(chilled.every(item=>item.location==='FRIDGE-02' && item.status==='archived' && !item.holder));
  assert.deepEqual(result.specimens.map(item=>item.slot),initial.specimens.map(item=>item.slot));
  assert.equal(result.scientists.filter(s=>s.bay).reduce((n,s)=>n+s.experiments,0),8);
});

test('specimen routes clear furnishings and partitions',()=>{
  const stops=['desk','cabinet',...Object.keys(SPECIMEN_STATIONS)] as Parameters<typeof specimenRoute>[1][];
  for(const bay of [1,2])for(const from of stops)for(const to of stops){
    if(from===to)continue;
    const route=specimenRoute(bay,from,to);
    route.slice(1).forEach((b,index)=>{
      const a=route[index];
      for(const p of floorPlan){
        const dx=(p.rotated?p.depth:p.width)/2+.26;
        const dz=(p.rotated?p.width:p.depth)/2+.26;
        assert.ok(Math.max(a[0],b[0])<=p.x-dx || Math.min(a[0],b[0])>=p.x+dx ||
          Math.max(a[1],b[1])<=p.z-dz || Math.min(a[1],b[1])>=p.z+dz,
          `${bay} ${from} to ${to}: ${a} → ${b} crosses ${p.id}`);
      }
    });
  }
});

test('configured arrivals dispatch eligible requests FIFO and stop at specimen stockout',()=>{
  const sim=new LabSimulation(42,{
    ...DEFAULT_CONFIG,antibodyArrivalRate:0,flowArrivalRate:60,ddpcrArrivalRate:0,microscopyArrivalRate:0,histologyArrivalRate:0,
  });
  sim.advance(59,true);
  assert.equal(sim.snapshot().requests.length,0);
  sim.advance(121,true);
  const early=sim.snapshot().requests;
  assert.deepEqual(early.map(r=>r.arrivedAt),[60,120,180]);
  assert.deepEqual(early.map(r=>r.technicianId),['s3','s4',null]);
  sim.advance(2400,true);
  const final=sim.snapshot();
  const completed=final.requests.filter(r=>r.completedAt!==null);
  assert.equal(completed.length,2);
  assert.ok(completed.every(r=>r.assignedAt!>=r.arrivedAt && r.step===6));
  assert.ok(final.requests.slice(2).every(r=>r.stockout && r.technicianId===null));
  assert.ok(final.specimens.filter(s=>s.experiment==='Flow cytometry').every(s=>s.remaining===0));
  assert.ok(final.specimens.filter(s=>s.experiment!=='Flow cytometry').every(s=>s.remaining===1));
});

test('zero arrival rates prevent work and older assumptions get default rates',()=>{
  const old={...DEFAULT_CONFIG} as Partial<typeof DEFAULT_CONFIG>;
  delete old.flowArrivalRate;
  assert.equal(validateConfig(old).flowArrivalRate,DEFAULT_CONFIG.flowArrivalRate);
  const sim=new LabSimulation(42,{
    ...DEFAULT_CONFIG,antibodyArrivalRate:0,flowArrivalRate:0,ddpcrArrivalRate:0,microscopyArrivalRate:0,histologyArrivalRate:0,
  });
  sim.advance(7200,true);
  assert.equal(sim.snapshot().requests.length,0);
  assert.equal(sim.snapshot().completed,0);
  assert.equal(sim.snapshot().searches,0);
});

test('walking reservations prevent simultaneous staff paths from crossing',()=>{
  const westbound={route:[[3,0],[-3,0]] as [number,number][],travelStart:0,travelEnd:12};
  assert.ok(reserveDeparture(0,[[-3,0],[3,0]],12,[westbound])>0);
  assert.equal(reserveDeparture(0,[[-3,2],[3,2]],12,[westbound]),0);
  const sim=new LabSimulation();
  let sawYield=false;
  for(let i=0;i<1200;i++){
    sim.advance(1,true);
    const {scientists,time}=sim.snapshot();
    const walking=scientists.filter(s=>s.stage==='walking');
    sawYield ||= walking.some(s=>s.travelStart>time);
    const moving=walking.filter(s=>s.travelStart<=time && time<s.travelEnd);
    for(const [i,a] of moving.entries()){
      for(const b of moving.slice(i+1)){
        assert.ok(Math.hypot(a.position[0]-b.position[0],a.position[1]-b.position[1])>=STAFF_CLEARANCE-1e-8);
      }
    }
  }
  assert.ok(sawYield);
});

test('H&E uses chemistry, external scanning and digital review, then stocks out',()=>{
  const sim=new LabSimulation(42,{
    ...DEFAULT_CONFIG,antibodyArrivalRate:0,flowArrivalRate:0,ddpcrArrivalRate:0,microscopyArrivalRate:0,histologyArrivalRate:120,
  });
  sim.advance(3000,true);
  const result=sim.snapshot();
  const completed=result.requests.filter(request=>request.completedAt!==null);
  assert.equal(completed.length,2);
  assert.ok(completed.every(request=>request.step===7));
  assert.ok(result.requests.filter(request=>request.completedAt===null).every(request=>request.stockout));
  assert.equal(result.histologyReagentBatches,0);
  assert.equal(result.histologyWasteBatches,2);
  for(const request of completed){
    const actions=result.events.filter(event=>event.vialId===request.specimenId).map(event=>event.action);
    assert.deepEqual(actions.filter(action=>action.endsWith(' started')),[
      'H&E staining and coverslipping started','External slide scanning started','Slide review started',
    ]);
    assert.equal(result.specimens.find(item=>item.id===request.specimenId)?.location,'CHEM-RACK');
  }
});

test('QR rehearsal rejects downstream updates after a skipped checkout', ()=>{
  const sim=new LabSimulation();
  sim.advance(100);
  const checkout=sim.pending[0];
  sim.resolve(checkout.id,false);
  for(let i=0;i<600&&!sim.pending.some(action=>action.kind==='usage');i++)sim.advance(1);
  const usage=sim.pending.find(action=>action.kind==='usage'&&action.vialId===checkout.vialId)!;
  assert.match(usage.rejection??'', /Check out this vial first/);
  sim.resolve(usage.id,true);
  assert.equal(sim.snapshot().rejected,1);
  assert.ok(sim.snapshot().events.some(event=>event.action.startsWith('Inventory rejected usage')));
});


test('all workflows wait for their first arrival and share visible request records',()=>{
  const sim=new LabSimulation(42,{
    ...DEFAULT_CONFIG,antibodyArrivalRate:60,flowArrivalRate:60,ddpcrArrivalRate:60,microscopyArrivalRate:60,histologyArrivalRate:60,
  });
  sim.advance(59);
  const before=sim.snapshot();
  assert.equal(before.requests.length,0);
  assert.ok(before.scientists.every(s=>s.stage==='idle' && !s.requestId && !s.vialId && !s.specimenId));
  assert.equal(before.searches,0);
  sim.advance(1);
  const arrived=sim.snapshot();
  assert.equal(arrived.requests.length,7);
  assert.equal(new Set(arrived.requests.map(r=>r.id)).size,7);
  assert.ok(arrived.requests.every(r=>r.arrivedAt===60));
  assert.equal(arrived.requests.filter(r=>r.kind==='antibody').length,3);
  assert.equal(arrived.requests.filter(r=>r.kind==='specimen').length,4);
  assert.equal(arrived.requests.filter(r=>r.technicianId===null).length,2);
  for(const scientist of arrived.scientists){
    const request=arrived.requests.find(r=>r.id===scientist.requestId)!;
    assert.ok(request);
    assert.equal(request.technicianId,scientist.id);
    assert.equal(request.assignedAt,60);
    assert.equal(request.kind,scientist.bay===undefined?'antibody':'specimen');
  }
});

test('busy staff take the oldest ready request from the shared queue',()=>{
  const sim=new LabSimulation(42,{
    ...DEFAULT_CONFIG,antibodyArrivalRate:120,flowArrivalRate:120,ddpcrArrivalRate:120,microscopyArrivalRate:0,histologyArrivalRate:0,
  });
  for(let t=0;t<1800;t++){
    const before=sim.snapshot();
    sim.advance(1,true);
    const after=sim.snapshot();
    for(const request of after.requests.filter(r=>r.assignedAt!==null && before.requests.find(old=>old.id===r.id)?.assignedAt===null)){
      const earlier=after.requests.slice(0,after.requests.indexOf(request));
      assert.ok(earlier.every(r=>r.kind!==request.kind || r.stockout || r.assignedAt!==null));
    }
  }
  const result=sim.snapshot();
  assert.ok(result.requests.some(r=>r.kind==='antibody' && r.assignedAt!>r.arrivedAt));
  assert.ok(result.requests.some(r=>r.kind==='specimen' && r.assignedAt!>r.arrivedAt));
});

test('request lifecycle tracks work, completion, custody IDs and stockouts without phantom assignments',()=>{
  const sim=new LabSimulation();
  for(let t=0;t<3600;t++){
    sim.advance(1,true);
    const snapshot=sim.snapshot();
    for(const scientist of snapshot.scientists){
      const active=snapshot.requests.filter(r=>r.technicianId===scientist.id && r.completedAt===null);
      assert.ok(active.length<=1);
      if(scientist.requestId){
        assert.equal(active.length,1);
        assert.equal(active[0].id,scientist.requestId);
      }else assert.equal(active.length,0);
    }
    for(const request of snapshot.requests){
      if(request.assignedAt!==null) assert.ok(request.assignedAt>=request.arrivedAt);
      if(request.completedAt!==null) assert.ok(request.completedAt>=request.assignedAt!);
      if(request.stockout) assert.equal(request.technicianId,null);
    }
    for(const action of snapshot.pending){
      const request=snapshot.requests.find(r=>r.id===action.experimentId)!;
      assert.equal(request.kind,'antibody');
      assert.equal(request.technicianId,action.scientistId);
      assert.equal(request.vialId,action.vialId);
      assert.equal(request.completedAt,null);
    }
  }
  const result=sim.snapshot();
  const antibodies=result.requests.filter(r=>r.kind==='antibody');
  assert.ok(result.completed>=25);
  assert.equal(antibodies.filter(r=>r.completedAt!==null).length,result.completed);
  assert.ok(antibodies.filter(r=>r.completedAt!==null).every(r=>r.step===6));
  assert.equal(antibodies.filter(r=>r.stockout).length,result.antibodyStockouts);
  assert.ok(result.requests.filter(r=>r.kind==='specimen' && r.completedAt!==null).length>0);
});


test('legacy baseline settings are discarded when loading saved assumptions',()=>{
  const config=validateConfig({...DEFAULT_CONFIG,manualSearchMin:20,manualSearchMax:75,manualUpdateProbability:1,manualEntrySeconds:12,durationMinutes:30,replications:20});
  assert.ok(!Object.keys(config).some(key=>key.startsWith('manual')));
  assert.ok(!('replications' in config));
  assert.equal(config.blockAlarmedVials,true);
  const sim=new LabSimulation(config.seed,config);
  sim.advance(100);
  assert.ok(sim.pending.some(action=>action.kind==='checkout'));
  sim.advance(3600,true);
  assert.ok(sim.completed>=25);
  assert.equal(sim.snapshot().accuracy,1);
});

test('all demo vials start at 0 RT and 0 F/T with dual-zone storage and realistic volumes',()=>{
  const sim=new LabSimulation(42);
  const {vials}=sim.snapshot();
  assert.equal(vials.length,80);
  for(const v of vials){
    assert.equal(v.rtSeconds,0);
    assert.equal(v.recordedRtSeconds,0);
    assert.equal(v.freezeThawCycles,0);
    assert.equal(v.recordedFreezeThawCycles,0);
    assert.equal(v.physicalStability.severity,'ok');
    assert.equal(v.recordedStability.severity,'ok');
    assert.ok(v.volume>=50 && v.volume<=2000);
    assert.equal(v.storageTemp,slotStorageTemp(v.slot));
  }
});

test('4C conjugate misplaced into -20C freezer triggers freeze-prohibited quarantine and blocks checkout',()=>{
  const sim=new LabSimulation(42,{...DEFAULT_CONFIG,misplacedReturnProbability:1,qrCompliance:1,blockAlarmedVials:true});
  sim.advance(7200,true);
  const s=sim.snapshot();
  const frozenConjugate=s.vials.find(v=>v.storageTemp==='4C' && v.recordedStability.alerts.includes('freeze-prohibited'));
  assert.ok(frozenConjugate,'Expected at least one 4C conjugate misplaced into -20C rack');
  assert.equal(frozenConjugate.recordedStability.quarantined,true);
  assert.ok(s.quarantinedVials>=1);
});

test('cumulative RT exposure triggers alarm at exact limit regardless of step size and quarantines vial',()=>{
  const config={...DEFAULT_CONFIG,misplacedReturnProbability:0,benchReturnDelaySeconds:7200,qrCompliance:1,blockAlarmedVials:true};
  const a=new LabSimulation(42,config),b=new LabSimulation(42,config);
  a.advance(36000,true);
  for(let i=0;i<600;i++)b.advance(60,true);
  assert.deepEqual(a.snapshot(),b.snapshot());
  const result=a.snapshot();
  const rtAlarmed=result.vials.find(v=>v.recordedStability.alerts.includes('rt-exceeded'));
  assert.ok(rtAlarmed,'Expected tandem conjugate to exceed 8h cumulative RT exposure');
  assert.equal(rtAlarmed.recordedStability.quarantined,true);
});

test('unblocked alarmed vials still run assays and count as compromised',()=>{
  const sim=new LabSimulation(42,{...DEFAULT_CONFIG,misplacedReturnProbability:1,qrCompliance:1,blockAlarmedVials:false});
  sim.advance(7200,true);
  const result=sim.snapshot();
  assert.ok(result.physicalAlarms>0);
  assert.ok(result.compromisedAssays>0);
});

test('disposition quarantine runs once a day by default and assigns scientists to discard quarantined vials',()=>{
  // Default rate is 1 run/day (86400s): no quarantine disposition requests before 24h
  const config={...DEFAULT_CONFIG,misplacedReturnProbability:1,qrCompliance:1,blockAlarmedVials:true,flowArrivalRate:0,ddpcrArrivalRate:0,microscopyArrivalRate:0,histologyArrivalRate:0};
  const sim=new LabSimulation(42,config);
  sim.advance(7200,true);
  const beforeDay=sim.snapshot();
  assert.ok(beforeDay.quarantinedVials>0);
  assert.equal(beforeDay.quarantineDisposed,0);
  assert.equal(beforeDay.requests.filter(r=>r.kind==='quarantine').length,0);

  // Advancing past 24h (86400s) triggers the daily disposition quarantine sweep
  sim.advance(84000,true);
  const afterDay=sim.snapshot();
  const qReqs=afterDay.requests.filter(r=>r.kind==='quarantine');
  assert.ok(qReqs.length>0,'Expected disposition quarantine requests at 24h');
  assert.ok(qReqs.some(r=>r.arrivedAt===86400));
  assert.ok(qReqs.every(r=>r.completedAt!==null && r.step===3));
  assert.ok(afterDay.quarantineDisposed>=beforeDay.quarantinedVials);
  for(const req of qReqs){
    const vial=afterDay.vials.find(v=>v.id===req.vialId)!;
    assert.equal(vial.location,'discarded');
    assert.equal(vial.recordedLocation,'discarded');
    assert.equal(vial.volume,0);
  }

  // Setting quarantineDispositionPerDay to 0 disables the workflow
  const disabled=new LabSimulation(42,{...config,quarantineDispositionPerDay:0});
  disabled.advance(90000,true);
  assert.equal(disabled.snapshot().quarantineDisposed,0);
  assert.equal(disabled.snapshot().requests.filter(r=>r.kind==='quarantine').length,0);
});


test('pre-plate volume check skips under-volume vials and prevents aborted 96-well plates',()=>{
  const base={...DEFAULT_CONFIG,misplacedReturnProbability:0,qrCompliance:1,plateRequiredVolume:100,flowArrivalRate:0,ddpcrArrivalRate:0,microscopyArrivalRate:0,histologyArrivalRate:0};
  // With pre-plate volume check enabled: AB-003 (125 µL) drops to 25 µL after 1 plate and is skipped instead of aborting a plate
  const checked=new LabSimulation(42,{...base,checkVolumeBeforePlate:true});
  checked.advance(7200,true);
  const checkedSnap=checked.snapshot();
  assert.ok(checkedSnap.lowVolumeSkips>0,'Expected pre-plate check to skip partial vial below 100 µL');
  assert.equal(checkedSnap.abortedPlates,0,'Expected zero aborted 96-well plates when pre-plate check is enabled with accurate records');
  const ab003=checkedSnap.vials.find(v=>v.id==='AB-003')!;
  assert.equal(ab003.volume,25);

  // Without pre-plate volume check: scientist grabs the 25 µL partial vial and aborts the 96-well plate at the bench
  const unchecked=new LabSimulation(42,{...base,checkVolumeBeforePlate:false});
  unchecked.advance(7200,true);
  const uncheckedSnap=unchecked.snapshot();
  assert.ok(uncheckedSnap.abortedPlates>0,'Expected aborted 96-well plates when volume is not checked before starting');
  assert.ok(uncheckedSnap.events.some(e=>e.action.includes('96-well plate aborted')));
});


test('predictive stockout forecasts compare constrained schedule horizon against vendor lead time', () => {
  const sim = new LabSimulation(42, {
    ...DEFAULT_CONFIG,
    antibodyArrivalRate: 0.5, // 12 assays/day per target
    plateRequiredVolume: 50,
    scheduleHorizonDays: 7,
  });
  const snap = sim.snapshot();
  assert.equal(snap.schedule.horizonDays, 7);
  assert.equal(snap.schedule.targets.length, 3);
  const cd3 = snap.schedule.targets.find(t => t.target === 'CD3')!;
  assert.equal(cd3.scheduledAssays, 84); // 0.5 * 24 * 7

  // Construct a scenario where stockout is in 6 days (< 10-day vendor lead time) within a 7-day horizon -> critical
  const constrainedVials = [{
    ...sim.vials.find(v => v.id === 'AB-001')!,
    status: 'stored' as const,
    checkedOutAt: null,
    revision: 0,
    volume: 300, // 6 assays @ 50 uL = 6 days @ 1 assay/day
    leadTimeDays: 10,
  }];
  const schedule = {
    simTimeSeconds: 0,
    horizonDays: 7,
    plateRequiredVolume: 50,
    targets: [{target: 'CD3', scheduledAssays: 7, requiredVolumeUl: 50, assaysPerDay: 1}],
  };
  const critical = computeReorderForecasts(constrainedVials, schedule);
  assert.equal(critical[0].urgency, 'critical');
  assert.match(critical[0].headline, /will stock out in 6 days based on 7 scheduled assays, but vendor lead time is 10 days/);

  // Constraining the schedule horizon to 3 days hides a day-6 stockout (we don't know the future beyond 3 days!)
  const shortHorizon = computeReorderForecasts(constrainedVials, {...schedule, horizonDays: 3, targets: [{target: 'CD3', scheduledAssays: 3, requiredVolumeUl: 50, assaysPerDay: 1}]});
  assert.equal(shortHorizon[0].urgency, 'ok');
});
