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

const FIRE = [0xff332449, 0xff432467, 0xff432aa4, 0xff354ee1, 0xff3c89ff, 0xff5ec5ff, 0xffaef2ff, 0xffe6ffff];
const SMOKE = [0xff39233e, 0xff4a3150, 0xff625172, 0xff76607d, 0xff9f7b95, 0xffb49aaa];
const NIGHT_SMOKE = [0xff29203b, 0xff3d2c54, 0xff524375, 0xff704a88, 0xff936797, 0xffb293ad];
const SPLASH = [0xff805833, 0xffab7f36, 0xffceac42, 0xffe5d662, 0xffe7ed98, 0xffecf9cc, 0xfffaffed];
const MUZZLE = [0xff95625c, 0xffce893c, 0xfff0b045, 0xfff5df62, 0xfff6f7a5, 0xfff9ffee, 0xffffffff];
const EARTH = [0xff45354a, 0xff684e70, 0xff6d6098, 0xffa085b0, 0xff65536c];

export class ImpactPainter {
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

  private fire(b: Blast, scale: number, night: number) {
    const t = b.age, fadeSmoke = clamp((3.72 - t) / 1.08);
    if (t > .12) {
      const move = t * (14 - t * 1.6);
      for (let i = 0; i < 13; i++) {
        const a = i * 2.39996 + b.seed, n = hash(i, b.seed | 0);
        const radial = (5 + n * 16) * Math.min(1.75, t * 2.2);
        const lift = (t * (13 + n * 11) + (i % 4) * 5 + 2) * scale;
        const r = (5 + n * 9 + t * 2.0) * scale * (1 - clamp((t - 1.4) * .17, 0, .30));
        this.mass(b.x + Math.cos(a) * radial + move * .64, b.y + Math.sin(a) * radial + move * .35 - Math.max(0, 12 - t * 9),
          b.z + lift, r, r * (.83 + n * .36), night > .30 ? NIGHT_SMOKE : SMOKE,
          .46 - t * .11 + Math.max(0, .48 - lift * .008) * Math.max(0, 1 - t * .9),
          b.seed + i * 57, fadeSmoke * clamp((t - .23) * 5.2), 1);
      }
    }
    if (t < 1.07) {
      const grow = clamp((t + .025) * 5.2);
      const heat = clamp(1.1 - t * .91);
      for (let i = 0; i < 13; i++) {
        const a = i * 2.39996 + b.seed, n = hash(i, b.seed | 0, 73);
        const radial = (i < 9 ? 4 + 22 * n : 1 + n * 5) * (grow + t * .21) * scale;
        const lift = (i < 9 ? 6 + n * 17 + 12 * t : 16 + (i - 9) * 9 + t * 17) * grow * scale;
        const r = (7 + n * 8 + Math.sin(t * 11 + i) * 1.8) * grow * (1.13 - t * .39) * scale;
        this.mass(b.x + Math.cos(a) * radial, b.y + Math.sin(a) * radial, b.z + lift,
          r, r * (i > 8 ? 1.17 : .88), FIRE, heat - n * .33, b.seed + i * 41, clamp((1.13 - t) * 3.3), 0);
      }
      if (t < .45) {
        this.mass(b.x - 3, b.y + 6, b.z + (5 + t * 36) * scale,
          (9 + grow * 11) * scale, (8 + grow * 9) * scale, FIRE, 1.7 - t * 2.2, b.seed, 1, 0);
      }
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
        if (r > .91 + grain * .102 || (opacity < 1 && hash(fx >> 1, fy >> 1, (seed | 0) + 71) > opacity)) continue;
        const face = Math.sqrt(1 - r);
        const depth = rootDepth + face * wr * .75;
        const i = row + px;
        if (depth <= zBuf[i]) continue;
        const rim = r > .82 ? .78 : r > .64 ? .30 : 0;
        const stripe = ((fx >> 2) + (fy >> 2) * 3) & 3;
        const relay = style === 1 ? (.21 - u * .24 - v * .34 + face * .27 + heat * .47) :
          style === 2 ? (.37 - u * .13 - v * .29 + face * .35 + heat * .19) :
            (.11 - u * .12 - v * .12 + face * .42 + heat * .38);
        let band = clamp(((relay + (grain - .48) * .14 + (stripe === 1 ? .055 : 0) - rim * .39) *
          palette.length) | 0, 0, palette.length - 1);
        if (rim > .2 && palette === FIRE) {
          const inside = FIRE.indexOf(buf32[i]);
          if (inside >= 0) band = Math.max(band, inside - 1);
        }
        buf32[i] = palette[band];
        zBuf[i] = depth;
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
        const muzzle = p[i + 11] < 0;
        if (seed > .45 && age > .07) this.mass(x, y, z, (1.5 + age * 4 + seed * 2) * (muzzle ? .7 : 1),
          1.5 + age * 3, muzzle ? SMOKE : EARTH, muzzle ? .61 - age * .43 : .36, seed * 999,
          clamp((1 - age / life) * .91), 1);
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

export function emissiveBounce(c: number, flash: number, wet: boolean) {
  const k = flash * .009;
  const r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255;
  return rgba(r + (255 - r) * k * (wet ? .56 : 1), g + (255 - g) * k * (wet ? .82 : .64),
    b + (255 - b) * k * (wet ? .85 : .29));
}
