import type { Stage } from 'ply2d';
import type { Blast, Destruction } from './destruction';
import { DROPLET, DUST_PUFF, EMBER, FRAGMENT_STRIDE, SHOT_STRIDE, SOIL_CHIP } from './destruction';
import { clamp, hash, mix, rgba, sine } from './math';

interface View {
  stage: Stage; width: number; height: number; scale: number;
  projectX(x: number): number;
  projectY(y: number, z: number): number;
  depth(y: number, z: number): number;
}

const FIRE = [rgba(38,15,28), rgba(90,19,32), rgba(159,29,39), rgba(221,54,30),
  rgba(249,97,30), rgba(255,154,45), rgba(255,200,77), rgba(255,237,137), rgba(255,253,216)];
const SMOKE = [rgba(9,11,18), rgba(20,23,35), rgba(34,39,56), rgba(65,73,90), rgba(105,115,131)];
const SPLASH = [0xff805833, 0xffab7f36, 0xffceac42, 0xffe5d662, 0xffe7ed98, 0xffecf9cc, 0xfffaffed];
const MUZZLE = [0xff95625c, 0xffce893c, 0xfff0b045, 0xfff5df62, 0xfff6f7a5, 0xfff9ffee, 0xffffffff];

export class ImpactPainter {
  private smoke = new Float32Array(210 * 210);
  private coal = new Float32Array(210 * 210);
  private smokeDepth = new Float32Array(210 * 210);
  private fireDepth = new Float32Array(210 * 210);
  private x0 = 0;
  private y0 = 0;
  private cols = 0;
  private rows = 0;
  private sampling = 1;

  constructor(private readonly view: View) {}

  draw(fx: Destruction, alpha: number, night: number) {
    for (const blast of fx.blasts) {
      if (blast.age < 0) continue;
      if (blast.muzzle) this.muzzle(blast);
      else {
        if (blast.water || blast.shore) this.splash(blast);
        if (!blast.water || blast.shore) this.fire(blast, blast.water ? .69 : 1, night);
      }
    }
    const s = fx.shots;
    for (let i = 0; i < s.length; i += SHOT_STRIDE) {
      if (!s[i]) continue;
      const x = mix(s[i + 11], s[i + 8], alpha), y = mix(s[i + 12], s[i + 9], alpha), z = mix(s[i + 13], s[i + 10], alpha);
      const sx = this.view.projectX(x), sy = this.view.projectY(y,z), depth = this.view.depth(y,z);
      const vx = s[i + 5] - s[i + 2], vy = s[i + 6] - s[i + 3], n = 1 / Math.hypot(vx, vy);
      for (let k = 18; k >= 0; k--) {
        const d = k * 1.7, px = this.view.projectX(x - vx * n * d), py = this.view.projectY(y - vy * n * d,z - d * .10);
        this.pixel(px, py, depth - d * .82, k < 5 ? 0xffc7fffa : k < 11 ? 0xffe7ca55 : 0xffb06944);
        if (k < 9) this.pixel(px, py + 1, depth - d * .82, k < 3 ? 0xfff7ffef : 0xffdaa02f);
      }
      this.pixel(sx, sy - 1, depth + 2, 0xfffcffff);
      this.pixel(sx + 1, sy, depth + 1, 0xfffcffff);
      this.pixel(sx - 1, sy, depth + 1, 0xffedffac);
    }
    this.fragments(fx.fragments);
  }

  private muzzle(b: Blast) {
    const t = b.age;
    if (t > .15) return;
    const c = Math.cos(b.direction), s = Math.sin(b.direction), e = 1 - t / .15;
    for (let i = 0; i < 6; i++) {
      const d = i * 3.8 + t * 76;
      const pos = (i % 3 - 1) * (1.3 + i * .48);
      this.mass(b.x + c * d - s * pos, b.y + s * d + c * pos, b.z + (i % 2 - .3) * i * .52,
        (8.2 - i * .65) * e + 1, (5.8 - i * .5) * e + 1, MUZZLE, .85, b.seed + i, 1, 0);
    }
  }

  private fire(blast: Blast, size: number, night: number) {
    const { view } = this, age = blast.age, scale = view.scale * size;
    const baseX = view.projectX(blast.x), baseY = view.projectY(blast.y,blast.z);
    const spread = 48 + age * 10, lift = 73 + age * 25;
    this.x0 = Math.max(0, Math.floor(baseX - scale * spread));
    this.y0 = Math.max(0, Math.floor(baseY - scale * lift));
    this.sampling = Math.max(1, Math.floor(view.scale * .86));
    this.cols = Math.ceil((Math.min(view.width,baseX + scale * (spread + 28)) - this.x0) / this.sampling);
    this.rows = Math.ceil((Math.min(view.height,baseY + scale * 26) - this.y0) / this.sampling);
    if (this.cols < 1 || this.rows < 1) return;
    const area = this.cols * this.rows;
    if (area > this.smoke.length) {
      this.smoke = new Float32Array(area); this.coal = new Float32Array(area);
      this.smokeDepth = new Float32Array(area); this.fireDepth = new Float32Array(area);
    }
    this.smoke.fill(0,0,area); this.coal.fill(0,0,area);
    this.smokeDepth.fill(-1e9,0,area); this.fireDepth.fill(-1e9,0,area);
    const growth = Math.pow(clamp((age + .012) * 4.65), .62);
    const airflow = .55 + Math.sin(blast.seed) * .32;
    const drift = age * (7.5 + age * 3.0) * airflow;
    const breakup = clamp((age - 1.77) / 3.1);
    const vapor = clamp((age - .085) * 5.2) * (1 - breakup * .87);
    if (vapor > 0) {
      for (let layer = 0; layer < 4; layer++) {
        const f = layer / 3, curl = Math.sin(age * 1.28 + f * 3.9 + blast.seed) * (3 + age * 2.7);
        this.density(this.smoke,this.smokeDepth,blast.x + (drift * (.45 + f * .64) + curl) * size,
          blast.y + (f * drift * .31 - 4.5) * size, blast.z + (5 + f * 32 + age * (6 + f * 10)) * size,
          (8 + f * 6 + age * 1.2) * size, (12 + f * 5 + age * 1.4) * size,
          vapor * (.59 - breakup * .27), blast.seed + layer * 91);
      }
      for (let i = 0; i < 10; i++) {
        const seed = hash(i, blast.seed | 0, 11), a = i * 2.39996 + blast.seed + age * (.71 + seed * .26);
        const layer = (i % 5) / 4, reach = (8 + 14 * seed) * (growth + age * .096);
        const loft = growth * (8 + layer * 24) + age * (7 + layer * 11);
        const roll = Math.sin(age * 2.1 + i * .73) * (3 + age * 2);
        this.density(this.smoke,this.smokeDepth, blast.x + (Math.cos(a) * reach + drift + roll) * size,
          blast.y + (Math.sin(a) * reach + drift * .31 - 7) * size, blast.z + loft * size,
          (8 + layer * 7 + seed * 5 + age * 1.7) * size, (9 + seed * 7 + age * 2.6) * size,
          vapor * (1.01 + seed * .32 - breakup * layer * .42), blast.seed + i * 41);
      }
    }
    if (age < 1.58) {
      const burning = clamp((1.57 - age) * 1.6);
      for (let i = 0; i < 9; i++) {
        const n = hash(i,blast.seed | 0,72), a = i * 2.39996 + blast.seed;
        const outward = (4 + n * 17) * growth, height = (5 + n * 17 + (i % 3) * 6) * growth;
        this.density(this.coal,this.fireDepth,blast.x + (Math.cos(a) * outward + drift * .27) * size,
          blast.y + (Math.sin(a) * outward + 2.5) * size,blast.z + (height + age * 6) * size,
          (7 + n * 9) * growth * size,(7 + n * 15) * growth * size,burning * (1.15 + n * .31),
          blast.seed + i * 32);
      }
    }
    const { stage: { buf32, zBuf }, width, height } = view;
    const ignition = clamp((.61 - age) * 2.26);
    for (let y = 0; y < this.rows; y++) for (let x = 0; x < this.cols; x++) {
      const i = y * this.cols + x;
      const density = this.smoke[i], flame = this.coal[i];
      if (density < .17 && flame < .20) continue;
      const wx = x * this.sampling + this.x0, wy = y * this.sampling + this.y0;
      const grain = sine[(x * 109 + y * 62 + Math.round(age * 247) + (blast.seed | 0)) & 2047];
      const driftPattern = sine[(x * 42 - y * 54 + Math.round(age * 439)) & 2047];
      const d = density - breakup * (.20 + grain * .19 + driftPattern * .12);
      const smokeOn = d > .17;
      const fireOn = flame > .20;
      const gz = this.smokeDepth[i], fz = this.fireDepth[i];
      const edgeX = (x > 0 ? this.smoke[i - 1] : 0) - (x + 1 < this.cols ? this.smoke[i + 1] : 0);
      const edgeY = (y > 0 ? this.smoke[i - this.cols] : 0) - (y + 1 < this.rows ? this.smoke[i + this.cols] : 0);
      const edgeLight = clamp(.38 + edgeX * .73 + edgeY * .91 + grain * .14);
      const smokeBand = clamp(Math.floor(edgeLight * 4.4 + (1 - clamp(d)) * .90 - night * .39), 0, 4);
      const fireBand = clamp(Math.floor(1.0 + ignition * 4.2 + clamp(flame * .44) * (2.9 + ignition) +
        grain * .53 + driftPattern * .32),0,8);
      const amber = smokeOn ? mixColor(SMOKE[smokeBand], FIRE[Math.min(4,fireBand)], clamp(flame * .39) *
        (fireOn && fz > gz - 11 ? .62 : .21)) : 0;
      const fireFront = fireOn && (!smokeOn || fz >= gz - (5 + ignition * 11) * scale || flame > d * 1.45);
      const ink = fireFront ? FIRE[fireBand] : amber;
      const z = fireFront ? fz : gz;
      const opacity = fireFront ? clamp(flame * 1.84) : clamp(d * 1.35 - .03) * (1 - breakup * .74);
      if (opacity <= .05) continue;
      for (let py = wy; py < Math.min(height,wy + this.sampling); py++) for (let px = wx; px < Math.min(width,wx + this.sampling); px++) {
        const j = px + py * width;
        if (z <= zBuf[j]) continue;
        buf32[j] = mixColor(buf32[j],ink,opacity);
        if (opacity >= .78) {
          zBuf[j] = z; view.stage.idBuf[j] = 6 << 7; view.stage.emiBuf[j] = fireFront ? 1 : 0;
        }
      }
    }
  }

  private density(buffer: Float32Array, depths: Float32Array, x: number, y: number, z: number,
    rx: number, ry: number, weight: number, phase: number) {
    const wx = rx * this.view.scale / this.sampling, wy = ry * this.view.scale / this.sampling;
    const sx = (this.view.projectX(x) - this.x0) / this.sampling, sy = (this.view.projectY(y,z) - this.y0) / this.sampling;
    const minX = Math.max(0,Math.floor(sx - wx * 1.22)), maxX = Math.min(this.cols - 1,Math.ceil(sx + wx * 1.22));
    const minY = Math.max(0,Math.floor(sy - wy * 1.22)), maxY = Math.min(this.rows - 1,Math.ceil(sy + wy * 1.22));
    const depth = this.view.depth(y,z);
    for (let j = minY; j <= maxY; j++) for (let i = minX; i <= maxX; i++) {
      const u = (i - sx) / wx, v = (j - sy) / wy, r = u * u + v * v;
      const folded = sine[((u * 720 + v * 553 + phase) | 0) & 2047] * .18 +
        sine[((v * 1344 - u * 976 + phase * .71) | 0) & 2047] * .11;
      const fill = 1 - r + folded;
      if (fill <= 0) continue;
      const k = j * this.cols + i;
      buffer[k] += fill * fill * weight;
      if (fill > .17) depths[k] = Math.max(depths[k],depth + Math.min(1,fill) * rx * this.view.scale * .56);
    }
  }

  private splash(b: Blast) {
    const t = b.age, size = b.shore ? .79 : 1;
    if (t > 1.38) return;
    const pulse = Math.max(0, Math.sin(Math.min(1, t / 1.17) * Math.PI));
    const s = this.view.scale;
    const rise = (12 + pulse * 69) * size;
    const lean = (b.seed % 2 < 1 ? -1 : 1) * (3 + t * 10);
    const sx = this.view.projectX(b.x), sy = this.view.projectY(b.y, b.z + .8);
    const d = this.view.depth(b.y, b.z) + 4;
    for (let py = 0; py < rise * s; py++) {
      const along = py / (rise * s);
      const shift = along * along * lean * s + sine[(along * 1600 + 420) | 0] * along * s * 3;
      const span = (3 + 9 * Math.sin(along * Math.PI * .83) + (1 - along) ** 4 * (10 + 16 * t)) *
        (1 - along * .55) * pulse * size * s;
      for (let px = -Math.ceil(span) - 1; px <= span + 1; px++) {
        const edge = Math.abs(px) / Math.max(1,span);
        const tooth = hash((px / s + 90) | 0, (py / s * .55) | 0, b.seed | 0);
        if (edge > .82 + tooth * .27 || (along > .76 && tooth < .22)) continue;
        const ripple = sine[(py * 23 + Math.abs(px) * 92 + t * 712) & 2047];
        const shade = clamp((4.8 + ripple * .65 + Math.max(.1, -px / Math.max(1,span)) - edge * 2.82 +
          tooth * .95 + (along > .74 ? 1 : 0)) | 0, 0, SPLASH.length - 1);
        this.pixel(sx + shift + px, sy - py, d + Math.max(0, 1 - edge) * span * .50, SPLASH[shade]);
      }
    }
    const crown = Math.sin(t * 3.9) * size;
    if (crown > 0) {
      for (let j = 0; j < 5; j++) {
        const a = j * 2.39996 + b.seed, n = hash(j, b.seed | 0, 51);
        const spread = 12 + n * 12 + t * 31;
        for (let k = 1; k < 15; k++) {
          const f = k / 15;
          const x = b.x + Math.cos(a) * spread * f, y = b.y + Math.sin(a) * spread * f;
          const z = b.z + (.4 + Math.sin(Math.PI * f) * (7 + n * 12)) * crown;
          const px = this.view.projectX(x), py = this.view.projectY(y,z), depth = this.view.depth(y,z) + 2.7;
          if ((j + (k >> 1)) % 5 !== 0) this.pixel(px, py, depth, SPLASH[n > .48 ? 6 : 4]);
          if (f < .72) this.pixel(px - 1, py + 1, depth - .1, SPLASH[3]);
        }
      }
    }
  }

  private mass(x: number, y: number, z: number, rx: number, ry: number, palette: number[],
    heat: number, seed: number, opacity: number, style: number) {
    const { width, height, scale, stage: { buf32, zBuf } } = this.view;
    const sx = this.view.projectX(x), sy = this.view.projectY(y,z);
    const wr = rx * scale, hr = ry * scale;
    if (wr < .6 || hr < .6) return;
    const left = Math.max(0, Math.ceil(sx - wr)), right = Math.min(width - 1, Math.floor(sx + wr));
    const top = Math.max(0, Math.ceil(sy - hr)), bottom = Math.min(height - 1, Math.floor(sy + hr));
    const rootDepth = this.view.depth(y,z);
    for (let py = top; py <= bottom; py++) {
      const v = (py - sy) / hr, vv = v * v;
      const row = py * width;
      for (let px = left; px <= right; px++) {
        const u = (px - sx) / wr;
        const lump = sine[(Math.round((u * 4.9 + v * 3.8) * 326) + (seed | 0)) & 2047];
        const r = Math.max(0, u * u + vv + lump * (style === 1 ? .085 : .039));
        const fx = ((px - sx) / Math.max(1, scale) + 99) | 0, fy = ((py - sy) / Math.max(1, scale) + 99) | 0;
        const grain = hash(fx >> 1, fy >> 1, seed | 0);
        if (r > .91 + grain * .102) continue;
        const face = Math.sqrt(1 - r);
        const depth = rootDepth + face * wr * .75;
        const i = row + px;
        if (depth <= zBuf[i]) continue;
        const rim = r > .82 ? .78 : r > .64 ? .30 : 0;
        const stripe = ((fx >> 2) + (fy >> 2) * 3) & 3;
        const relay = style === 1 ? (.21 - u * .24 - v * .34 + face * .27 + heat * .47) :
          style === 2 ? (.37 - u * .13 - v * .29 + face * .35 + heat * .19) :
            (.11 - u * .12 - v * .12 + face * .42 + heat * .38);
        const band = clamp(((relay + (grain - .48) * .14 + (stripe === 1 ? .055 : 0) - rim * .39) *
          palette.length) | 0, 0, palette.length - 1);
        buf32[i] = opacity < 1 ? mixColor(buf32[i],palette[band],opacity) : palette[band];
        if (opacity >= .75) zBuf[i] = depth;
      }
    }
  }

  private fragments(p: Float32Array) {
    const { scale } = this.view;
    for (let i = 0; i < p.length; i += FRAGMENT_STRIDE) {
      const life = p[i + 7];
      if (!life) continue;
      const x = p[i], y = p[i + 1], z = p[i + 2], age = p[i + 6], kind = p[i + 8], seed = p[i + 9];
      const sx = this.view.projectX(x), sy = this.view.projectY(y,z), depth = this.view.depth(y,z);
      if (kind === DUST_PUFF) {
        if (p[i + 11] < 0 && seed > .54 && age > .09) this.mass(x, y, z, 1.2 + age * 2 + seed * 2,
          1 + age * 2, SMOKE, .42 - age * .29, seed * 999, clamp((1 - age / life) * .65), 1);
        continue;
      }
      if (kind === SOIL_CHIP) {
        const r = Math.max(1, (seed * seed * 3.6 + .6) * scale);
        const a = p[i + 10], dx = Math.cos(a) * r, dy = Math.sin(a) * r;
        const distance = Math.ceil(r);
        for (let oy = -distance; oy <= distance; oy++) for (let ox = -distance; ox <= distance; ox++) {
          const u = ox * dx + oy * dy, v = oy * dx - ox * dy;
          if (Math.abs(u) > r * (r + .2) || Math.abs(v) > r * (r * .62 + .2)) continue;
          this.pixel(sx + ox, sy + oy, depth + .85, u < 0 ? 0xff8f72a1 : v < 0 ? 0xff5a4868 : 0xff3e3556);
        }
      } else {
        const col = kind === DROPLET ? seed > .62 ? 0xffeafaac : 0xffcecb58 :
          kind === EMBER ? seed > .5 ? 0xffb6fbff : 0xff428dff : seed > .5 ? 0xff55ddba : 0xff47a881;
        this.pixel(sx, sy, depth + 1, col);
        if (seed > .45) this.pixel(sx + (seed > .8 ? 1 : 0), sy + 1, depth + .8, col);
        if (kind === DROPLET && seed > .75) this.pixel(sx, sy - 1, depth + 1.1, 0xffeffffc);
      }
    }
  }

  private pixel(sx: number, sy: number, depth: number, c: number) {
    const x = Math.floor(sx), y = Math.floor(sy);
    const { width, height, stage: { buf32, zBuf } } = this.view;
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = y * width + x;
    if (depth <= zBuf[i]) return;
    buf32[i] = c; zBuf[i] = depth;
  }
}

function mixColor(from: number, to: number, alpha: number) {
  return rgba(mix(from & 255,to & 255,alpha),mix((from >>> 8) & 255,(to >>> 8) & 255,alpha),
    mix((from >>> 16) & 255,(to >>> 16) & 255,alpha));
}

export function emissiveBounce(c: number, flash: number, wet: boolean) {
  const k = flash * .009;
  const r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255;
  return rgba(r + (255 - r) * k * (wet ? .56 : 1), g + (255 - g) * k * (wet ? .82 : .64),
    b + (255 - b) * k * (wet ? .85 : .29));
}
