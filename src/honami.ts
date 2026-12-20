import { clamp, hash, sine, smooth } from './math';
import { WORLD_H, WORLD_W } from './world';

export const WIND_CELL = 32;
export const WIND_WIDTH = Math.ceil(WORLD_W / WIND_CELL) + 1;
export const WIND_HEIGHT = Math.ceil(WORLD_H / WIND_CELL) + 1;
const WIND_AREA = WIND_WIDTH * WIND_HEIGHT;
const ADVECTION_SCALE = 18;
const DECAY_RATE = .19;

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
