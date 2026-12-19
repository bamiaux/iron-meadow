import { clamp, DEPTH_Y, hash, mix, noise, random, smooth, SQUASH } from './math';
import type { RGB } from './math';

export const WORLD_W = 1920;
export const WORLD_H = 1728;
const FIELD_W = WORLD_W / 2 + 1;
const FIELD_H = WORLD_H / 2 + 1;
export const ATLAS_TOP = -24;
export const ATLAS_H = Math.ceil(WORLD_H * SQUASH) + 32;
export const START_X = 837;
export const START_Y = 874;
export const START_ANGLE = -0.13;
export const SURFACES = ['Meadow', 'Dirt road', 'Mud', 'Shallow water'] as const;
export const GRASS = 0, DIRT = 1, MUD = 2, WATER = 3;
export const CELL = 32;
export const CELLS_W = WORLD_W / CELL, CELLS_H = WORLD_H / CELL;

const channel = (y: number) => 1019 + Math.sin((y - 819) / 103) * 70 +
  Math.sin((y - 762) / 263) * 48 + Math.sin(y / 46) * 13;
const road = (x: number) => 884 - (x - 925) * .43 + 34 * Math.sin((x - 953) / 97);
const ford = (y: number) => Math.max(Math.exp(-((y - 836) ** 2) / 5200),
  Math.exp(-((y - 555) ** 2) / 720), Math.exp(-((y - 1217) ** 2) / 1100));

const pair = (a: RGB, b: RGB, steps: number) => Array.from({ length: steps }, (_, i): RGB =>
  [mix(a[0], b[0], i / (steps - 1)), mix(a[1], b[1], i / (steps - 1)), mix(a[2], b[2], i / (steps - 1))]);
export const groundPalette: RGB[] = [
  ...pair([66, 94, 60], [143, 148, 79], 24),
  ...pair([109, 91, 62], [176, 150, 100], 16),
  ...pair([70, 76, 62], [133, 119, 83], 16),
  ...pair([25, 82, 87], [76, 158, 143], 24),
  ...pair([42, 100, 102], [112, 145, 127], 16),
  ...pair([77, 91, 77], [163, 157, 125], 16),
];
export const WATER_BASE = 56;
export const WATER_STONE = 80;

export interface Prop { x: number; y: number; z: number; kind: number; variant: number; size: number }
export interface Patch { blades: Float32Array }

export class World {
  readonly heights = new Float32Array(FIELD_W * FIELD_H);
  readonly moisture = new Uint8Array(FIELD_W * FIELD_H);
  readonly material = new Uint8Array(FIELD_W * FIELD_H);
  readonly atlasHeight = new Int16Array(WORLD_W * ATLAS_H);
  readonly atlasDepth = new Float32Array(WORLD_W * ATLAS_H);
  readonly atlasColor = new Uint8Array(WORLD_W * ATLAS_H);
  readonly atlasNormal = new Int8Array(WORLD_W * ATLAS_H * 2);
  readonly atlasWave = new Int32Array(WORLD_W * ATLAS_H);
  readonly chunks: Patch[] = [];
  readonly props: Prop[] = [];
  readonly waterRows = new Int32Array((WORLD_H / 4) * 2);
  readonly waterMask = new Uint8Array((WORLD_W / 4) * (WORLD_H / 4));

  constructor() {
    this.atlasWave.fill(-1);
    const centers = Float32Array.from({ length: FIELD_H }, (_, i) => channel(i * 2));
    const crossings = Float32Array.from({ length: FIELD_H }, (_, i) => ford(i * 2));
    const roads = Float32Array.from({ length: FIELD_W }, (_, i) => road(i * 2));
    const colors = new Uint8Array(FIELD_W * FIELD_H);
    for (let j = 0; j < FIELD_H; j++) {
      const y = j * 2;
      for (let i = 0; i < FIELD_W; i++) {
        const x = i * 2, p = j * FIELD_W + i;
        const large = noise(x / 190, y / 170, 2);
        const mid = noise(x / 63, y / 74, 26);
        const small = noise(x / 20, y / 24, 73);
        const riverDist = Math.abs(x - centers[j]) - (47 + mid * 29 - crossings[j] * 18);
        const roadDist = Math.abs(y - roads[i] - (mid - .5) * 12);
        const river = clamp(-riverDist / 53);
        const wet = clamp(.2 + (1 - smooth((riverDist + 5) / 45)) * .7 + mid * .14);
        const meadow = 3.5 + large * 12 + mid * 4 + small * 1.8;
        const shore = Math.max(0, riverDist) * .042;
        const h = riverDist < 0 ? -river * (7.5 - crossings[j] * 4) : Math.min(meadow, shore + smooth(riverDist / 85) * meadow);
        this.heights[p] = h;
        this.moisture[p] = wet * 255;
        const grain = .72 * small + .28 * hash(i, j, 19);
        if (h < 0) {
          this.material[p] = WATER;
          colors[p] = WATER_BASE + clamp((1 - river * .85 + (grain - .5) * .13) * 23, 0, 23);
        } else if (riverDist < 10 + 7 * small || (riverDist < 27 && roadDist < 15)) {
          this.material[p] = MUD;
          colors[p] = 40 + clamp((.18 + .63 * grain + riverDist / 90) * 15, 0, 15);
        } else if (roadDist < 15 + mid * 9 + small * 7) {
          const cartRuts = Math.max(0, 1 - Math.abs(roadDist - 9) / 2.8);
          if (roadDist < 13 || grain + (27 - roadDist) * .04 > .73) {
            this.material[p] = DIRT;
            colors[p] = 24 + clamp((.27 + grain * .62 - cartRuts * .13) * 15, 0, 15);
          }
        }
        if (this.material[p] === GRASS) {
          const field = noise(x / 42, y / 36, 109) * .43 + mid * .26 + large * .17 + grain * .14;
          colors[p] = clamp((field - .20) * 32 - wet * 4, 0, 23);
        }
      }
    }
    const stones = new Uint8Array(FIELD_W * FIELD_H);
    const rng = random(9720);
    for (let n = 0; n < 21500; n++) {
      const j = 3 + Math.floor(rng() * (FIELD_H - 6));
      const i = Math.floor((centers[j] + (rng() - .5) * 184) / 2);
      const p = i + j * FIELD_W;
      const m = this.material[p], wet = m === WATER;
      if ((!wet && m !== MUD && m !== DIRT) || rng() < (wet ? .72 : .34)) continue;
      const a = rng(), base = 1 + (rng() * 6 | 0);
      stones[p] = base + 3;
      if (a > .66) {
        stones[p - 1] = base + 6; stones[p + 1] = base + 2;
        stones[p + FIELD_W] = base;
      }
      if (a > .923) {
        stones[p - FIELD_W] = base + 7; stones[p + 2] = base; stones[p - 2] = base + 3;
        stones[p + FIELD_W - 1] = base + 2;
      }
    }

    for (let n = 0; n < 5000; n++) {
      const i = 3 + (rng() * (FIELD_W - 6) | 0);
      const j = (roads[i] + (rng() - .5) * 55) / 2 | 0;
      if (j < 2 || j >= FIELD_H - 2) continue;
      const p = i + j * FIELD_W;
      if (this.material[p] === DIRT && rng() < .72) {
        stones[p] = 2 + (rng() * 7 | 0);
        if (rng() > .85) stones[p + 1] = Math.max(2, stones[p] - 3);
      }
    }

    for (let sy = 0; sy < ATLAS_H; sy++) {
      const plane = sy + ATLAS_TOP;
      for (let x = 0; x < WORLD_W; x++) {
        const p = x + sy * WORLD_W;
        const ox = x + .5;
        let y = (plane + .5) / SQUASH;
        let h = 0;
        for (let iter = 0; iter < 5; iter++) {
          h = Math.max(0, this.height(ox, y));
          y = (plane + .5 + h) / SQUASH;
        }
        const i = x >> 1, j = clamp(y, 0, WORLD_H - 1) >> 1, f = i + j * FIELD_W;
        const bed = this.heights[f], water = bed < 0;
        const stone = stones[f];
        const dither = ((x & 1) ^ ((sy & 1) << 1)) === 1 ? 1 : 0;
        const grain = hash(x, sy, 128);
        let c = colors[f];
        if (stone && (grain > .13 || stone > 6)) c = (water ? 79 : 95) + stone;
        else if (this.material[f] === GRASS) c = clamp(c + (grain > .94 ? 3 : grain < .055 ? -3 : dither), 0, 23);
        this.atlasColor[p] = c;
        this.atlasHeight[p] = h * 256;
        this.atlasDepth[p] = y * DEPTH_Y + h * SQUASH;
        const norm = p * 2;
        this.atlasNormal[norm] = water ? 0 : clamp((this.heights[f] - this.heights[f + 1]) * 83, -100, 100);
        this.atlasNormal[norm + 1] = water ? 0 : clamp((this.heights[f] - this.heights[Math.min(f + FIELD_W, this.heights.length - 1)]) * 83, -100, 100);
        if (water) this.atlasWave[p] = (x >> 2) + (clamp(y, 0, WORLD_H - 1) >> 2) * (WORLD_W / 4);
      }
    }

    const waveW = WORLD_W / 4;
    for (let y = 1; y < WORLD_H / 4 - 1; y++) {
      const center = channel(y * 4) / 4 | 0;
      const start = center - 23, end = center + 23;
      this.waterRows[y * 2] = y * waveW + start;
      this.waterRows[y * 2 + 1] = y * waveW + end;
      for (let x = start; x < end; x++) {
        const h = this.height(x * 4 + 2, y * 4 + 2);
        if (h < -.07) this.waterMask[y * waveW + x] = 1;
      }
    }

    const place = (x: number, y: number, kind: number, size: number, variant: number) => {
      const z = this.height(x, y);
      if (x > 12 && y > 12 && x < WORLD_W - 12 && y < WORLD_H - 12 && this.surface(x,y) !== WATER) {
        this.props.push({ x, y, z, kind, size, variant });
      }
    };
    for (const [x, y, kind, size, variant] of [
      [668, 665, 0, 1.25, 0], [722, 706, 0, 1.0, 1], [755, 639, 0, .84, 2],
      [629, 760, 0, .86, 2], [812, 661, 1, 1.1, 1], [801, 706, 2, 1.18, 0],
      [673, 903, 2, 1.54, 2], [650, 915, 2, .79, 1], [694, 924, 2,.66, 0], [706, 912, 1, .81, 2],
      [1144, 750, 0, 1.11, 2], [1184, 793, 0, 1.04, 1], [1209, 721, 0, 1.32, 0],
      [1105, 751, 1, 1.24, 1], [1196, 951, 2, 1.42, 0], [1169, 973, 2, .79, 2],
      [1093, 1085, 0, 1.44, 1], [1154, 1112, 0, .93, 2],
      [749, 1031, 1, 1.19, 0], [783, 1059, 2, .80, 2], [759, 1072, 1, .86, 1],
      [641, 1083, 0, 1.04, 0], [930, 1007, 1, .86, 2], [943, 1019, 2, .72, 0],
      [955, 741, 2, .70, 2], [938, 764, 1, .74, 1], [966, 750, 2, .55, 1],
    ]) place(x, y, kind, size, variant);

    for (let n = 0; n < 1950; n++) {
      const x = 20 + rng() * (WORLD_W - 40), y = 20 + rng() * (WORLD_H - 40);
      if ((x > 600 && x < 1240 && y > 600 && y < 1125) || this.surface(x,y) !== GRASS) continue;
      const grove = noise(x / 72, y / 78, 4), kind = rng() < .32 && grove > .54 ? 0 : rng() < .6 ? 1 : 2;
      if (grove < .39 || this.props.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 < (kind === 0 ? 37 : 15) ** 2)) continue;
      place(x, y, kind, .63 + rng() * .55, n % 3);
    }

    for (let j = 0; j < CELLS_H; j++) {
      for (let i = 0; i < CELLS_W; i++) {
        const blades: number[] = [];
        for (let k = 0; k < 109; k++) {
          const x = i * CELL + rng() * CELL, y = j * CELL + rng() * CELL;
          const p = this.fieldIndex(x,y), m = this.material[p];
          if (m === WATER || (m === MUD && rng() > .095) || (m === DIRT && rng() > .055)) continue;
          const clump = noise(x / 13, y / 15, 33);
          const meadow = noise(x / 38, y / 32, 94);
          if (rng() > .65 + clump * .50) continue;
          const wet = this.moisture[p] / 255;
          const height = 1.1 + rng() * 3.9 + clump * 4 + meadow * 2.4;
          const h = height * (m === DIRT ? .50 : .61 + smooth((clump * .65 + meadow * .35 - .28) / .48) * .53);
          let flower = 0;
          const floral = noise(x / 31, y / 24, 632) * .65 + noise(x / 12, y / 15, 182) * .35;
          if (m === MUD && clump > .52 && rng() > .73) flower = 3;
          else if (floral > .60 && rng() < (floral - .51) * .78 && m === GRASS) flower = meadow > .54 ? 1 : clump > .60 ? 2 : 3;
          const col = clamp(Math.floor(meadow * 7 + rng() * 5 - wet * 3), 0, 9);
          blades.push(x, y, this.height(x,y), h, col, flower, rng() * 2048);
        }
        this.chunks.push({ blades: Float32Array.from(blades) });
      }
    }
  }

  private fieldIndex(x: number, y: number) {
    return (clamp(x, 0, WORLD_W - 1) >> 1) + (clamp(y, 0, WORLD_H - 1) >> 1) * FIELD_W;
  }

  surface(x: number, y: number) { return this.material[this.fieldIndex(x,y)]; }

  height(x: number, y: number) {
    const ix = clamp(x * .5, 0, FIELD_W - 1.001), iy = clamp(y * .5, 0, FIELD_H - 1.001);
    const a = ix | 0, b = iy | 0, p = a + b * FIELD_W;
    return mix(mix(this.heights[p], this.heights[p + 1], ix - a),
      mix(this.heights[p + FIELD_W], this.heights[p + FIELD_W + 1], ix - a), iy - b);
  }

  screenY(x: number, y: number) { return y * SQUASH - Math.max(0, this.height(x, y)); }
}
