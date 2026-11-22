export type Point = [number, number];

// Coordinates are shared by the scene and the simulation.
export const BENCH_CENTERS = [-2.2, 0, 2.2];
export const OPEN_ISLAND_CENTERS = [-6, 0, 6];
export const OPEN_LAB_OFFSET = -1.9;
export const OPEN_LAB_ENTRY_Z = 4.4;
export const OPEN_LAB_AISLE_Z = 9.95;
export const READER_DOOR_X = 4.15;
export const BENCHES: Point[] = OPEN_ISLAND_CENTERS.map(x => [x + 1.55, OPEN_LAB_OFFSET + 9.6]);
export const FRIDGE_MODEL: Point = [8.65, OPEN_LAB_AISLE_Z];
export const READER_MODEL: Point = [2.8, -3.1];
export const WASTE_MODEL: Point = [-8.65, OPEN_LAB_AISLE_Z];
export const FRIDGE: Point = [FRIDGE_MODEL[0] - 1.2, FRIDGE_MODEL[1]];
export const INSTRUMENT: Point = [READER_MODEL[0], -1.98];
export const WASTE: Point = [WASTE_MODEL[0] + .8, WASTE_MODEL[1]];
export const AISLE_Z = 0;

export const distance = (a: Point, b: Point) => Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);

export function aisleRoute(from: Point, to: Point): Point[] {
  const fromInOpenLab = from[1] >= OPEN_LAB_ENTRY_Z;
  const toInOpenLab = to[1] >= OPEN_LAB_ENTRY_Z;
  const fromAisle: Point = [from[0], fromInOpenLab ? OPEN_LAB_AISLE_Z : AISLE_Z];
  const toAisle: Point = [to[0], toInOpenLab ? OPEN_LAB_AISLE_Z : AISLE_Z];
  const route: Point[] = [from, fromAisle];
  if (fromInOpenLab !== toInOpenLab) {
    route.push(
      [READER_DOOR_X, fromAisle[1]],
      [READER_DOOR_X, OPEN_LAB_ENTRY_Z],
      [READER_DOOR_X, toAisle[1]],
    );
  }
  route.push(toAisle, to);
  return route.filter((point, i) => i === 0 || distance(point, route[i - 1]) > 0);
}
