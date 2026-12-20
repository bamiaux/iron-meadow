import { createStage, drawVolumeInverse, makeLight } from 'ply2d';
import type { DrawContext, DrawInstance, Mat3, Stage, Volume } from 'ply2d';
import { Lighting } from './lighting';
import { ImpactPainter, emissiveBounce } from './impact-art';
import { SHOT_STRIDE } from './destruction';
import type { Destruction } from './destruction';
import type { HonamiMotes, TuftResponse, WindGrid } from './honami';
import { windX } from './vegetation';
import type { SurfaceSample } from './surface-sample';
import { clamp, mix, rgba, sine, SQUASH, TAU } from './math';
import { sceneryModels, vehicleAnimation, vehicleModels } from './models';
import { DUST, EXHAUST, PARTICLE_STRIDE, Simulation, SPRAY, STEP } from './simulation';
import type { Pose } from './simulation';
import { ATLAS_H, ATLAS_TOP, BLADE_STRIDE, CELL, CELLS_H, CELLS_W, WATER, WATER_BASE, WATER_STONE, World, WORLD_H, WORLD_W, groundPalette } from './world';

export const RESOLUTIONS = [[384, 216], [640, 360], [960, 540]] as const;
const PIXEL_SCALE = 1.11;
const BAYER = new Int8Array([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]);
const BODY_ID = 2 << 7;
const FLOW_W = WORLD_W / 4;
const CAST_SIZE = 224;
const CAST_SCALE = .62;

export interface Camera { x: number; y: number; zoom: number; follow: boolean }
export interface Metrics { vehicle: number; vegetation: number; terrain: number; water: number; lighting: number; grass: number; effects: number; render: number }
const viewMatrix = (): Mat3 => [1, 0, 0, 0, 1, 0, 0, 0, 1];

export class Renderer {
  readonly lighting = new Lighting();
  private readonly bladeMotion = new Float32Array(3);
  private readonly windCorners = new Float32Array(8);
  private readonly tuftMotion = new Float32Array(3);
  private honamiGrassDensity = 1;
  readonly models = vehicleModels();
  scenery = sceneryModels();
  readonly impacts = new ImpactPainter(this);
  readonly metrics: Metrics = { vehicle: 0, vegetation: 0, terrain: 0, water: 0, lighting: 0, grass: 0, effects: 0, render: 0 };
  readonly ctx: CanvasRenderingContext2D;
  readonly drawContext: DrawContext = { originX: 0, originY: 0, squash: SQUASH, light: this.lighting.light, shadeFn: this.lighting.shade };
  readonly inst: DrawInstance = { M: viewMatrix(), bx: 0, by: 0, bz: 0, partId: 2 };
  readonly matrix = viewMatrix();
  private readonly caster = createStage(CAST_SIZE, CAST_SIZE);
  private readonly castInst: DrawInstance = { M: viewMatrix(), bx: 0, by: 0, bz: 0, partId: 1 };
  private readonly castCtx: DrawContext = { originX: CAST_SIZE / 2, originY: CAST_SIZE / 2, squash: 1, lift: 0,
    light: makeLight([0,0,1]), shadeFn: () => 0xffffffff };
  private shadowPass = false;
  private cannonStage = createStage(128, 128);
  private readonly cannonInst: DrawInstance = { M: viewMatrix(), bx: 0, by: 0, bz: 0, partId: 2 };
  private readonly cannonCtx: DrawContext = { originX: 0, originY: 0, light: this.lighting.light,
    shadeFn: this.lighting.shade, planeHysteresis: .26 };
  private readonly receiverBounds = new Float64Array(4);
  stage!: Stage;
  image!: ImageData;
  shadow!: Uint8Array;
  contactShadow!: Uint8Array;
  hullOcclusion!: Uint8Array;
  beam!: Uint8Array;
  lightIndex!: Uint8Array;
  flash!: Uint8Array;
  groundShade!: Uint8Array;
  wetPixels!: Int32Array;
  wetAtlas!: Int32Array;
  lookupX!: Int16Array;
  sourceY!: Int16Array;
  cloudX!: Float32Array;
  cloudY!: Float32Array;
  width = 640;
  height = 360;
  scale = PIXEL_SCALE;
  invScale = 1 / PIXEL_SCALE;
  ox = 0;
  oy = 0;
  wetCount = 0;
  private honamiTiltShading = true;
  viewL = 0;
  viewR = 0;
  viewT = 0;
  viewB = 0;
  private resolution = 1;

  constructor(readonly canvas: HTMLCanvasElement, readonly world: World) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.castCtx.light.cosE = 0; this.castCtx.light.sinE = 1;
    this.setResolution(1);
  }

  setResolution(index: number) {
    this.resolution = index;
    [this.width, this.height] = RESOLUTIONS[index];
    this.stage = createStage(this.width, this.height);
    this.canvas.width = this.width; this.canvas.height = this.height;
    this.image = new ImageData(new Uint8ClampedArray(this.stage.buf32.buffer as ArrayBuffer), this.width, this.height);
    const n = this.width * this.height;
    this.shadow = new Uint8Array(n);
    this.contactShadow = new Uint8Array(n);
    this.hullOcclusion = new Uint8Array(n);
    this.beam = new Uint8Array(n);
    this.lightIndex = new Uint8Array(n);
    this.flash = new Uint8Array(n);
    this.groundShade = new Uint8Array(n);
    this.wetPixels = new Int32Array(n);
    this.wetAtlas = new Int32Array(n);
    this.lookupX = new Int16Array(this.width);
    this.sourceY = new Int16Array(this.height);
    this.cloudX = new Float32Array(this.width);
    this.cloudY = new Float32Array(this.height);
  }

  preferCannonPlane(enabled: boolean) { this.cannonCtx.planeHysteresis = enabled ? .26 : 0; }
  setHonamiTiltShading(enabled: boolean) { this.honamiTiltShading = enabled; }
  setHonamiGrassDensity(density: number) { this.honamiGrassDensity = clamp(density, .0625, 1); }

  cycleResolution() { this.setResolution((this.resolution + 1) % RESOLUTIONS.length); }

  projectX(x: number) { return x * this.scale + this.ox; }
  setCameraElevation(degrees: number) {
    this.world.setCameraElevation(degrees);
    this.scenery = sceneryModels(this.world.projection);
  }

  projectY(y: number, z: number) { return this.world.projection.plane(y,z) * this.scale + this.oy; }
  depth(y: number, z: number) { return this.world.projection.depth(y,z) * this.scale; }

  terrainDepthAt(x: number, y: number) { return this.world.atlasDepth[this.sourceY[y] * WORLD_W + this.lookupX[x]] * this.scale; }

  vehiclePixels() {
    let count = 0;
    for (const id of this.stage.idBuf) if ((id & ~127) === BODY_ID) count++;
    return count;
  }

  surfaceSample(x: number, y: number): SurfaceSample | null {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return null;
    const i = x + y * this.width, f = this.sourceY[y] * WORLD_W + this.lookupX[x];
    const sample: SurfaceSample = { objectId: this.stage.idBuf[i] >>> 7,
      depth: this.stage.zBuf[i] * this.invScale, emission: Boolean(this.stage.emiBuf[i]) };
    if (sample.objectId === 0) {
      const wx = this.lookupX[x], wy = this.world.atlasY[f];
      const wet = this.world.atlasWave[f] >= 0;
      const n = new Float32Array(3);
      if (wet) n[2] = 1;
      else this.world.surfaceNormal(wx,wy,n);
      sample.albedo = groundPalette[this.world.atlasColor[f]];
      sample.normal = [n[0],n[1],n[2]];
      sample.material = wet ? WATER : this.world.groundMaterial(wx,wy);
    }
    return sample;
  }

  unproject(sx: number, sy: number, out: Float64Array) {
    const x = (sx - this.ox) * this.invScale;
    const plane = (sy - this.oy) * this.invScale;
    const row = clamp(Math.floor(plane) - ATLAS_TOP, 0, ATLAS_H - 1);
    const i = row * WORLD_W + clamp(Math.floor(x), 0, WORLD_W - 1);
    out[0] = clamp(x, 0, WORLD_W);
    out[1] = clamp(this.world.atlasY[i], 0, WORLD_H);
    if (out.length > 2) out[2] = this.world.atlasHeight[i] / 256;
  }

  render(sim: Simulation, p: Pose, camera: Camera, time: number, alpha = 1, grassOnly = false,
    windGrid?: WindGrid, tuftResponse?: TuftResponse, motes?: HonamiMotes) {
    const metrics = this.metrics, total = performance.now(), view = this.world.projection;
    this.scale = PIXEL_SCALE * this.width / 640 * camera.zoom;
    this.invScale = 1 / this.scale;
    this.ox = Math.round(this.width * .5 - camera.x * this.scale);
    this.oy = Math.round(this.height * .5 - camera.y * view.squash * this.scale);
    this.drawContext.originX = this.ox; this.drawContext.originY = this.oy;
    this.drawContext.squash = view.squash; this.drawContext.lift = view.lift;
    this.lighting.light.cosE = view.depthY; this.lighting.light.sinE = view.depthZ;
    this.viewL = -this.ox * this.invScale;
    this.viewR = this.viewL + this.width * this.invScale;
    this.viewT = -this.oy * this.invScale / view.squash;
    this.viewB = this.viewT + this.height * this.invScale / view.squash;
    this.stage.idBuf.fill(0);
    this.stage.emiBuf.fill(0);
    let mark = performance.now();
    this.lighting.update(sim.lighting);
    this.lighting.headlights = sim.headlights;
    this.lighting.normalScale = this.invScale;
    this.prepareLight(p, sim, time, !grassOnly);
    this.transientLighting(sim.destruction, p);
    metrics.lighting = performance.now() - mark;

    mark = performance.now();
    this.terrain(sim);
    metrics.terrain = performance.now() - mark;
    if (!grassOnly) {
      mark = performance.now();
      this.drawWater(sim, p, time);
      metrics.water = performance.now() - mark;
      this.drawScenery(sim.destruction,time);
      mark = performance.now();
      this.drawVehicle(p, sim, time);
      metrics.vehicle = performance.now() - mark;
    }

    mark = performance.now();
    this.drawGrass(sim, time, windGrid, tuftResponse, grassOnly);
    metrics.vegetation = performance.now() - mark;
    mark = performance.now();
    if (grassOnly && motes) this.drawHonamiMotes(motes);
    if (!grassOnly && sim.effects) { this.drawParticles(sim); this.drawPollen(time); }
    if (!grassOnly) this.impacts.draw(sim.destruction, alpha, this.lighting.night);
    metrics.effects = performance.now() - mark;
    if (!grassOnly && sim.target) this.drawTarget(sim.targetX, sim.targetY, time);
    this.ctx.putImageData(this.image, 0, 0);
    metrics.render = performance.now() - total;
  }

  private ellipse(cx: number, cy: number, rx: number, ry: number, strength: number) {
    const x0 = Math.max(0, Math.floor(cx - rx)), x1 = Math.min(this.width - 1, Math.ceil(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(this.height - 1, Math.ceil(cy + ry));
    const irx = 1 / rx, iry = 1 / ry;
    for (let y = y0; y <= y1; y++) {
      const dy = (y - cy) * iry, row = y * this.width;
      const half = Math.sqrt(Math.max(0, 1 - dy * dy));
      const begin = Math.max(x0, Math.ceil(cx - half * rx)), end = Math.min(x1, Math.floor(cx + half * rx));
      for (let x = begin; x <= end; x++) {
        const dx = (x - cx) * irx;
        const d = dx * dx + dy * dy;
        const f = Math.min(1, (1 - d) * 2.45);
        const j = row + x, shade = strength * f;
        if (shade > this.shadow[j]) this.shadow[j] = shade;
      }
    }
  }

  private prepareLight(p: Pose, sim: Simulation, time: number, castActors = true) {
    this.shadow.fill(0); this.beam.fill(0);
    this.contactShadow.fill(0); this.hullOcclusion.fill(0);
    const { width, height, scale, invScale, ox, oy, lighting } = this;
    for (let x = 0; x < width; x++) {
      const wx = (x + .5 - ox) * invScale;
      this.lookupX[x] = clamp(Math.floor(wx), 0, WORLD_W - 1);
      const ix = (wx * 1.39 - time * 10) | 0;
      this.cloudX[x] = sim.effects ? sine[ix & 2047] * 1.2 + sine[ix * 2 & 2047] * .64 : 0;
    }
    for (let y = 0; y < height; y++) {
      const plane = (y + .5 - oy) * invScale;
      this.sourceY[y] = clamp(Math.floor(plane) - ATLAS_TOP, 0, ATLAS_H - 1);
      const iy = (plane * 3.2 - time * 7) | 0;
      this.cloudY[y] = sim.effects ? sine[iy & 2047] * 1.25 + sine[iy * 2 & 2047] * .39 : 0;
    }
    this.shadeLand();
    const shx = lighting.sx, shy = lighting.sy, shade = lighting.shadow;
    const margin = 180;
    if (castActors) for (const prop of this.world.props) {
      const { x, y, z, kind } = prop;
      const broken = prop.crushed > 0 || prop.damage >= .88;
      if (broken && kind === 2) continue;
      const size = prop.size * (broken ? .42 : 1);
      if (x < this.viewL - margin || x > this.viewR + margin || y < this.viewT - 245 || y > this.viewB + 245) continue;
      const tall = kind === 0 && !broken;
      const wx = tall ? 13 : kind === 1 ? 10 : 12;
      this.ellipse(this.projectX(x), this.projectY(y, z - .25), wx * size * scale, wx * size * scale * .58, 18 * shade);
      const h = (tall ? prop.variant === 2 ? 49 : 42 : kind === 1 ? 12 : 9) * size;
      const dx = shx * h, dy = shy * h;
      const px = x + dx, py = y + dy;
      const g = this.world.visibleSurfaceElevation(px, py), r = (tall ? 24 : 10) * size * scale;
      this.ellipse(this.projectX(px), this.projectY(py, g), r, r * (tall ? .76 : .53), (tall ? 20 : 13) * shade);
      this.ellipse(this.projectX(px - r * invScale * .38), this.projectY(py + 4, g), r * .79, r * .44, 16 * shade);
      if (tall) this.ellipse(this.projectX(px + dx * .19), this.projectY(py + dy * .19, g), r * .82, r * .59, 15 * shade);
      if (tall) for (let j = 1; j <= 5; j++) {
        const k = j * .14, wx = x + dx * k, wy = y + dy * k;
        this.ellipse(this.projectX(wx), this.projectY(wy, this.world.visibleSurfaceElevation(wx, wy)),
          scale * (3 + j * .56) * size, scale * (2 + j * .48) * size, 12 * shade);
      }
    }
    if (castActors) {
      const c = Math.cos(p.heading), s = Math.sin(p.heading);
      this.projectVehicleShadow(p, c, s, sim, time);
      if (sim.headlights) this.projectHeadlights(p, c, s);
    }
  }

  private shadeLand() {
    const { width, height, lookupX, sourceY, groundShade, world, lighting } = this;
    const { atlasHeight, atlasY } = world, l = lighting.light;
    groundShade.fill(0);
    const horizontal = Math.hypot(l.lx, l.ly) || 1;
    const dx = l.lx / horizontal, dy = l.ly / horizontal, rise = l.lz / horizontal;
    const step = 5;
    for (let sy = 0; sy < height; sy += step) {
      const row = sourceY[Math.min(height - 1, sy + 2)] * WORLD_W;
      for (let sx = 0; sx < width; sx += step) {
        const wx = lookupX[Math.min(width - 1, sx + 2)], p = row + wx;
        const wy = atlasY[p], z = atlasHeight[p] / 256;
        let shade = 0;
        for (let d = 8; d < 83; d *= 1.69) {
          const clearance = world.groundElevation(wx + dx * d, wy + dy * d) - (z + rise * d + 2);
          if (clearance > 0) { shade = clamp(clearance * 4 + 66, 0, 139); break; }
        }
        if (!shade) continue;
        for (let y = sy; y < Math.min(height, sy + step); y++) {
          groundShade.fill(shade, y * width + sx, y * width + Math.min(width, sx + step));
        }
      }
    }
  }

  private transientLighting(fx: Destruction, vehicle: Pose) {
    this.flash.fill(0);
    this.lighting.blastLight = 0;
    for (const b of fx.blasts) {
      if (b.age < 0 || b.age > (b.muzzle ? .20 : .85)) continue;
      const f = b.muzzle ? 1 - b.age * 5 : 1 - b.age / .85;
      this.splatLight(b.x, b.y, b.z + (b.muzzle ? 0 : 11), (b.muzzle ? 44 : 104) * (1 - b.age * .20), f * f * (b.muzzle ? 65 : 99), vehicle);
    }
    for (let i = 0; i < fx.shots.length; i += SHOT_STRIDE) {
      const s = fx.shots;
      if (s[i]) this.splatLight(s[i + 8], s[i + 9], s[i + 10], 26, 34, vehicle);
    }
  }

  private splatLight(x: number, y: number, z: number, radius: number, peak: number, p: Pose) {
    const { width, height, sourceY, lookupX, world: { atlasY, atlasHeight }, flash } = this;
    const near = 1 - Math.hypot(p.x - x, p.y - y, p.z + 13 - z) / radius;
    const value = near > 0 ? near * peak * .012 : 0;
    if (value > this.lighting.blastLight) {
      this.lighting.blastLight = value;
      const d = Math.hypot(x - p.x, y - p.y, z - p.z - 13) || 1;
      this.lighting.blastX = (x - p.x) / d; this.lighting.blastY = (y - p.y) / d; this.lighting.blastZ = (z - p.z - 13) / d;
    }
    const l = Math.max(0, Math.floor(this.projectX(x - radius))), r = Math.min(width - 1, Math.ceil(this.projectX(x + radius)));
    const t = Math.max(0, Math.floor(this.projectY(y - radius, z + radius)));
    const b = Math.min(height - 1, Math.ceil(this.projectY(y + radius, z - radius)));
    const inv = 1 / (radius * radius);
    for (let py = t; py <= b; py++) {
      const row = py * width, a = sourceY[py] * WORLD_W;
      for (let px = l; px <= r; px++) {
        const wx = lookupX[px], k = a + wx, dx = wx - x, dy = atlasY[k] - y, dz = atlasHeight[k] / 256 - z;
        const f = 1 - (dx * dx + dy * dy + dz * dz * .89) * inv;
        if (f > 0) flash[row + px] = Math.min(115, flash[row + px] + f * f * peak);
      }
    }
  }

  private projectVehicleShadow(p: Pose, c: number, s: number, sim: Simulation, time: number) {
    const { lighting, width, height, world, lookupX, sourceY, scale, receiverBounds: bounds } = this;
    const centerX = this.projectX(p.x), centerY = this.projectY(p.y,p.z);
    const reach = 234 * scale;
    if (centerX < -reach || centerX > width + reach || centerY < -reach || centerY > height + reach) return;
    this.caster.clear(0);
    this.shadowPass = true;
    bounds[0] = bounds[2] = Infinity; bounds[1] = bounds[3] = -Infinity;
    this.drawParts(p,sim,time,false);
    this.shadowPass = false;
    const { sx, sy, shadow: strength } = lighting;
    const dx = sx * 30, dy = sy * 30;
    const left = Math.max(0, Math.floor(this.projectX(p.x + Math.min(dx,0) - 48 - Math.abs(sx) * 18)));
    const right = Math.min(width - 1, Math.ceil(this.projectX(p.x + Math.max(dx,0) + 48 + Math.abs(sx) * 18)));
    const top = Math.max(0, Math.floor(this.projectY(p.y + Math.min(dy,0) - 49 - Math.abs(sy) * 18,p.z + 24)));
    const bottom = Math.min(height - 1, Math.ceil(this.projectY(p.y + Math.max(dy,0) + 49 + Math.abs(sy) * 18,p.z - 29)));
    const { atlasY, atlasHeight, atlasWave } = world, { zBuf } = this.caster;
    for (let py = top; py <= bottom; py++) {
      const row = py * width, a = sourceY[py] * WORLD_W;
      for (let px = left; px <= right; px++) {
        const wx = lookupX[px] + .5 - p.x, i = a + lookupX[px];
        const wy = atlasY[i] - p.y, wz = atlasHeight[i] / 256 - p.z;
        const j = row + px;
        if (Math.abs(wx) <= 35 && Math.abs(wy) <= 35) {
          const u = wx * c + wy * s, v = -wx * s + wy * c;
          const clearance = Math.abs(wz - p.pitch * u + p.roll * v);
          const under = clamp(1 - (u * u / 882 + v * v / 463));
          const tread = clamp(1 - Math.abs(Math.abs(v) - 17) / 5.3) *
            clamp((28 - Math.abs(u)) / 5) * clamp(1 - clearance / 9.5);
          const wet = atlasWave[i] >= 0;
          this.hullOcclusion[j] = under * (wet ? 13 : 26) * clamp(1 - clearance / 30);
          this.contactShadow[j] = tread * (wet ? 22 : 52);
        }
        const u = (wx + sx * wz) * CAST_SCALE + CAST_SIZE * .5;
        const v = (wy + sy * wz) * CAST_SCALE + CAST_SIZE * .5;
        if (u < Math.max(1,bounds[0]) || u >= Math.min(CAST_SIZE - 2,bounds[1]) ||
          v < Math.max(1,bounds[2]) || v >= Math.min(CAST_SIZE - 2,bounds[3])) continue;
        const xi = u | 0, yi = v | 0, q = yi * CAST_SIZE + xi, test = wz * CAST_SCALE + .27;
        const fracX = u - xi, fracY = v - yi;
        const upper = mix(Number(zBuf[q] > test), Number(zBuf[q + 1] > test), fracX);
        const lower = mix(Number(zBuf[q + CAST_SIZE] > test), Number(zBuf[q + CAST_SIZE + 1] > test), fracX);
        this.shadow[j] = Math.max(this.shadow[j], mix(upper,lower,fracY) * 46 * strength);
      }
    }
  }

  private projectHeadlights(p: Pose, c: number, s: number) {
    const { width, height, lookupX, sourceY, world: { atlasY } } = this;
    const endX = p.x + c * 142, endY = p.y + s * 142;
    const x0 = Math.max(0, Math.floor(this.projectX(Math.min(p.x, endX) - 53)));
    const x1 = Math.min(width - 1, Math.ceil(this.projectX(Math.max(p.x, endX) + 53)));
    const y0 = Math.max(0, Math.floor(this.projectY(Math.min(p.y, endY) - 63, 24)));
    const y1 = Math.min(height - 1, Math.ceil(this.projectY(Math.max(p.y, endY) + 63, 0)));
    for (let y = y0; y <= y1; y++) {
      const row = y * width, arow = sourceY[y] * WORLD_W;
      for (let x = x0; x <= x1; x++) {
        const wx = lookupX[x] - p.x, wy = atlasY[arow + lookupX[x]] - p.y;
        const forward = wx * c + wy * s - 19;
        if (forward < 0 || forward > 127) continue;
        const across = wx * -s + wy * c;
        const spread = 3.2 + forward * .228, edge = 7.3 + forward * .075;
        const distance = Math.min(Math.abs(across - edge), Math.abs(across + edge));
        if (distance > spread) continue;
        const cross = 1 - distance / spread;
        const dither = BAYER[(lookupX[x] & 3) + ((wy | 0) & 3) * 4] * .045;
        const gain = Math.min(1, (forward + 1) / 12) * (1 - forward / 134);
        this.beam[row + x] = clamp((gain * (cross * .75 + cross * cross * .65) * 41 - dither) | 0, 0, 39);
      }
    }
  }

  private terrain(sim: Simulation) {
    const { width: w, height, stage: { buf32, zBuf }, world, scale, invScale, oy, lookupX, sourceY, shadow, beam, lighting } = this;
    const { atlasY, atlasNormal, atlasDepth, atlasColor, atlasWave, atlasOcclusion, projection: view } = world;
    const tracks = sim.tracks, trackTick = sim.tick, effect = sim.effects;
    const ldx = lighting.light.lx / 65, ldy = lighting.light.ly / 65;
    const minTrackY = tracks.minY * view.squash - 102 * view.lift, maxTrackY = tracks.maxY * view.squash + 36 * view.lift;
    const groundLight = (15 + lighting.light.lz * 4) | 0;
    let wetCount = 0;
    for (let y = 0; y < height; y++) {
      const row = y * w, atlasRow = sourceY[y] * WORLD_W, cloud = this.cloudY[y];
      const plane = (y + .5 - oy) * invScale;
      const trackRow = effect && tracks.active && plane >= minTrackY && plane <= maxTrackY;
      for (let x = 0; x < w; x++) {
        const wx = lookupX[x], a = atlasRow + wx, j = row + x;
        const nx = atlasNormal[a * 2], ny = atlasNormal[a * 2 + 1];
        const grade = Math.max(Math.abs(nx), Math.abs(ny));
        const facet = grade > 12 ? (nx * ldx + ny * ldy - (grade > 48 ? .34 : .10)) * 8 / (1 + grade * .009) : 0;
        let light = groundLight + facet - shadow[j] * .39 - this.groundShade[j] * .077 - atlasOcclusion[a] * .065 -
          this.contactShadow[j] * .20 - this.hullOcclusion[j] * .20 + cloud + this.cloudX[x];
        zBuf[j] = atlasDepth[a] * scale;
        if (atlasWave[a] >= 0) {
          this.wetPixels[wetCount] = j; this.wetAtlas[wetCount++] = a;
          this.lightIndex[j] = clamp(light + beam[j], 0, 63);
          continue;
        }
        let color = atlasColor[a];
        if (trackRow && wx >= tracks.minX && wx <= tracks.maxX) {
          const wy = Math.floor(atlasY[a]);
          const t = wy * WORLD_W + wx;
          const time = tracks.time[t];
          if (time && trackTick - time < 4500) {
            const age = trackTick - time;
            const f = tracks.intensity[t] / 255 * Math.min(1, (4500 - age) / 940);
            light -= (color < 24 ? 12 : color < 40 ? 9 : 12) * f;
            if (color < 24 && f > .64) color = 40 + (color >> 2);
            if (tracks.wet[t] > trackTick) {
              const wet = (tracks.wet[t] - trackTick) / 600;
              light -= wet * 4.5;
              if (f > .56 && color < 47) color = 42 + (color % 5);
              if (BAYER[(wx & 3) + (wy & 3) * 4] > 12) light += wet * 11;
            } else if (color >= 40 && color < 56 && f > .67 &&
              BAYER[(wx & 3) + (wy & 3) * 4] > 13) light += 6.7 * f;
          }
        }
        const value = clamp((light + beam[j]) | 0, 0, 63);
        this.lightIndex[j] = value;
        const col = lighting.ground[color * 64 + value];
        buf32[j] = this.flash[j] ? emissiveBounce(col, this.flash[j], false) : col;
      }
    }
    this.wetCount = wetCount;
  }

  private drawWater(sim: Simulation, p: Pose, time: number) {
    const { wetCount, wetPixels, wetAtlas, world: { atlasColor, atlasWave, atlasY }, lightIndex, stage: { buf32 }, lighting } = this;
    const wave = sim.water.height, effects = sim.effects;
    const tick = time * 60;
    const drift = tick * 1.08 | 0;
    for (let n = 0; n < wetCount; n++) {
      const j = wetPixels[n], a = wetAtlas[n], q = atlasWave[a];
      const wx = a % WORLD_W, wy = (a / WORLD_W) | 0;
      const value = atlasColor[a];
      let color = value;
      let light = lightIndex[j];
      if (effects) {
        const wyWorld = atlasY[a];
        const u = (wx & 3) * .25, w = (wyWorld * .25) % 1;
        const v = mix(mix(wave[q], wave[q + 1], u), mix(wave[q + FLOW_W], wave[q + FLOW_W + 1], u), w);
        const strand = sine[(wx * 27 + wy * 9 + Math.floor(sine[(wy * 8 + drift * 2) & 2047] * 230) + drift) & 2047];
        const ribbon = sine[(wy * 24 - wx * 4 - drift * 3) & 2047];
        const ripple = sine[(wy * 29 + wx * 4 + Math.floor(sine[(wx * 12 - drift) & 2047] * 90) - drift) & 2047];
        light += strand * ribbon > .86 ? 6 : strand * ribbon > .54 ? 2 : strand < -.74 ? -1 : 0;
        if (value >= WATER_STONE) light -= 2;
        if (value < WATER_STONE && value >= WATER_BASE + 21) {
          const edge = sine[(wy * 49 + wx * 11 - drift * 2) & 2047];
          if (edge > .49 && ripple > -.17 && ((wx ^ wy) & 3) !== 1) {
            color = WATER_BASE + 23;
            light += 11;
          }
        }
        if (Math.abs(v) > .035) {
          const slope = mix(wave[q] - wave[q + FLOW_W], wave[q + 1] - wave[q + FLOW_W + 1], u);
          light += clamp(slope * 9 + v * 7, -9, 12);
          if (slope > .32 && v > .34 && ripple > .17) color = WATER_BASE + 21;
        }
      }
      const col = lighting.ground[color * 64 + clamp(light | 0, 0, 63)];
      buf32[j] = this.flash[j] ? emissiveBounce(col, this.flash[j], true) : col;
    }
    if (effects) {
      if (Math.abs(sim.velocity) > 2) this.drawWake(sim, p, time);
      this.drawRings(sim.water.rings);
    }
  }

  private drawWake(sim: Simulation, p: Pose, time: number) {
    const c = Math.cos(p.heading), s = Math.sin(p.heading), v = Math.abs(sim.velocity);
    const sign = Math.sign(sim.velocity), strength = clamp(v / 23);
    const l = this.lighting;
    const color = rgba(167 * l.red + 19, 201 * l.green + 15, 182 * l.blue + 35);
    for (let k = 0; k < 5; k++) {
      const age = (time * .94 + k * .221) % 1;
      const bow = k < 2;
      for (let i = -27; i <= 27; i++) {
        const side = i / 27;
        const side2 = side * side;
        const forward = bow ? (24 + age * 10 - side2 * 15) * sign : (-24 - age * 34 + Math.abs(side) * (10 + age * 15)) * sign;
        if (!bow && Math.abs(i) < 4 + age * 4) continue;
        const cross = side * (21 + age * (bow ? 6 : 13));
        const x = p.x + c * forward - s * cross, y = p.y + s * forward + c * cross;
        if (this.world.surface(x, y) !== WATER) continue;
        const sx = this.projectX(x) | 0, sy = this.projectY(y, .14) | 0;
        const d = this.depth(y, 1.95);
        const f = strength * (1 - age * .67) * (bow ? .91 : .59);
        if (((i * 3 + k) & 7) === 0) continue;
        this.blendPixel(sx, sy, d, color, f);
        if (f > .38 && (i & 3) > 0) this.blendPixel(sx - 1, sy, d, color, f * .47);
      }
    }
  }

  private drawRings(rings: Float32Array) {
    const l = this.lighting;
    const color = rgba(151 * l.red + 14, 182 * l.green + 18, 168 * l.blue + 31);
    for (let i = 0; i < rings.length; i += 4) {
      const age = rings[i + 2];
      if (!age) continue;
      const cx = rings[i] + age * 1.4, cy = rings[i + 1] + age * 2.4;
      const radius = 2 + age * 13.5;
      const f = Math.max(0, (1 - age * .78)) * rings[i + 3];
      if (cx < this.viewL - 16 || cx > this.viewR + 16 || cy < this.viewT - 16 || cy > this.viewB + 16) continue;
      for (let j = 0; j < 32; j++) {
        const wx = cx + sine[(j * 64 + 512) & 2047] * radius, wy = cy + sine[j * 64] * radius;
        if (((i + j) & 7) === 0 || this.world.surface(wx, wy) !== WATER) continue;
        this.blendPixel(this.projectX(wx) | 0, this.projectY(wy, 0) | 0, this.depth(wy, 1.8), color, f);
      }
    }
  }

  private drawScenery(destruction: Destruction, time: number) {
    const { stage: { buf32, zBuf, idBuf }, width, height, scale, viewL, viewR, viewT, viewB, lighting, beam } = this;
    const lx = lighting.light.lx / 127, ly = lighting.light.ly / 127, lz = lighting.light.lz / 127;
    for (const prop of this.world.props) {
      const { x, y, z, kind, variant } = prop;
      const broken = prop.crushed > 0 || prop.damage >= .88;
      if (broken && kind === 2) continue;
      const size = prop.size * (broken && kind !== 0 ? .43 : 1);
      if (x < viewL - 59 || x > viewR + 59 || y < viewT - 125 || y > viewB + 269) continue;
      const impulse = destruction.impulseIndex(x,y);
      const impactSway = impulse >= 0 && kind < 2 && destruction.impulseStamp[impulse] === destruction.epoch ? destruction.impulseX[impulse] * scale * 1.1 : 0;
      const sway = impactSway + (kind < 2 ? windX(x,y,time) * scale * 4.2 : 0);
      const sprite = this.scenery[(broken && kind === 0 ? 6 : kind) * 3 + variant], s = Math.max(.39, scale * size), inv = 1 / s;
      const ox = Math.round(this.projectX(x) - sprite.ox * s), oy = Math.round(this.projectY(y, z) - sprite.oy * s);
      const x0 = Math.max(0, ox), x1 = Math.min(width, Math.ceil(ox + sprite.width * s));
      const y0 = Math.max(0, oy), y1 = Math.min(height, Math.ceil(oy + sprite.height * s));
      const depth = this.depth(y, z);
      const fx = clamp(this.projectX(x) | 0, 0, width - 1);
      const fy = clamp(this.projectY(y, z) | 0, 0, height - 1);
      const base = (this.cloudX[fx] + this.cloudY[fy]) * .021 + 1;
      const r = lighting.red * base, g = lighting.green * base, b = lighting.blue * base;
      const lamp = beam[fy * width + fx] * .022;
      for (let py = y0; py < y1; py++) {
        const sr = ((py - oy) * inv | 0) * sprite.width, row = py * width;
        const bend = Math.round(sway * clamp((fy - py) / (48 * scale)));
        for (let px = x0; px < x1; px++) {
          const si = sr + ((px - ox) * inv | 0), col = sprite.color[si];
          if (!col) continue;
          const xx = px + bend;
          if (xx < 0 || xx >= width) continue;
          const d = depth + sprite.depth[si] * s, j = row + xx;
          if (d <= zBuf[j]) continue;
          const glow = lamp * (1 - Math.min(1, Math.max(0, ((fy - py) * this.invScale) * .029)));
          const normal = sprite.normal[si];
          const sun = ((normal & 255) - 128) * lx + (((normal >> 8) & 255) - 128) * ly + (((normal >> 16) & 255) - 128) * lz;
          const facet = sun > .49 ? 1.14 : sun > .09 ? 1.04 : sun > -.48 ? .93 : .81;
          const lit = rgba((col & 255) * (r * facet + glow) + 4 + glow * 29,
            ((col >> 8) & 255) * (g * facet + glow * .77) + 4 + glow * 21, ((col >> 16) & 255) * b * (facet * .78 + .22) + 7);
          const local = this.flash[j] || this.flash[fy * width + fx];
          buf32[j] = local ? emissiveBounce(lit, local * .72, false) : lit;
          zBuf[j] = d;
          idBuf[j] = 4 << 7;
        }
      }
    }
  }

  private orient(m: Mat3, yaw: number, pitch: number, roll: number) {
    const a = Math.cos(yaw), b = Math.sin(yaw);
    const u = Math.cos(pitch), v = Math.sin(pitch), c = Math.cos(roll), d = Math.sin(roll), s = this.scale;
    m[0] = (a * c + b * v * d) * s; m[1] = -b * u * s; m[2] = (a * d - b * v * c) * s;
    m[3] = (b * c - a * v * d) * s; m[4] = a * u * s; m[5] = (b * d + a * v * c) * s;
    m[6] = -u * d * s; m[7] = v * s; m[8] = c * u * s;
  }

  private part(model: Volume, p: Pose, x: number, y: number, z: number, offsetX: number, offsetY: number, offsetZ: number, mirror = 1) {
    const m = this.matrix, { inst, scale } = this;
    inst.bx = p.x * scale + m[0] * x + m[1] * y + m[2] * z;
    inst.by = p.y * scale + m[3] * x + m[4] * y + m[5] * z;
    inst.bz = p.z * scale + m[6] * x + m[7] * y + m[8] * z;
    const q = inst.M;
    q[0] = m[0] * mirror; q[1] = m[1]; q[2] = m[2];
    q[3] = m[3] * mirror; q[4] = m[4]; q[5] = m[5];
    q[6] = m[6] * mirror; q[7] = m[7]; q[8] = m[8];
    inst.bx += q[0] * offsetX + q[1] * offsetY + q[2] * offsetZ;
    inst.by += q[3] * offsetX + q[4] * offsetY + q[5] * offsetZ;
    inst.bz += q[6] * offsetX + q[7] * offsetY + q[8] * offsetZ;
    if (this.shadowPass) this.drawCaster(model,p,inst);
    else if (model === this.models.gun) this.drawCannon(model,inst);
    else drawVolumeInverse(this.stage, model, inst, this.drawContext);
  }

  private drawCaster(model: Volume, p: Pose, part: DrawInstance) {
    const { sx, sy } = this.lighting, { castInst: cast, castCtx: ctx } = this;
    const f = CAST_SCALE / this.scale;
    const z = part.bz - p.z * this.scale, m = part.M, q = cast.M;
    cast.bx = (part.bx - p.x * this.scale + z * sx) * f;
    cast.by = (part.by - p.y * this.scale + z * sy) * f;
    cast.bz = z * f;
    for (let i = 0; i < 3; i++) {
      q[i] = (m[i] + m[i + 6] * sx) * f;
      q[i + 3] = (m[i + 3] + m[i + 6] * sy) * f;
      q[i + 6] = m[i + 6] * f;
    }
    const bounds = this.receiverBounds;
    for (let i = 0; i < 8; i++) {
      const x = (i & 1) ? model.w : 0, y = (i & 2) ? model.l : 0, z = (i & 4) ? model.h : 0;
      const u = cast.bx + q[0] * x + q[1] * y + q[2] * z + ctx.originX;
      const v = cast.by + q[3] * x + q[4] * y + q[5] * z + ctx.originY;
      bounds[0] = Math.min(bounds[0],u - 3); bounds[1] = Math.max(bounds[1],u + 3);
      bounds[2] = Math.min(bounds[2],v - 3); bounds[3] = Math.max(bounds[3],v + 3);
    }
    drawVolumeInverse(this.caster,model,cast,ctx);
  }

  private drawCannon(model: Volume, part: DrawInstance) {
    const { cannonInst: inst, cannonCtx: ctx, drawContext: view, stage, lighting } = this;
    const m = part.M, squash = view.squash ?? SQUASH, lift = view.lift ?? 1;
    const x0 = part.bx + view.originX, y0 = part.by * squash - part.bz * lift + view.originY;
    const x1 = x0 + model.l * m[1], y1 = y0 + model.l * (m[4] * squash - m[7] * lift);
    const margin = 14 * this.scale + 3;
    const left = Math.max(0, Math.floor(Math.min(x0,x1) - margin)), right = Math.min(stage.aw, Math.ceil(Math.max(x0,x1) + margin));
    const top = Math.max(0, Math.floor(Math.min(y0,y1) - margin)), bottom = Math.min(stage.ah, Math.ceil(Math.max(y0,y1) + margin));
    if (left >= right || top >= bottom) return;
    const w = right - left, h = bottom - top;
    if (this.cannonStage.aw < w * 2 + 4 || this.cannonStage.ah < h * 2 + 4) {
      this.cannonStage = createStage(Math.ceil((w * 2 + 4) / 32) * 32, Math.ceil((h * 2 + 4) / 32) * 32);
    }
    const src = this.cannonStage;
    src.clear(0);
    ctx.originX = (view.originX - left) * 2 + 2;
    ctx.originY = (view.originY - top) * 2 + 2;
    ctx.squash = squash; ctx.lift = lift;
    for (let i = 0; i < 9; i++) inst.M[i] = m[i] * 2;
    inst.bx = part.bx * 2; inst.by = part.by * 2; inst.bz = part.bz * 2;
    lighting.normalScale *= .5;
    drawVolumeInverse(src,model,inst,ctx);
    lighting.normalScale *= 2;
    const loX = Math.max(0,(src.dirtyX0 - 2) >> 1), hiX = Math.min(w - 1,(src.dirtyX1 - 2) >> 1);
    const loY = Math.max(0,(src.dirtyY0 - 2) >> 1), hiY = Math.min(h - 1,(src.dirtyY1 - 2) >> 1);
    for (let y = loY; y <= hiY; y++) for (let x = loX; x <= hiX; x++) {
      const i = (top + y) * stage.aw + left + x, j = (y * 2 + 2) * src.aw + x * 2 + 2;
      const old = stage.buf32[i], z = stage.zBuf[i];
      let r = 0, g = 0, b = 0, cov = 0, max = z, emi = 0;
      for (let k = 0; k < 4; k++) {
        const at = j + (k & 1) + (k >> 1) * src.aw, depth = src.zBuf[at] * .5;
        if (src.idBuf[at] && depth > z) {
          const color = src.buf32[at];
          r += color & 255; g += (color >>> 8) & 255; b += (color >>> 16) & 255;
          max = Math.max(max,depth); emi |= src.emiBuf[at]; cov++;
        }
      }
      if (!cov) continue;
      const rest = 4 - cov;
      stage.buf32[i] = rgba((r + (old & 255) * rest) * .25, (g + ((old >>> 8) & 255) * rest) * .25,
        (b + ((old >>> 16) & 255) * rest) * .25);
      if (cov >= 2) { stage.zBuf[i] = max; stage.idBuf[i] = BODY_ID; stage.emiBuf[i] = emi; }
    }
  }

  private drawParts(p: Pose, sim: Simulation, time: number, lamps: boolean) {
    const { matrix, models, lighting } = this;
    const motion = vehicleAnimation(time, sim.velocity, sim.destruction.cooldown);
    this.orient(matrix, p.heading - TAU / 4, p.pitch, p.roll);
    lighting.charge = 1 - sim.destruction.cooldown / .64;
    this.part(models.hull, p, 0, 0, 0, -21, -27, 0);
    const left = ((Math.floor(p.left / .3) % 12) + 12) % 12, right = ((Math.floor(p.right / .3) % 12) + 12) % 12;
    this.part(models.tracks[left], p, 17, 0, .15, -5, -27, 0, -1);
    this.part(models.tracks[right], p, -17, 0, .15, -5, -27, 0);
    this.orient(matrix, p.heading - TAU / 4 + motion.fanAngle, p.pitch, p.roll);
    this.part(models.fan, p, -11, -11, 14, -6, -6, 0);
    this.part(models.fan, p, 11, -11, 14, -6, -6, 0);
    this.orient(matrix, p.heading - TAU / 4, p.pitch, p.roll);
    if (lamps) this.part(models.lamps, p, 0, .55, .28, -21, -27, 0);
    if (sim.brake > .13) this.part(models.brakeLights, p, 0, 0, 10, -15, -2, 0);
    this.orient(matrix, p.turret - TAU / 4, p.pitch * .72, p.roll * .65);
    this.part(models.turret, p, 0, -3, 12.1, -15, -15, 0);
    this.part(models.gun, p, 0, 4 - sim.destruction.recoil, 20, -4, -4, -4);
    this.orient(matrix, p.turret - TAU / 4 + motion.radarAngle, p.pitch * .72, p.roll * .65);
    this.part(models.radar, p, 0, -9, 36, -7, -7, 0);
    this.orient(matrix, p.turret - TAU / 4, p.pitch * .72 + motion.antennaPitch, p.roll * .65 + motion.antennaRoll);
    this.part(models.antenna, p, -10, -8, 34, -3, -3, 0);
    this.orient(matrix, p.heading - TAU / 4, p.pitch, p.roll);
    for (let i = 0; i < models.statusLights.length; i++) if (motion.status[i]) {
      this.part(models.statusLights[i], p, (i - 1) * 9, -15 + i * 4, 17, -2, -2, 0);
    }

  }

  private drawVehicle(p: Pose, sim: Simulation, time: number) {
    const centerX = this.projectX(p.x), centerY = this.projectY(p.y, p.z);
    const pad = 70 * this.scale;
    if (centerX < -pad || centerX > this.width + pad || centerY < -pad || centerY > this.height + pad) return;
    const { lighting } = this;
    const surface = this.world.surface(p.x,p.y);
    lighting.groundBounce = surface === 0 ? 1 : surface === WATER ? .27 : 0;
    lighting.warmBounce = surface === 4 ? .8 : surface === 1 ? .35 : 0;
    lighting.energyBounce = (.28 + (1 - sim.destruction.cooldown / .64) * .29) * (1 + lighting.night);
    lighting.vehicleShade = -(.016 * (this.cloudX[clamp(centerX | 0, 0, this.width - 1)] +
      this.cloudY[clamp(centerY | 0, 0, this.height - 1)]));
    this.drawParts(p,sim,time,true);

    const w = this.width, { buf32, idBuf, zBuf } = this.stage;
    const x0 = Math.max(1, (centerX - pad) | 0), x1 = Math.min(w - 1, (centerX + pad) | 0);
    const y0 = Math.max(1, (centerY - pad) | 0), y1 = Math.min(this.height - 1, (centerY + pad * .44) | 0);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      if ((idBuf[i] & ~127) !== BODY_ID || this.stage.emiBuf[i]) continue;
      const d = zBuf[i], col = buf32[i];
      if (((idBuf[i - 1] & ~127) !== BODY_ID && d - zBuf[i - 1] > .75) ||
        ((idBuf[i + 1] & ~127) !== BODY_ID && d - zBuf[i + 1] > .75) ||
        ((idBuf[i + w] & ~127) !== BODY_ID && d - zBuf[i + w] > .9)) {
        buf32[i] = rgba((col & 255) * .72, ((col >> 8) & 255) * .76, ((col >> 16) & 255) * .79);
      }
    }
  }

  private drawGrass(sim: Simulation, time: number, windGrid?: WindGrid, tuftResponse?: TuftResponse,
    sparseFixture = false) {
    const { width, height, stage: { buf32, zBuf, idBuf, emiBuf }, scale, ox, oy, world, lighting, lightIndex } = this;
    const view = world.projection, field = sim.vegetation, motion = this.bladeMotion;
    const cx0 = clamp((this.viewL - 22) / CELL | 0, 0, CELLS_W - 1), cx1 = clamp((this.viewR + 22) / CELL | 0, 0, CELLS_W - 1);
    const cy0 = clamp((this.viewT - 72) / CELL | 0, 0, CELLS_H - 1), cy1 = clamp((this.viewB + 173) / CELL | 0, 0, CELLS_H - 1);
    const tick = sim.tick, effect = sim.effects, lit = sim.headlights, zoom = scale >= 1.25;
    const timeA = (time * 276) | 0, timeB = (time * 139) | 0;
    const trail = sim.tracks.time, intensity = sim.tracks.intensity, colors = lighting.leaves;
    let count = 0;
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const blades = world.chunks[cy * CELLS_W + cx].blades;
      const left = cx * CELL, top = cy * CELL;
      let w00 = 0, w10 = 0, w01 = 0, w11 = 0;
      if (windGrid) {
        windGrid.sample(left, top, this.windCorners);
        windGrid.sample(left + CELL, top, this.windCorners, 2);
        windGrid.sample(left, top + CELL, this.windCorners, 4);
        windGrid.sample(left + CELL, top + CELL, this.windCorners, 6);
      } else {
        w00 = windX(left,top,time); w10 = windX(left + CELL,top,time);
        w01 = windX(left,top + CELL,time); w11 = windX(left + CELL,top + CELL,time);
      }
      for (let i = 0; i < blades.length; i += BLADE_STRIDE) {
        const x = blades[i], y = blades[i + 1], z = blades[i + 2], h = blades[i + 3], flower = blades[i + 5], seed = blades[i + 6];
        const damage = blades[i + 7];
        // Thin only the grass-only fixture. The stable per-blade seed keeps the
        // canopy and matched control spatially consistent across every frame.
        if (sparseFixture && seed >= this.honamiGrassDensity * 2048) continue;
        if (damage > .91) continue;
        const baseX = x * scale + ox, baseY = (y * view.squash - z * view.lift) * scale + oy;
        if (baseX < -4 || baseX >= width + 5 || baseY < 0 || baseY >= height + 18) continue;
        let bendX = (seed / 2048 - .45) * h * .54;
        let bendY = (seed / 2048 - .47) * h * .25;
        let squash = 1 - damage * .82;
        if (effect) {
          const u = (x - left) / CELL, v = (y - top) / CELL;
          const wind = windGrid ? mix(mix(this.windCorners[0],this.windCorners[2],u),mix(this.windCorners[4],this.windCorners[6],u),v) :
            mix(mix(w00,w10,u),mix(w01,w11,u),v);
          const crossWind = windGrid ? mix(mix(this.windCorners[1],this.windCorners[3],u),mix(this.windCorners[5],this.windCorners[7],u),v) :
            wind * .31 + sine[(timeB + seed * .67 + y * 11) & 2047] * .095;
          const flutter = windGrid ? 0 : sine[(timeA * (1 + (seed % 7) * .064) + seed + x * 12 - y * 4) & 2047] * .084;
          const stem = .8 + (seed % 419) * .0011;
          if (windGrid) motion[0] = motion[1] = motion[2] = 0;
          else field.sample(x,y,motion);
          if (tuftResponse) tuftResponse.sample(x,y,this.tuftMotion);
          else this.tuftMotion[0] = this.tuftMotion[1] = this.tuftMotion[2] = 0;
          const airGain = windGrid ? .48 : 1;
          bendX += (wind * stem + flutter) * h * airGain + (motion[0] + this.tuftMotion[0]) * stem;
          bendY += crossWind * h * airGain + (motion[1] + this.tuftMotion[1]) * stem;
          // Rotor pressure presses the canopy visibly while keeping each root planted.
          squash *= 1 - Math.min(.60, this.tuftMotion[2] * 1.65);
          squash *= 1 - motion[2] * .89;
          if (sim.tracks.active) {
            const a = (x | 0) + (y | 0) * WORLD_W;
            const last = trail[a];
            if (last > 0) {
              const age = tick - last;
              const press = Math.exp(-age * .00184) * (.69 + intensity[a] * .00120);
              squash *= 1 - press * .98;
              bendX += press * h * .48;
              bendY += press * h * .26;
            }
          }
        }
        if (windGrid) {
          const lateral2 = bendX * bendX + bendY * bendY, limit = h * .56;
          if (lateral2 > limit * limit) {
            const scaleBend = limit / Math.sqrt(lateral2); bendX *= scaleBend; bendY *= scaleBend;
          }
        }
        let heightZ = h * squash;
        if (windGrid) {
          const ratio2 = (bendX * bendX + bendY * bendY) / (Math.max(3, h) ** 2);
          heightZ *= Math.sqrt(Math.max(.52, 1 - ratio2 * .82));
        }
        const tipX = baseX + bendX * scale, tipY = baseY + (bendY * view.squash - heightZ * view.lift) * scale;
        const tipD = ((y + bendY) * view.depthY + (z + heightZ) * view.depthZ) * scale;
        const rootD = (y * view.depthY + z * view.depthZ) * scale;
        const line = Math.min(19, Math.max(1, Math.ceil(Math.max(Math.abs(tipX - baseX), Math.abs(tipY - baseY)))));
        const sample = clamp(baseX | 0, 0, width - 1) + clamp(baseY | 0, 0, height - 1) * width;
        const baseLight = lightIndex[sample];
        const src = blades[i + 4] | 0;
        const tilt = (bendX * lighting.light.lx + bendY * lighting.light.ly) / Math.max(3,h) * (windGrid ? 1.85 : 1);
        const tiltLight = Math.round(clamp(windGrid && !this.honamiTiltShading ? 0 : tilt, -.8, .8) * 6);
        const rootLight = Math.round(clamp(baseLight - 5 - (windGrid && this.honamiTiltShading ? Math.max(0,-tilt) * 4.5 : 0), 0, 63));
        const middleLight = Math.round(clamp(baseLight - 2 + (windGrid && this.honamiTiltShading ? Math.max(0,tilt) * 2.4 : 0), 0, 63));
        let rootColor = colors[Math.max(0, src - 2) * 64 + rootLight];
        let middleColor = colors[src * 64 + middleLight];
        const tipLight = clamp(baseLight + tiltLight + (lit && this.beam[sample] > 5 ? 7 : 4), 0, 63);
        let tipColor = colors[clamp(src + (seed > 1560 ? 2 : 1), 0, 9) * 64 + tipLight];
        const bounceLight = this.flash[sample];
        if (bounceLight) {
          rootColor = emissiveBounce(rootColor, bounceLight * .57, false);
          middleColor = emissiveBounce(middleColor, bounceLight * .82, false);
          tipColor = emissiveBounce(tipColor, bounceLight, false);
        }
        const dx = (tipX - baseX) / line, dy = (tipY - baseY) / line, dd = (tipD - rootD) / line;
        const bend = Math.sign(dx) * Math.min(.95, Math.abs(dx) * .78);
        let xx = baseX, yy = baseY, d = rootD + .13;
        count++;
        for (let j = 0; j <= line; j++, xx += dx, yy += dy, d += dd) {
          const t = j / line;
          const curve = windGrid && h >= 5 ? .30 * t + .70 * t * t : t;
          const px = windGrid ? baseX + (tipX - baseX) * curve : xx - (j > 0 && j < line ? bend : 0);
          const py = windGrid ? baseY + (tipY - baseY) * curve : yy;
          const sx = px | 0, sy = py | 0;
          if (sx < 0 || sx >= width || sy < 0 || sy >= height) continue;
          const pixel = sy * width + sx;
          if (d > zBuf[pixel]) {
            zBuf[pixel] = d;
            idBuf[pixel] = 5 << 7; emiBuf[pixel] = 0;
            buf32[pixel] = j === line ? tipColor : j * 2 < line ? rootColor : middleColor;
            if (zoom && j * 2 < line && seed > 1260 && sx + 1 < width && d > zBuf[pixel + 1]) {
              zBuf[pixel + 1] = d; idBuf[pixel + 1] = 5 << 7; emiBuf[pixel + 1] = 0; buf32[pixel + 1] = rootColor;
            }
          }
        }
        if (flower && squash > .46 && damage < .44) {
          const sx = tipX | 0, sy = tipY | 0;
          const bright = colors[(9 + flower) * 64 + tipLight];
          const pale = colors[(9 + flower) * 64 + clamp(tipLight + 6, 0, 63)];
          const dark = colors[(9 + flower) * 64 + clamp(tipLight - 9, 0, 63)];
          this.pixel(sx, sy, tipD + .38, bright);
          if (scale > .75) {
            this.pixel(sx - 1, sy, tipD + .37, dark);
            this.pixel(sx + 1, sy - 1, tipD + .38, pale);
            if (flower === 2) this.pixel(sx, sy - 2, tipD + .42, bright);
            else if (seed > 560) this.pixel(sx, sy - 1, tipD + .42, pale);
          }
        }
      }
    }
    this.metrics.grass = count;
  }

  private drawPollen(time: number) {
    const left = this.viewL >> 5, top = this.viewT >> 5;
    const gold = rgba(239, 232, 150), pink = rgba(247, 164, 215);
    for (let j = top; j < top + 23; j++) for (let i = left; i < left + 24; i++) {
      const n = sine[(i * 181 + j * 117) & 2047];
      if (n < .67) continue;
      const x = i * 32 + 13 + sine[(j * 334 + i * 79 + time * 54) & 2047] * 16;
      const y = j * 32 + 20 + sine[(i * 512 + time * 23) & 2047] * 13;
      if (this.world.waterDepth(x,y) > 0) continue;
      const z = this.world.groundElevation(x,y) + 5 + n * 17 + sine[(i * 153 - j * 79 + time * 74) & 2047] * 7;
      const brightness = (.32 + .39 * n) * (1 - this.lighting.night * .64);
      this.blendPixel(this.projectX(x) | 0, this.projectY(y,z) | 0, this.depth(y,z), n > .93 ? pink : gold, brightness);
    }
  }

  private drawHonamiMotes(motes: HonamiMotes) {
    const gold = rgba(231 * this.lighting.red, 218 * this.lighting.green, 150 * this.lighting.blue);
    const rose = rgba(229 * this.lighting.red, 155 * this.lighting.green, 188 * this.lighting.blue);
    for (let i = 0; i < motes.count; i++) {
      const x = motes.x[i], y = motes.y[i];
      if (x < this.viewL - 4 || x > this.viewR + 4 || y < this.viewT - 4 || y > this.viewB + 4) continue;
      const z = this.world.groundElevation(x, y) + motes.height[i];
      const sx = this.projectX(x) | 0, sy = this.projectY(y, z) | 0;
      this.blendPixel(sx, sy, this.depth(y, z), motes.tone[i] ? rose : gold, motes.tone[i] ? .68 : .57);
    }
  }

  private drawParticles(sim: Simulation) {
    const particles = sim.particles.data, l = this.lighting;
    const foam = rgba(168 * l.red + 23, 205 * l.green + 21, 174 * l.blue + 48);
    const bubbles = rgba(82 * l.red + 13, 153 * l.green + 20, 141 * l.blue + 33);
    const dust = rgba(164 * l.red, 140 * l.green, 94 * l.blue);
    const smoke = rgba(92 * l.red, 106 * l.green, 104 * l.blue);
    for (let i = 0; i < particles.length; i += PARTICLE_STRIDE) {
      const life = particles[i + 6];
      if (!life) continue;
      const x = particles[i], y = particles[i + 1], z = particles[i + 2];
      const sx = this.projectX(x) | 0, sy = this.projectY(y,z) | 0, d = this.depth(y,z) + .4;
      const age = particles[i + 7] / life, type = particles[i + 8], seed = particles[i + 9];
      if (type === SPRAY) {
        this.blendPixel(sx, sy, d, seed > .24 ? foam : bubbles, (1 - age * .60) * .97);
        if (seed > .35) this.blendPixel(sx + 1, sy + 1, d, bubbles, (1 - age) * .72);
        if (seed > .60 && age < .47) this.blendPixel(sx, sy + 1, d, foam, .68);
      } else {
        const color = type === DUST ? dust : smoke;
        const radius = Math.max(1, (this.scale * (1 + age * (type === EXHAUST ? 5 : 6))) | 0);
        const a = (1 - age) * (type === DUST ? .45 : .31);
        for (let j = -radius; j <= radius; j++) for (let k = -radius; k <= radius; k++) {
          const r = (j * j + k * k) / (radius * radius);
          if (r > 1) continue;
          this.blendPixel(sx + j, sy + k, d, color, a * (1 - r * .86));
        }
      }
    }
  }

  private drawTarget(x: number, y: number, time: number) {
    const color = rgba(158, 255, 197), z = this.world.visibleSurfaceElevation(x,y);
    const d = this.depth(y, z) + 6;
    const sx = this.projectX(x) | 0, sy = this.projectY(y, z) | 0;
    const size = 8 + Math.sin(time * 5) * 2;
    for (let i = 0; i < 40; i++) {
      if ((i % 10) < 3) continue;
      const a = i * TAU / 40;
      this.blendPixel((sx + Math.cos(a) * size) | 0, (sy + Math.sin(a) * size * this.world.projection.squash) | 0, d, color, .85);
    }
    this.blendPixel(sx, sy, d, color, .9);
  }

  private pixel(x: number, y: number, d: number, color: number) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = x + y * this.width;
    if (d <= this.stage.zBuf[i]) return;
    this.stage.buf32[i] = color; this.stage.zBuf[i] = d;
  }

  private blendPixel(x: number, y: number, d: number, color: number, a: number) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = x + y * this.width;
    if (d <= this.stage.zBuf[i]) return;
    const old = this.stage.buf32[i];
    this.stage.buf32[i] = rgba(mix(old & 255, color & 255, a), mix((old >> 8) & 255, (color >> 8) & 255, a),
      mix((old >> 16) & 255, (color >> 16) & 255, a));
  }
}

export const phaseTime = (tick: number) => tick * STEP;
