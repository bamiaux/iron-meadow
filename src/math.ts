export const SQUASH = 0.64;
export const DEPTH_Y = Math.sqrt(1 - SQUASH * SQUASH);
export const TAU = Math.PI * 2;
export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const approach = (a: number, b: number, d: number) => a + clamp(b - a, -d, d);
export const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const smooth = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };

export function hash(x: number, y: number, seed = 0) {
  let n = Math.imul(x ^ seed, 0x45d9f3b) ^ Math.imul(y, 0x27d4eb2d);
  n = Math.imul(n ^ (n >>> 15), 0x85ebca6b);
  return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
}

export function noise(x: number, y: number, seed: number) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const a = smooth(x - ix), b = smooth(y - iy);
  return mix(mix(hash(ix, iy, seed), hash(ix + 1, iy, seed), a),
    mix(hash(ix, iy + 1, seed), hash(ix + 1, iy + 1, seed), a), b);
}

export function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let n = Math.imul(state ^ state >>> 15, 1 | state);
    n ^= n + Math.imul(n ^ n >>> 7, 61 | n);
    return ((n ^ n >>> 14) >>> 0) / 4294967296;
  };
}

export type RGB = [number, number, number];
export const rgba = (r: number, g: number, b: number) =>
  (0xff000000 | (clamp(b, 0, 255) << 16) | (clamp(g, 0, 255) << 8) | clamp(r, 0, 255)) >>> 0;
export const sine = Float32Array.from({ length: 2048 }, (_, i) => Math.sin(i * TAU / 2048));

export class Projection {
  squash = SQUASH;
  lift = 1;
  depthY = DEPTH_Y;
  depthZ = SQUASH / DEPTH_Y;
  elevation = Math.asin(SQUASH) * 180 / Math.PI;

  setElevation(degrees: number) {
    this.elevation = clamp(degrees, 22, 62);
    const radians = this.elevation * Math.PI / 180;
    this.squash = Math.sin(radians);
    this.depthY = Math.cos(radians);
    this.lift = this.depthY / DEPTH_Y;
    this.depthZ = this.squash / DEPTH_Y;
  }

  plane(y: number, z: number) { return y * this.squash - z * this.lift; }
  depth(y: number, z: number) { return y * this.depthY + z * this.depthZ; }
}
