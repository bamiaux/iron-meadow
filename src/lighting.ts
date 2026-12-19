import { makeLight, MAT_CHROME, MAT_GLASS, MAT_SATIN } from 'ply2d';
import type { Light } from 'ply2d';
import { clamp, mix, rgba, SQUASH, TAU } from './math';
import type { RGB } from './math';
import { groundPalette } from './world';

export const LIGHT_NAMES = ['Sunny afternoon', 'Golden hour', 'Moonlit night'] as const;
export const LIGHT_CLOCK = ['14:35', '18:52', '23:16'] as const;
const PRESETS = [
  { azimuth: 221, elevation: 48, red: 1.05, green: 1.10, blue: 1.07, key: .23, fill: 8, shadow: .94 },
  { azimuth: 243, elevation: 21, red: 1.28, green: 1.03, blue: .88, key: .27, fill: 9, shadow: 1.12 },
  { azimuth: 308, elevation: 37, red: .39, green: .51, blue: .94, key: .16, fill: 8, shadow: .62 },
];

export const LEAF_COLORS: RGB[] = [
  [32, 99, 83], [36, 115, 82], [44, 127, 82], [56, 144, 83], [73, 157, 82],
  [95, 176, 78], [126, 190, 75], [156, 201, 79], [192, 213, 82], [229, 218, 91],
  [238, 103, 169], [157, 113, 233], [255, 203, 86],
  [246, 226, 179],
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
  blastLight = 0;
  blastX = 0;
  blastY = 0;
  blastZ = 1;
  charge = 1;
  groundBounce = 0;
  warmBounce = 0;
  energyBounce = 0;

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
        const shadow = clamp((22 - j) / 23);
        const sun = clamp((j - 15) / 30);
        const vegetation = palette === LEAF_COLORS || i < 24;
        const wet = palette !== LEAF_COLORS && i >= 56 && i < 96;
        const mineral = palette !== LEAF_COLORS && i >= 144;
        const sky = shadow * (wet ? 15 : mineral ? 19 : vegetation ? 13 : 17);
        const warm = sun * (1 - this.night) * (vegetation ? 10 : wet ? 2 : 8);
        table[i * 64 + j] = rgba(r * this.red * (f - shadow * .055) + this.fill + warm + beam * (r * .68 + 42),
          g * this.green * (f * .93 + .07) + this.fill + sky * (vegetation ? .50 : .22) + beam * (g * .59 + 31),
          b * this.blue * (f * .76 + .24) + this.fill + sky + 2 + beam * 18);
      }
    }
  }

  shade = (r: number, g: number, b: number, nx: number, ny: number, nz: number, mat: number, emission: number, l: Light) => {
    if (emission) {
      if (r > 200 && g < 185) return rgba(241 + (1 - this.charge) * 14, 114 + (1 - this.charge) * 83, 63);
      const charge = .76 + this.charge * .24;
      return rgba(r * charge + (this.headlights ? 23 : 8), g * charge + 13, b * charge + 22);
    }
    const ndl = (nx * l.lx + ny * l.ly + nz * l.lz) * this.normalScale;
    const ndh = (nx * l.hx + ny * l.hy + nz * l.hz) * this.normalScale;
    const spec = mat === MAT_CHROME ? Math.max(0, ndh - .76) * 101 :
      mat === MAT_GLASS ? Math.max(0, ndh - .73) * 78 : mat === MAT_SATIN ? Math.max(0, ndh - .77) * 41 : 0;
    const f = .82 + (ndl > .55 ? 1 : ndl > .20 ? .55 : ndl > -.25 ? .06 : -.55) * this.key - this.vehicleShade;
    const flash = this.blastLight * Math.max(.08,
      (nx * this.blastX + ny * this.blastY + nz * this.blastZ) * this.normalScale) * .74;
    const up = clamp(nz * this.normalScale * .5 + .5);
    const under = 1 - up;
    const shade = clamp(.6 - ndl);
    const red = (r * f + spec * 1.25) * this.red + this.fill + under * this.warmBounce * 21;
    const green = (g * (f * .94 + .06) + spec * 1.23) * this.green + this.fill +
      under * (this.groundBounce * 24 + this.warmBounce * 8) + shade * this.energyBounce * 13;
    const blue = (b * (f * .71 + .29) + spec * 1.33) * this.blue + this.fill + 7 +
      up * shade * 13 + shade * this.energyBounce * 25;
    return rgba(red + (255 - red) * flash, green + (255 - green) * flash * .73, blue + (255 - blue) * flash * .39);
  };
}
