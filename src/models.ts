import { createStage, createVolume, drawVolumeInverse, makeLight, MAT_CHROME, MAT_GLASS, MAT_SATIN } from 'ply2d';
import type { Mat3, Volume } from 'ply2d';
import { clamp, hash, Projection, random, rgba } from './math';
import type { RGB } from './math';

const navy: RGB = [25, 34, 67];
const voidBlue: RGB = [12, 21, 42];
const steel: RGB = [59, 83, 115];
const bevel: RGB = [144, 172, 188];
const ceramic: RGB = [223, 224, 206];
const ivory: RGB = [250, 246, 220];
const edge: RGB = [255, 253, 229];
const faction: RGB = [196, 44, 113];
const stripe: RGB = [239, 74, 133];
const vent: RGB = [247, 118, 52];
const cyan: RGB = [44, 220, 244];
const lens: RGB = [108, 252, 240];

export function vehicleModels() {
  const b = createVolume(43, 55, 18);
  for (let z = 2; z < 15; z++) for (let y = 2; y < 54; y++) {
    const cut = Math.max(0, 7 - y, y - 45);
    const half = 17 - Math.max(0, z - 8) * .68 - cut * .89 - Math.max(0, 6 - z) * .84;
    if (y > 56 - z * .50 || y < Math.max(2, z - 10)) continue;
    for (let x = 4; x < 39; x++) {
      const dx = Math.abs(x - 21);
      if (dx > half) continue;
      let c = z >= 12 ? ivory : z >= 10 ? ceramic : z >= 8 ? bevel : z >= 5 ? steel : navy;
      if (z >= 9 && y >= 35 && dx > 8 && (y + dx * .8 > 44 && y + dx * .8 < 49)) c = stripe;
      if (y < 13 && z > 9) c = steel;
      b.set(x, y, z, c, z > 8 ? MAT_SATIN : 0);
    }
  }

  for (const x of [3, 32]) {
    b.fillBox(x, 10, 10, x + 7, 45, 11, navy)
      .fillBox(x + 1, 13, 12, x + 7, 43, 12, ceramic, MAT_SATIN)
      .fillBox(x + 2, 14, 13, x + 6, 40, 13, ivory, MAT_SATIN)
      .fillBox(x + 2, 29, 13, x + 6, 34, 13, faction)
      .fillBox(x + 2, 31, 14, x + 6, 32, 14, stripe)
      .fillBox(x + 2, 37, 13, x + 6, 38, 13, cyan, MAT_GLASS, true);
    for (let y = 15; y <= 39; y += 6) b.set(x + 2, y, 14, edge, MAT_SATIN);
  }
  b.fillBox(11, 6, 10, 31, 15, 13, voidBlue).fillBox(13, 7, 13, 29, 12, 14, navy)
    .fillBox(13, 39, 13, 28, 44, 14, bevel, MAT_SATIN)
    .fillBox(16, 41, 15, 25, 44, 15, navy, MAT_GLASS)
    .fillBox(17, 44, 15, 24, 44, 15, cyan, MAT_GLASS, true);
  for (let x = 12; x < 32; x += 3) {
    b.fillBox(x, 6, 13, x + 1, 10, 13, vent, MAT_SATIN, true);
    b.fillBox(x, 11, 14, x + 1, 14, 14, [101, 43, 82], MAT_SATIN);
  }
  for (const x of [10, 32]) {
    b.fillBox(x - 1, 42, 10, x + 1, 48, 12, navy, MAT_SATIN)
      .fillBox(x - 1, 46, 12, x + 1, 47, 13, cyan, MAT_GLASS)
      .set(x, 47, 13, lens, MAT_GLASS);
  }
  const lamp = createVolume(43, 55, 16);
  for (const x of [10, 32]) lamp.fillBox(x - 1, 47, 13, x + 1, 48, 13, [157, 255, 238], MAT_GLASS, true);

  const t = createVolume(31, 34, 25);
  t.fillCylinder(15, 15, 0, 3, 12, navy, MAT_SATIN);
  for (let z = 3; z < 11; z++) for (let y = 1; y <= 31; y++) for (let x = 1; x < 30; x++) {
    const dx = Math.abs(x - 15), dy = Math.abs(y - 16), cut = Math.max(0, z - 6);
    if (dx * .76 + dy * .58 + cut * 1.05 > 15.5 || dx + cut * .75 > 13 || y + cut * .78 > 30) continue;
    let c = z > 8 ? ivory : z > 6 ? ceramic : z > 4 ? bevel : steel;
    if (z > 7 && (x === 9 || x === 10) && y > 5 && y < 23) c = faction;
    if (z > 7 && (x === 11 || x === 12) && y > 6 && y < 23) c = stripe;
    t.set(x,y,z,c,MAT_SATIN);
  }
  t.fillBox(12, 20, 7, 19, 30, 11, voidBlue, MAT_SATIN)
    .fillBox(15, 9, 10, 24, 13, 13, navy, MAT_SATIN)
    .fillBox(16, 9, 14, 24, 12, 14, steel, MAT_SATIN)
    .fillBox(17, 13, 12, 23, 14, 13, lens, MAT_GLASS, true)
    .fillBox(19, 10, 15, 22, 10, 15, bevel, MAT_CHROME)
    .fillBox(6, 18, 8, 8, 22, 10, navy)
    .fillBox(6, 20, 11, 8, 22, 11, lens, MAT_GLASS, true)
    .fillBox(24, 17, 8, 26, 22, 10, navy)
    .fillBox(24, 21, 11, 26, 22, 11, lens, MAT_GLASS, true)
    .fillBox(6, 7, 11, 9, 10, 12, navy)
    .fillBox(7, 8, 12, 8, 9, 20, navy, MAT_SATIN)
    .set(7, 8, 21, cyan, MAT_GLASS, true);
  for (let y = 6; y < 13; y += 2) t.fillBox(22, y, 11, 25, y, 11, vent, MAT_SATIN, true);
  t.fillBox(14, 17, 11, 14, 20, 11, faction).fillBox(15, 18, 11, 18, 19, 11, faction);

  const gun = createVolume(9, 39, 10);
  gun.fillBox(1, 0, 1, 7, 10, 7, navy, MAT_SATIN)
    .fillBox(0, 3, 2, 8, 13, 7, ceramic, MAT_SATIN)
    .fillBox(0, 5, 6, 1, 23, 7, ivory, MAT_SATIN)
    .fillBox(7, 5, 6, 8, 23, 7, ivory, MAT_SATIN)
    .fillBox(1, 11, 2, 7, 31, 5, navy, MAT_SATIN)
    .fillBox(0, 21, 4, 2, 36, 7, steel, MAT_SATIN)
    .fillBox(6, 21, 4, 8, 36, 7, steel, MAT_SATIN)
    .fillBox(1, 24, 8, 2, 36, 8, ceramic, MAT_SATIN)
    .fillBox(6, 24, 8, 7, 36, 8, ceramic, MAT_SATIN)
    .fillBox(0, 33, 2, 2, 37, 7, navy, MAT_SATIN)
    .fillBox(6, 33, 2, 8, 37, 7, navy, MAT_SATIN)
    .fillBox(2, 35, 5, 2, 37, 6, cyan, MAT_GLASS, true)
    .fillBox(6, 35, 5, 6, 37, 6, cyan, MAT_GLASS, true);
  gun.fillBox(3, 10, 6, 5, 31, 7, cyan, MAT_GLASS, true)
    .fillBox(2, 12, 6, 2, 20, 7, navy)
    .fillBox(6, 12, 6, 6, 20, 7, navy)
    .fillBox(0, 7, 4, 1, 13, 5, vent, MAT_SATIN, true)
    .fillBox(7, 7, 4, 8, 13, 5, vent, MAT_SATIN, true)
    .fillBox(0, 28, 4, 1, 31, 6, faction)
    .fillBox(7, 28, 4, 8, 31, 6, faction);
  const tracks: Volume[] = [];
  for (let frame = 0; frame < 12; frame++) {
    const a = createVolume(11, 55, 14);
    for (let z = 0; z < 13; z++) for (let y = 0; y < 55; y++) {
      const q = clamp(y, 7, 47), radius = Math.hypot(y - q, z - 6);
      if (radius > 6.7) continue;
      const path = y < 7 ? 40 + (Math.atan2(z - 6, 7 - y) + Math.PI / 2) * 6 :
        y > 47 ? 100 + (Math.atan2(6 - z, y - 47) + Math.PI / 2) * 6 : z >= 6 ? 59 + y - 7 : 47 - y;
      for (let x = 0; x < 11; x++) {
        if (radius < 4.65 && x < 9) continue;
        const link = Math.floor((path + frame * .3 + Math.abs(x - 5) * .16) % 3.6);
        const c = link === 0 ? voidBlue : link === 1 ? navy : (x === 0 || x === 10) ? bevel : steel;
        a.set(x, y, z, c, link === 2 ? MAT_SATIN : 0);
      }
    }
    for (let y = 8; y <= 48; y += 8) for (let j = -4; j <= 4; j++) for (let z = 1; z < 12; z++) {
      const d = Math.hypot(j, z - 6);
      if (d >= 4.6) continue;
      const shell = d > 3.6 ? navy : d > 2.45 ? steel : d > 1.2 ? bevel : voidBlue;
      a.set(0, y + j, z, shell, MAT_SATIN);
      if (d < 3.5) a.set(1, y + j, z, steel);
      if (d < 1.55 && ((z + frame + y) % 3 !== 0)) a.set(0, y + j, z, cyan, MAT_GLASS, true);
    }
    for (let y = 11; y < 45; y += 11) {
      a.fillBox(0, y, 8, 2, y + 6, 11, navy, MAT_SATIN)
        .fillBox(0, y + 1, 10, 2, y + 5, 12, ceramic, MAT_SATIN)
        .fillBox(0, y + 1, 10, 0, y + 2, 11, stripe)
        .set(0, y + 5, 11, cyan, MAT_GLASS, true);
    }
    tracks.push(a.build({ normals: true }));
  }
  const radar = createVolume(15, 15, 19)
    .fillCylinder(7, 7, 0, 3, 5, navy, MAT_SATIN)
    .fillBox(6, 6, 3, 8, 8, 13, steel, MAT_SATIN)
    .fillCylinder(7, 7, 12, 14, 6, voidBlue, MAT_SATIN)
    .fillCylinder(7, 7, 14, 15, 4, bevel, MAT_CHROME)
    .set(7, 7, 18, cyan, MAT_GLASS, true);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, x = Math.round(7 + Math.cos(a) * 4), y = Math.round(7 + Math.sin(a) * 4);
    radar.set(x, y, 15, i % 2 ? stripe : ceramic, MAT_SATIN);
  }
  const antenna = createVolume(7, 7, 27)
    .fillCylinder(3, 3, 0, 4, 3, navy, MAT_SATIN)
    .fillBox(3, 3, 4, 3, 3, 23, steel, MAT_CHROME)
    .fillBox(2, 2, 22, 4, 4, 24, ceramic, MAT_SATIN)
    .fillSphere(3, 3, 25, 2, cyan, MAT_GLASS, true);
  const fan = createVolume(13, 13, 6)
    .fillCylinder(6, 6, 0, 2, 6, voidBlue, MAT_SATIN)
    .fillCylinder(6, 6, 2, 3, 2, bevel, MAT_CHROME);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    for (let r = 2; r <= 5; r++) {
      const x = Math.round(6 + Math.cos(a) * r), y = Math.round(6 + Math.sin(a) * r);
      fan.fillBox(x - (Math.abs(Math.cos(a)) > .5 ? 1 : 0), y - (Math.abs(Math.sin(a)) > .5 ? 1 : 0), 3,
        x + (Math.abs(Math.cos(a)) > .5 ? 1 : 0), y + (Math.abs(Math.sin(a)) > .5 ? 1 : 0), 4, r === 5 ? cyan : steel, MAT_SATIN);
    }
  }
  const statusLights = [cyan, vent, lens].map((color, i) => {
    const light = createVolume(5, 5, 5);
    light.fillCylinder(2, 2, 0, 2, 2, navy, MAT_SATIN)
      .fillSphere(2, 2, 3, 2, color, MAT_GLASS, true);
    return light.build({ normals: true, name: `status-${i}` });
  });
  const brakeLights = createVolume(31, 4, 5)
    .fillBox(4, 1, 1, 10, 2, 3, [67, 25, 43], MAT_GLASS)
    .fillBox(20, 1, 1, 26, 2, 3, [67, 25, 43], MAT_GLASS)
    .fillBox(5, 1, 2, 9, 2, 3, [255, 62, 54], MAT_GLASS, true)
    .fillBox(21, 1, 2, 25, 2, 3, [255, 62, 54], MAT_GLASS, true);
  return { hull: b.build({ normals: true }), lamps: lamp.build({ normals: true }),
    turret: t.build({ normals: true }), gun: gun.build({ normals: true }), tracks, radar: radar.build({ normals: true }),
    antenna: antenna.build({ normals: true }), fan: fan.build({ normals: true }), statusLights, brakeLights: brakeLights.build({ normals: true }) };
}

export interface VehicleAnimation {
  radarAngle: number;
  antennaPitch: number;
  antennaRoll: number;
  fanAngle: number;
  status: boolean[];
}

export function vehicleAnimation(time: number, speed: number, cooldown: number): VehicleAnimation {
  const cooling = clamp(1 - cooldown / .64);
  return {
    radarAngle: time * .43,
    antennaPitch: Math.sin(time * 1.71 + .4) * .026 + Math.sin(time * .83 + speed * .09) * .014,
    antennaRoll: Math.sin(time * 1.19 + 1.8) * .024 + Math.cos(time * .67 + speed * .11) * .012,
    fanAngle: time * (3.4 + cooling * 17),
    status: [Math.sin(time * 2.71 + .2) > .52, Math.sin(time * 1.83 + 2.1) > .68, Math.sin(time * 3.17 + 4.4) > .74],
  };
}

interface Lobe { x: number; y: number; z: number; rx: number; ry: number; rz: number; tier: number }

function canopy(kind: number, variant: number) {
  const isTree = kind === 0;
  const w = isTree ? 67 : 29;
  const h = isTree ? (variant === 2 ? 85 : 72) : 26;
  const a = createVolume(w, w, h);
  const c = (w - 1) / 2;
  const rng = random(1888 + kind * 10 + variant);
  const bark: RGB[] = [[49, 41, 72], [70, 53, 87], [106, 73, 94], [139, 93, 105]];
  const palette: RGB[][] = [
    [[44, 45, 98], [65, 53, 117], [104, 60, 137], [146, 67, 151], [187, 84, 164], [221, 110, 178], [242, 154, 198], [255, 192, 210]],
    [[19, 53, 79], [23, 78, 91], [30, 102, 91], [42, 133, 87], [58, 158, 85], [81, 180, 90], [126, 201, 101], [183, 217, 115]],
    [[41, 62, 89], [44, 81, 94], [55, 105, 83], [78, 132, 82], [108, 161, 77], [153, 182, 75], [202, 202, 82], [245, 220, 103]],
  ];
  for (let z = 0; z < (isTree ? 48 : 10); z++) {
    const r = isTree ? Math.max(1.4, 3.2 - z * .041) + Math.max(0, 3.5 - z) * .65 : 2;
    const px = c + Math.sin(z * .096) * 1.8, py = c + z * .035;
    for (let y = Math.floor(py - r); y <= py + r; y++) for (let x = Math.floor(px - r); x <= px + r; x++) {
      if (Math.hypot(x - px, y - py) <= r) a.set(x, y, z, bark[clamp((hash(x, y, 45) * 3 + (x < px ? 1 : 0)) | 0, 0, 3)]);
    }
  }

  const lobes: Lobe[] = [];
  const count = isTree ? 26 : 17;
  for (let i = 0; i < count; i++) {
    const theta = i * 2.39996 + rng() * .28;
    const tier = (i / (count - 1));
    const spread = isTree ? variant === 2 ? Math.sin(tier * 2.98) * 18 : (7 + Math.sin(tier * 3.45) * 17) : (3 + Math.sin(tier * 3.2) * 7);
    const x = c + Math.cos(theta) * spread * (.55 + rng() * .45);
    const y = c + Math.sin(theta) * spread * (.50 + rng() * .42);
    const z = isTree ? 27 + tier * (h - 38) + rng() * 5 : 7 + tier * 11 + rng() * 2;
    const r = isTree ? 7 + rng() * 6 + (1 - tier) * 3 : 3.2 + rng() * 3;
    lobes.push({ x, y, z, rx: r, ry: r * (.72 + rng() * .30), rz: r * (.56 + rng() * .20), tier });
    if (isTree && i % 3 === 0) {
      const d = Math.hypot(x - c, y - c, z - 13);
      for (let k = 0; k < d; k += .55) {
        const f = k / d;
        const qx = (c + (x - c) * f) | 0, qy = (c + (y - c) * f) | 0, qz = (13 + (z - 13) * f) | 0;
        a.set(qx, qy, qz, bark[2]);
        if (f < .7) a.set(qx + 1, qy, qz, bark[1]).set(qx, qy, qz + 1, bark[2]);
      }
    }
  }
  const scores = new Float32Array(w * w * h);
  scores.fill(-10);
  for (const l of lobes) {
    for (let z = Math.max(0, Math.floor(l.z - l.rz - 2)); z < Math.min(h, l.z + l.rz + 2); z++) {
      for (let y = Math.max(0, Math.floor(l.y - l.ry - 2)); y < Math.min(w, l.y + l.ry + 2); y++) {
        for (let x = Math.max(0, Math.floor(l.x - l.rx - 2)); x < Math.min(w, l.x + l.rx + 2); x++) {
          const nx = (x - l.x) / l.rx, ny = (y - l.y) / l.ry, nz = (z - l.z) / l.rz;
          const bump = hash(x >> 1, (y >> 1) + (z >> 1) * 19, 501 + variant);
          const fine = hash(x, y + z * 37, 195);
          const d = nx * nx + ny * ny + nz * nz;
          if (d > .86 + bump * .26 + fine * .10) continue;
          const p = x + w * (y + w * z);
          if (1 - d <= scores[p]) continue;
          scores[p] = 1 - d;
          const sun = (-nx * .36 - ny * .26 + nz * .76);
          const light = 2.6 + sun * 2.55 + l.tier * 1.45 + bump * 1.4 + (fine - .5) * 1.8;
          a.set(x, y, z, palette[variant][clamp(light | 0, 0, 7)]);
        }
      }
    }
  }
  return a.build({ normals: true });
}

function outcrop(variant: number) {
  const a = createVolume(39, 33, 27);
  const rng = random(800 + variant);
  const stone: RGB[] = [[43, 52, 94], [57, 65, 112], [76, 80, 129], [95, 96, 142], [121, 116, 161], [149, 135, 174], [184, 159, 189]];
  const lobes: Lobe[] = [];
  for (let i = 0; i < 7; i++) {
    const r = (i === 0 ? 11 : 4 + rng() * 6), x = i === 0 ? 18 : 8 + rng() * 23, y = 6 + rng() * 19;
    lobes.push({ x, y, z: 1 + r * .40, rx: r, ry: r * (.66 + rng() * .24), rz: r * (i === 0 ? 1.35 : .80), tier: rng() });
  }
  for (let z = 0; z < 27; z++) for (let y = 0; y < 33; y++) for (let x = 0; x < 39; x++) {
    for (const o of lobes) {
      const dx = (x - o.x - z * .12) / o.rx, dy = (y - o.y) / o.ry, dz = (z - o.z) / o.rz;
      const d = Math.max(Math.abs(dx), Math.abs(dy) * .94, Math.abs(dz) * .95, (Math.abs(dx) + Math.abs(dy) + Math.max(0, dz) * 1.4) * .56);
      if (d > 1) continue;
      const layer = (z * .65 - x * .26 + y * .11 + 12) | 0;
      const fleck = hash(x, z * 37 + y, variant + 18);
      const vein = layer % 6 === 1 ? 1.2 : layer % 8 === 1 ? -1.5 : 0;
      const face = dz > .65 ? 1.1 : dy > .75 ? -.8 : dx < -.65 ? .7 : 0;
      const shade = 2.5 + o.tier * 1.7 + vein + face + (fleck - .5) * 1.25;
      const moss = z < 7 && hash(x >> 2, y >> 2, 19) > .84;
      a.set(x, y, z, moss ? [82, 156, 100] : stone[clamp(shade | 0, 0, 6)]);
      break;
    }
  }
  return a.build({ normals: true });
}

function crystal(variant: number) {
  const a = createVolume(27, 24, 40);
  const c: RGB[] = [[34, 61, 110], [49, 104, 156], [57, 157, 182], [87, 206, 211],
    [133, 244, 224], [206, 254, 226]];
  const rng = random(410 + variant);
  for (let i = 0; i < 7; i++) {
    const x = 5 + rng() * 17, y = 5 + rng() * 14, h = 8 + rng() * 26, r = 2 + rng() * 2.5;
    for (let z = 0; z < h; z++) for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
      const px = Math.floor(x + z * ((i & 1) ? .135 : -.115) + dx), py = Math.floor(y + dy);
      const side = Math.max(Math.abs(dx), Math.abs(dy), (Math.abs(dx) + Math.abs(dy)) * .69);
      if (side > r * Math.min(1, (h - z) / 5)) continue;
      const f = clamp(Math.floor((dx < -1 ? 2 : 0) + (dy < 0 ? 1 : 0) + z / h * 2 + rng() * 1.1), 0, 5);
      a.set(px, py, z, c[f], MAT_GLASS);
    }
  }
  return a.build({ normals: true });
}

function relay(variant: number) {
  const a = createVolume(29, 25, 32);
  a.fillBox(3, 3, 0, 25, 21, 2, navy).fillBox(5, 4, 3, 23, 20, 4, bevel)
    .fillBox(8, 7, 5, 20, 16, 9, steel, MAT_SATIN)
    .fillBox(9, 8, 10, 19, 15, 11, ceramic)
    .fillBox(10, 15, 7, 18, 17, 9, faction)
    .fillBox(12, 17, 8, 16, 17, 8, cyan, MAT_GLASS);
  if (variant !== 1) {
    a.fillBox(13, 11, 12, 14, 12, 26, navy)
      .fillBox(11, 10, 25, 16, 12, 28, ceramic, MAT_SATIN)
      .fillBox(12, 12, 26, 15, 12, 27, lens, MAT_GLASS);
  }
  for (let x = 9; x < 19; x += 3) a.set(x, 10, 12, vent, MAT_SATIN);
  return a.build({ normals: true });
}

function fern(variant: number) {
  const a = createVolume(35, 35, 18);
  const rng = random(66 + variant);
  const c: RGB[] = [[19, 74, 91], [25, 107, 107], [33, 154, 132], [65, 192, 150], [119, 222, 164]];
  for (let n = 0; n < 8; n++) {
    const theta = n * 2.39996 + rng() * .8, dx = Math.cos(theta), dy = Math.sin(theta);
    const span = 8 + rng() * 7;
    for (let i = 0; i < span; i++) {
      const f = i / span, z = (f * (1 - f) * 42 + f * 3) | 0;
      const x = 17 + dx * i, y = 17 + dy * i;
      a.set(x | 0, y | 0, z, c[4]);
      for (let k = -3; k <= 3; k++) {
        if (Math.abs(k) > Math.sin(f * Math.PI) * 3.65) continue;
        a.set((x - dy * k - dx * Math.abs(k) * .36) | 0, (y + dx * k - dy * Math.abs(k) * .36) | 0,
          Math.max(0,z - 1), c[clamp((4 - Math.abs(k) - (rng() > .65 ? 1 : 0)), 1, 3)]);
      }
    }
  }
  return a.build({ normals: true });
}

function stump(variant: number) {
  const b = createVolume(17,17,13);
  b.fillCylinder(8,8,0,2,6,[50,37,55]).fillCylinder(8,8,3,7,4.7,[71,54,81])
    .fillCylinder(8,8,8,9,4,[123,89,116],MAT_SATIN)
    .fillCylinder(8,8,9,9,2.4,[162,129,114],MAT_SATIN);
  for (let n = 0; n < 8; n++) {
    const a = n * Math.PI / 4 + variant;
    b.set(Math.round(8 + Math.cos(a) * 3.9),Math.round(8 + Math.sin(a) * 3.9),10 + n % 2,[104,76,99]);
  }
  return b.build({normals:true});
}

export interface ScenerySprite { color: Uint32Array; normal: Uint32Array; depth: Float32Array; width: number; height: number; ox: number; oy: number }

export function sceneryModels(view = new Projection()) {
  const sprites: ScenerySprite[] = [];
  for (let kind = 0; kind < 7; kind++) for (let variant = 0; variant < 3; variant++) {
    const vol = kind < 2 ? canopy(kind, variant) : kind === 2 ? outcrop(variant) : kind === 3 ? crystal(variant) : kind === 4 ? relay(variant) : kind === 5 ? fern(variant) : stump(variant);
    const width = vol.w + 4, height = Math.ceil(vol.h * view.lift + vol.l * view.squash) + 7;
    const ox = width >> 1, oy = Math.ceil(vol.h * view.lift + vol.l * view.squash * .5) + 3;
    const s = createStage(width, height);
    s.clearFull();
    const normal = createStage(width, height);
    normal.clearFull();
    const transform = { M: [1, 0, 0, 0, 1, 0, 0, 0, 1] as Mat3,
      bx: -(vol.w - 1) / 2, by: -(vol.l - 1) / 2, bz: 0 };
    const light = makeLight([-.55, -.45, .68], view.squash);
    light.cosE = view.depthY; light.sinE = view.depthZ;
    drawVolumeInverse(s, vol, transform, {
      originX: ox, originY: oy, squash: view.squash, lift: view.lift, light,
      shadeFn: (r, g, b, nx, ny, nz) => {
        const d = clamp(-.46 * nx - .35 * ny + .70 * nz, -1, 1);
        const f = kind === 2 ? .86 + d * .15 : .91 + d * .10;
        return rgba(r * f, g * f + 2, b * f + Math.max(0, -d * 4));
      },
    });
    drawVolumeInverse(normal, vol, transform, {
      originX: ox, originY: oy, squash: view.squash, lift: view.lift, light,
      shadeFn: (_r, _g, _b, nx, ny, nz) => rgba(nx * 127 + 128, ny * 127 + 128, nz * 127 + 128),
    });
    sprites.push({ color: s.buf32, normal: normal.buf32, depth: s.zBuf, width, height, ox, oy });
  }
  return sprites;
}
