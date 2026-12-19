import { clamp, mix, random, TAU } from './math';
import type { SceneryCollision } from './collision';
import type { Pose, WaterField } from './simulation';
import { World, WORLD_H, WORLD_W } from './world';

export const FRAGMENT_CAPACITY = 960;
export const FRAGMENT_STRIDE = 12;
export const SHOT_STRIDE = 14;
export const SOIL_CHIP = 0, GRASS_CHIP = 1, EMBER = 2, DROPLET = 3, DUST_PUFF = 4;
const GRID_W = WORLD_W / 8;
const GRID_H = WORLD_H / 8;
const MAX_SHOTS = 8;
const RADIUS = 39;

export interface Blast {
  x: number; y: number; z: number; age: number; seed: number;
  water: boolean; shore: boolean; muzzle: boolean; direction: number;
}

export class Destruction {
  readonly shots = new Float32Array(MAX_SHOTS * SHOT_STRIDE);
  readonly fragments = new Float32Array(FRAGMENT_CAPACITY * FRAGMENT_STRIDE);
  readonly blasts: Blast[] = Array.from({ length: 22 }, () =>
    ({ x: 0, y: 0, z: 0, age: -1, seed: 0, water: false, shore: false, muzzle: false, direction: 0 }));
  readonly impulseX = new Float32Array(GRID_W * GRID_H);
  readonly impulseY = new Float32Array(GRID_W * GRID_H);
  readonly impulseStamp = new Uint32Array(GRID_W * GRID_H);
  epoch = 0;
  activeFragments = 0;
  activeShots = 0;
  landHits = 0;
  waterHits = 0;
  shoreHits = 0;
  fired = 0;
  sceneryHits = 0;
  private readonly contact = new Float64Array(3);
  lastX = 0;
  lastY = 0;
  lastZ = 0;
  peakEditMs = 0;
  projectileMs = 0;
  particleMs = 0;
  recoil = 0;
  kick = 0;
  cooldown = 0;
  pending = false;
  targetX = 0;
  targetY = 0;
  private nextShot = 0;
  private nextFragment = 0;
  private nextBlast = 0;
  private rng = random(3987);

  constructor(private readonly world: World, private readonly water: WaterField, private readonly scenery: SceneryCollision) {}

  request(x: number, y: number) {
    this.targetX = clamp(x, 12, WORLD_W - 12);
    this.targetY = clamp(y, 12, WORLD_H - 12);
    this.pending = true;
  }

  begin(dt: number) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.recoil *= Math.exp(-dt * 12);
    this.kick *= Math.exp(-dt * 9);
  }

  launch(p: Pose, heading: number) {
    this.pending = false;
    this.cooldown = .64;
    this.recoil = 6.7;
    this.kick = .096;
    const dx = Math.cos(heading), dy = Math.sin(heading);
    const x = p.x + dx * 36, y = p.y + dy * 36;
    const z = p.z + 19.8 + p.pitch * 18;
    const tx = this.targetX, ty = this.targetY;
    const t = clamp(Math.hypot(tx - x, ty - y) / 254, .12, 3.6);
    const tz = this.world.visibleSurfaceElevation(tx, ty) - .55;
    const i = this.nextShot * SHOT_STRIDE;
    this.nextShot = (this.nextShot + 1) % MAX_SHOTS;
    this.shots.set([t, 0, x, y, z, tx, ty, tz, x, y, z, x, y, z], i);
    this.fired++;
    this.blast(x, y, z, false, false, true, heading);
    for (let n = 0; n < 11; n++) this.fragment(x, y, z, DUST_PUFF, 6 + this.rng() * 14, heading + (this.rng() - .5) * 1.15, 1, true);
    for (let n = 0; n < 7; n++) this.fragment(x, y, z, EMBER, 17 + this.rng() * 34, heading + (this.rng() - .5) * .63, 1);
  }

  impact(x: number, y: number, strength = 1, elevation?: number) {
    const water = this.world.waterDepth(x, y) > .075;
    let shore = false;
    for (let i = 0; i < 8; i++) {
      const a = i * TAU / 8;
      if ((this.world.waterDepth(x + Math.cos(a) * 20, y + Math.sin(a) * 20) > .075) !== water) shore = true;
    }
    const z = elevation ?? this.world.visibleSurfaceElevation(x, y);
    const seed = this.blast(x, y, z, water, shore, false, 0);
    this.lastX = x; this.lastY = y; this.lastZ = z;
    if (!water || shore) {
      this.world.excavate(x, y, RADIUS * (water ? .84 : 1), strength * (water ? 13 : 26), seed | 0);
      this.peakEditMs = Math.max(this.peakEditMs, this.world.editMs);
      this.landHits++;
      for (let i = 0; i < (water ? 24 : 62); i++) {
        const a = this.rng() * TAU, r = this.rng() * 12;
        this.fragment(x + Math.cos(a) * r, y + Math.sin(a) * r, z + 1.5, SOIL_CHIP, 11 + this.rng() * 46, a, strength);
      }
      for (let i = 0; i < 35; i++) this.fragment(x, y, z + 2, GRASS_CHIP, 12 + this.rng() * 44, this.rng() * TAU, strength);
      for (let i = 0; i < 36; i++) this.fragment(x, y, z + 3, EMBER, 14 + this.rng() * 58, this.rng() * TAU, strength);
      for (let i = 0; i < 29; i++) this.fragment(x, y, z, DUST_PUFF, 6 + this.rng() * 29, this.rng() * TAU, strength);
    }
    if (water || shore) {
      this.waterHits++;
      for (let iy = -3; iy <= 3; iy++) for (let ix = -3; ix <= 3; ix++) {
        const r = Math.hypot(ix, iy);
        if (r <= 3.1) this.water.impulse(x + ix * 4, y + iy * 4, r < 1.4 ? -1.32 : .87 - r * .17);
      }
      for (let i = 0; i < (water ? 133 : 60); i++) {
        this.fragment(x, y, z + .7, DROPLET, 13 + this.rng() * 42, this.rng() * TAU, strength);
      }
      this.water.ring(x, y, .96);
    }
    if (shore) this.shoreHits++;
  }

  private blast(x: number, y: number, z: number, water: boolean, shore: boolean, muzzle: boolean, direction: number) {
    const b = this.blasts[this.nextBlast];
    this.nextBlast = (this.nextBlast + 1) % this.blasts.length;
    b.x = x; b.y = y; b.z = z; b.age = 0;
    b.seed = this.rng() * 65536; b.water = water; b.shore = shore; b.muzzle = muzzle; b.direction = direction;
    return b.seed;
  }

  private fragment(x: number, y: number, z: number, kind: number, speed: number, angle: number, power: number, muzzle = false) {
    const i = this.nextFragment * FRAGMENT_STRIDE;
    this.nextFragment = (this.nextFragment + 1) % FRAGMENT_CAPACITY;
    const p = this.fragments, a = this.rng(), b = this.rng();
    if (p[i + 7] === 0) this.activeFragments++;
    p[i] = x; p[i + 1] = y; p[i + 2] = z + a * 2;
    p[i + 3] = Math.cos(angle) * speed; p[i + 4] = Math.sin(angle) * speed;
    p[i + 5] = power * (kind === DROPLET ? 31 + 90 * a * a : kind === DUST_PUFF ? 2 + a * 9 : 13 + a * 57);
    p[i + 6] = 0; p[i + 7] = kind === SOIL_CHIP ? 12 + b * 20 : kind === DROPLET ? .8 + b * 1.32 : .49 + b * 1.48;
    p[i + 8] = kind; p[i + 9] = a; p[i + 10] = b * TAU; p[i + 11] = muzzle ? -1 : 0;
  }

  update(dt: number) {
    let now = performance.now(), count = 0;
    const s = this.shots;
    for (let i = 0; i < s.length; i += SHOT_STRIDE) {
      if (!s[i]) continue;
      const duration = s[i], age = s[i + 1];
      const arc = 7 + duration * 23;
      s[i + 11] = s[i + 8]; s[i + 12] = s[i + 9]; s[i + 13] = s[i + 10];
      const end = Math.min(duration, age + dt);
      for (let n = 1; n <= 6; n++) {
        const a = mix(age, end, n / 6) / duration;
        const x = mix(s[i + 2], s[i + 5], a), y = mix(s[i + 3], s[i + 6], a);
        const z = mix(s[i + 4], s[i + 7], a) + 4 * arc * a * (1 - a);
        const hit = this.scenery.sweepShot(s[i + 8], s[i + 9], s[i + 10], x,y,z,this.contact);
        s[i + 8] = x; s[i + 9] = y; s[i + 10] = z;
        if (hit) {
          this.sceneryHits++;
          hit.crushed = 1;
          const [sx,sy,sz] = this.contact;
          this.impact(sx,sy,.81,sz);
          s[i] = 0;
          break;
        }
        if (z <= this.world.visibleSurfaceElevation(x, y) || a >= 1) {
          this.impact(x, y);
          s[i] = 0;
          break;
        }
      }
      s[i + 1] = end;
      if (s[i]) count++;
    }
    this.activeShots = count;
    this.impulses(dt);
    this.projectileMs = performance.now() - now;
    now = performance.now();
    const p = this.fragments;
    count = 0;
    for (let i = 0; i < p.length; i += FRAGMENT_STRIDE) {
      if (!p[i + 7]) continue;
      const age = p[i + 6] += dt, kind = p[i + 8];
      if (age >= p[i + 7]) { p[i + 7] = 0; continue; }
      count++;
      if (p[i + 11] === 1) {
        p[i + 2] = this.world.groundElevation(p[i], p[i + 1]) + .58;
        continue;
      }
      p[i] += p[i + 3] * dt; p[i + 1] += p[i + 4] * dt; p[i + 2] += p[i + 5] * dt;
      if (kind === DUST_PUFF) {
        const q = this.impulseIndex(p[i], p[i + 1]);
        if (q >= 0 && this.impulseStamp[q] === this.epoch) {
          p[i + 3] += this.impulseX[q] * dt * 13; p[i + 4] += this.impulseY[q] * dt * 13;
        }
        p[i + 3] *= .984; p[i + 4] *= .984;
      } else {
        p[i + 5] -= dt * (kind === GRASS_CHIP ? 45 : 96);
        p[i + 10] += dt * (4 + p[i + 9] * 8);
        const x = p[i], y = p[i + 1], elevation = this.world.visibleSurfaceElevation(x, y);
        if (p[i + 2] <= elevation) {
          if (this.world.waterDepth(x, y) > 0) {
            if (kind === DROPLET && p[i + 9] > .72) {
              this.water.impulse(x, y, .08);
              if (p[i + 9] > .93) this.water.ring(x, y, .35);
            }
            p[i + 7] = 0;
          } else if (kind === SOIL_CHIP) {
            p[i + 2] = elevation + .58;
            p[i + 5] *= -.30; p[i + 3] *= .58; p[i + 4] *= .58;
            if (p[i + 5] < 4) p[i + 11] = 1;
          } else p[i + 7] = 0;
        }
      }
    }
    this.activeFragments = count;
    this.particleMs = performance.now() - now;
  }

  impulseIndex(x: number, y: number) {
    if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) return -1;
    return (x >> 3) + (y >> 3) * GRID_W;
  }

  private impulses(dt: number) {
    this.epoch++;
    for (const blast of this.blasts) {
      if (blast.age < 0) continue;
      blast.age += dt;
      if (blast.age > (blast.muzzle ? .78 : 4.88)) { blast.age = -1; continue; }
      if (blast.muzzle || blast.age > 1.68) continue;
      const front = 8 + blast.age * 93, reach = front + 26;
      const x0 = Math.max(0, (blast.x - reach) >> 3), x1 = Math.min(GRID_W - 1, (blast.x + reach) >> 3);
      const y0 = Math.max(0, (blast.y - reach) >> 3), y1 = Math.min(GRID_H - 1, (blast.y + reach) >> 3);
      for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) {
        const x = ix * 8 + 4 - blast.x, y = iy * 8 + 4 - blast.y, radius = Math.hypot(x, y);
        const wave = clamp(1 - Math.abs(radius - front) / 25) * (1 - blast.age * .49);
        if (wave <= 0 || radius < .1) continue;
        const i = ix + iy * GRID_W, f = wave * 10 / radius;
        if (this.impulseStamp[i] !== this.epoch) {
          this.impulseStamp[i] = this.epoch;
          this.impulseX[i] = this.impulseY[i] = 0;
        }
        this.impulseX[i] += x * f;
        this.impulseY[i] += y * f;
      }
    }
  }

  reset() {
    this.rng = random(3987);
    this.shots.fill(0); this.fragments.fill(0); this.impulseStamp.fill(0);
    for (const b of this.blasts) b.age = -1;
    this.nextShot = this.nextFragment = this.nextBlast = this.fired = this.sceneryHits = 0;
    this.landHits = this.waterHits = this.shoreHits = this.activeShots = this.activeFragments = 0;
    this.lastX = this.lastY = this.lastZ = this.peakEditMs = this.recoil = this.kick = this.cooldown = this.epoch = 0;
    this.projectileMs = this.particleMs = 0;
    this.pending = false;
  }
}
