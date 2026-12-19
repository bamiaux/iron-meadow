import { clamp, hash, mix, noise, Projection, random, smooth } from './math';
import type { RGB } from './math';

export const WORLD_W = 1920;
export const WORLD_H = 1728;
const FIELD_W = WORLD_W / 2 + 1;
const FIELD_H = WORLD_H / 2 + 1;
export const ATLAS_TOP = -158;
export const ATLAS_H = WORLD_H + 216;
export const BLADE_STRIDE = 8;
const BOTTOM = -36;
const TOP = 120;
export const START_X = 837;
export const START_Y = 874;
export const START_ANGLE = -0.13;
export const SURFACES = ['Meadow', 'Dirt road', 'Mud', 'Shallow water', 'Broken soil', 'Exposed rock'] as const;
export const GRASS = 0, DIRT = 1, MUD = 2, WATER = 3, SOIL = 4, ROCK = 5;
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
  ...pair([31, 74, 69], [171, 177, 78], 24),
  ...pair([95, 67, 43], [184, 137, 69], 16),
  ...pair([43, 62, 67], [105, 108, 86], 16),
  ...pair([22, 88, 147], [38, 214, 193], 24),
  ...pair([33, 113, 157], [96, 184, 184], 16),
  ...pair([77, 97, 137], [171, 168, 180], 16),
  ...pair([31, 31, 61], [169, 102, 125], 32),
  ...pair([45, 49, 91], [168, 145, 187], 32),
];
export const WATER_BASE = 56;
export const WATER_STONE = 80;
const CRATER_COLOR = 112, CLIFF_COLOR = 144;

export interface Prop { x: number; y: number; z: number; kind: number; variant: number; size: number; damage: number; crushed: number }
export interface Patch { blades: Float32Array; revision: number }
export interface EditRegion { x0: number; x1: number; y0: number; y1: number; revision: number }

function tableland(x: number, y: number, cx: number, cy: number, rx: number, ry: number, elevation: number, detail: number) {
  const dx = (x - cx) / rx, dy = (y - cy) / ry;
  const aspect = Math.atan2(dy, dx);
  const r = Math.hypot(dx, dy) + (detail - .5) * .119 +
    (Math.sin(aspect * 5 + .90) + Math.cos(aspect * 9 - .48) * .50) * .027;
  if (r > 1.65) return 0;
  const eastRamp = smooth((dx - .11) / .29) * (1 - smooth((Math.abs(dy + .04) - .22) / .57));
  const northRamp = smooth((-dy - .29) / .26) * (1 - smooth((Math.abs(dx - .30) - .20) / .46));
  const ramp = Math.max(eastRamp, northRamp);
  const ledge = smooth((1.025 - r) / .105) * .69 + smooth((1.14 - r) / .125) * .20 +
    smooth((1.25 - r) / .18) * .11;
  const grade = smooth((1.64 - r) / 1.12);
  const summit = smooth((.85 - r) / .55) * (5 + detail * 9) +
    9 * Math.exp(-((dx - .21) ** 2) / .72 - ((dy + .25) ** 2) / .062) * (1 - smooth((r - .58) / .57));
  return elevation * mix(ledge, grade, ramp) + summit;
}

export class World {
  readonly projection = new Projection();
  private readonly ground = new Float32Array(FIELD_W * FIELD_H);
  private readonly rut = new Uint8Array(FIELD_W * FIELD_H);
  private rutX0 = FIELD_W;
  private rutX1 = 0;
  private rutY0 = FIELD_H;
  private rutY1 = 0;
  rutRevision = 0;
  rutSamples = 0;
  rutMs = 0;
  private readonly moisture = new Uint8Array(FIELD_W * FIELD_H);
  private readonly material = new Uint8Array(FIELD_W * FIELD_H);
  private readonly soil = new Uint8Array(FIELD_W * FIELD_H);
  private readonly scorch = new Uint8Array(FIELD_W * FIELD_H);
  private readonly vegetation = new Uint8Array(FIELD_W * FIELD_H);
  private readonly connection = new Uint8Array(FIELD_W * FIELD_H);
  private readonly colors = new Uint8Array(FIELD_W * FIELD_H);
  private readonly stones = new Uint8Array(FIELD_W * FIELD_H);
  private readonly nx = new Int8Array(FIELD_W * FIELD_H);
  private readonly ny = new Int8Array(FIELD_W * FIELD_H);
  private readonly baseGround: Float32Array;
  private readonly baseMoisture: Uint8Array;
  private readonly baseMaterial: Uint8Array;
  private readonly baseSoil: Uint8Array;
  private readonly disturbed = new Set<number>();
  revision = 0;
  surfaceRevision = 0;
  lastEdit: EditRegion | null = null;
  lastSurfaceEdit: EditRegion | null = null;
  editMs = 0;
  atlasSamples = 0;
  readonly atlasY = new Float32Array(WORLD_W * ATLAS_H);
  readonly atlasHeight = new Int16Array(WORLD_W * ATLAS_H);
  readonly atlasDepth = new Float32Array(WORLD_W * ATLAS_H);
  readonly atlasColor = new Uint8Array(WORLD_W * ATLAS_H);
  readonly atlasNormal = new Int8Array(WORLD_W * ATLAS_H * 2);
  readonly atlasOcclusion = new Uint8Array(WORLD_W * ATLAS_H);
  private readonly groundOcclusion = new Uint8Array(FIELD_W * FIELD_H);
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
    const { colors, stones } = this;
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
        const isRiver = riverDist < 0;
        this.connection[p] = Number(isRiver);
        const upperRidge = 18 * Math.exp(-((x - 792) ** 2) / 930 - ((y - 654) ** 2) / 342);
        const west = tableland(x, y, 717, 742, 111, 124, 54, mid) + upperRidge;
        const southeast = tableland(x, y, 1298, 1024, 117, 129, 38, mid);
        const north = tableland(x, y, 1195, 545, 126, 112, 47, mid);
        const ridge = (1 - crossings[j]) * smooth((riverDist - 10) / 57) *
          (7 + noise(x / 88, y / 141, 411) * 12);
        const upland = smooth((riverDist - 11) / 72) * (west + southeast + north);
        const h = isRiver ? -river * (7.5 - crossings[j] * 4) :
          Math.min(meadow, shore + smooth(riverDist / 85) * meadow) + ridge + upland;
        this.ground[p] = h;
        this.soil[p] = clamp(13 + mid * 12 - (west + southeast + north) * .11, 6, 25);
        this.moisture[p] = wet * 255;
        const grain = .72 * small + .28 * hash(i, j, 19);
        if (isRiver) {
          this.material[p] = MUD;
          colors[p] = WATER_BASE + clamp((1 - river * .85 + (grain - .5) * .13) * 23, 0, 23);
        } else if (riverDist < 10 + 7 * small + (x < centers[j] ? 27 * Math.exp(-((y - 910) ** 2) / 680) : 0) ||
          (riverDist < 27 && roadDist < 15)) {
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
          const variation = hash(i >> 3, j >> 3, 517);
          colors[p] = field < .36 ? 2 + (variation * 6 | 0) :
            field > .65 ? 16 + (variation * 8 | 0) : 8 + (variation * 8 | 0);
        }
      }
    }
    this.normals(0, FIELD_W - 1, 0, FIELD_H - 1);
    for (let p = 0; p < this.ground.length; p++) {
      if (!this.connection[p] && Math.hypot(this.nx[p], this.ny[p]) > 50) this.material[p] = ROCK;
    }
    this.baseGround = this.ground.slice();
    this.baseMoisture = this.moisture.slice();
    this.baseMaterial = this.material.slice();
    this.baseSoil = this.soil.slice();
    const rng = random(9720);
    for (let n = 0; n < 21500; n++) {
      const j = 3 + Math.floor(rng() * (FIELD_H - 6));
      const i = Math.floor((centers[j] + (rng() - .5) * 184) / 2);
      const p = i + j * FIELD_W;
      const m = this.material[p], wet = this.connection[p] !== 0;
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

    this.rebuildAtlas();

    const waveW = WORLD_W / 4;
    for (let y = 1; y < WORLD_H / 4 - 1; y++) {
      const center = channel(y * 4) / 4 | 0;
      const start = center - 23, end = center + 23;
      this.waterRows[y * 2] = y * waveW + start;
      this.waterRows[y * 2 + 1] = y * waveW + end;
      for (let x = start; x < end; x++) {
        const depth = this.waterDepth(x * 4 + 2, y * 4 + 2);
        if (depth > .07) this.waterMask[y * waveW + x] = 1;
      }
    }

    const place = (x: number, y: number, kind: number, size: number, variant: number) => {
      const z = this.groundElevation(x, y);
      if (x > 12 && y > 12 && x < WORLD_W - 12 && y < WORLD_H - 12 && this.waterDepth(x,y) === 0 && this.traversability(x,y) > .3) {
        this.props.push({ x, y, z, kind, size, variant, damage: 0, crushed: 0 });
      }
    };
    for (const [x, y, kind, size, variant] of [
      [687, 875, 2, .65, 1], [778, 883, 2, .76, 2], [814, 819, 2, .48, 0],
      [741, 775, 3, .92, 0], [802, 727, 4, .94, 0], [911, 920, 4, .70, 1],
      [783, 848, 3, .87, 2], [761, 849, 3, .73, 0], [1087, 904, 3, 1.0, 1],
      [849, 803, 5, 1.13, 1], [880, 811, 5, .82, 2], [895, 817, 5, .80, 0],
      [787, 887, 5, 1.05, 0], [916, 956, 5, 1.08, 0], [927, 957, 5, .74, 1],
      [1090, 760, 5, 1.02, 0], [1099, 731, 5, .84, 1], [726, 901, 5, .72, 2],
      [693, 716, 0, 1.03, 1], [728, 773, 0, .94, 0], [770, 732, 1, 1.05, 2],
      [668, 665, 0, 1.25, 0], [700, 679, 0, 1.0, 1], [718, 633, 0, .84, 2],
      [629, 760, 0, .86, 2], [812, 661, 1, 1.1, 1], [811, 688, 2, 1.18, 0],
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
      const grove = noise(x / 72, y / 78, 4), kind = rng() < .32 && grove > .54 ? 0 : rng() < .48 ? 1 : rng() < .49 ? 5 : 2;
      if (grove < .39 || this.props.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 < (kind === 0 ? 37 : 15) ** 2)) continue;
      place(x, y, kind, .63 + rng() * .55, n % 3);
    }

    for (let j = 0; j < CELLS_H; j++) {
      for (let i = 0; i < CELLS_W; i++) {
        const blades: number[] = [];
        for (let k = 0; k < 9; k++) {
          const x = i * CELL + ((k % 3) + .5) * CELL / 3 + (rng() - .5) * 5;
          const y = j * CELL + ((k / 3 | 0) + .5) * CELL / 3 + (rng() - .5) * 5;
          const clump = noise(x / 13, y / 15, 33);
          if (rng() > .58 + clump * .42) continue;
          const meadow = noise(x / 38, y / 32, 94);
          const patch = smooth((meadow * .82 + clump * .18 - .36) / .37);
          const height = 1.35 + rng() * 4.3 + clump * 4.7 + meadow * 3 + patch * 7.4;
          const floral = noise(x / 31, y / 24, 632) * .65 + noise(x / 12, y / 15, 182) * .35;
          const flowerType = floral > .88 ? 1 : floral > .84 ? 2 : floral > .80 ? 3 : 0;
          const wet = this.moisture[this.fieldIndex(x, y)] / 255;
          const color = clamp(Math.floor(meadow * 6 + clump * 3 - wet * 2), 0, 9);
          const stems = 4 + (rng() * 6 | 0);
          const tuftSeed = hash(i * 3 + k % 3, j * 3 + (k / 3 | 0), 901) * 2048;
          for (let stem = 0; stem < stems; stem++) {
            const rootX = x + (rng() - .5) * 8, rootY = y + (rng() - .5) * 8;
            const p = this.fieldIndex(rootX, rootY), m = this.connection[p] ? WATER : this.material[p];
            if (m === WATER || m === ROCK || (m === MUD && rng() > .095) || (m === DIRT && rng() > .055)) continue;
            const localClump = noise(rootX / 13, rootY / 15, 33);
            const localMeadow = noise(rootX / 38, rootY / 32, 94);
            if (rng() > .86 + localClump * .14) continue;
            const localWet = this.moisture[p] / 255;
            const localHeight = height + (rng() - .5) * 4.4;
            const h = localHeight * (m === DIRT ? .50 : .61 + smooth((localClump * .65 + localMeadow * .35 - .28) / .48) * .53);
            const flower = m === GRASS && flowerType && rng() < .13 ? flowerType : 0;
            const col = clamp(Math.floor(color + (rng() - .5) * 2 - localWet * 2), 0, 9);
            const seed = clamp(tuftSeed + (rng() - .5) * 96, 0, 2047);
            blades.push(rootX, rootY, this.groundElevation(rootX, rootY), h, col, flower, seed, 0);
          }
        }
        this.chunks.push({ blades: Float32Array.from(blades), revision: 0 });
      }
    }
  }

  private fieldIndex(x: number, y: number) {
    return (clamp(x, 0, WORLD_W - 1) >> 1) + (clamp(y, 0, WORLD_H - 1) >> 1) * FIELD_W;
  }

  groundMaterial(x: number, y: number) { return this.material[this.fieldIndex(x, y)]; }
  terrainColorIndex(x: number, y: number) { return this.colors[this.fieldIndex(x, y)]; }
  surface(x: number, y: number) { return this.waterDepth(x, y) > 0 ? WATER : this.groundMaterial(x, y); }

  waterSurfaceElevation(x: number, y: number) {
    if (!this.connection[this.fieldIndex(x, y)] || this.groundElevation(x,y) >= 0) return null;
    return 0;
  }

  waterDepth(x: number, y: number) {
    return this.connection[this.fieldIndex(x, y)] ? Math.max(0, -this.groundElevation(x, y)) : 0;
  }

  visibleSurfaceElevation(x: number, y: number) {
    const ground = this.groundElevation(x, y);
    return this.connection[this.fieldIndex(x, y)] && ground < 0 ? 0 : ground;
  }

  groundElevation(x: number, y: number) {
    const ix = clamp(x * .5, 0, FIELD_W - 1.001), iy = clamp(y * .5, 0, FIELD_H - 1.001);
    const a = ix | 0, b = iy | 0, p = a + b * FIELD_W;
    const u = ix - a, v = iy - b, q = p + FIELD_W;
    const ground = this.ground, rut = this.rut;
    return mix(mix(ground[p], ground[p + 1], u), mix(ground[q], ground[q + 1], u), v) -
      mix(mix(rut[p], rut[p + 1], u), mix(rut[q], rut[q + 1], u), v) * .01;
  }

  trackDepression(x: number, y: number) { return this.rut[this.fieldIndex(x,y)] * .01; }

  pressTrack(x: number, y: number, heading: number, force: number) {
    const c = Math.cos(heading), s = Math.sin(heading);
    const x0 = Math.max(1, Math.floor((x - 6) * .5)), x1 = Math.min(FIELD_W - 2, Math.ceil((x + 6) * .5));
    const y0 = Math.max(1, Math.floor((y - 6) * .5)), y1 = Math.min(FIELD_H - 2, Math.ceil((y + 6) * .5));
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const dx = i * 2 - x, dy = j * 2 - y;
      const along = (dx * c + dy * s) / 3.5, side = (dy * c - dx * s) / 4.65;
      const coverage = 1 - along * along - side * side;
      if (coverage <= .14) continue;
      const p = i + j * FIELD_W, m = this.material[p];
      if (this.connection[p] || m === ROCK) continue;
      const limit = m === MUD ? 178 : m === GRASS ? 109 : m === SOIL ? 88 : 46;
      const current = this.rut[p];
      const next = Math.min(limit, current + Math.ceil(coverage * force * (limit - current) * .226));
      if (next === current) continue;
      this.rut[p] = next;
      this.rutX0 = Math.min(this.rutX0,i); this.rutX1 = Math.max(this.rutX1,i);
      this.rutY0 = Math.min(this.rutY0,j); this.rutY1 = Math.max(this.rutY1,j);
      this.disturbed.add((i >> 4) + (j >> 4) * CELLS_W);
    }
  }

  flushTracks() {
    if (this.rutX1 < this.rutX0) return;
    const start = performance.now();
    const x0 = Math.max(0,this.rutX0 - 2), x1 = Math.min(FIELD_W - 1,this.rutX1 + 2);
    const y0 = Math.max(0,this.rutY0 - 2), y1 = Math.min(FIELD_H - 1,this.rutY1 + 2);
    let top = Infinity, bottom = -Infinity;
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const y = j * 2, p = i + j * FIELD_W;
      const before = this.projection.plane(y,this.ground[p]);
      const after = this.projection.plane(y,this.ground[p] - this.rut[p] * .01);
      top = Math.min(top,before,after); bottom = Math.max(bottom,before,after);
    }
    this.normals(x0,x1,y0,y1);
    const l = Math.max(0,x0 * 2 - 2), r = Math.min(WORLD_W - 1,x1 * 2 + 2);
    const previousSamples = this.atlasSamples;
    this.rasterRegion(l,r,top - 4,bottom + 4);
    this.rutSamples = this.atlasSamples;
    this.atlasSamples = previousSamples;
    this.surfaceRevision++;
    this.lastSurfaceEdit = { x0: l, x1: r, y0: y0 * 2, y1: y1 * 2, revision: this.surfaceRevision };
    this.updateRoots(l,r,y0 * 2 - 2,y1 * 2 + 2,false);
    this.rutX0 = FIELD_W; this.rutX1 = 0; this.rutY0 = FIELD_H; this.rutY1 = 0;
    this.rutRevision++;
    this.rutMs = performance.now() - start;
  }

  surfaceNormal(x: number, y: number, out: Float32Array) {
    const i = this.fieldIndex(x, y);
    const nx = this.nx[i] / 65, ny = this.ny[i] / 65;
    const d = 1 / Math.hypot(nx, ny, 1);
    out[0] = nx * d; out[1] = ny * d; out[2] = d;
  }

  traversability(x: number, y: number) {
    const i = this.fieldIndex(x, y);
    return 1 - smooth((Math.hypot(this.nx[i], this.ny[i]) / 65 - .38) / .63);
  }

  canStep(x: number, y: number, toX: number, toY: number) {
    if (toX < 17 || toY < 17 || toX > WORLD_W - 17 || toY > WORLD_H - 17) return false;
    const rise = this.groundElevation(toX, toY) - this.groundElevation(x, y);
    const travel = Math.hypot(toX - x, toY - y);
    if (Math.abs(rise) > travel * 1.32 + .045) return false;
    const midpoint = this.groundElevation((x + toX) * .5, (y + toY) * .5);
    return Math.abs(midpoint - this.groundElevation(x, y)) <= travel * .69 + .045;
  }

  damageAt(x: number, y: number) { return this.vegetation[this.fieldIndex(x, y)] / 255; }

  private normals(x0: number, x1: number, y0: number, y1: number) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = x + y * FIELD_W;
      const l = x > 0 ? i - 1 : i, r = x < FIELD_W - 1 ? i + 1 : i;
      const t = y > 0 ? i - FIELD_W : i, b = y < FIELD_H - 1 ? i + FIELD_W : i;
      const g = this.ground, rut = this.rut;
      this.nx[i] = clamp((g[l] - g[r] - (rut[l] - rut[r]) * .01) * 16.25, -127, 127);
      this.ny[i] = clamp((g[t] - g[b] - (rut[t] - rut[b]) * .01) * 16.25, -127, 127);
      const center = g[i] - rut[i] * .01;
      const crowding = (g[l] + g[r] + g[t] + g[b] - (rut[l] + rut[r] + rut[t] + rut[b]) * .01) * .25 - center;
      this.groundOcclusion[i] = clamp(crowding * 38, 0, 126);
    }
  }

  setCameraElevation(degrees: number) {
    this.projection.setElevation(degrees);
    this.rebuildAtlas();
  }

  private rebuildAtlas() {
    this.rasterRegion(0, WORLD_W - 1, ATLAS_TOP, ATLAS_TOP + ATLAS_H - 1);
  }

  private rasterRegion(x0: number, x1: number, top: number, bottom: number) {
    const { ground, connection, atlasY, atlasDepth, atlasHeight, atlasColor, atlasNormal, atlasWave, projection: view } = this;
    const lo = clamp(Math.floor(top) - 1 - ATLAS_TOP, 0, ATLAS_H - 1);
    const hi = clamp(Math.ceil(bottom) + 1 - ATLAS_TOP, 0, ATLAS_H - 1);
    this.atlasSamples = (x1 - x0 + 1) * (hi - lo + 1);
    for (let sy = lo; sy <= hi; sy++) {
      const a = sy * WORLD_W + x0, b = sy * WORLD_W + x1 + 1;
      atlasDepth.fill(-1e9, a, b);
      atlasWave.fill(-1, a, b);
    }
    const minY = Math.max(-180, Math.floor(((lo + ATLAS_TOP) + BOTTOM * view.lift) / view.squash) - 4);
    const maxY = Math.min(WORLD_H + 190, Math.ceil(((hi + ATLAS_TOP) + TOP * view.lift) / view.squash) + 4);
    for (let x = x0; x <= x1; x++) {
      let y = minY;
      let z0 = this.visibleSurfaceElevation(x + .5, y);
      let plane0 = view.plane(y, z0);
      for (; y < maxY; y++) {
        const z1 = this.visibleSurfaceElevation(x + .5, y + 1);
        const plane1 = view.plane(y + 1, z1);
        const lower = Math.max(lo, Math.ceil(Math.min(plane0, plane1) - ATLAS_TOP - .5));
        const higher = Math.min(hi, Math.floor(Math.max(plane0, plane1) - ATLAS_TOP - .5));
        if (higher >= lower) {
          const inv = Math.abs(plane1 - plane0) > .0001 ? 1 / (plane1 - plane0) : 0;
          for (let sy = lower; sy <= higher; sy++) {
            const t = clamp((sy + ATLAS_TOP + .5 - plane0) * inv);
            const wy = y + t, z = mix(z0, z1, t), depth = view.depth(wy, z), i = sy * WORLD_W + x;
            if (depth <= atlasDepth[i]) continue;
            const sourceY = clamp(wy, 0, WORLD_H - 1);
            const f = (x >> 1) + (sourceY >> 1) * FIELD_W;
            const water = connection[f] !== 0 && ground[f] < 0 && z < .45;
            atlasY[i] = wy;
            atlasHeight[i] = z * 256;
            atlasDepth[i] = depth;
            atlasWave[i] = water ? (x >> 2) + (sourceY >> 2) * (WORLD_W / 4) : -1;
            atlasNormal[i * 2] = water ? 0 : this.nx[f];
            atlasNormal[i * 2 + 1] = water ? 0 : this.ny[f];
            this.atlasOcclusion[i] = water ? 0 : this.groundOcclusion[f];
            atlasColor[i] = this.colorAt(x, wy, sy, f, water, z);
          }
        }
        z0 = z1; plane0 = plane1;
      }
    }
    for (let y = lo; y <= hi; y++) for (let x = x0; x <= x1; x++) {
      const i = y * WORLD_W + x;
      if (atlasDepth[i] > -1e8) continue;
      const wy = (y + ATLAS_TOP + .5) / view.squash;
      const f = this.fieldIndex(x, wy);
      atlasY[i] = wy;
      atlasHeight[i] = 0;
      atlasDepth[i] = view.depth(wy, 0);
      atlasColor[i] = this.colorAt(x, wy, y, f, false, 0);
      atlasNormal[i * 2] = atlasNormal[i * 2 + 1] = 0;
      this.atlasOcclusion[i] = 0;
    }
  }

  private colorAt(x: number, y: number, sy: number, f: number, water: boolean, z: number) {
    const grain = hash(x, Math.floor(y), 128), stone = this.stones[f];
    if (water) return stone && (grain > .13 || stone > 6) ? 79 + stone :
      this.vegetation[f] ? WATER_BASE + clamp((23 + this.ground[f] * 1.31 + grain * 2) | 0, 0, 23) : this.colors[f];
    if (this.material[f] === SOIL) {
      const scar = this.scorch[f] / 255;
      const facets = hash(x >> 2, Math.floor(y / 4), 45);
      const seam = ((this.ground[f] + hash(x >> 3, Math.floor(y / 12), 21) * 3 + 50) | 0) % 7;
      return CRATER_COLOR + clamp((25 - scar * 19 + facets * 5 + grain * 4 - (seam === 1 ? 4 : 0)) | 0, 0, 31);
    }
    if (this.material[f] === ROCK) {
      const strata = Math.floor(z * .87 + Math.sin(x / 32) * 3.9 + Math.sin(y / 28) * 2.4);
      const vein = strata & 15;
      const seam = vein < 2 ? -10 : vein < 4 ? -6 : vein > 12 ? 6 : vein > 7 ? -1 : 3;
      const joint = hash(x >> 3, Math.floor(y / 6), 9);
      const fleck = hash(x >> 1, Math.floor(z / 2), 8) * 4 + grain * 2;
      return CLIFF_COLOR + clamp((15 + joint * 7 + fleck + seam) | 0, 0, 31);
    }
    if (stone && (grain > .13 || stone > 6)) return 95 + stone;
    const c = this.colors[f];
    if (this.material[f] !== GRASS) return c >= WATER_BASE ? 48 : c;
    return clamp(c + (grain > .94 ? 3 : grain < .055 ? -3 : ((x & 1) ^ ((sy & 1) << 1)) === 1 ? 1 : 0), 0, 23);
  }

  excavate(x: number, y: number, radius: number, strength: number, seed: number) {
    const start = performance.now(), margin = radius * 1.42;
    const x0 = clamp(Math.floor((x - margin) / 2) - 2, 0, FIELD_W - 2);
    const x1 = clamp(Math.ceil((x + margin) / 2) + 2, 1, FIELD_W - 1);
    const y0 = clamp(Math.floor((y - margin) / 2) - 2, 0, FIELD_H - 2);
    const y1 = clamp(Math.ceil((y + margin) / 2) + 2, 1, FIELD_H - 1);
    let top = Infinity, bottom = -Infinity;
    for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) {
      const dx = (ix * 2 - x) / radius, dy = (iy * 2 - y) / radius;
      const fy = iy * 2, i = iy * FIELD_W + ix;
      const p0 = this.projection.plane(fy, this.visibleSurfaceElevation(ix * 2, fy));
      const a = Math.atan2(dy, dx);
      const shape = 1 + Math.cos(a * 3 + seed) * .076 + Math.sin(a * 7 - seed) * .044 +
        (noise(ix * .18, iy * .18, seed) - .5) * .11;
      const r = Math.hypot(dx, dy) / shape;
      if (r < 1.32) {
        this.disturbed.add((ix >> 4) + (iy >> 4) * CELLS_W);
        const hardness = (this.baseMaterial[i] === ROCK ? .59 : this.baseMaterial[i] === MUD ? .82 : 1);
        const bowl = 1 - smooth(r / 1.04);
        const rim = smooth((r - .50) / .48) * (1 - smooth((r - .95) / .36));
        const topsoil = Math.min(1, this.soil[i] / 18);
        const before = this.ground[i];
        const floor = Math.max(BOTTOM + 2, this.baseGround[i] - (20 + this.baseSoil[i] * .53));
        const raised = rim * strength * hardness * (.12 + topsoil * .080);
        const bed = clamp(before - strength * hardness * bowl + raised, floor, Math.min(TOP - 3, this.baseGround[i] + 8.5));
        this.ground[i] = this.connection[i] && before < -.06 ? Math.min(-.045, bed) : bed;
        this.soil[i] = clamp(Math.round(this.soil[i] + (bed - before) * .82), 0, 31);
        this.material[i] = SOIL;
        this.scorch[i] = Math.max(this.scorch[i], clamp((1 - r / 1.22) * 252 + bowl * 49, 0, 255));
        this.vegetation[i] = Math.max(this.vegetation[i], clamp((1.29 - r) * 440, 0, 255));
        this.moisture[i] = clamp(this.moisture[i] + (this.connection[i] ? 9 : -bowl * 8), 0, 255);
      }
      const p1 = this.projection.plane(fy, this.visibleSurfaceElevation(ix * 2, fy));
      top = Math.min(top, p0, p1); bottom = Math.max(bottom, p0, p1);
    }
    this.refresh(x0, x1, y0, y1, top, bottom);
    this.editMs = performance.now() - start;
  }

  private refresh(x0: number, x1: number, y0: number, y1: number, top: number, bottom: number) {
    this.normals(x0, x1, y0, y1);
    const l = Math.max(0, x0 * 2 - 2), r = Math.min(WORLD_W - 1, x1 * 2 + 2);
    this.revision++;
    this.surfaceRevision++;
    this.lastSurfaceEdit = { x0: l, x1: r, y0: y0 * 2, y1: y1 * 2, revision: this.surfaceRevision };
    this.lastEdit = { x0: l, x1: r, y0: Math.floor(top) - 6, y1: Math.ceil(bottom) + 6, revision: this.revision };
    this.rasterRegion(l, r, this.lastEdit.y0, this.lastEdit.y1);
    this.refreshWater(l, r, y0 * 2 - 4, y1 * 2 + 4);
    this.updateRoots(l,r,y0 * 2 - 2,y1 * 2 + 2,true);
    for (const prop of this.props) {
      if (prop.x < l || prop.x > r || prop.y < y0 * 2 - 2 || prop.y > y1 * 2 + 2) continue;
      prop.z = this.groundElevation(prop.x, prop.y);
      prop.damage = this.damageAt(prop.x, prop.y);
    }
  }

  private updateRoots(l: number, r: number, top: number, bottom: number, crater: boolean) {
    for (let j = Math.max(0,top >> 5); j <= Math.min(CELLS_H - 1,bottom >> 5); j++) {
      for (let i = l >> 5; i <= r >> 5; i++) {
        const patch = this.chunks[i + j * CELLS_W];
        if (!patch) continue;
        patch.revision = this.surfaceRevision;
        for (let k = 0; k < patch.blades.length; k += BLADE_STRIDE) {
          const x = patch.blades[k], y = patch.blades[k + 1];
          if (x < l || x > r || y < top || y > bottom) continue;
          patch.blades[k + 2] = this.groundElevation(x,y);
          if (crater) patch.blades[k + 7] = this.damageAt(x,y);
        }
      }
    }
  }

  private refreshWater(x0: number, x1: number, y0: number, y1: number) {
    const w = WORLD_W / 4;
    for (let y = Math.max(1, y0 >> 2); y <= Math.min(WORLD_H / 4 - 2, y1 >> 2); y++) {
      for (let i = Math.max(this.waterRows[y * 2], y * w + (x0 >> 2));
        i < Math.min(this.waterRows[y * 2 + 1], y * w + (x1 >> 2) + 1); i++) {
        this.waterMask[i] = Number(this.waterDepth((i % w) * 4 + 2, y * 4 + 2) > .07);
      }
    }
  }

  reset() {
    if (this.disturbed.size) {
      const regions = [...this.disturbed];
      this.disturbed.clear();
      let x0 = FIELD_W, y0 = FIELD_H, x1 = 0, y1 = 0, top = Infinity, bottom = -Infinity;
      for (const key of regions) {
        const a = (key % CELLS_W) * 16, b = Math.floor(key / CELLS_W) * 16;
        x0 = Math.min(x0, a); x1 = Math.max(x1, a + 15);
        y0 = Math.min(y0, b); y1 = Math.max(y1, b + 15);
        for (let iy = b; iy < Math.min(b + 16, FIELD_H); iy++) for (let ix = a; ix < Math.min(a + 16, FIELD_W); ix++) {
          const i = iy * FIELD_W + ix, old = this.projection.plane(iy * 2, this.visibleSurfaceElevation(ix * 2, iy * 2));
          this.ground[i] = this.baseGround[i]; this.material[i] = this.baseMaterial[i]; this.moisture[i] = this.baseMoisture[i];
          this.rut[i] = 0;
          this.soil[i] = this.baseSoil[i];
          this.vegetation[i] = this.scorch[i] = 0;
          const restored = this.projection.plane(iy * 2, this.visibleSurfaceElevation(ix * 2, iy * 2));
          top = Math.min(top, old, restored); bottom = Math.max(bottom, old, restored);
        }
      }
      this.refresh(Math.max(0,x0 - 2), Math.min(FIELD_W - 1, x1 + 2),
        Math.max(0,y0 - 2), Math.min(FIELD_H - 1, y1 + 2), top - 8, bottom + 8);
    }
    this.rutX0 = FIELD_W; this.rutX1 = 0; this.rutY0 = FIELD_H; this.rutY1 = 0;
    this.rutRevision = this.rutSamples = this.rutMs = 0;
    for (const prop of this.props) prop.crushed = 0;
    this.revision = 0;
    this.surfaceRevision = 0;
    this.lastEdit = null;
    this.lastSurfaceEdit = null;
    this.editMs = this.atlasSamples = 0;
    for (const patch of this.chunks) patch.revision = 0;
  }
}
