import pieces from './floor-plan.json';

export type Point = [number, number];
export const floorPlan = pieces;
export type Piece = typeof floorPlan[number];
const byId = new Map(floorPlan.map(piece => [piece.id, piece]));
export function placement(id: string): Piece {
  const piece = byId.get(id);
  if (!piece) throw new Error(`Unknown floor-plan piece: ${id}`);
  return piece;
}
function approach(id: string, dx: number, dz: number): Point {
  const {x,z} = placement(id);
  return [x+dx,z+dz];
}

export const BENCHES = [0,1,2].map(i => approach(`island-${i}`,1.55,0));
export const BAY_WORKSTATIONS = [0,1].map(index => {
  const cabinet = placement(`bay-${index}-bsc-0`);
  const desk = placement(`bay-${index}-desk`);
  return {
    desk: [desk.x - desk.width/2 - .6, cabinet.z] as Point,
    cabinet: [cabinet.x + cabinet.width/2 + .6, cabinet.z] as Point,
  };
});
export const FRIDGE = approach('fridge',1.3,0);
export const INSTRUMENT = approach('reader',0,1.15);
export const WASTE = approach('waste',0,.85);
export const CHEMISTRY_WASTE = approach('waste-chemistry',0,.85);
// Continuous circulation strip between the islands and the east equipment row.
export const OPEN_LAB_AISLE_Z = 4.75;
export const distance = (a: Point, b: Point) => Math.abs(b[0]-a[0])+Math.abs(b[1]-a[1]);

export function aisleRoute(from: Point, to: Point): Point[] {
  const route: Point[] = [from,[from[0],OPEN_LAB_AISLE_Z],[to[0],OPEN_LAB_AISLE_Z],to];
  return route.filter((p,i) => i===0 || distance(p,route[i-1])>0);
}

export const SPECIMEN_STATIONS = {
  inventory: {position:approach('inventory',1.45,0), area:'north'},
  fridge: {position:approach('specimen-fridge',1.55,0), area:'north'},
  centrifuge: {position:approach('centrifuge',0,1.15), area:'wet'},
  'centrifuge-2': {position:approach('centrifuge-2',0,1.15), area:'wet'},
  'flow-analyzer': {position:approach('flow-analyzer',0,1.25), area:'dry'},
  ddpcr: {position:approach('ddpcr',0,1.25), area:'dry'},
  scope: {position:approach('scope',1.3,0), area:'dry'},
  'chem-prep-worktop': {position:approach('chem-prep-worktop',-1.3,0), area:'chemistry'},
  'chem-hood': {position:approach('chem-hood',0,1.15), area:'chemistry'},
  'external-scan': {position:approach('inventory',1.45,0), area:'north'},
  'image-review': {position:approach('image-review',0,1.25), area:'dry'},
} as const;

export type SpecimenStation = keyof typeof SPECIMEN_STATIONS;
type BayStop = 'desk' | 'cabinet';
export type SpecimenStop = SpecimenStation | BayStop;

export function specimenRoute(bay: number, from: SpecimenStop, to: SpecimenStop): Point[] {
  const routeToWetAisle = (stop: SpecimenStop): Point[] => {
    if (stop==='desk' || stop==='cabinet') {
      const bench = BAY_WORKSTATIONS[bay-1][stop];
      const doorX = (bay-2)*19/3;
      return [bench,[doorX,bench[1]],[doorX,11.75],[-7.15,11.75],[-7.15,OPEN_LAB_AISLE_Z]];
    }
    const {position,area} = SPECIMEN_STATIONS[stop];
    if (area==='chemistry') {
      return [position,[position[0],.3],[7.275,.3],[7.275,OPEN_LAB_AISLE_Z]];
    }
    if (area==='dry') {
      return [position,[position[0],1],[-4.15,1],[-4.15,OPEN_LAB_AISLE_Z]];
    }
    return [position,[position[0],OPEN_LAB_AISLE_Z]];
  };
  const outbound = routeToWetAisle(from);
  const inbound = routeToWetAisle(to);
  // Share the nearest common waypoint when both stops use the same corridor.
  const common = outbound.findIndex(([x,z])=>inbound.some(([otherX,otherZ])=>x===otherX && z===otherZ));
  const [x,z] = outbound[common] ?? [];
  const join = inbound.findIndex(([otherX,otherZ])=>x===otherX && z===otherZ);
  const route = common<0
    ? [...outbound,...inbound.reverse()]
    : [...outbound.slice(0,common+1),...inbound.slice(0,join).reverse()];
  return route.filter((point,i,route)=>i===0 || distance(point,route[i-1])>0);
}
