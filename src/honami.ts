import { clamp, sine } from './math';
import { WORLD_H, WORLD_W } from './world';

export const WIND_CELL = 32;
export const WIND_WIDTH = Math.ceil(WORLD_W / WIND_CELL) + 1;
export const WIND_HEIGHT = Math.ceil(WORLD_H / WIND_CELL) + 1;
const WIND_AREA = WIND_WIDTH * WIND_HEIGHT;

export class WindGrid {
  private readonly field = new Float32Array(WIND_AREA * 2);
  private readonly diagonal = new Float32Array(2);

  constructor(readonly seed: number) { this.setAmbient(0); }

  setAmbient(seconds: number) {
    for (let j = 0; j < WIND_HEIGHT; j++) for (let i = 0; i < WIND_WIDTH; i++) {
      const x = Math.min(WORLD_W, i * WIND_CELL), y = Math.min(WORLD_H, j * WIND_CELL);
      const variation = sine[(Math.imul(i, 113) + Math.imul(j, 197) + this.seed) & 2047];
      const gustX = sine[(x * .91 + y * .53 - seconds * 18 + this.seed * .37) & 2047];
      const gustY = sine[(x * -.39 + y * .81 - seconds * 13 + this.seed * .63) & 2047];
      const p = (i + j * WIND_WIDTH) * 2;
      this.field[p] = clamp(.34 + gustX * .16 + variation * .045, -.2, .75);
      this.field[p + 1] = clamp(.17 + gustY * .13 + variation * .035, -.2, .55);
    }
  }

  setDiagonalTestField() {
    for (let j = 0; j < WIND_HEIGHT; j++) for (let i = 0; i < WIND_WIDTH; i++) {
      const x = Math.min(WORLD_W, i * WIND_CELL), y = Math.min(WORLD_H, j * WIND_CELL);
      const p = (i + j * WIND_WIDTH) * 2;
      this.field[p] = .25 + x * .001 + y * .002;
      this.field[p + 1] = -.2 + x * .002 - y * .001;
    }
  }

  sample(x: number, y: number, out: Float32Array, offset = 0) {
    const gx = clamp(x / WIND_CELL, 0, WIND_WIDTH - 1), gy = clamp(y / WIND_CELL, 0, WIND_HEIGHT - 1);
    const i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j;
    const i1 = Math.min(i + 1, WIND_WIDTH - 1), j1 = Math.min(j + 1, WIND_HEIGHT - 1);
    const a = (i + j * WIND_WIDTH) * 2, b = (i1 + j * WIND_WIDTH) * 2;
    const c = (i + j1 * WIND_WIDTH) * 2, d = (i1 + j1 * WIND_WIDTH) * 2;
    for (let axis = 0; axis < 2; axis++) {
      const low = this.field[a + axis] + (this.field[b + axis] - this.field[a + axis]) * u;
      const high = this.field[c + axis] + (this.field[d + axis] - this.field[c + axis]) * u;
      out[offset + axis] = low + (high - low) * v;
    }
  }

  sampleAt(x: number, y: number) {
    this.sample(x, y, this.diagonal);
    return [this.diagonal[0], this.diagonal[1]];
  }

  get sampleCount() { return WIND_AREA; }
}
