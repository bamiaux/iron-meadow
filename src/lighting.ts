import { makeLight, MAT_CHROME, MAT_GLASS, MAT_SATIN } from 'ply2d';
import type { Light } from 'ply2d';
import { clamp, mix, rgba, SQUASH, TAU } from './math';
import type { RGB } from './math';
import { groundPalette } from './world';

export const LIGHT_NAMES = ['Sunny afternoon', 'Golden hour', 'Moonlit night'] as const;
export const LIGHT_CLOCK = ['14:35', '18:52', '23:16'] as const;
const PRESETS = [
  { azimuth: 221, elevation: 48, red: 1.12, green: 1.10, blue: .96, key: .23, fill: 8, shadow: .94 },
  { azimuth: 243, elevation: 21, red: 1.32, green: .98, blue: .70, key: .27, fill: 9, shadow: 1.12 },
  { azimuth: 308, elevation: 37, red: .34, green: .48, blue: .74, key: .16, fill: 8, shadow: .62 },
];

export const LEAF_COLORS: RGB[] = [
  [58, 91, 56], [70, 104, 57], [79, 111, 58], [91, 118, 60], [103, 127, 62],
  [117, 137, 67], [132, 145, 71], [147, 151, 77], [163, 159, 83], [179, 167, 91],
  [226, 211, 138], [162, 134, 174], [231, 173, 78],
];

export class Lighting {
  readonly ground = new Uint32Array(groundPalette.length * 64);
  readonly leaves = new Uint32Array(LEAF_COLORS.length * 64);
  readonly light: Light = makeLight([-.52, -.40, .75], SQUASH);
  private previous = -1;
  manualAzimuth: number | null = null;
  manualElevation: number | null = null;
  azimuth = 221;
  elevation = 48;
  red = 1;
  green = 1;
  blue = 1;
  key = .23;
  fill = 8;
  sx = 0;
  sy = 0;
  shadow = .94;
  night = 0;
  headlights = false;
  normalScale = 1;
  vehicleShade = 0;

  update(state: number) {
    const value = Math.round(clamp(state, 0, 2) * 120) / 120;
    const i = Math.floor(value), t = value - i;
    const a = PRESETS[i], b = PRESETS[Math.min(2, i + 1)];
    const azimuth = this.manualAzimuth ?? mix(a.azimuth, b.azimuth, t);
    const elevation = this.manualElevation ?? mix(a.elevation, b.elevation, t);
    if (this.previous === value && azimuth === this.azimuth && elevation === this.elevation) return;
    this.previous = value;
    this.azimuth = azimuth; this.elevation = elevation;
    const az = azimuth * TAU / 360, el = elevation * TAU / 360;
    this.red = mix(a.red, b.red, t); this.green = mix(a.green, b.green, t); this.blue = mix(a.blue, b.blue, t);
    this.fill = mix(a.fill, b.fill, t); this.key = mix(a.key, b.key, t); this.shadow = mix(a.shadow, b.shadow, t);
    this.night = Math.max(0, value - 1);
    const dx = Math.cos(az), dy = Math.sin(az);
    this.sx = -dx / Math.tan(el); this.sy = -dy / Math.tan(el);
    const light = this.light;
    light.lx = dx * Math.cos(el); light.ly = dy * Math.cos(el); light.lz = Math.sin(el);
    const hx = light.lx, hy = light.ly + light.cosE, hz = light.lz + light.sinE;
    const d = Math.hypot(hx, hy, hz);
    light.hx = hx / d; light.hy = hy / d; light.hz = hz / d;
    this.build(groundPalette, this.ground);
    this.build(LEAF_COLORS, this.leaves);
  }

  private build(palette: RGB[], table: Uint32Array) {
    for (let i = 0; i < palette.length; i++) {
      const [r, g, b] = palette[i];
      for (let j = 0; j < 64; j++) {
        const f = j < 33 ? .48 + j * .031 : 1.47;
        const beam = Math.max(0, j - 32) / 31;
        table[i * 64 + j] = rgba(r * this.red * f + this.fill + beam * (r * .68 + 42),
          g * this.green * (f * .93 + .07) + this.fill + beam * (g * .59 + 31),
          b * this.blue * (f * .76 + .24) + this.fill + 2 + beam * 18);
      }
    }
  }

  shade = (r: number, g: number, b: number, nx: number, ny: number, nz: number, mat: number, emission: number, l: Light) => {
    if (emission && this.headlights) return rgba(255, 242, 174);
    const ndl = (nx * l.lx + ny * l.ly + nz * l.lz) * this.normalScale;
    const ndh = (nx * l.hx + ny * l.hy + nz * l.hz) * this.normalScale;
    const spec = mat === MAT_CHROME ? Math.max(0, ndh - .76) * 101 :
      mat === MAT_GLASS ? Math.max(0, ndh - .73) * 78 : mat === MAT_SATIN ? Math.max(0, ndh - .77) * 41 : 0;
    const f = .82 + (ndl > .55 ? 1 : ndl > .20 ? .55 : ndl > -.25 ? .06 : -.55) * this.key - this.vehicleShade;
    return rgba((r * f + spec) * this.red + this.fill,
      (g * (f * .94 + .06) + spec) * this.green + this.fill,
      (b * (f * .76 + .24) + spec) * this.blue + this.fill + 3);
  };
}
