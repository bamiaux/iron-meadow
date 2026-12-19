import { clamp } from './math';
import { CELL, CELLS_H, CELLS_W, WORLD_H, WORLD_W } from './world';
import type { Prop } from './world';

const HALF_LENGTH = 20;
const HALF_WIDTH = 14;
const CORNER = 7;
const REACH = 36;
const SUPPORT = [-19, -15, 0, -15, 19, -15, -19, 15, 0, 15, 19, 15] as const;
const SKIN = .026;
const FOOT_GRADE = 1.53;

type Ground = { readonly props: readonly Prop[]; groundElevation(x: number, y: number): number };
type Position = { x: number; y: number; heading: number };
export interface Support { height: number; pitch: number; roll: number }

export function solidRadius(prop: Prop) {
  if (prop.damage >= .88 || prop.crushed >= 1) return 0;
  if (prop.kind === 0) return 6.8 * prop.size;
  if (prop.kind === 2) return (prop.size >= .7 ? 10.5 : 6) * prop.size;
  return 0;
}

export class SceneryCollision {
  private readonly cells: (Prop[] | undefined)[] = new Array(CELLS_W * CELLS_H);
  private readonly nearby: Prop[] = [];
  private readonly checked: Prop[] = [];

  constructor(readonly ground: Ground) {
    for (const prop of ground.props) {
      if (prop.kind !== 0 && prop.kind !== 1 && prop.kind !== 2 && prop.kind !== 5) continue;
      const i = (prop.x >> 5) + (prop.y >> 5) * CELLS_W;
      (this.cells[i] ??= []).push(prop);
    }
  }

  private gather(x0: number, y0: number, x1: number, y1: number, out: Prop[]) {
    out.length = 0;
    for (let j = Math.max(0, y0 >> 5); j <= Math.min(CELLS_H - 1, y1 >> 5); j++) {
      for (let i = Math.max(0, x0 >> 5); i <= Math.min(CELLS_W - 1, x1 >> 5); i++) {
        const cell = this.cells[i + j * CELLS_W];
        if (cell) for (const prop of cell) out.push(prop);
      }
    }
    return out;
  }

  near(x: number, y: number) {
    return this.gather(x - REACH - CELL, y - REACH - CELL, x + REACH + CELL, y + REACH + CELL, this.nearby);
  }

  sweepShot(x: number, y: number, z: number, nx: number, ny: number, nz: number, out: Float64Array) {
    const list = this.gather(Math.min(x,nx) - CELL, Math.min(y,ny) - CELL,
      Math.max(x,nx) + CELL, Math.max(y,ny) + CELL, this.checked);
    const dx = nx - x, dy = ny - y, dz = nz - z;
    const a = dx * dx + dy * dy;
    let hit: Prop | undefined, nearest = 1.001;
    for (const prop of list) {
      const r = solidRadius(prop);
      if (!r) continue;
      const ox = x - prop.x, oy = y - prop.y;
      const c = ox * ox + oy * oy - r * r;
      const b = ox * dx + oy * dy, disc = b * b - a * c;
      if (disc < 0 || (a < 1e-8 && c > 0)) continue;
      const root = Math.sqrt(disc);
      const entry = a > 1e-8 ? (-b - root) / a : 0;
      const leave = a > 1e-8 ? (-b + root) / a : 1;
      const top = prop.z + prop.size * (prop.kind === 0 ? 48 : 17);
      const base = prop.z - .4;
      if (!dz && (z < base || z > top)) continue;
      const za = dz ? (base - z) / dz : -Infinity;
      const zb = dz ? (top - z) / dz : Infinity;
      const start = Math.max(0, entry, Math.min(za, zb));
      const end = Math.min(1, leave, Math.max(za, zb));
      if (start > end || start >= nearest) continue;
      nearest = start; hit = prop;
    }
    if (hit) {
      out[0] = x + dx * nearest; out[1] = y + dy * nearest; out[2] = z + dz * nearest;
    }
    return hit;
  }
}

export class VehicleCollision {
  private nx = 0;
  private ny = 0;
  private candidateDepth = 0;
  blocks = 0;
  crushes = 0;
  readonly supports = new Float64Array(6);

  constructor(readonly scenery: SceneryCollision) {}

  private propsAt(x: number, y: number, heading: number, objects: Prop[], crush = false) {
    const c = Math.cos(heading), s = Math.sin(heading);
    let deepest = 0;
    const reachX = Math.abs(c) * HALF_LENGTH + Math.abs(s) * HALF_WIDTH + CORNER;
    const reachY = Math.abs(s) * HALF_LENGTH + Math.abs(c) * HALF_WIDTH + CORNER;
    if (x < reachX || x > WORLD_W - reachX) {
      deepest = Math.max(reachX - x, x + reachX - WORLD_W);
      this.nx = x < WORLD_W / 2 ? 1 : -1; this.ny = 0;
    }
    const edgeY = Math.max(reachY - y, y + reachY - WORLD_H);
    if (edgeY > deepest) { deepest = edgeY; this.nx = 0; this.ny = y < WORLD_H / 2 ? 1 : -1; }

    const h = this.scenery.ground.groundElevation(x,y);
    for (const prop of objects) {
      const soft = crush && (prop.kind === 1 || prop.kind === 5) && prop.crushed === 0 && prop.damage < .88;
      const radius = soft ? 3.3 * prop.size : solidRadius(prop);
      if (!radius || Math.abs(prop.z - h) > 22 + radius) continue;
      const dx = prop.x - x, dy = prop.y - y;
      const u = c * dx + s * dy, v = -s * dx + c * dy;
      const du = u - clamp(u, -HALF_LENGTH, HALF_LENGTH), dv = v - clamp(v, -HALF_WIDTH, HALF_WIDTH);
      const outside = Math.hypot(du, dv);
      const within = outside === 0;
      const gapU = HALF_LENGTH - Math.abs(u), gapV = HALF_WIDTH - Math.abs(v);
      const depth = CORNER + radius - outside + (within ? Math.min(gapU, gapV) : 0);
      if (depth <= 0) continue;
      if (soft) { prop.crushed = 1; this.crushes++; continue; }
      if (depth <= deepest) continue;
      const normalU = within ? gapU < gapV ? Math.sign(u || 1) : 0 : du / outside;
      const normalV = within ? gapV <= gapU ? Math.sign(v || 1) : 0 : dv / outside;
      deepest = depth;
      this.nx = -c * normalU + s * normalV; this.ny = -s * normalU - c * normalV;
    }
    this.candidateDepth = deepest;
    return deepest;
  }

  private supported(old: Position, x: number, y: number, heading: number) {
    const ground = this.scenery.ground, c = Math.cos(heading), s = Math.sin(heading);
    const co = Math.cos(old.heading), so = Math.sin(old.heading);
    let excessive = 0;
    for (let i = 0; i < SUPPORT.length; i += 2) {
      const u = SUPPORT[i], v = SUPPORT[i + 1];
      const px = x + c * u - s * v, py = y + s * u + c * v;
      const ox = old.x + co * u - so * v, oy = old.y + so * u + co * v;
      const dx = px - ox, dy = py - oy, distance = Math.hypot(dx, dy);
      if (distance < .001) continue;
      const rise = ground.groundElevation(px,py) - ground.groundElevation(ox,oy);
      const excess = Math.abs(rise) - FOOT_GRADE * distance - .075;
      if (excess <= excessive) continue;
      excessive = excess;
      const gx = ground.groundElevation(px + 1,py) - ground.groundElevation(px - 1,py);
      const gy = ground.groundElevation(px,py + 1) - ground.groundElevation(px,py - 1);
      const len = Math.hypot(gx, gy);
      const sign = rise < 0 ? 1 : -1;
      this.nx = len > .001 ? gx * sign / len : -dx / distance;
      this.ny = len > .001 ? gy * sign / len : -dy / distance;
    }
    return excessive === 0;
  }

  private accepts(p: Position, x: number, y: number, h: number, objects: Prop[], before: number) {
    return this.propsAt(x,y,h,objects) <= Math.max(SKIN, before) && this.supported(p,x,y,h);
  }

  private advance(p: Position, dx: number, dy: number, objects: Prop[], before: number) {
    if (this.accepts(p,p.x + dx,p.y + dy,p.heading,objects,before)) { p.x += dx; p.y += dy; return true; }
    const normalX = this.nx, normalY = this.ny;
    let lo = 0, hi = 1;
    for (let i = 0; i < 5; i++) {
      const u = (lo + hi) * .5;
      if (this.accepts(p,p.x + dx * u,p.y + dy * u,p.heading,objects,before)) lo = u;
      else hi = u;
    }
    p.x += dx * lo; p.y += dy * lo;
    const into = (dx * normalX + dy * normalY) * (1 - lo);
    if (into >= 0) return false;
    const tx = dx * (1 - lo) - into * normalX, ty = dy * (1 - lo) - into * normalY;
    if (tx * tx + ty * ty > .00006 && this.accepts(p,p.x + tx,p.y + ty,p.heading,objects,before)) {
      p.x += tx; p.y += ty;
    }
    return false;
  }

  move(p: Position, dx: number, dy: number, delta: number) {
    const steps = Math.max(1, Math.ceil((Math.hypot(dx,dy) + Math.abs(delta) * REACH) / .99));
    const turn = delta / steps;
    let blocked = false;
    for (let i = 0; i < steps; i++) {
      const props = this.scenery.near(p.x,p.y);
      let before = this.propsAt(p.x,p.y,p.heading,props);
      if ((dx || dy) && !this.advance(p,dx / steps,dy / steps,props,before)) blocked = true;
      if (turn !== 0) {
        before = this.propsAt(p.x,p.y,p.heading,props);
        if (this.accepts(p,p.x,p.y,p.heading + turn,props,before)) p.heading += turn;
        else {
          let lo = 0, hi = 1;
          for (let j = 0; j < 5; j++) {
            const u = (lo + hi) * .5;
            if (this.accepts(p,p.x,p.y,p.heading + turn * u,props,before)) lo = u;
            else hi = u;
          }
          p.heading += turn * lo;
          blocked = true;
        }
      }
      if (dx || dy || delta) this.propsAt(p.x,p.y,p.heading,props,true);
    }
    if (blocked) this.blocks++;
    return !blocked;
  }

  clearance(p: Position) {
    this.propsAt(p.x,p.y,p.heading,this.scenery.near(p.x,p.y));
    return -this.candidateDepth;
  }

  sample(p: Position, result: Support) {
    const ground = this.scenery.ground, c = Math.cos(p.heading), s = Math.sin(p.heading);
    const heights = this.supports;
    for (let i = 0; i < SUPPORT.length; i += 2) {
      const u = SUPPORT[i], v = SUPPORT[i + 1];
      heights[i / 2] = ground.groundElevation(p.x + c * u - s * v, p.y + s * u + c * v);
    }
    const left = (heights[0] + heights[1] + heights[2]) / 3;
    const right = (heights[3] + heights[4] + heights[5]) / 3;
    const center = ground.groundElevation(p.x,p.y);
    result.height = center * .64 + (left + right) * .18;
    result.pitch = (heights[2] + heights[5] - heights[0] - heights[3]) / 76;
    result.roll = (left - right) / 30;
  }
}
