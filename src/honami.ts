import { clamp, hash, random, sine, smooth } from './math';
import { springStep, VEGETATION_CELL, VEGETATION_HEIGHT, VEGETATION_WIDTH } from './vegetation';
import { WORLD_H, WORLD_W } from './world';

export const WIND_CELL = 32;
export const WIND_WIDTH = Math.ceil(WORLD_W / WIND_CELL) + 1;
export const WIND_HEIGHT = Math.ceil(WORLD_H / WIND_CELL) + 1;
const WIND_AREA = WIND_WIDTH * WIND_HEIGHT;
const ADVECTION_SCALE = 18;
const DECAY_RATE = .19;

export interface RotorConfig { x: number; y: number; separation: number; radius: number; strength: number; height: number }

export function rotorConfig(seconds: number): RotorConfig {
  let height = 72, strength = 0;
  if (seconds >= 15 && seconds < 20) {
    const form = smooth((seconds - 15) / 5);
    height = 72 - form * 22;
    strength = form * .30;
  } else if (seconds < 25 && seconds >= 20) {
    const descent = smooth((seconds - 20) / 5);
    height = 50 - descent * 30;
    strength = .30 + descent * .55;
  } else if (seconds < 30 && seconds >= 25) {
    height = 20;
    strength = .85;
  } else if (seconds < 35 && seconds >= 30) {
    const climb = smooth((seconds - 30) / 5);
    height = 20 + climb * 80;
    strength = .85 * (1 - climb);
  } else if (seconds >= 35) height = 100;
  const travel = seconds < 25 ? 0 : 210 * smooth((seconds - 25) / 5);
  return { x: 530 + travel, y: 1392, separation: 64,
    radius: clamp(30 + (72 - height) * .45, 24, 58), strength, height };
}

export class WindGrid {
  private ambient = new Float32Array(WIND_AREA * 2);
  private residual = new Float32Array(WIND_AREA * 2);
  private nextResidual = new Float32Array(WIND_AREA * 2);
  private readonly diagonal = new Float32Array(2);
  private readonly scratch = new Float32Array(2);
  private testField = false;

  constructor(readonly seed: number) { this.setAmbient(0); }

  setAmbient(seconds: number) {
    this.testField = false;
    for (let j = 0; j < WIND_HEIGHT; j++) for (let i = 0; i < WIND_WIDTH; i++) {
      const x = Math.min(WORLD_W, i * WIND_CELL), y = Math.min(WORLD_H, j * WIND_CELL);
      const variation = sine[(Math.imul(i, 113) + Math.imul(j, 197) + this.seed) & 2047];
      const gustX = sine[(x * .91 + y * .53 - seconds * 18 + this.seed * .37) & 2047];
      const gustY = sine[(x * -.39 + y * .81 - seconds * 13 + this.seed * .63) & 2047];
      const diagonal = smooth((seconds - 4.7) / 1.4) * (1 - smooth((seconds - 9.1) / 1.1));
      const along = (x - 530) * .86 + (y - 1400) * .51;
      const bandEnvelope = smooth((seconds - 9.6) / .55) * (1 - smooth((seconds - 18.1) / .9));
      const center = -250 + (seconds - 10) * 92;
      let bands = 0;
      for (let band = 0; band < 3; band++) {
        const offset = [-39, 3, 54][band] + (hash(73 + band, 91, this.seed) - .5) * 10;
        const width = [26, 19, 34][band];
        const strength = [.52, .38, .47][band] * (.92 + hash(17, band, this.seed) * .16);
        const distance = (along - center - offset) / width;
        bands += strength * Math.exp(-distance * distance * 1.12);
      }
      bands *= bandEnvelope;
      const p = (i + j * WIND_WIDTH) * 2;
      this.ambient[p] = clamp(.34 + gustX * .16 + variation * .045 + diagonal * .38 + bands, -.2, 2.2);
      this.ambient[p + 1] = clamp(.17 + gustY * .13 + variation * .035 + diagonal * .31 + bands * .62, -.2, 1.9);
    }
  }

  reset() {
    this.residual.fill(0);
    this.nextResidual.fill(0);
    this.setAmbient(0);
  }

  setDiagonalTestField() {
    this.testField = true;
    this.residual.fill(0);
    for (let j = 0; j < WIND_HEIGHT; j++) for (let i = 0; i < WIND_WIDTH; i++) {
      const x = Math.min(WORLD_W, i * WIND_CELL), y = Math.min(WORLD_H, j * WIND_CELL);
      const p = (i + j * WIND_WIDTH) * 2;
      this.ambient[p] = .25 + x * .001 + y * .002;
      this.ambient[p + 1] = -.2 + x * .002 - y * .001;
    }
  }

  advance(dt: number, seconds: number) {
    if (this.testField || dt <= 0) return;
    const output = this.nextResidual;
    const decay = Math.exp(-dt * DECAY_RATE);
    for (let j = 0; j < WIND_HEIGHT; j++) for (let i = 0; i < WIND_WIDTH; i++) {
      const p = (i + j * WIND_WIDTH) * 2;
      if (i === 0 || j === 0 || i === WIND_WIDTH - 1 || j === WIND_HEIGHT - 1) {
        output[p] = output[p + 1] = 0;
        continue;
      }
      const x = i * WIND_CELL, y = j * WIND_CELL;
      this.interpolate(this.ambient, x, y, this.scratch, 0);
      this.interpolate(this.residual, x, y, this.diagonal, 0);
      const vx = clamp(this.scratch[0] + this.diagonal[0], -6, 6);
      const vy = clamp(this.scratch[1] + this.diagonal[1], -6, 6);
      this.sampleResidual(x - vx * ADVECTION_SCALE * dt, y - vy * ADVECTION_SCALE * dt, this.diagonal);
      output[p] = clamp(this.diagonal[0] * decay, -6, 6);
      output[p + 1] = clamp(this.diagonal[1] * decay, -6, 6);
    }
    const old = this.residual;
    this.residual = output;
    this.nextResidual = old;
    this.setAmbient(seconds);
    this.injectRotorWakes(seconds, dt);
  }

  private injectRotorWakes(seconds: number, dt: number) {
    const config = rotorConfig(seconds);
    if (!config.strength) return;
    // Keep the pressure imprint broad enough to span multiple 32-unit cells at
    // gameplay zoom, so the two rotor bands read as a canopy wave instead of
    // collapsing into grid-scale speckle.
    const width = 28 + config.radius * .20, injection = DECAY_RATE * dt * 3.15 * config.strength;
    for (let j = 1; j < WIND_HEIGHT - 1; j++) for (let i = 1; i < WIND_WIDTH - 1; i++) {
      const x = i * WIND_CELL, y = j * WIND_CELL, p = (i + j * WIND_WIDTH) * 2;
      for (let rotor = 0; rotor < 2; rotor++) {
        const direction = rotor === 0 ? 1 : -1;
        const dx = x - (config.x + (rotor === 0 ? -config.separation : config.separation));
        const dy = y - config.y, distance = Math.hypot(dx, dy), inv = distance > 1e-6 ? 1 / distance : 0;
        const ux = dx * inv, uy = dy * inv;
        const core = 1 - Math.exp(-((distance / 12) ** 2));
        const radial = Math.exp(-(((distance - config.radius) / width) ** 2) * 1.15) * core;
        const swirl = Math.exp(-((distance / (config.radius * 1.65)) ** 2)) * core * direction * 1.38;
        const vx = (ux * radial - uy * swirl) * injection;
        const vy = (uy * radial + ux * swirl) * injection;
        this.residual[p] = clamp(this.residual[p] + vx, -6, 6);
        this.residual[p + 1] = clamp(this.residual[p + 1] + vy, -6, 6);
      }
    }
  }

  injectImpulse(x: number, y: number, vx: number, vy: number, radius: number) {
    const r = Math.max(WIND_CELL, radius), r2 = r * r;
    const x0 = Math.max(1, Math.floor((x - r) / WIND_CELL)), x1 = Math.min(WIND_WIDTH - 2, Math.ceil((x + r) / WIND_CELL));
    const y0 = Math.max(1, Math.floor((y - r) / WIND_CELL)), y1 = Math.min(WIND_HEIGHT - 2, Math.ceil((y + r) / WIND_CELL));
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const dx = i * WIND_CELL - x, dy = j * WIND_CELL - y, q = (dx * dx + dy * dy) / r2;
      if (q >= 1) continue;
      const falloff = (1 - q) * (1 - q), p = (i + j * WIND_WIDTH) * 2;
      this.residual[p] = clamp(this.residual[p] + vx * falloff, -6, 6);
      this.residual[p + 1] = clamp(this.residual[p + 1] + vy * falloff, -6, 6);
    }
  }

  sample(x: number, y: number, out: Float32Array, offset = 0) {
    this.interpolate(this.ambient, x, y, out, offset);
    if (this.testField) return;
    this.sampleResidual(x, y, this.scratch);
    out[offset] += this.scratch[0];
    out[offset + 1] += this.scratch[1];
  }

  private interpolate(field: Float32Array, x: number, y: number, out: Float32Array, offset: number) {
    const gx = clamp(x / WIND_CELL, 0, WIND_WIDTH - 1), gy = clamp(y / WIND_CELL, 0, WIND_HEIGHT - 1);
    const i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j;
    const i1 = Math.min(i + 1, WIND_WIDTH - 1), j1 = Math.min(j + 1, WIND_HEIGHT - 1);
    const a = (i + j * WIND_WIDTH) * 2, b = (i1 + j * WIND_WIDTH) * 2;
    const c = (i + j1 * WIND_WIDTH) * 2, d = (i1 + j1 * WIND_WIDTH) * 2;
    for (let axis = 0; axis < 2; axis++) {
      const low = field[a + axis] + (field[b + axis] - field[a + axis]) * u;
      const high = field[c + axis] + (field[d + axis] - field[c + axis]) * u;
      out[offset + axis] = low + (high - low) * v;
    }
  }

  private sampleResidual(x: number, y: number, out: Float32Array) {
    if (x < 0 || y < 0 || x > WORLD_W || y > WORLD_H) { out[0] = out[1] = 0; return; }
    this.interpolate(this.residual, x, y, out, 0);
  }

  sampleAt(x: number, y: number) {
    this.sample(x, y, this.diagonal);
    return [this.diagonal[0], this.diagonal[1]];
  }

  residualAt(x: number, y: number) {
    this.sampleResidual(x, y, this.diagonal);
    return [this.diagonal[0], this.diagonal[1]];
  }

  diagnostics() {
    let max = 0, x = 0, y = 0, finite = true;
    for (let j = 0; j < WIND_HEIGHT; j++) for (let i = 0; i < WIND_WIDTH; i++) {
      const p = (i + j * WIND_WIDTH) * 2;
      const magnitude = Math.hypot(this.residual[p], this.residual[p + 1]);
      finite &&= Number.isFinite(magnitude) && magnitude <= 9;
      if (magnitude > max) { max = magnitude; x = i * WIND_CELL; y = j * WIND_CELL; }
    }
    return { max, x, y, finite };
  }

  get sampleCount() { return WIND_AREA; }
}

const TUFT_AREA = VEGETATION_WIDTH * VEGETATION_HEIGHT;

export class TuftResponse {
  private readonly bendX = new Float32Array(TUFT_AREA);
  private readonly bendY = new Float32Array(TUFT_AREA);
  private readonly velocityX = new Float32Array(TUFT_AREA);
  private readonly velocityY = new Float32Array(TUFT_AREA);
  private readonly flatten = new Float32Array(TUFT_AREA);
  private readonly flattenVelocity = new Float32Array(TUFT_AREA);
  private readonly stiffness = new Float32Array(TUFT_AREA);
  private readonly targetX = new Float32Array(TUFT_AREA);
  private readonly targetY = new Float32Array(TUFT_AREA);
  private readonly targetFlatten = new Float32Array(TUFT_AREA);
  private readonly requested = new Uint32Array(TUFT_AREA);
  private readonly listed = new Uint8Array(TUFT_AREA);
  private readonly active = new Int32Array(TUFT_AREA);
  private readonly scratch = new Float32Array(2);
  count = 0;
  private epoch = 0;

  constructor(seed: number) {
    for (let j = 0; j < VEGETATION_HEIGHT; j++) for (let i = 0; i < VEGETATION_WIDTH; i++) {
      const cell = i + j * VEGETATION_WIDTH;
      this.stiffness[cell] = 27 + hash(i, j, seed ^ 0x4e1) * 13;
    }
  }

  update(wind: WindGrid, minX: number, minY: number, maxX: number, maxY: number, dt: number, seconds = 0) {
    this.epoch++;
    const rotor = rotorConfig(seconds);
    const footprint2 = (rotor.radius * .92) ** 2;
    const x0 = clamp(Math.floor(minX / VEGETATION_CELL), 0, VEGETATION_WIDTH - 1);
    const y0 = clamp(Math.floor(minY / VEGETATION_CELL), 0, VEGETATION_HEIGHT - 1);
    const x1 = clamp(Math.ceil(maxX / VEGETATION_CELL), 0, VEGETATION_WIDTH - 1);
    const y1 = clamp(Math.ceil(maxY / VEGETATION_CELL), 0, VEGETATION_HEIGHT - 1);
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const cell = i + j * VEGETATION_WIDTH;
      wind.sample(i * VEGETATION_CELL, j * VEGETATION_CELL, this.scratch);
      this.targetX[cell] = clamp(this.scratch[0] * 3.75, -7, 8);
      this.targetY[cell] = clamp(this.scratch[1] * 3.75, -7, 8);
      let pressure = 0;
      if (rotor.strength > 0) {
        const x = i * VEGETATION_CELL, y = j * VEGETATION_CELL;
        const leftX = x - rotor.x + rotor.separation, rightX = x - rotor.x - rotor.separation;
        const dy = y - rotor.y;
        pressure = Math.exp(-(Math.min(leftX * leftX, rightX * rightX) + dy * dy) / footprint2);
      }
      this.targetFlatten[cell] = pressure * rotor.strength * .38;
      this.requested[cell] = this.epoch;
      if (!this.listed[cell]) {
        this.listed[cell] = 1;
        this.active[this.count++] = cell;
      }
    }

    let n = 0;
    while (n < this.count) {
      const cell = this.active[n], on = this.requested[cell] === this.epoch;
      const x = on ? this.targetX[cell] : 0, y = on ? this.targetY[cell] : 0;
      const stiffness = this.stiffness[cell], damping = on ? 9.2 : 7.4;
      springStep(this.bendX, cell, this.velocityX, cell, x, stiffness, damping, dt);
      springStep(this.bendY, cell, this.velocityY, cell, y, stiffness, damping, dt);
      springStep(this.flatten, cell, this.flattenVelocity, cell, on ? this.targetFlatten[cell] : 0,
        stiffness * .78, on ? 10.1 : 7.6, dt);
      if (!on && Math.abs(this.bendX[cell]) + Math.abs(this.bendY[cell]) +
        Math.abs(this.velocityX[cell]) + Math.abs(this.velocityY[cell]) + Math.abs(this.flatten[cell]) +
        Math.abs(this.flattenVelocity[cell]) < .02) {
        this.bendX[cell] = this.velocityX[cell] = this.bendY[cell] = this.velocityY[cell] = 0;
        this.flatten[cell] = this.flattenVelocity[cell] = 0;
        this.listed[cell] = 0;
        this.active[n] = this.active[--this.count];
      } else n++;
    }
  }

  sample(x: number, y: number, out: Float32Array) {
    const i = clamp(Math.floor(x / VEGETATION_CELL), 0, VEGETATION_WIDTH - 1);
    const j = clamp(Math.floor(y / VEGETATION_CELL), 0, VEGETATION_HEIGHT - 1);
    const cell = i + j * VEGETATION_WIDTH;
    out[0] = this.bendX[cell];
    out[1] = this.bendY[cell];
    out[2] = this.flatten[cell];
  }

  responseAt(x: number, y: number) {
    const i = clamp(Math.round(x / VEGETATION_CELL), 0, VEGETATION_WIDTH - 1);
    const j = clamp(Math.round(y / VEGETATION_CELL), 0, VEGETATION_HEIGHT - 1);
    const cell = i + j * VEGETATION_WIDTH;
    return { bend: [this.bendX[cell], this.bendY[cell]], velocity: [this.velocityX[cell], this.velocityY[cell]],
      flatten: this.flatten[cell],
      stiffness: this.stiffness[cell], root: [i * VEGETATION_CELL, j * VEGETATION_CELL] };
  }

  reset() {
    this.bendX.fill(0); this.bendY.fill(0); this.velocityX.fill(0); this.velocityY.fill(0);
    this.flatten.fill(0); this.flattenVelocity.fill(0); this.targetFlatten.fill(0);
    this.targetX.fill(0); this.targetY.fill(0); this.requested.fill(0); this.listed.fill(0);
    this.count = this.epoch = 0;
  }
}

const MOTE_COUNT = 44;

export class HonamiMotes {
  readonly x = new Float32Array(MOTE_COUNT);
  readonly y = new Float32Array(MOTE_COUNT);
  readonly height = new Float32Array(MOTE_COUNT);
  readonly tone = new Uint8Array(MOTE_COUNT);
  private readonly originX = new Float32Array(MOTE_COUNT);
  private readonly originY = new Float32Array(MOTE_COUNT);
  private readonly scratch = new Float32Array(2);

  constructor(seed: number, centerX: number, centerY: number, halfWidth: number, halfHeight: number) {
    const rng = random(seed ^ 0x6d2b79f5);
    for (let i = 0; i < MOTE_COUNT; i++) {
      const x = centerX + (rng() - .5) * halfWidth * 1.86;
      const y = centerY + (rng() - .5) * halfHeight * 1.72;
      this.x[i] = this.originX[i] = x;
      this.y[i] = this.originY[i] = y;
      this.height[i] = 4 + rng() * 14;
      this.tone[i] = rng() > .88 ? 1 : 0;
    }
  }

  update(wind: WindGrid, dt: number) {
    for (let i = 0; i < MOTE_COUNT; i++) {
      wind.sample(this.x[i], this.y[i], this.scratch);
      this.x[i] += this.scratch[0] * 16 * dt;
      this.y[i] += this.scratch[1] * 16 * dt;
    }
  }

  reset() { this.x.set(this.originX); this.y.set(this.originY); }
  get count() { return MOTE_COUNT; }
}
