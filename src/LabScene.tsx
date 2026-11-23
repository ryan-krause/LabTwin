import {type SpecimenEquipment} from './simulation/specimens';
import { Suspense, useLayoutEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Box, EquipmentModel, UprightFridge, equipment } from './LabEquipment';
import {floorPlan,placement} from './simulation/layout';
import type {Snapshot, Scientist} from './simulation/engine';

function Label({position,children,active=false}:{position:[number,number,number];children:React.ReactNode;active?:boolean}){
  return <Html position={position} center zIndexRange={[20,0]} style={{pointerEvents:'none'}}><div className={`scene-label ${active?'active':''}`}>{children}</div></Html>;
}
function VialModel({position,color='#d6aa50'}:{position:[number,number,number];color?:string}){
  return <group position={position}><mesh castShadow position={[0,.09,0]}><cylinderGeometry args={[.047,.047,.18,8]}/><meshStandardMaterial color="#d8e6e5" transparent opacity={.8}/></mesh><mesh position={[0,.07,0]}><cylinderGeometry args={[.038,.038,.1,8]}/><meshStandardMaterial color={color}/></mesh><Box position={[0,.2,0]} size={[.11,.055,.11]} color="#477b77" radius={.008}/></group>;
}
function Fridge({onClick,selected}:{onClick:()=>void;selected:boolean}){
  const p=placement('fridge');
  return <group position={[p.x,0,p.z]} rotation={[0,Math.PI/2,0]} onClick={e=>{e.stopPropagation();onClick();}} onPointerOver={()=>{document.body.style.cursor='pointer';}} onPointerOut={()=>{document.body.style.cursor='auto';}}>
    <UprightFridge showRacks/>
    <Label position={[0,2.75,0]} active={selected}><span className="label-icon">❄</span> Antibody fridge <span className="temp">4°C</span></Label>
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,.025,.6]}><ringGeometry args={[.9,1,48]}/><meshBasicMaterial color={selected?'#dca849':'#7ca49a'} transparent opacity={.7}/></mesh>
  </group>;
}
function Instrument({busy,queue,capacity,selected,onSelect}:{busy:number;queue:number;capacity:number;selected:boolean;onSelect:()=>void}){
  const p=placement('reader');
  return <group position={[p.x,0,p.z]} onClick={event=>{event.stopPropagation();onSelect();}}>
    <Box position={[0,.42,0]} size={[2.3,.84,1.2]} color="#adbfba"/><Box position={[0,.89,0]} size={[2.46,.12,1.32]} color="#e3eae5"/>
    <Box position={[0,1.28,0]} size={[1.65,.72,1.02]} color="#e5e9e3"/>
    <Box position={[0,1.65,-.1]} size={[1.67,.13,.9]} color="#668b92"/>
    <Box position={[-.4,1.32,.53]} size={[.54,.3,.035]} color="#254a52"/>
    <Box position={[-.4,1.32,.56]} size={[.37,.14,.018]} color={busy?'#81c6a2':'#698d98'}/>
    <Box position={[.4,1.15,.53]} size={[.48,.06,.04]} color="#344c51"/>
    {selected&&<Label position={[0,2.25,0]} active>Plate reader <span className="temp">{busy}/{capacity} slots{queue>0?` · ${queue} waiting`:''}</span></Label>}
  </group>;
}
function ScientistModel({scientist:s,selected,onSelect,carrying,snapshotTime}:{snapshotTime:number;scientist:Scientist;selected:boolean;onSelect:()=>void;carrying:boolean}){
  const start=useRef<[number,number,number]>([s.position[0],0,s.position[1]]);
  const group=useRef<THREE.Group>(null);const legs=useRef<THREE.Group>(null);
  useFrame(({clock},delta)=>{
    const model=group.current;
    if(model){
      const target=new THREE.Vector3(s.position[0],0,s.position[1]);
      const dx=target.x-model.position.x;
      const dz=target.z-model.position.z;
      if(s.stage==='walking'&&Math.hypot(dx,dz)>.01)model.rotation.y=Math.atan2(dx,dz);
      model.position.lerp(target,Math.min(1,delta*8));
    }
    if(legs.current)legs.current.rotation.z=s.stage==='walking'&&snapshotTime>=s.travelStart?Math.sin(clock.elapsedTime*9)*.12:0;
  });
  return <group ref={group} position={start.current} rotation={[0,s.bay?Math.PI/2:0,0]} onClick={e=>{e.stopPropagation();onSelect();}}>
    <group ref={legs}><Box position={[-.12,.23,0]} size={[.15,.44,.19]} color="#384d5b"/><Box position={[.12,.23,0]} size={[.15,.44,.19]} color="#384d5b"/>
    <Box position={[-.12,.05,.06]} size={[.18,.1,.29]} color="#2d3e44"/><Box position={[.12,.05,.06]} size={[.18,.1,.29]} color="#2d3e44"/></group>
    <Box position={[0,.71,0]} size={[.48,.58,.3]} color="#f5f4ec"/>
    <Box position={[0,.84,.16]} size={[.1,.26,.025]} color={s.color}/>
    <Box position={[-.31,.7,0]} size={[.13,.48,.18]} color="#edeee6"/><Box position={[.31,.7,.07]} size={[.13,.48,.18]} color="#edeee6"/>
    <Box position={[-.31,.43,0]} size={[.12,.12,.15]} color="#8ebdc4"/><Box position={[.31,.43,.07]} size={[.12,.12,.15]} color="#8ebdc4"/>
    <Box position={[0,1.16,0]} size={[.36,.36,.34]} color={s.id==='s2'?'#855b43':s.id==='s1'?'#c99874':'#e3b48b'} radius={.07}/>
    <Box position={[0,1.34,-.035]} size={[.38,.13,.32]} color={s.id==='s0'?'#34332f':s.id==='s1'?'#6c4e34':'#2f3234'}/>
    {carrying&&<VialModel position={[.32,.5,.2]}/>}
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,.012,0]}><ringGeometry args={[.35,.4,32]}/><meshBasicMaterial color={selected?'#e2a64b':s.color} transparent opacity={.85}/></mesh>
    {selected&&<Label position={[0,1.75,0]} active>{s.name.split(' ')[0]}{s.stage==='operator'&&<span className="operator-dot">!</span>}</Label>}
  </group>;
}
const FLOOR_CENTER_Z = 7.55;
function FloorPlan(){
  return <>
    <Box position={[0,-.23,FLOOR_CENTER_Z]} size={[19.2,.4,23.2]} color="#aebfb9"/>
    <Box position={[0,0,15.9]} size={[19,.08,6.4]} color="#dbe3e7"/>
    <Box position={[0,0,11.75]} size={[19,.08,1.9]} color="#b9c8c2"/>
    <Box position={[0,0,6.3]} size={[19,.08,9]} color="#dce6e7"/>
    <Box position={[-2.25,0,-1.1]} size={[14.5,.08,5.8]} color="#dce5de"/>
    <Box position={[7.25,0,-1.1]} size={[4.5,.08,5.8]} color="#e8e0d2"/>
    {floorPlan.filter(p=>p.kind.startsWith('wall')).map(p=>{
      const window=p.kind.includes('window');
      const height=window?1.16:p.id==='outer-east'?.95:.65;
      return <group key={p.id} position={[p.x,0,p.z]} rotation={[0,p.rotated?Math.PI/2:0,0]}>
        <Box position={[0,height/2,0]} size={[p.width,height,p.depth]} color={window?'#98b9c7':'#acbfb6'}/>
        {window&&<Box position={[0,.77,0]} size={[.06,.78,p.depth+.03]} color="#6d909d"/>}
      </group>;
    })}
  </>;
}

function FitFloor({plan}:{plan:boolean}) {
  const {camera,size}=useThree();
  useLayoutEffect(()=>{
    if(camera instanceof THREE.OrthographicCamera){
      camera.zoom=Math.min(size.width/(plan?24.5:32),size.height/(plan?20.4:22.8));
      camera.updateProjectionMatrix();
    }
  },[camera,plan,size.width,size.height]);
  return null;
}

export default function LabScene({snapshot,selected,onSelect}:{snapshot:Snapshot;selected:string;onSelect:(id:string)=>void}){
  const [resetKey,setResetKey]=useState(0);
  const [plan,setPlan]=useState(false);
  const [equipmentId,setEquipmentId]=useState('');
  const wasteBins=[placement('waste'),placement('waste-chemistry')];
  const selectableEquipment=[...equipment,placement('reader'),...wasteBins];
  const selectedEquipment=selectableEquipment.find(item=>item.id===equipmentId);
  const equipmentUse=snapshot.specimenEquipment[equipmentId as SpecimenEquipment];
  const selectEquipment=(id:string)=>{
    setEquipmentId(id);
    if(id==='specimen-fridge') onSelect(id);
  };
  return <><div className="equipment-toolbar">
    <button aria-pressed={plan} onClick={()=>setPlan(!plan)}>{plan?'3D view':'Floor plan'}</button>
    <label htmlFor="equipment-view">Lab equipment</label>
    <select id="equipment-view" value={equipmentId} onChange={event=>selectEquipment(event.target.value)}>
      <option value="">Select equipment</option>
      {selectableEquipment.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
    </select>
    {selectedEquipment&&<p role="status">{selectedEquipment.name} · {selectedEquipment.id==='inventory' ? 'Specimen accession and barcode scanning' : selectedEquipment.id.startsWith('bay-') ? "Lab bay " + (Number(selectedEquipment.id.split('-')[1])+1) : selectedEquipment.z>1.8 ? "Open wet lab" : selectedEquipment.x>5 ? "Chemistry support" : "Dry analytics"}{equipmentUse&&` · ${equipmentUse.active?'In use':'Available'} · ${equipmentUse.queue.length} waiting`}</p>}
  </div><div className="scene-wrap"><Canvas key={`${plan}-${resetKey}`} shadows orthographic camera={{position:plan?[-FLOOR_CENTER_Z,24,.001]:[12-FLOOR_CENTER_Z,13,15],near:.1,far:100}} dpr={[1,2]}>
    <FitFloor plan={plan}/><color attach="background" args={['#e6ece9']}/><ambientLight intensity={1.5}/><directionalLight castShadow position={[-9,18,7]} intensity={2.5} shadow-mapSize={[2048,2048]} shadow-camera-left={-22} shadow-camera-right={22} shadow-camera-top={16} shadow-camera-bottom={-16} shadow-bias={-.001}/>
    <Suspense fallback={null}>
      <group position={[0,-.05,0]} rotation={[0,-Math.PI/2,0]}>
        <FloorPlan/>
        <Fridge onClick={()=>onSelect('fridge')} selected={selected==='fridge'}/>
        <Instrument busy={snapshot.instrument.length} queue={snapshot.instrumentQueue.length} capacity={snapshot.config.readerCapacity} selected={equipmentId==='reader'} onSelect={()=>selectEquipment('reader')}/>
        {wasteBins.map(waste=><group key={waste.id} position={[waste.x,0,waste.z]} rotation={[0,waste.rotated?Math.PI/2:0,0]} onClick={event=>{event.stopPropagation();selectEquipment(waste.id);}}>
          <Box position={[0,.37,0]} size={[.6,.7,.65]} color="#d5ae64"/>
          <Box position={[0,.75,0]} size={[.68,.1,.7]} color="#9d7744"/>
          {equipmentId===waste.id&&<Label position={[0,1.3,0]} active>{waste.name}</Label>}
        </group>)}
        {equipment.map(item=><EquipmentModel key={item.id} item={item} selected={equipmentId===item.id} onSelect={()=>selectEquipment(item.id)}/>)}
        {snapshot.scientists.map(s=><ScientistModel snapshotTime={snapshot.time} key={s.id} scientist={s} carrying={snapshot.vials.some(v=>v.holder===s.id)||snapshot.specimens.some(item=>item.location===s.id)} selected={selected===s.id} onSelect={()=>onSelect(s.id)}/>)}
      </group>

    </Suspense>
    <OrbitControls makeDefault target={[-FLOOR_CENTER_Z,0,0]} enableRotate={!plan} minZoom={5} maxZoom={95} maxPolarAngle={plan?.001:Math.PI/2.6} minPolarAngle={plan?.001:Math.PI/6} enablePan minAzimuthAngle={-Math.PI/2} maxAzimuthAngle={Math.PI/2}/>
  </Canvas><div className="scene-instructions">{plan?'Scroll to zoom · Select equipment or staff':'Drag to orbit · Scroll to zoom · Select equipment or staff'}</div><button className="view-reset" onClick={()=>setResetKey(k=>k+1)} title="Reset camera">Reset view</button></div></>;
}
