import { createStage, createVolume, drawVolumeInverse, makeLight, MAT_CHROME, MAT_GLASS, MAT_SATIN } from 'ply2d';
import type { Mat3, Volume } from 'ply2d';
import { clamp, hash, random, rgba, SQUASH } from './math';
import type { RGB } from './math';

const steel: RGB = [92, 113, 101];
const armor: RGB = [128, 145, 118];
const top: RGB = [160, 169, 132];
const edge: RGB = [197, 194, 146];
const dark: RGB = [59, 76, 72];
const black: RGB = [34, 48, 47];
const pale: RGB = [229, 220, 166];
const ochre: RGB = [188, 108, 57];
const rubber: RGB = [45, 54, 51];

export function vehicleModels() {
  const b = createVolume(37, 53, 18);
  for (let z = 2; z <= 13; z++) {
    for (let y = 2; y <= 50; y++) {
      const cut = Math.max(0, 7 - y, y - 45);
      const inset = (z < 5 ? 7 - z : z > 9 ? z - 10 : 0) + cut;
      if (y > 43 + (12 - z) * .85 || y < 3 + Math.max(0, z - 10)) continue;
      for (let x = 4 + Math.max(0, inset); x <= 32 - Math.max(0, inset); x++) {
        const c = z === 13 ? top : z <= 4 ? black : z < 9 ? dark : y >= 41 ? armor : steel;
        b.set(x, y, z, c, z > 8 ? MAT_SATIN : 0);
      }
    }
  }
  for (const x of [1, 31]) {
    b.fillBox(x, 6, 8, x + 4, 45, 9, dark)
      .fillBox(x, 9, 10, x + 4, 43, 10, armor)
      .fillBox(x, 11, 11, x + 1, 41, 11, edge)
      .fillBox(x, 15, 11, x + 4, 16, 11, ochre)
      .fillBox(x, 18, 11, x + 4, 19, 11, pale);
    for (let y = 22; y <= 43; y += 7) b.fillBox(x + 1, y, 11, x + 2, y, 11, dark);
  }
  b.fillBox(7, 7, 14, 28, 17, 14, dark)
    .fillBox(9, 9, 14, 26, 15, 14, steel)
    .fillBox(11, 35, 14, 24, 41, 14, armor)
    .fillBox(13, 36, 15, 23, 40, 15, steel, MAT_SATIN)
    .fillBox(13, 37, 16, 21, 38, 16, black, MAT_GLASS)
    .fillBox(15, 38, 16, 18, 38, 16, [106, 157, 151], MAT_GLASS)
    .fillBox(6, 5, 11, 10, 9, 15, dark)
    .fillBox(26, 5, 11, 30, 9, 15, dark)
    .fillBox(7, 5, 15, 9, 7, 15, black)
    .fillBox(27, 5, 15, 29, 7, 15, black)
    .fillBox(4, 10, 12, 9, 16, 14, [111, 106, 74])
    .fillBox(5, 10, 15, 9, 16, 15, [156, 142, 92])
    .fillBox(27, 10, 12, 32, 16, 14, [111, 106, 74])
    .fillBox(27, 10, 15, 31, 16, 15, [156, 142, 92]);
  for (let y = 8; y <= 16; y += 2) b.fillBox(11, y, 15, 25, y, 15, black);
  for (let x = 10; x <= 26; x += 16) {
    b.fillBox(x, 44, 11, x + 2, 45, 13, black)
      .set(x + 1, 44, 14, edge).set(x + 1, 46, 12, pale, MAT_GLASS)
      .set(x + 1, 4, 9, [160, 69, 49], MAT_GLASS);
  }
  for (let x = 10; x <= 26; x += 4) b.set(x, 42, 13, edge);

  const lamps = createVolume(37, 53, 18);
  for (const x of [11, 27]) lamps.set(x, 46, 12, [255, 232, 153], MAT_GLASS, true)
    .set(x, 45, 13, [255, 224, 142], MAT_GLASS, true);

  const t = createVolume(27, 32, 29);
  t.fillCylinder(13, 14, 0, 2, 10, black);
  for (let z = 3; z < 12; z++) {
    for (let y = 2; y < 29; y++) {
      for (let x = 2; x < 25; x++) {
        const dx = Math.abs(x - 13), dy = Math.abs(y - 14);
        if (dx + dy * .48 + Math.max(0, z - 7) * .82 > 14.5 || dy + (z > 7 ? (z - 7) * .76 : 0) > 13) continue;
        const c = z >= 10 ? top : z >= 7 ? armor : z >= 5 ? steel : dark;
        t.set(x, y, z, c, MAT_SATIN);
      }
    }
  }
  t.fillBox(3, 5, 6, 7, 14, 9, [120, 115, 77])
    .fillBox(4, 6, 10, 6, 13, 10, [173, 151, 94])
    .fillBox(8, 24, 7, 18, 29, 10, dark)
    .fillBox(9, 25, 10, 17, 28, 11, armor, MAT_SATIN)
    .fillCylinder(17, 13, 11, 12, 4, dark)
    .fillCylinder(17, 13, 13, 14, 3.4, edge, MAT_SATIN)
    .fillCylinder(17, 13, 15, 15, 2.45, armor, MAT_SATIN)
    .fillBox(16, 13, 16, 18, 13, 16, dark)
    .fillBox(6, 14, 10, 9, 16, 12, black, MAT_GLASS)
    .fillBox(6, 16, 12, 9, 16, 12, [111, 153, 143], MAT_GLASS)
    .fillBox(6, 7, 11, 7, 8, 14, dark)
    .fillBox(6, 7, 15, 6, 7, 25, [75, 88, 74])
    .fillBox(5, 7, 24, 5, 7, 26, [126, 128, 94])
    .set(5, 7, 27, ochre);
  const number = ['0110111', '0010101', '0010111', '0010001', '0110111'];
  for (let y = 0; y < number.length; y++) {
    for (let x = 0; x < number[y].length; x++) {
      if (number[y][x] === '1') t.set(8 + x, 20 - y, 12, pale);
    }
  }
  t.fillBox(21, 12, 10, 22, 17, 10, ochre).fillBox(21, 18, 10, 22, 19, 10, pale);

  const gun = createVolume(9, 39, 9);
  for (let y = 0; y < 37; y++) {
    const radius = y < 6 ? 3.5 : y < 11 ? 2.55 : y < 31 ? 1.65 : y < 34 ? 2.5 : 3.05;
    for (let x = 0; x < 9; x++) for (let z = 0; z < 9; z++) {
      const d = Math.hypot(x - 4, z - 4);
      if (d > radius || (y > 34 && d < 1.6)) continue;
      const c = y === 35 || y === 36 ? dark : y === 12 || y === 30 ? edge : y === 31 ? ochre : z > 4 ? armor : steel;
      gun.set(x, y, z, c, MAT_SATIN);
    }
  }
  gun.set(4, 34, 4, black);

  const tracks: Volume[] = [];
  const frames = 12;
  for (let frame = 0; frame < frames; frame++) {
    const a = createVolume(9, 53, 12);
    for (let z = 0; z < 11; z++) for (let y = 0; y < 53; y++) {
      const nearest = clamp(y, 6, 46);
      const rad = Math.hypot(y - nearest, z - 5);
      if (rad > 5.7) continue;
      const path = y < 6 ? 40 + (Math.atan2(z - 5, 6 - y) + Math.PI / 2) * 5 :
        y > 46 ? 96 + (Math.atan2(5 - z, y - 46) + Math.PI / 2) * 5 : z >= 5 ? 56 + y - 6 : 46 - y;
      const link = Math.floor(((path + frame * .3) % 3.6 + 3.6) % 3.6);
      for (let x = 0; x < 9; x++) {
        if (rad < 3.8 && x < 8) continue;
        const c = link === 0 ? black : link === 1 ? rubber : (x === 0 || x === 8) ? steel : dark;
        a.set(x, y, z, c, link === 2 ? MAT_SATIN : 0);
      }
    }
    for (let y = 7; y < 49; y += 8) for (let j = -4; j <= 4; j++) for (let z = 1; z < 10; z++) {
      const d = Math.hypot(j, z - 5);
      if (d >= 4.25) continue;
      a.set(0, y + j, z, d > 3.3 ? [31, 41, 40] : d > 2.1 ? [94, 103, 85] : d > 1.1 ? [131, 135, 101] : black, MAT_SATIN);
      if (d < 3.5) a.set(1, y + j, z, steel);
      if (d < 1.45 && ((z + frame + y) % 3 !== 0)) a.set(0, y + j, z, edge, MAT_CHROME);
    }
    tracks.push(a.build({ normals: true }));
  }
  return { hull: b.build({ normals: true }), lamps: lamps.build({ normals: true }),
    turret: t.build({ normals: true }), gun: gun.build({ normals: true }), tracks };
}

interface Lobe { x: number; y: number; z: number; rx: number; ry: number; rz: number; tier: number }

function canopy(kind: number, variant: number) {
  const isTree = kind === 0;
  const w = isTree ? 67 : 29;
  const h = isTree ? (variant === 2 ? 85 : 72) : 26;
  const a = createVolume(w, w, h);
  const c = (w - 1) / 2;
  const rng = random(1888 + kind * 10 + variant);
  const bark: RGB[] = [[59, 65, 53], [84, 79, 57], [107, 92, 65], [121, 104, 74]];
  const palette: RGB[][] = [
    [[42, 72, 53], [56, 88, 57], [70, 105, 61], [89, 119, 62], [116, 135, 70], [141, 148, 79], [166, 157, 87], [183, 166, 97]],
    [[38, 64, 53], [49, 79, 57], [60, 94, 63], [77, 109, 66], [96, 123, 69], [117, 137, 73], [144, 151, 82], [161, 163, 91]],
    [[49, 73, 55], [63, 86, 56], [82, 100, 58], [103, 113, 60], [124, 129, 63], [150, 143, 68], [174, 155, 76], [192, 166, 91]],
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
  const stone: RGB[] = [[72, 79, 72], [85, 92, 83], [106, 110, 97], [127, 131, 115], [148, 149, 125], [166, 163, 136], [186, 178, 149]];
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
      a.set(x, y, z, moss ? [101, 116, 74] : stone[clamp(shade | 0, 0, 6)]);
      break;
    }
  }
  return a.build({ normals: true });
}

export interface ScenerySprite { color: Uint32Array; normal: Uint32Array; depth: Float32Array; width: number; height: number; ox: number; oy: number }

export function sceneryModels() {
  const sprites: ScenerySprite[] = [];
  for (let kind = 0; kind < 3; kind++) for (let variant = 0; variant < 3; variant++) {
    const vol = kind === 2 ? outcrop(variant) : canopy(kind, variant);
    const width = vol.w + 4, height = vol.h + Math.ceil(vol.l * SQUASH) + 6;
    const ox = width >> 1, oy = vol.h + Math.ceil(vol.l * SQUASH * .5) + 2;
    const s = createStage(width, height);
    s.clearFull();
    const normal = createStage(width, height);
    normal.clearFull();
    const transform = { M: [1, 0, 0, 0, 1, 0, 0, 0, 1] as Mat3,
      bx: -(vol.w - 1) / 2, by: -(vol.l - 1) / 2, bz: 0 };
    const light = makeLight([-.55, -.45, .68], SQUASH);
    drawVolumeInverse(s, vol, transform, {
      originX: ox, originY: oy, squash: SQUASH, light,
      shadeFn: (r, g, b, nx, ny, nz) => {
        const d = clamp(-.46 * nx - .35 * ny + .70 * nz, -1, 1);
        const f = kind === 2 ? .86 + d * .15 : .91 + d * .10;
        return rgba(r * f, g * f + 2, b * f + Math.max(0, -d * 4));
      },
    });
    drawVolumeInverse(normal, vol, transform, {
      originX: ox, originY: oy, squash: SQUASH, light,
      shadeFn: (_r, _g, _b, nx, ny, nz) => rgba(nx * 127 + 128, ny * 127 + 128, nz * 127 + 128),
    });
    sprites.push({ color: s.buf32, normal: normal.buf32, depth: s.zBuf, width, height, ox, oy });
  }
  return sprites;
}
