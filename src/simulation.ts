import { SceneryCollision, VehicleCollision } from './collision';
import { Destruction } from './destruction';
import { Vegetation } from './vegetation';
import { POLISH_SCENES, polishScene } from './showcase';
import { angle, approach, clamp, mix, random, smooth, TAU } from './math';
import { DIRT, GRASS, MUD, START_ANGLE, START_X, START_Y, WATER, World, WORLD_H, WORLD_W } from './world';

export const STEP = 1 / 60;
const TRACK_SPACING = 2.4;
const TRACK_GAUGE = 34;
const TRACK_LIFE = 75 * 60;
const WAVE_W = WORLD_W / 4;
const WAVE_H = WORLD_H / 4;
const TRACK_CAPACITY = 8192;
const PARTICLE_CAPACITY = 384;
const RING_CAPACITY = 80;
const destructionShots = [[2.52, 929, 865], [11.15, 940, 822], [13.20, 932, 841],
  [15.85, 1047, 840], [19.15, 0, 855], [23.38, 916, 828], [28.8, 959, 891]];
const ridgeRoute = [[853, 784, 0], [848, 737, 0], [789, 736, 0], [744, 710, 0],
  [748, 674, 0], [762, 630, 0], [802, 617, 0], [855, 653, 0], [881, 690, 0]];


export class WaterField {
  readonly height = new Float32Array(WAVE_W * (WAVE_H + 1));
  readonly velocity = new Float32Array(WAVE_W * (WAVE_H + 1));
  readonly rings = new Float32Array(RING_CAPACITY * 4);
  private ringCursor = 0;
  energy = 0;

  impulse(x: number, y: number, strength: number) {
    const ix = x >> 2, iy = y >> 2;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const i = ix + dx + (iy + dy) * WAVE_W;
      if (this.world.waterMask[i]) this.velocity[i] = clamp(this.velocity[i] + strength * (1 - (dx * dx + dy * dy) * .33), -2.2, 2.2);
    }
  }

  ring(x: number, y: number, power: number) {
    if (this.world.surface(x, y) !== WATER) return;
    const i = this.ringCursor * 4;
    this.ringCursor = (this.ringCursor + 1) % RING_CAPACITY;
    this.rings[i] = x; this.rings[i + 1] = y; this.rings[i + 2] = .001; this.rings[i + 3] = power;
  }

  update() {
    for (let i = 2; i < this.rings.length; i += 4) {
      if (this.rings[i] > 0) this.rings[i] = this.rings[i] > 1.24 ? 0 : this.rings[i] + STEP;
    }
    const { height: h, velocity: v, world: { waterMask: mask, waterRows: rows } } = this;
    let energy = 0;
    for (let y = 1; y < WAVE_H - 1; y++) {
      const end = rows[y * 2 + 1];
      for (let i = rows[y * 2]; i < end; i++) {
        if (!mask[i]) continue;
        const center = h[i];
        const lap = (mask[i - 1] ? h[i - 1] : center * .3) +
          (mask[i + 1] ? h[i + 1] : center * .3) +
          (mask[i - WAVE_W] ? h[i - WAVE_W] : center * .3) +
          (mask[i + WAVE_W] ? h[i + WAVE_W] : center * .3) - center * 4;
        v[i] = (v[i] + lap * .115) * .968;
      }
    }
    for (let y = 1; y < WAVE_H - 1; y++) {
      const end = rows[y * 2 + 1];
      for (let i = rows[y * 2]; i < end; i++) {
        if (!mask[i]) continue;
        h[i] = (h[i] + v[i]) * .995;
        energy += Math.abs(h[i]);
      }
    }
    this.energy = energy;
  }

  reset() { this.height.fill(0); this.velocity.fill(0); this.rings.fill(0); this.ringCursor = this.energy = 0; }

  constructor(private readonly world: World) {}
}

export class Tracks {
  readonly time = new Uint32Array(WORLD_W * WORLD_H);
  readonly intensity = new Uint8Array(WORLD_W * WORLD_H);
  readonly wet = new Uint32Array(WORLD_W * WORLD_H);
  private readonly stamped = new Uint32Array(TRACK_CAPACITY);
  private cursor = 0;
  active = 0;
  total = 0;
  left = 0;
  right = 0;
  wetStamps = 0;
  minX = WORLD_W;
  maxX = 0;
  minY = WORLD_H;
  maxY = 0;

  imprint(x: number, y: number, heading: number, tick: number, wetness: number, side: number) {
    const acrossX = -Math.sin(heading), acrossY = Math.cos(heading);
    const fx = acrossY, fy = -acrossX;
    let stamped = false;
    for (let a = -5; a <= 5; a++) for (let b = -1; b <= 1; b++) {
      const ox = Math.round(x + acrossX * a + fx * b);
      const oy = Math.round(y + acrossY * a + fy * b);
      if (ox < 1 || ox >= WORLD_W - 1 || oy < 1 || oy >= WORLD_H - 1) continue;
      const surface = this.world.surface(ox, oy);
      if (surface === WATER) continue;
      const i = ox + oy * WORLD_W;
      const chevron = (b === 0 || (b === 1 && Math.abs(a) < 3) || (b === -1 && Math.abs(a) > 2));
      const intensity = Math.abs(a) === 5 ? 90 : chevron ? 238 : 151;
      const old = tick - this.time[i] < 15 ? this.intensity[i] : 0;
      this.time[i] = tick;
      this.intensity[i] = Math.max(old, intensity);
      if (wetness > .03 && chevron) this.wet[i] = tick + Math.round(600 * wetness);
      stamped = true;
    }
    if (!stamped) return;
    this.minX = Math.min(this.minX, x - 6);
    this.maxX = Math.max(this.maxX, x + 6);
    this.minY = Math.min(this.minY, y - 6);
    this.maxY = Math.max(this.maxY, y + 6);
    if (this.stamped[this.cursor] === 0 || tick - this.stamped[this.cursor] >= TRACK_LIFE) this.active++;
    this.stamped[this.cursor] = tick;
    this.cursor = (this.cursor + 1) % TRACK_CAPACITY;
    this.total++;
    if (wetness > .03) this.wetStamps++;
    if (side === 0) this.left++;
    else this.right++;
  }

  update(tick: number) {
    for (let i = (this.cursor - this.active + TRACK_CAPACITY) % TRACK_CAPACITY; this.active > 0;
      i = (i + 1) % TRACK_CAPACITY) {
      if (tick - this.stamped[i] < TRACK_LIFE) break;
      this.stamped[i] = 0;
      this.active--;
    }
  }

  reset() {
    this.time.fill(0); this.intensity.fill(0); this.wet.fill(0); this.stamped.fill(0);
    this.cursor = this.active = this.total = this.left = this.right = this.wetStamps = 0;
    this.minX = WORLD_W; this.maxX = 0; this.minY = WORLD_H; this.maxY = 0;
  }
  constructor(private readonly world: World) {}
}

const X = 0, Y = 1, Z = 2, VX = 3, VY = 4, VZ = 5, LIFE = 6, AGE = 7, TYPE = 8, SEED = 9;
export const PARTICLE_STRIDE = 10;
export const SPRAY = 0, DUST = 1, EXHAUST = 2;

export class Particles {
  readonly data = new Float32Array(PARTICLE_CAPACITY * PARTICLE_STRIDE);
  private rng = random(441);
  private next = 0;
  active = 0;
  totalSpray = 0;

  emit(x: number, y: number, z: number, vx: number, vy: number, power: number, type: number, count: number) {
    for (let n = 0; n < count; n++) {
      const i = this.next * PARTICLE_STRIDE;
      this.next = (this.next + 1) % PARTICLE_CAPACITY;
      const a = this.rng() * TAU, r = this.rng();
      const f = power * (.25 + r * .75);
      this.data[i + X] = x + Math.cos(a) * r * 2;
      this.data[i + Y] = y + Math.sin(a) * r * 2;
      this.data[i + Z] = z + r * 1.1;
      this.data[i + VX] = vx + Math.cos(a) * f;
      this.data[i + VY] = vy + Math.sin(a) * f;
      this.data[i + VZ] = type === SPRAY ? 10 + f * 2.15 : 1 + f * .26;
      this.data[i + LIFE] = type === SPRAY ? .32 + r * .36 : type === DUST ? .45 + r * .62 : .61 + r * .45;
      this.data[i + AGE] = 0;
      this.data[i + TYPE] = type;
      this.data[i + SEED] = this.rng();
      if (type === SPRAY) this.totalSpray++;
    }
  }

  update(world: World, water: WaterField) {
    const p = this.data;
    let active = 0;
    for (let i = 0; i < p.length; i += PARTICLE_STRIDE) {
      if (p[i + LIFE] <= 0) continue;
      p[i + AGE] += STEP;
      if (p[i + AGE] >= p[i + LIFE]) { p[i + LIFE] = 0; continue; }
      p[i + X] += p[i + VX] * STEP;
      p[i + Y] += p[i + VY] * STEP;
      p[i + Z] += p[i + VZ] * STEP;
      if (p[i + TYPE] === SPRAY) {
        p[i + VZ] -= 59 * STEP;
        if (p[i + Z] < world.visibleSurfaceElevation(p[i + X], p[i + Y])) {
          water.impulse(p[i + X], p[i + Y], .035);
          if (p[i + SEED] > .73) water.ring(p[i + X], p[i + Y], .21 + p[i + SEED] * .18);
          p[i + LIFE] = 0;
          continue;
        }
      } else {
        p[i + VX] += 1.9 * STEP;
        p[i + VY] += 2.6 * STEP;
      }
      active++;
    }
    this.active = active;
  }

  reset() { this.data.fill(0); this.next = this.active = this.totalSpray = 0; this.rng = random(441); }
}

export interface Pose { x: number; y: number; z: number; heading: number; turret: number; pitch: number; roll: number; left: number; right: number }
const startingPose: Pose = {
  x: START_X, y: START_Y, z: 0, heading: START_ANGLE, turret: -.52, pitch: 0, roll: 0, left: 0, right: 0,
};

export class Simulation {
  readonly pose = { ...startingPose };
  readonly previous = { ...startingPose };
  readonly visual = { ...startingPose };
  readonly water: WaterField;
  readonly tracks: Tracks;
  readonly particles = new Particles();
  readonly trackRemainder = new Float32Array(2);
  readonly wetness = new Float32Array(2);
  readonly trackDistances = new Float64Array(2);
  readonly vegetation = new Vegetation();
  tick = 0;
  throttle = 0;
  steer = 0;
  inputX = 0;
  inputY = 0;
  moveVX = 0;
  moveVY = 0;
  brake = 0;
  reverse = false;
  readonly collision: VehicleCollision;
  private readonly support = { height: 0, pitch: 0, roll: 0 };
  aimX = 0;
  aimY = 0;
  aim = false;
  targetX = 0;
  targetY = 0;
  target = false;
  velocity = 0;
  yawRate = 0;
  turretRate = 0;
  surface = GRASS;
  submerged = 0;
  lighting = 0;
  headlights = false;
  effects = true;
  demo: 'drive' | 'destruction' | 'verticality' | 'polish' | 'idle' | false = false;
  readonly destruction: Destruction;
  blocked = 0;
  polishIndex = -1;
  private demoShot = 0;
  private waypoint = 0;
  maxSpray = 0;
  private exhaustTime = 0;
  private waterTime = 0;

  constructor(readonly world: World) {
    this.water = new WaterField(world);
    this.tracks = new Tracks(world);
    this.collision = new VehicleCollision(new SceneryCollision(world));
    this.destruction = new Destruction(world, this.water, this.collision.scenery);
    this.reset();
  }

  setDriveInput(x: number, y: number) {
    const length = Math.hypot(x, y) || 1;
    this.inputX = x / length;
    this.inputY = y / length;
    if (x || y) this.target = false;
  }

  reset() {
    this.world.reset();
    this.destruction.reset();
    this.blocked = this.demoShot = this.waypoint = 0;
    this.polishIndex = -1;
    this.collision.blocks = this.collision.crushes = 0;
    this.inputX = this.inputY = this.throttle = this.steer = 0;
    this.brake = 0;
    this.reverse = false;
    Object.assign(this.pose, startingPose);
    this.pose.z = this.world.groundElevation(START_X, START_Y);
    Object.assign(this.previous, this.pose);
    Object.assign(this.visual, this.pose);
    this.tick = this.velocity = this.yawRate = this.turretRate = this.submerged = this.maxSpray = 0;
    this.moveVX = this.moveVY = 0;
    this.surface = this.world.surface(START_X, START_Y);
    this.target = this.aim = this.headlights = false;
    this.effects = true;
    this.lighting = this.exhaustTime = this.waterTime = 0;
    this.tracks.reset();
    this.water.reset();
    this.particles.reset();
    this.trackRemainder.fill(0);
    this.wetness.fill(0);
    this.trackDistances.fill(0);
    this.vegetation.reset();
  }

  private demonstrate() {
    const time = this.tick * STEP, p = this.pose;
    this.aim = true;
    this.aimX = p.x + 82;
    this.aimY = p.y - 42 + Math.sin(time * .65) * 55;
    this.lighting = smooth((time - 20) / 4) + smooth((time - 25) / 4);
    this.headlights = time >= 25.8;
    this.target = false;
    if (time < 5) { this.throttle = .75; this.steer = -.041; }
    else if (time < 6.1) { this.throttle = .14; this.steer = .81; }
    else if (time < 8.2) { this.throttle = .16; this.steer = -.79; }
    else if (time < 10) { this.throttle = .41; this.steer = clamp(angle(-.14 - p.heading) * 2, -1, 1); }
    else if (time < 17.8) {
      this.throttle = 1;
      this.steer = clamp(angle(Math.atan2(841 - p.y, 1240 - p.x) - p.heading) * 2.9, -1, 1);
    } else if (time < 21.3) {
      this.throttle = .58;
      this.steer = clamp(angle(1.46 - p.heading) * 2.2, -1, 1);
    } else if (time < 25.2) {
      this.throttle = .42;
      this.steer = clamp(angle(2.36 - p.heading) * 2.2, -1, 1);
    } else if (time < 28.5) {
      this.throttle = .24;
      this.steer = clamp(angle(2.87 - p.heading) * 2.1, -1, 1);
    } else { this.throttle = 0; this.steer = 0; }
    if (time > 19) {
      this.aimX = p.x + Math.cos(p.heading - .52) * 65;
      this.aimY = p.y + Math.sin(p.heading - .52) * 65;
    }
  }

  private stageDestruction() {
    const t = this.tick * STEP, p = this.pose;
    this.throttle = 0; this.steer = 0; this.target = false;
    this.aim = true;
    if (this.demo === 'verticality') {
      this.lighting = smooth((t - 21) / 11) * .68;
      const route = ridgeRoute;
      if (this.waypoint < route.length) {
        const waypoint = route[this.waypoint];
        if (Math.hypot(waypoint[0] - p.x, waypoint[1] - p.y) < 11) this.waypoint++;
        if (t >= waypoint[2]) this.navigate(waypoint[0], waypoint[1]);
      }
      if (this.demoShot === 0 && t >= 29.0) {
        this.destruction.request(807, 765);
        this.demoShot++;
      }
      this.aimX = p.x + Math.cos(p.heading) * 85; this.aimY = p.y + Math.sin(p.heading) * 85;
      return;
    }
    this.lighting = smooth((t - 21) / 3.5) + smooth((t - 26) / 3.5);
    this.headlights = t >= 27.1;
    this.aimX = 929; this.aimY = 865;
    if (t < 2.45) this.navigate(883, 818);
    else if (t >= 5.15 && t < 9.65) this.navigate(929, 865);
    else if (t >= 9.65 && t < 11.7) this.navigate(951, 862);
    else if (t >= 14.4 && t < 17.0) this.navigate(970, 883);
    else if (t >= 20.5 && t < 22.1) this.navigate(982, 858);
    else if (t >= 24.7 && t < 26.4) this.navigate(985, 823);
    const shot = destructionShots[this.demoShot];
    if (shot && t >= shot[0]) {
      let x = shot[1];
      if (!x) {
        x = 940;
        while (x < 1110 && this.world.waterDepth(x, shot[2]) === 0) x += 2;
        x -= 9;
      }
      this.destruction.request(x, shot[2]);
      this.demoShot++;
    }
  }

  private stagePolish() {
    const time = this.tick * STEP, index = polishScene(time), scene = POLISH_SCENES[index], age = time - scene.start;
    const p = this.pose;
    if (index !== this.polishIndex) {
      this.polishIndex = index; this.demoShot = 0;
      let x: number = scene.x;
      if (x === 0) {
        let best = -Infinity;
        for (let wx = 955; wx < 1125; wx++) {
          if (this.world.surface(wx,scene.y) !== MUD) continue;
          let clearance = 0;
          for (let dy = -18; dy <= 4; dy += 2) for (let dx = -8; dx <= 8; dx += 4) {
            if (this.world.surface(wx + dx,scene.y + dy) === MUD) clearance++;
          }
          if (clearance > best) { best = clearance; x = wx; }
        }
        if (!x) x = 1013;
      }
      p.x = x; p.y = scene.y; p.z = this.world.visibleSurfaceElevation(x,p.y);
      p.heading = scene.heading; p.turret = index >= 7 ? .57 : scene.heading - .75;
      p.pitch = p.roll = this.velocity = this.turretRate = this.yawRate = 0;
      this.reverse = this.target = false;
      this.destruction.pending = false;
      Object.assign(this.previous,p);
    }

    this.lighting = index === 8 ? 2 : index === 5 ? .68 : 0;
    this.headlights = index === 8;
    this.throttle = this.steer = 0;
    if (index === 1 && age > 1.4 && age < 6.8) this.throttle = .57;
    else if (index === 2) {
      this.throttle = age < 1.8 ? -.49 : age < 4.8 ? 0 : .30;
      this.steer = age >= 1.8 && age < 4.8 ? .89 : 0;
    } else if (index === 3 || index === 4) {
      this.throttle = age < 3.1 ? .99 : -.35;
      if (index === 3 && age > 2.3) this.steer = .36;
    } else if (index === 5) {
      this.throttle = .73; this.steer = age > 1.55 && age < 3.25 ? 1 : 0;
      if (age >= 3.25 && this.demoShot === 0) {
        this.demoShot++;
        p.x = 843; p.y = 742; p.z = this.world.groundElevation(p.x,p.y);
        p.heading = Math.PI; p.turret = 2.4; p.pitch = p.roll = this.velocity = this.yawRate = 0;
        Object.assign(this.previous,p);
      }
    }
    this.aim = true;
    const aimAngle = index === 6 ? -1.08 + age * .43 : index === 1 ? -.22 :
      index >= 7 ? Math.atan2((index === 7 ? 865 : 878) - p.y, (index === 7 ? 929 : 965) - p.x) : p.heading + .35;
    this.aimX = p.x + Math.cos(aimAngle) * 112; this.aimY = p.y + Math.sin(aimAngle) * 112;
    if ((index === 7 || index === 8) && age > .73 && this.demoShot === 0) {
      this.destruction.request(index === 7 ? 929 : 965, index === 7 ? 865 : 878);
      this.demoShot++;
    }
  }

  private navigate(x: number, y: number) {
    this.target = true;
    this.targetX = x; this.targetY = y;
  }

  update() {
    const p = this.pose, old = this.previous;
    Object.assign(old, p);
    this.tick++;
    if (this.demo === 'drive') this.demonstrate();
    else if (this.demo === 'polish') this.stagePolish();
    else if (this.demo === 'idle') { this.throttle = this.steer = 0; this.target = this.aim = false; }
    else if (this.demo) this.stageDestruction();
    this.destruction.begin(STEP);

    const h = this.world.groundElevation(p.x, p.y);
    this.surface = this.world.surface(p.x, p.y);
    this.submerged = this.world.waterDepth(p.x, p.y);
    const water = this.surface === WATER;
    const grip = water ? .63 : this.surface === MUD ? .74 : this.surface === GRASS ? .96 : 1;
    let throttle = this.throttle, steer = this.steer;
    let driveX = 0, driveY = 0, demand = 0;
    if (this.demo && this.demo !== 'idle' && this.target) {
      const dx = this.targetX - p.x, dy = this.targetY - p.y;
      const diff = angle(Math.atan2(dy, dx) - p.heading), distance = Math.hypot(dx, dy);
      if (distance < 4.5) { this.target = false; throttle = 0; steer = 0; }
      else {
        throttle = clamp(distance / 31, .18, 1) * clamp(1 - Math.abs(diff) * .82);
        steer = clamp(diff * 2.45, -1, 1);
      }
    } else if (!this.demo) {
      driveX = this.inputX; driveY = this.inputY;
      demand = Math.hypot(driveX,driveY);
      if (!demand && this.target) {
        driveX = this.targetX - p.x; driveY = this.targetY - p.y;
        const distance = Math.hypot(driveX,driveY);
        if (distance <= 4.6) this.target = false;
        demand = this.target ? clamp(distance / 26) : 0;
      }
      if (demand > 0) {
        const directionLength = Math.hypot(driveX,driveY);
        driveX /= directionLength;
        driveY /= directionLength;
        const heading = Math.atan2(driveY,driveX);
        const facing = Math.abs(angle(heading - p.heading));
        if (this.reverse ? facing < 1.16 : facing > 1.65) this.reverse = !this.reverse;
        const error = angle(heading - p.heading + (this.reverse ? Math.PI : 0));
        steer = clamp(error * 3.08, -1, 1);
      } else {
        driveX = driveY = 0;
        steer = 0;
      }
      throttle = this.reverse ? -demand : demand;
      this.throttle = throttle; this.steer = steer;
    }

    const travelHeading = !this.demo && demand > 0 ? Math.atan2(driveY,driveX) : throttle < 0 ? p.heading + Math.PI : p.heading;
    const grade = (this.world.groundElevation(p.x + Math.cos(travelHeading) * 11,
      p.y + Math.sin(travelHeading) * 11) - h) / 11;
    const uphill = 1 - clamp(grade * .91, 0, .54);
    const speed = throttle * (water ? Math.max(8, 21.5 - this.submerged * 1.30) : this.surface === MUD ? 23.5 : 32) *
      (throttle < 0 ? .66 : 1) * uphill;
    const oldVelocity = this.velocity;
    if (!this.demo) {
      const desiredSpeed = demand * (water ? Math.max(8, 21.5 - this.submerged * 1.30) : this.surface === MUD ? 23.5 : 32) *
        (this.reverse ? .66 : 1) * uphill;
      const wantedVX = driveX * desiredSpeed, wantedVY = driveY * desiredSpeed;
      const vx = wantedVX - this.moveVX, vy = wantedVY - this.moveVY;
      const difference = Math.hypot(vx,vy);
      const accelerating = demand > 0 && wantedVX * this.moveVX + wantedVY * this.moveVY < desiredSpeed * desiredSpeed * .985;
      const traction = STEP * (accelerating ? 105 : 190) * grip;
      if (difference > traction) { this.moveVX += vx / difference * traction; this.moveVY += vy / difference * traction; }
      else { this.moveVX = wantedVX; this.moveVY = wantedVY; }
      const facing = Math.atan2(driveY || Math.sin(p.heading), driveX || Math.cos(p.heading));
      const error = demand > 0 ? angle(facing - p.heading + (this.reverse ? Math.PI : 0)) : 0;
      const yawTarget = clamp(error * 3.2, -2.1, 2.1);
      this.yawRate = approach(this.yawRate, yawTarget, STEP * (demand > 0 ? 20 : 24) * grip);
      this.velocity = Math.hypot(this.moveVX,this.moveVY) * (this.reverse ? -1 : 1);
    } else {
      const braking = Math.sign(speed) !== Math.sign(this.velocity) || Math.abs(speed) < Math.abs(this.velocity);
      const acceleration = braking ? 35 : 23;
      this.velocity = approach(this.velocity, speed, STEP * acceleration * grip);
      this.moveVX = Math.cos(p.heading) * this.velocity;
      this.moveVY = Math.sin(p.heading) * this.velocity;
      this.yawRate = approach(this.yawRate, steer * (1.42 - Math.abs(this.velocity) * .014) * grip, STEP * 4.2 * grip);
    }
    const wantedTurn = this.yawRate * STEP;
    const dx = this.moveVX * STEP, dy = this.moveVY * STEP;
    const clear = this.collision.move(p,dx,dy,wantedTurn);
    const delta = p.heading - old.heading, mid = old.heading + delta * .5;
    const moved = (p.x - old.x) * Math.cos(mid) + (p.y - old.y) * Math.sin(mid);
    if (!clear) {
      this.blocked++;
      this.yawRate = delta / STEP;
    }
    this.moveVX = (p.x - old.x) / STEP;
    this.moveVY = (p.y - old.y) / STEP;
    this.velocity = this.demo ? moved / STEP : Math.hypot(this.moveVX,this.moveVY) * (this.reverse ? -1 : 1);
    const speedLoss = Math.abs(oldVelocity) - Math.abs(this.velocity);
    this.brake = !this.demo && speedLoss > .35 && Math.abs(oldVelocity) > 1.5 ? clamp(speedLoss / 5) : 0;

    const c = Math.cos(p.heading), s = Math.sin(p.heading);
    this.collision.sample(p,this.support);
    const surfaceZ = this.world.waterSurfaceElevation(p.x, p.y);
    const settle = surfaceZ === null ? this.support.height : Math.max(this.support.height, surfaceZ - 4.8);
    const bounce = Math.sin((p.left + p.right) * .28) * .29 * clamp(Math.abs(this.velocity) / 20) * (water ? .3 : 1);
    p.z = mix(p.z, settle + bounce, .13);
    p.pitch = mix(p.pitch, clamp(this.support.pitch - clamp((this.velocity - oldVelocity) * .062, -.055, .055), -.33, .33) - this.destruction.kick, .15);
    p.roll = mix(p.roll, clamp(this.support.roll + this.yawRate * this.velocity * .0014, -.32, .32), .14);
    const aimX = this.destruction.pending ? this.destruction.targetX : this.aimX;
    const aimY = this.destruction.pending ? this.destruction.targetY : this.aimY;
    if ((this.aim || this.destruction.pending) && (aimX - p.x) ** 2 + (aimY - p.y) ** 2 > 6) {
      const wanted = Math.atan2(aimY - p.y, aimX - p.x);
      this.turretRate = approach(this.turretRate, clamp(angle(wanted - p.turret) * 5, -1.65, 1.65), STEP * 6.3);
      p.turret += this.turretRate * STEP;
      if (this.destruction.pending && this.destruction.cooldown === 0 && Math.abs(angle(wanted - p.turret)) < .11) {
        this.destruction.launch(p, wanted);
      }
    }

    const trackTravel = this.demo ? moved : this.velocity * STEP;
    const left = trackTravel + delta * TRACK_GAUGE / 2, right = trackTravel - delta * TRACK_GAUGE / 2;
    p.left += left;
    p.right += right;
    this.trackDistances[0] += Math.abs(left);
    this.trackDistances[1] += Math.abs(right);
    this.track(0, left);
    this.track(1, right);
    this.tracks.update(this.tick);

    this.exhaustTime -= STEP;
    if (this.effects && this.exhaustTime <= 0) {
      this.exhaustTime = .10 + .14 * (1 - Math.abs(this.throttle));
      this.particles.emit(p.x - c * 18 + s * 7, p.y - s * 18 - c * 7, p.z + 12, -c * 7, -s * 7, 3.2, EXHAUST, 1);
    }
    this.waterTime -= STEP;
    if (this.effects && this.waterTime <= 0) {
      this.waterTime = .085;
      const v = Math.abs(this.velocity), reverse = this.velocity < 0 ? -1 : 1;
      if (v > 1) {
        const frontX = p.x + c * 21 * reverse, frontY = p.y + s * 21 * reverse;
        const frontDepth = this.world.waterDepth(frontX, frontY);
        if (frontDepth > .04) {
          this.water.impulse(frontX, frontY, Math.min(.95, v * (.017 + frontDepth * .014)));
          for (const side of [-1, 1]) {
            const ex = frontX - s * side * 11, ey = frontY + c * side * 11;
            if (this.world.waterDepth(ex, ey) > 0) {
              this.water.impulse(ex, ey, v * .021);
              const power = clamp(v * .43 + frontDepth * 1.6, 2, 19);
              this.maxSpray = Math.max(this.maxSpray, power);
              this.particles.emit(ex, ey, this.world.visibleSurfaceElevation(ex, ey) + .2, -s * side * 10 + c * reverse * 4, c * side * 10 + s * reverse * 4,
                power, SPRAY, 2 + (power / 5 | 0));
            }
          }
        }
        const backX = p.x - c * 23 * reverse, backY = p.y - s * 23 * reverse;
        if (this.world.waterDepth(backX, backY) > 0) {
          this.water.impulse(backX, backY, -v * .027);
          this.water.impulse(backX - s * 9, backY + c * 9, v * .018);
          this.water.impulse(backX + s * 9, backY - c * 9, v * .018);
        }
      }
    }
    this.destruction.update(STEP);
    this.vegetation.update(p,this.velocity,this.destruction,STEP);
    if (this.tick % 6 === 0) this.world.flushTracks();
    if (this.effects) {
      if ((this.tick & 15) === 0) {
        const y = clamp(p.y + Math.sin(this.tick * .113) * 146, 12, WORLD_H - 12) | 0;
        const row = (y >> 2) * 2;
        const x = ((this.world.waterRows[row] + this.world.waterRows[row + 1]) * .5 % WAVE_W) * 4;
        this.water.impulse(x, y, .085);
        if ((this.tick & 63) === 0) this.water.ring(x, y, .31);
      }
      this.particles.update(this.world, this.water);
      this.water.update();
    }
  }

  private track(side: number, travel: number) {
    const old = this.previous, p = this.pose, offset = (side === 0 ? -1 : 1) * TRACK_GAUGE / 2;
    const x = p.x - Math.sin(p.heading) * offset;
    const y = p.y + Math.cos(p.heading) * offset;
    if (this.world.surface(x, y) === WATER) this.wetness[side] = 1;
    else this.wetness[side] = Math.max(0, this.wetness[side] - STEP * .062 - Math.abs(travel) * .0017);
    const distance = Math.abs(travel);
    const remainder = this.trackRemainder[side];
    for (let along = TRACK_SPACING - remainder; along <= distance; along += TRACK_SPACING) {
      const f = along / distance;
      const heading = mix(old.heading, p.heading, f);
      const cos = Math.cos(heading), sin = Math.sin(heading);
      const midX = mix(old.x, p.x, f) - sin * offset, midY = mix(old.y, p.y, f) + cos * offset;
      const slip = travel / STEP;
      const surface = this.world.surface(midX, midY);
      if (surface === WATER) {
        if (!this.effects) continue;
        const rear = Math.sign(slip) * 11;
        const tx = midX - cos * rear, ty = midY - sin * rear;
        this.water.impulse(midX, midY, -.13 - Math.abs(slip) * .022);
        const power = clamp(Math.abs(slip) * .31 + this.world.waterDepth(midX, midY) * 1.7, 2, 14);
        this.maxSpray = Math.max(this.maxSpray, power);
        const lateral = side === 0 ? -7 : 7;
        this.particles.emit(tx, ty, (this.world.waterSurfaceElevation(midX, midY) ?? 0) + .25, -cos * slip * .35 - sin * lateral, -sin * slip * .35 + cos * lateral,
          power, SPRAY, 1 + (power / 6 | 0));
      } else {
        this.tracks.imprint(midX, midY, heading, this.tick, this.wetness[side], side);
        this.world.pressTrack(midX,midY,heading,.55 + Math.min(.75,Math.abs(slip) * .025));
        if (this.effects && Math.abs(slip) >= 13 && surface === DIRT && this.wetness[side] < .25) {
          this.particles.emit(midX, midY, this.world.groundElevation(midX, midY) + .4, -cos * slip * .19, -sin * slip * .19, 4, DUST, 1);
        }
      }
    }
    this.trackRemainder[side] = (remainder + distance) % TRACK_SPACING;
  }

  interpolate(alpha: number) {
    const a = this.previous, b = this.pose, p = this.visual;
    p.x = mix(a.x, b.x, alpha); p.y = mix(a.y, b.y, alpha); p.z = mix(a.z, b.z, alpha);
    p.heading = mix(a.heading, b.heading, alpha); p.turret = mix(a.turret, b.turret, alpha);
    p.pitch = mix(a.pitch, b.pitch, alpha); p.roll = mix(a.roll, b.roll, alpha);
    p.left = mix(a.left, b.left, alpha); p.right = mix(a.right, b.right, alpha);
    return p;
  }
}
