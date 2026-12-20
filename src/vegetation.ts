import { clamp, mix, sine, smooth } from './math';
import type { Destruction } from './destruction';
import type { Pose } from './simulation';
import { WORLD_H, WORLD_W } from './world';

export const VEGETATION_CELL = 8;
export const VEGETATION_WIDTH = WORLD_W / VEGETATION_CELL + 1;
export const VEGETATION_HEIGHT = WORLD_H / VEGETATION_CELL + 1;
const WIDTH = VEGETATION_WIDTH;
const HEIGHT = VEGETATION_HEIGHT;
const AREA = WIDTH * HEIGHT;
const X = 0, Y = 1, FLAT = 2, VX = 3, VY = 4;
const DATA = 5;

export function springStep(positionField: Float32Array, position: number, velocityField: Float32Array, velocity: number, target: number,
  stiffness: number, damping: number, dt: number) {
  velocityField[velocity] += ((target - positionField[position]) * stiffness - velocityField[velocity] * damping) * dt;
  positionField[position] += velocityField[velocity] * dt;
}

export class Vegetation {
  private readonly field = new Float32Array(AREA * DATA);
  private readonly active = new Int32Array(AREA);
  private readonly listed = new Uint8Array(AREA);
  private readonly forced = new Uint32Array(AREA);
  private readonly appliedBlast = new Uint32Array(AREA);
  private readonly targets = new Float32Array(AREA * 3);
  count = 0;
  private epoch = 0;

  private force(i: number, x: number, y: number, flat: number) {
    if (!this.listed[i]) { this.listed[i] = 1; this.active[this.count++] = i; }
    const p = i * 3;
    if (this.forced[i] !== this.epoch) {
      this.forced[i] = this.epoch;
      this.targets[p] = x; this.targets[p + 1] = y; this.targets[p + 2] = flat;
    } else {
      this.targets[p] += x; this.targets[p + 1] += y;
      this.targets[p + 2] = Math.max(flat, this.targets[p + 2]);
    }
  }

  update(p: Pose, speed: number, fx: Destruction, dt: number) {
    this.epoch++;
    const c = Math.cos(p.heading), s = Math.sin(p.heading);
    const dx = Math.sign(speed) * c, dy = Math.sign(speed) * s, traction = clamp(Math.abs(speed) / 17);
    for (let j = Math.max(0, (p.y - 63) >> 3); j <= Math.min(HEIGHT - 1, (p.y + 63) >> 3); j++) {
      for (let i = Math.max(0, (p.x - 63) >> 3); i <= Math.min(WIDTH - 1, (p.x + 63) >> 3); i++) {
        const x = i * 8 - p.x, y = j * 8 - p.y;
        const along = c * x + s * y, side = -s * x + c * y;
        const threat = 1 - (along * along / 3050 + side * side / 1850);
        if (threat <= .012) continue;
        const near = threat * threat;
        const push = Math.sign(side || 1) * near * (12 + traction * 10);
        const underTrack = (1 - smooth((Math.abs(Math.abs(side) - 17) - 3) / 6)) *
          (1 - smooth((Math.abs(along) - 21) / 11));
        const forward = -traction * near * 6;
        this.force(i + j * WIDTH, -s * push + dx * forward, c * push + dy * forward,
          Math.max(underTrack * .96, near * .23));
      }
    }

    for (const blast of fx.blasts) {
      if (blast.muzzle || blast.age < 0 || blast.age > 1.68) continue;
      const r = 30 + blast.age * 93;
      for (let j = Math.max(0, (blast.y - r) >> 3); j <= Math.min(HEIGHT - 1, (blast.y + r) >> 3); j++) {
        for (let i = Math.max(0, (blast.x - r) >> 3); i <= Math.min(WIDTH - 1, (blast.x + r) >> 3); i++) {
          const cell = i + j * WIDTH;
          const k = fx.impulseIndex(i * 8, j * 8);
          if (k < 0 || fx.impulseStamp[k] !== fx.epoch || this.appliedBlast[cell] === this.epoch) continue;
          this.appliedBlast[cell] = this.epoch;
          const x = fx.impulseX[k], y = fx.impulseY[k];
          this.force(cell, x * 2.6, y * 2.6, Math.min(.60, (Math.abs(x) + Math.abs(y)) * .062));
        }
      }
    }

    const a = this.field;
    let n = 0;
    while (n < this.count) {
      const i = this.active[n], off = i * DATA, f = i * 3;
      const on = this.forced[i] === this.epoch;
      const x = on ? clamp(this.targets[f], -29, 29) : 0;
      const y = on ? clamp(this.targets[f + 1], -29, 29) : 0;
      const flat = on ? this.targets[f + 2] : 0;
      const stiffness = on ? 83 : 15, damping = on ? 15 : 6.7;
      springStep(a, off + X, a, off + VX, x, stiffness, damping, dt);
      springStep(a, off + Y, a, off + VY, y, stiffness, damping, dt);
      a[off + FLAT] = mix(a[off + FLAT], flat, dt * (flat > a[off + FLAT] ? 13 : .52));
      if (!on && Math.abs(a[off + X]) + Math.abs(a[off + Y]) + Math.abs(a[off + VX]) +
        Math.abs(a[off + VY]) < .02 && a[off + FLAT] < .012) {
        this.field.fill(0, off, off + DATA);
        this.listed[i] = 0;
        this.active[n] = this.active[--this.count];
      } else n++;
    }
  }

  sample(x: number, y: number, out: Float32Array) {
    const bx = x * .125, by = y * .125;
    const i = bx | 0, j = by | 0;
    const cell = i + j * WIDTH;
    const a = cell * DATA, b = a + DATA, c = a + WIDTH * DATA, d = c + DATA;
    const u = bx - i, v = by - j;
    const field = this.field;
    if (!this.listed[cell] && !this.listed[cell + 1] && !this.listed[cell + WIDTH] && !this.listed[cell + WIDTH + 1]) {
      out[0] = out[1] = out[2] = 0;
      return;
    }
    out[0] = mix(mix(field[a],field[b],u),mix(field[c],field[d],u),v);
    out[1] = mix(mix(field[a + 1],field[b + 1],u),mix(field[c + 1],field[d + 1],u),v);
    out[2] = mix(mix(field[a + 2],field[b + 2],u),mix(field[c + 2],field[d + 2],u),v);
  }

  writeMotion(out: Float32Array) {
    for (let i = 0; i < AREA; i++) {
      const source = i * DATA, target = i * 4;
      out[target] = this.field[source + X];
      out[target + 1] = this.field[source + Y];
      out[target + 2] = this.field[source + FLAT];
      out[target + 3] = 0;
    }
  }

  reset() {
    this.field.fill(0); this.listed.fill(0); this.forced.fill(0); this.appliedBlast.fill(0);
    this.count = this.epoch = 0;
  }
}

export function windX(x: number, y: number, time: number) {
  const carrier = x * 5.2 + y * 2.9 - time * 350;
  const front = sine[carrier & 2047];
  const gust = .16 + Math.max(0, front) ** 2 * .51;
  const cross = sine[(x * -7.3 + y * 13.9 - time * 146) & 2047];
  return gust + cross * .083 + sine[(x * 1.8 - y * 3.2 + time * 43) & 2047] * .12;
}
