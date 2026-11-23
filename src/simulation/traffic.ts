import {distance,type Point} from './layout';

export const STAFF_CLEARANCE=.65;

interface Segment {
  start:number;
  end:number;
  point:Point;
  velocity:Point;
}

export function walkingSegments(route:Point[], duration:number):Segment[]{
  const lengths=route.slice(1).map((p,i)=>distance(route[i],p));
  const length=lengths.reduce((sum,n)=>sum+n,0);
  let start=0;
  return lengths.map((n,i)=>{
    const point=route[i];
    const end=start+duration*n/length;
    const velocity:Point=[(route[i+1][0]-point[0])/(end-start),(route[i+1][1]-point[1])/(end-start)];
    const segment={start,end,point,velocity};
    start=end;
    return segment;
  });
}

function pathsConflict(a:Segment,departure:number,b:Segment,otherDeparture:number){
  const aStart=a.start+departure;
  const bStart=b.start+otherDeparture;
  const start=Math.max(aStart,bStart);
  const end=Math.min(a.end+departure,b.end+otherDeparture);
  if(start>=end) return false;
  // Find the closest approach during the overlap of the two linear movements.
  const x=a.point[0]+(start-aStart)*a.velocity[0]-b.point[0]-(start-bStart)*b.velocity[0];
  const z=a.point[1]+(start-aStart)*a.velocity[1]-b.point[1]-(start-bStart)*b.velocity[1];
  const dx=a.velocity[0]-b.velocity[0];
  const dz=a.velocity[1]-b.velocity[1];
  const speedSquared=dx*dx+dz*dz;
  const t=speedSquared?Math.max(0,Math.min(end-start,-(x*dx+z*dz)/speedSquared)):0;
  return (x+t*dx)**2+(z+t*dz)**2<STAFF_CLEARANCE**2;
}

export function reserveDeparture(now:number,route:Point[],duration:number,
  walks:{route:Point[]; travelStart:number; travelEnd:number}[]){
  const segments=walkingSegments(route,duration);
  const reservations=walks.map(walk=>({
    start:walk.travelStart, end:walk.travelEnd,
    segments:walkingSegments(walk.route,walk.travelEnd-walk.travelStart),
  }));

  // Earlier reservations have priority. Each retry advances simulated time.
  let departure=now;
  while(reservations.some(other=>other.end>departure && other.start<departure+duration &&
      segments.some(a=>other.segments.some(b=>pathsConflict(a,departure,b,other.start))))){
    departure+=1;
  }
  return departure;
}
