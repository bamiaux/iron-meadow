import type { RGB } from './math';

export interface SurfaceSample {
  objectId: number;
  depth: number;
  emission: boolean;
  albedo?: RGB;
  normal?: [number, number, number];
  material?: number;
}
