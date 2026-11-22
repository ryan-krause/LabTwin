import { Suspense, useLayoutEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { BayFurnishings, Box, EquipmentModel, OpenLabIsland, equipment } from './LabEquipment';
import { BENCH_CENTERS, FRIDGE_MODEL, OPEN_ISLAND_CENTERS, OPEN_LAB_OFFSET, READER_MODEL, WASTE_MODEL } from './simulation/layout';
import type {Snapshot, Scientist} from './simulation/engine';

function Label({position,children,active=false}:{position:[number,number,number];children:React.ReactNode;active?:boolean}){
  return <Html position={position} center zIndexRange={[20,0]} style={{pointerEvents:'none'}}><div className={`scene-label ${active?'active':''}`}>{children}</div></Html>;
}
function VialModel({position,color='#d6aa50'}:{position:[number,number,number];color?:string}){
  return <group position={position}><mesh castShadow position={[0,.09,0]}><cylinderGeometry args={[.047,.047,.18,8]}/><meshStandardMaterial color="#d8e6e5" transparent opacity={.8}/></mesh><mesh position={[0,.07,0]}><cylinderGeometry args={[.038,.038,.1,8]}/><meshStandardMaterial color={color}/></mesh><Box position={[0,.2,0]} size={[.11,.055,.11]} color="#477b77" radius={.008}/></group>;
}
function Bench({x}:{x:number}){
  return <group position={[x,0,1.2]}>
    <Box position={[0,.48,.75]} size={[2.25,.92,.85]} color="#b2c9c4"/>
    <Box position={[0,.98,.75]} size={[2.42,.13,1.02]} color="#e8eeee"/>
    {[-.7,0,.7].map(n=><group key={n}><Box position={[n,.5,.31]} size={[.65,.77,.035]} color="#c9dad4"/><Box position={[n,.76,.28]} size={[.22,.025,.03]} color="#6e8e89"/></group>)}
    <Box position={[-.7,1.12,.65]} size={[.62,.15,.34]} color="#457a84"/>
    {Array.from({length:8},(_,i)=><VialModel key={i} position={[-.93+(i%4)*.14,1.21,.56+Math.floor(i/4)*.16]}/>)}
    <Box position={[.65,1.1,.8]} size={[.47,.1,.5]} color="#dce8e6"/>
    <Box position={[.65,1.17,.8]} size={[.38,.04,.4]} color="#83a8b0"/>
    <Box position={[.1,1.29,.98]} size={[.1,.48,.1]} color="#4c8390"/>
    <Box position={[.1,1.06,.98]} size={[.34,.06,.2]} color="#d0dcda"/>
  </group>;
}
function Fridge({onClick,selected}:{onClick:()=>void;selected:boolean}){
  return <group position={[FRIDGE_MODEL[0],0,FRIDGE_MODEL[1]]} rotation={[0,-Math.PI/2,0]} onClick={e=>{e.stopPropagation();onClick();}} onPointerOver={()=>{document.body.style.cursor='pointer';}} onPointerOut={()=>{document.body.style.cursor='auto';}}>
    <Box position={[0,1.18,0]} size={[1.45,2.36,1.05]} color="#d9e3df"/>
    <Box position={[0,1.25,.55]} size={[1.27,1.95,.08]} color="#315b60"/>
    <Box position={[0,1.25,.61]} size={[1.07,1.68,.035]} color="#89aba6"/>
    {[.65,1.1,1.55].map((y,i)=><group key={y}><Box position={[0,y,.67]} size={[1.05,.045,.35]} color="#d1dfd9"/>{[-.32,0,.32].map(x=><Box key={x} position={[x,y+.14,.72]} size={[.25,.23,.26]} color={['#e1bd70','#a4bdb0','#c4a7b9'][i]}/>)}</group>)}
    <Box position={[.53,1.3,.72]} size={[.05,.56,.07]} color="#e6eeeb"/>
    <Box position={[.27,2.24,.57]} size={[.32,.12,.03]} color="#163f46"/>
    <Label position={[0,2.75,0]} active={selected}><span className="label-icon">❄</span> Antibody fridge <span className="temp">4°C</span></Label>
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,.025,.6]}><ringGeometry args={[.9,1,48]}/><meshBasicMaterial color={selected?'#dca849':'#7ca49a'} transparent opacity={.7}/></mesh>
  </group>;
}
function Instrument({busy,queue,capacity}:{busy:number;queue:number;capacity:number}){
  return <group position={[READER_MODEL[0],0,READER_MODEL[1]]}>
    <Box position={[0,.42,0]} size={[2.3,.84,1.2]} color="#adbfba"/><Box position={[0,.89,0]} size={[2.46,.12,1.32]} color="#e3eae5"/>
    <Box position={[0,1.28,0]} size={[1.65,.72,1.02]} color="#e5e9e3"/>
    <Box position={[0,1.65,-.1]} size={[1.67,.13,.9]} color="#668b92"/>
    <Box position={[-.4,1.32,.53]} size={[.54,.3,.035]} color="#254a52"/>
    <Box position={[-.4,1.32,.56]} size={[.37,.14,.018]} color={busy?'#81c6a2':'#698d98'}/>
    <Box position={[.4,1.15,.53]} size={[.48,.06,.04]} color="#344c51"/>
    <Label position={[0,2.25,0]}>Plate reader <span className="temp">{busy}/{capacity} slots{queue>0?` · ${queue} waiting`:''}</span></Label>
  </group>;
}
function ScientistModel({scientist:s,selected,onSelect,carrying}:{scientist:Scientist;selected:boolean;onSelect:()=>void;carrying:boolean}){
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
    if(legs.current)legs.current.rotation.z=s.stage==='walking'?Math.sin(clock.elapsedTime*9)*.12:0;
  });
  return <group ref={group} position={start.current} onClick={e=>{e.stopPropagation();onSelect();}}>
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
    <Label position={[0,1.75,0]} active={selected}>{s.name.split(' ')[0]}{s.stage==='operator'&&<span className="operator-dot">!</span>}</Label>
  </group>;
}
// The open lab sits between the main hall and the existing workflow suite.
const HALL_SHIFT = 6.4;
const FLOOR_CENTER_Z = 7.55;

const BAY_CENTERS = [-19/3, 0, 19/3];

function LabBay({center,number}:{center:number;number:number}) {
  const width=19/3;
  return <group position={[center,0,0]}>
    <Box position={[0,0,9.5]} size={[width,.08,6.4]} color="#dbe3e7"/>
    {[-1,1].map(side=><Box key={side} position={[side*(width/4+.4),.35,6.3]} size={[width/2-.8,.7,.14]} color="#a5bdb4"/>)}
    <Box position={[0,.047,6.3]} size={[1.6,.015,.15]} color="#799991"/>
    <Box position={[0,.62,12.7]} size={[width,1.24,.14]} color="#bbcec7"/>
    <Box position={[0,.79,12.61]} size={[1.84,.68,.05]} color="#789ca9"/>
    <Box position={[0,.79,12.57]} size={[1.64,.52,.05]} color="#bfd7e4"/>
    <Box position={[0,.79,12.53]} size={[.06,.52,.05]} color="#789ca9"/>
    <BayFurnishings/>
    <Label position={[0,.08,7.25]}>Lab bay {number}</Label>
  </group>;
}

function OpenLab() {
  return <group position={[0,0,OPEN_LAB_OFFSET]}>
    <Box position={[0,0,9.5]} size={[19,.08,6.4]} color="#dce6e7"/>
    <Box position={[-9.5,.32,9.5]} size={[.14,.64,6.4]} color="#a5bdb4"/>
    <Box position={[9.5,.18,9.5]} size={[.14,.36,6.4]} color="#abbfbd"/>
    <mesh position={[9.5,1.21,9.5]}>
      <boxGeometry args={[.044,1.72,6.25]}/>
      <meshStandardMaterial color="#a8c8da" transparent opacity={.24} depthWrite={false}/>
    </mesh>
    {Array.from({length:5},(_,i)=><Box key={i} position={[9.5,1.2,6.3+i*1.6]} size={[.068,1.72,.055]} color="#829ea5"/>)}
    <Box position={[9.5,2.07,9.5]} size={[.068,.06,6.4]} color="#829ea5"/>
    {OPEN_ISLAND_CENTERS.map(x=><OpenLabIsland key={x} x={x}/>)}
    <Label position={[0,.08,12.05]}>Open wet lab</Label>
  </group>;
}

function FloorPlan() {
  return <>
    <Box position={[0,-.23,FLOOR_CENTER_Z]} size={[19.2,.4,23.2]} color="#aebfb9"/>
    <Box position={[0,0,.2]} size={[10,.08,8.4]} color="#dce5de"/>
    <Box position={[-7.25,0,.2]} size={[4.5,.08,8.4]} color="#d0e5e2"/>
    <Box position={[7.25,0,.2]} size={[4.5,.08,8.4]} color="#e8e0d2"/>
    <Box position={[0,.92,-4]} size={[19.2,1.84,.14]} color="#bbcec7"/>
    {[-9.5,-5,5,9.5].map(x=><Box key={x} position={[x,.4,.2]} size={[.14,.8,8.4]} color="#a5bdb4"/>)}
    {/* Corridor-facing partitions. The gaps connect the rooms to the corridor. */}
    {[
      [-9.5,-8.1],[-6.45,-5],[-5,-4.95],[-3.35,3.35],[4.95,5],
      [5,6.45],[8.1,9.5],
    ].map(([left,right])=><Box key={left} position={[(left+right)/2,.27,4.4]} size={[right-left,.54,.14]} color="#a5bdb4"/>)}
    {[-7.275,-4.15,4.15,7.275].map(x=><Box key={x} position={[x,.047,4.4]} size={[1.6,.015,.15]} color="#799991"/>)}
    <Label position={[-7.25,.08,3.15]}>Cell culture</Label>
    <Label position={[0,.08,-.62]}>Wet lab</Label>
    <Label position={[7.25,.08,2.85]}>Chemistry support</Label>
    <OpenLab/>
    <group position={[0,0,HALL_SHIFT]}>
      <Box position={[0,0,5.35]} size={[19,.08,1.9]} color="#b9c8c2"/>
      <Label position={[0,.08,5.35]}>Main hall</Label>
      {BAY_CENTERS.map((center,index)=><LabBay key={center} center={center} number={index+1}/>)}
      {[-9.5,-19/6,19/6,9.5].map(x=><Box key={x} position={[x,.38,9.5]} size={[.14,.76,6.4]} color="#a5bdb4"/>)}
    </group>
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
  const selectedEquipment=equipment.find(item=>item.id===equipmentId);
  return <><div className="equipment-toolbar">
    <button aria-pressed={plan} onClick={()=>setPlan(!plan)}>{plan?'3D view':'Floor plan'}</button>
    <label htmlFor="equipment-view">Lab equipment</label>
    <select id="equipment-view" value={equipmentId} onChange={event=>setEquipmentId(event.target.value)}>
      <option value="">Select equipment</option>
      {equipment.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
    </select>
    {selectedEquipment&&<p role="status">{selectedEquipment.description}</p>}
  </div><div className="scene-wrap"><Canvas key={`${plan}-${resetKey}`} shadows orthographic camera={{position:plan?[-FLOOR_CENTER_Z,24,.001]:[12-FLOOR_CENTER_Z,13,15],near:.1,far:100}} dpr={[1,2]}>
    <FitFloor plan={plan}/><color attach="background" args={['#e6ece9']}/><ambientLight intensity={1.5}/><directionalLight castShadow position={[-9,18,7]} intensity={2.5} shadow-mapSize={[2048,2048]} shadow-camera-left={-22} shadow-camera-right={22} shadow-camera-top={16} shadow-camera-bottom={-16} shadow-bias={-.001}/>
    <Suspense fallback={null}>
      <group position={[0,-.05,0]} rotation={[0,-Math.PI/2,0]}>
        <FloorPlan/>
        <Fridge onClick={()=>onSelect('fridge')} selected={selected==='fridge'}/>
        <Instrument busy={snapshot.instrument.length} queue={snapshot.instrumentQueue.length} capacity={snapshot.config.readerCapacity}/>
        {BENCH_CENTERS.map(x=><Bench key={x} x={x}/>)}
        <group position={[-4.25,0,-1.03]}><Box position={[0,.55,0]} size={[1,.95,1.25]} color="#9fb5ad"/><Box position={[0,1.07,0]} size={[1.1,.09,1.35]} color="#e8ede7"/><Box position={[0,1.42,0]} size={[.7,.57,.08]} color="#3f5b60"/><Box position={[0,1.42,.05]} size={[.58,.43,.02]} color="#91b7b7"/><Label position={[0,1.95,0]}>Inventory station</Label></group>
        <group position={[WASTE_MODEL[0],0,WASTE_MODEL[1]]}><Box position={[0,.37,0]} size={[.6,.7,.65]} color="#d5ae64"/><Box position={[0,.75,0]} size={[.68,.1,.7]} color="#9d7744"/><Label position={[0,1.3,0]}>Lab waste</Label></group>
        {equipment.map(item=><EquipmentModel key={item.id} item={item} selected={equipmentId===item.id} onSelect={()=>setEquipmentId(item.id)}/>)}
        {snapshot.scientists.map(s=><ScientistModel key={s.id} scientist={s} carrying={snapshot.vials.some(v=>v.holder===s.id)} selected={selected===s.id} onSelect={()=>onSelect(s.id)}/>)}
      </group>

    </Suspense>
    <OrbitControls makeDefault target={[-FLOOR_CENTER_Z,0,0]} enableRotate={!plan} minZoom={5} maxZoom={95} maxPolarAngle={plan?.001:Math.PI/2.6} minPolarAngle={plan?.001:Math.PI/6} enablePan minAzimuthAngle={-Math.PI/2} maxAzimuthAngle={Math.PI/2}/>
  </Canvas><div className="scene-instructions">{plan?'Scroll to zoom · Select equipment or staff':'Drag to orbit · Scroll to zoom · Select equipment or staff'}</div><button className="view-reset" onClick={()=>setResetKey(k=>k+1)} title="Reset camera">Reset view</button></div></>;
}
