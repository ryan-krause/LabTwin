export type Point = [number, number];

// Coordinates describe the simulation floor plan, with one scene unit roughly one metre.
export const BENCH_CENTERS = [-2.2, 0, 2.2];
export const BENCHES: Point[] = BENCH_CENTERS.map(x => [x, 1.2]);
export const FRIDGE_MODEL: Point = [-3.25, -3.12];
export const READER_MODEL: Point = [2.8, -3.1];
export const WASTE_MODEL: Point = [4.55, -3.1];
export const FRIDGE: Point = [FRIDGE_MODEL[0], -2];
export const INSTRUMENT: Point = [READER_MODEL[0], -1.98];
export const WASTE: Point = [WASTE_MODEL[0], -2.05];
export const AISLE_Z = 0;
