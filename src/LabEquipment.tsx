import {floorPlan,type Piece} from './simulation/layout';
import { Html } from '@react-three/drei';

export function Box({position=[0,0,0],size=[1,1,1],color='#fff',radius=.035,...props}:{position?:[number,number,number];size?:[number,number,number];color?:string;radius?:number;onClick?:()=>void}){
  return <mesh position={position} castShadow receiveShadow {...props}><boxGeometry args={size}/><meshStandardMaterial color={color} roughness={.7}/></mesh>;
}

function Worktop({width=1.45}:{width?:number}) {
  return <>
    <Box position={[0,.47,0]} size={[width-.1,.94,.86]} color="#abc3ba"/>
    <Box position={[0,.98,0]} size={[width,.08,1]} color="#edf1eb"/>
    <Box position={[0,.72,.442]} size={[width*.56,.045,.04]} color="#63877f"/>
  </>;
}

function Hood({chemical}:{chemical:boolean}) {
  return <>
    <Worktop width={1.85}/>
    <Box position={[0,1.65,-.41]} size={[1.8,1.28,.12]} color="#c8d7d3"/>
    {[-.86,.86].map(x=><Box key={x} position={[x,1.54,0]} size={[.12,1.05,.95]} color="#d6e2dc"/>)}
    <Box position={[0,2.12,0]} size={[1.85,.35,1]} color={chemical?'#bfb49b':'#729398'}/>
    <mesh position={[0,1.7,.465]}><boxGeometry args={[1.6,.47,.025]}/><meshStandardMaterial color="#abd8dc" transparent opacity={.36}/></mesh>
    <Box position={[0,1.46,.49]} size={[1.63,.045,.045]} color="#45666c"/>
    <Box position={[.59,2.12,.512]} size={[.29,.13,.03]} color="#2d5359"/>
    <Box position={[0,1.032,.34]} size={[1.58,.025,.17]} color="#758f8c"/>
    {chemical&&<Box position={[0,2.43,-.27]} size={[.58,.27,.43]} color="#b0c2bd"/>}
  </>;
}

export function OpenLabIsland() {
  return <group>
    <Box position={[0,.96,0]} size={[1.75,.1,3.3]} color="#54656b"/>
    {[-.52,.52].map(side=><group key={side}>
      <Box position={[side,.46,.59]} size={[.64,.9,1.82]} color="#edf1ed"/>
      <Box position={[side,.53,.66]} size={[.60,.51,.72]} color="#e2e9e5"/>
      <Box position={[side,.73,.29]} size={[.3,.025,.03]} color="#8ca09e"/>
      <Box position={[side,.45,-1.28]} size={[.64,.88,.48]} color="#edf1ed"/>
      <Box position={[side,.87,-.55]} size={[.62,.12,.98]} color="#e8eeea"/>
      <Box position={[side,1.06,.95]} size={[.53,.1,.27]} color="#6794a1"/>
    </group>)}
    {[-1.08,.96].map(z=><Box key={z} position={[0,1.51,z]} size={[.1,1.02,.10]} color="#bacac6"/>)}
    {[1.45,1.83].map(y=><Box key={y} position={[0,y,-.05]} size={[.68,.06,2.14]} color="#e4ebe6"/>)}
    {[-.77,-.18,.43].map((z,i)=><Box key={z} position={[.07,1.56,z]} size={[.38,.16,.41]} color={['#7da6bd','#9db792','#d0a66c'][i]}/>)}
    <Box position={[0,1.023,1.28]} size={[1.05,.04,.58]} color="#aabcbc"/>
    <Box position={[0,1.052,1.28]} size={[.83,.018,.41]} color="#4a656c"/>
    <Box position={[.22,1.23,1]} size={[.05,.39,.055]} color="#bdccca"/>
    <Box position={[.22,1.4,1.13]} size={[.055,.05,.31]} color="#bdccca"/>
    <Box position={[.57,1.22,-.75]} size={[.41,.41,.52]} color="#ebf0eb"/>
    <Box position={[.57,1.24,-.48]} size={[.3,.13,.023]} color="#6d989c"/>
  </group>;
}

function BayDesk(){
  return <>
      <Worktop width={4.4}/>
      {[-.95,.95].map(x=><Box key={x} position={[x,.43,.45]} size={[1.65,.58,.05]} color="#dfe8df"/>)}
      {[1.65,2.05].map(height=><Box key={height} position={[0,height,-.27]} size={[4.4,.06,.52]} color="#e8eee8"/>)}
      {[-1.6,-.9,.6,1.3].map((x,i)=><Box key={x} position={[x,1.79,-.22]} size={[.48,.2,.37]} color={['#89a9b4','#7cac92','#ceb57b','#9eadd0'][i]}/>)}
      <Box position={[.74,1.36,.02]} size={[.61,.4,.075]} color="#41565d"/>
      <Box position={[.74,1.36,.064]} size={[.53,.32,.02]} color="#8ab5c2"/>
      <Box position={[.74,1.11,.02]} size={[.09,.15,.11]} color="#556f74"/>
      <Box position={[.74,1.026,.27]} size={[.43,.03,.16]} color="#556f74"/>
  </>;
}

function Incubator() {
  return <>
    <Box position={[0,.32,0]} size={[1.12,.64,.86]} color="#a5bdb4"/>
    <Box position={[0,1.18,0]} size={[1.16,1.1,.92]} color="#e3e8de"/>
    <Box position={[0,1.13,.479]} size={[1.02,.84,.07]} color="#c9ded7"/>
    <Box position={[-.43,1.12,.54]} size={[.055,.42,.06]} color="#4d6f6b"/>
    <Box position={[.27,1.63,.51]} size={[.39,.14,.03]} color="#355b60"/>
  </>;
}

function Centrifuge() {
  return <>
    <Worktop/>
    <Box position={[0,1.19,0]} size={[1.01,.35,.84]} color="#e4e9e2"/>
    <mesh position={[0,1.39,-.065]} castShadow><cylinderGeometry args={[.35,.37,.12,20]}/><meshStandardMaterial color="#537b8a"/></mesh>
    <Box position={[.19,1.2,.435]} size={[.39,.12,.04]} color="#385e6b"/>
  </>;
}

function Microscope() {
  return <>
    <Worktop/>
    <Box position={[0,1.105,0]} size={[.76,.17,.65]} color="#7b9c9e"/>
    <Box position={[0,1.39,-.236]} size={[.21,.55,.21]} color="#e5eae2"/>
    <Box position={[0,1.38,.01]} size={[.49,.055,.41]} color="#344e55"/>
    <Box position={[0,1.6,-.15]} size={[.28,.16,.32]} color="#cbd8d2"/>
    <Box position={[0,1.28,.05]} size={[.14,.13,.14]} color="#6a9299"/>
    {[-.09,.09].map(x=><mesh key={x} position={[x,1.72,-.04]} rotation={[Math.PI/5,0,0]} castShadow><cylinderGeometry args={[.054,.052,.22,10]}/><meshStandardMaterial color="#344e55"/></mesh>)}
  </>;
}

function Sink() {
  return <>
    <Worktop/>
    <Box position={[0,1.025,.08]} size={[.74,.045,.59]} color="#68888b"/>
    <Box position={[0,1.05,.08]} size={[.53,.008,.43]} color="#3f6267"/>
    <Box position={[0,1.22,-.31]} size={[.055,.38,.06]} color="#acc7c7"/>
    <Box position={[0,1.39,-.17]} size={[.055,.055,.32]} color="#acc7c7"/>
  </>;
}

function Monitor(){
  return <>
    <Box position={[0,1.27,0]} size={[.08,.43,.1]} color="#5c706e"/>
    <Box position={[0,1.48,0]} size={[.81,.51,.08]} color="#344d56"/>
    <Box position={[0,1.48,.047]} size={[.72,.42,.015]} color="#88b8c2"/>
    <Box position={[0,1.05,.24]} size={[.49,.035,.19]} color="#677b78"/>
  </>;
}

export function UprightFridge({showRacks=false}:{showRacks?:boolean}){
  return <>
    <Box position={[0,1.18,0]} size={[1.45,2.36,1.05]} color="#d9e3df"/>
    <Box position={[0,1.25,.55]} size={[1.27,1.95,.08]} color={showRacks?"#315b60":"#879e9d"}/>
    <Box position={[0,1.25,.61]} size={[1.07,1.68,.035]} color={showRacks?"#89aba6":"#d1dfdc"}/>
    {showRacks&&[.65,1.1,1.55].map((y,i)=><group key={y}><Box position={[0,y,.67]} size={[1.05,.045,.35]} color="#d1dfd9"/>{[-.32,0,.32].map(x=><Box key={x} position={[x,y+.14,.72]} size={[.25,.23,.26]} color={['#e1bd70','#a4bdb0','#c4a7b9'][i]}/>)}</group>)}
    <Box position={[.53,1.3,.72]} size={[.05,.56,.07]} color="#e6eeeb"/>
    <Box position={[.27,2.24,.57]} size={[.32,.12,.03]} color="#163f46"/>
  </>;
}

export const equipment=floorPlan.filter(p=>!p.kind.startsWith('wall') && !['reader','fridge','waste','waste-chemistry'].includes(p.id));
function Furnishing({piece:p}:{piece:Piece}){
  // Models use local X across the work surface and face positive Z.
  const facing=(model:React.ReactNode,width:number,depth:number,angle=0)=>{
    const sideways=Math.abs(angle)===Math.PI/2;
    return <group scale={[p.width/(sideways?depth:width),1,p.depth/(sideways?width:depth)]}>
      <group rotation={[0,angle,0]}>{model}</group>
    </group>;
  };
  if(/^island-\d$/.test(p.id))return <OpenLabIsland/>;
  if(p.id.includes('-bsc-'))return facing(<Hood chemical={false}/>,1.85,1.04,Math.PI/2);
  if(p.id.startsWith('bay-')&&p.id.endsWith('-desk'))return facing(<BayDesk/>,4.4,1,-Math.PI/2);
  if(p.id.endsWith('-co2'))return facing(<Incubator/>,1.16,1.02,Math.PI);
  switch(p.id){
    case 'chem-hood':return facing(<Hood chemical/>,1.85,1.04);
    case 'chem-prep-worktop':return facing(<><Worktop/>
      <Box position={[-.42,1.08,-.25]} size={[.42,.14,.24]} color="#7d9996"/>
      {[-.52,-.39].map(x=><Box key={x} position={[x,1.21,-.25]} size={[.055,.21,.17]} color="#d4e2dd"/>)}
    </>,1.45,1,-Math.PI/2);
    case 'centrifuge':case 'centrifuge-2':return facing(<Centrifuge/>,1.45,1);
    case 'scope':return facing(<Microscope/>,1.45,1,Math.PI/2);
    case 'sink':case 'chem-cleanup-sink':return facing(<Sink/>,1.45,1);
    case 'specimen-fridge':return <group rotation={[0,Math.PI/2,0]}><UprightFridge/></group>;
    case 'ddpcr':return facing(<><Worktop/>
      <Box position={[-.32,1.36,0]} size={[.61,.66,.79]} color="#e1e8e6"/>
      <Box position={[-.32,1.42,.4]} size={[.43,.34,.035]} color="#46666f"/>
      <Box position={[-.32,1.23,.423]} size={[.25,.035,.025]} color="#a8cbca"/>
      <Box position={[.34,1.24,0]} size={[.54,.43,.67]} color="#cbd9d6"/>
      <Box position={[.34,1.47,0]} size={[.5,.08,.64]} color="#547986"/>
    </>,1.45,1);
    case 'flow-analyzer':return facing(<><Worktop/>
      <Box position={[0,1.36,0]} size={[1.05,.68,.72]} color="#d6e2e2"/>
      <Box position={[-.22,1.39,.37]} size={[.41,.29,.03]} color="#446673"/>
      <Box position={[.34,1.22,.37]} size={[.19,.27,.04]} color="#627a83"/>
    </>,1.45,1);
    case 'inventory':return facing(<><Worktop/><Monitor/>
      <Box position={[.44,1.05,.25]} size={[.22,.055,.18]} color="#425b63"/>
      <Box position={[.44,1.16,.25]} size={[.075,.19,.07]} color="#687f84"/>
      <Box position={[.44,1.25,.29]} size={[.095,.075,.16]} color="#425b63"/>
    </>,1.45,1,Math.PI/2);
    case 'image-review':
      return facing(<><Worktop/><Monitor/></>,1.45,1);
    default:return facing(<Worktop/>,1.45,1);
  }
}

export function EquipmentModel({item,selected,onSelect}:{item:Piece;selected:boolean;onSelect:()=>void}){
  return <group position={[item.x,0,item.z]} rotation={[0,item.rotated?Math.PI/2:0,0]} onClick={e=>{e.stopPropagation();onSelect();}}>
    <Furnishing piece={item}/>
    {selected&&<Html position={[0,2.55,0]} center style={{pointerEvents:'none'}}><div className="scene-label active">{item.name}</div></Html>}
  </group>;
}
