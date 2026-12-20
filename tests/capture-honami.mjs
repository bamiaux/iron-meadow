import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const origin = process.env.IRON_HONAMI_URL ?? 'http://127.0.0.1:5173';
const output = 'evidence/honami';
const scenes = [
  { name: 'control-23', seconds: 23, control: true },
  { name: 'control-28', seconds: 28, control: true },
  { name: 'control-30', seconds: 30, control: true },
  { name: 'control-35', seconds: 35, control: true },
  { name: 'control-44', seconds: 44, control: true },
  { name: 'honami-12', seconds: 12 },
  { name: 'honami-23', seconds: 23 },
  { name: 'honami-28', seconds: 28 },
  { name: 'honami-30', seconds: 30 },
  { name: 'honami-35', seconds: 35 },
  { name: 'honami-44', seconds: 44 },
];

await mkdir(output, { recursive: true });
const launch = { headless: true };
if (process.env.IRON_CHROMIUM) launch.executablePath = process.env.IRON_CHROMIUM;
const browser = await chromium.launch(launch);
const page = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
const captures = [];

try {
  for (const scene of scenes) {
    const url = new URL('/', origin);
    url.searchParams.set('renderer', 'ply2d');
    url.searchParams.set('scene', 'honami');
    url.searchParams.set('inspect', '1');
    url.searchParams.set('paused', '1');
    if (scene.control) url.searchParams.set('control', 'wind');
    await page.goto(url.href);
    await page.waitForFunction(() => window.ironMeadow?.honami);
    const state = await page.evaluate(seconds => {
      window.ironMeadow.honami.seek(seconds);
      const current = window.ironMeadow.state();
      return {
        renderer: current.renderer, scene: current.scene, seed: current.seed,
        grassDensity: current.grassDensity,
        camera: current.camera, width: current.width, height: current.height,
        simulationTick: current.tick, visualTick: current.visualTick,
        visualTime: current.visualTime, grass: current.metrics.grass,
      };
    }, scene.seconds);
    const file = `${scene.name}.png`;
    const path = join(output, file);
    await page.screenshot({ path, scale: 'css' });
    captures.push({
      ...scene, file, ...state,
      sha256: createHash('sha256').update(await readFile(path)).digest('hex'),
    });
  }
  await writeFile(join(output, 'captures.json'), JSON.stringify({
    capturedOn: new Date().toISOString(), browser: browser.version(),
    viewportCss: { width: 640, height: 360 }, deviceScaleFactor: 1,
    capture: 'PNG screenshots at 640 x 360 with the scene HUD hidden.',
    seed: 9720, renderer: 'ply2d CPU raster', camera: { x: 530, y: 1400, zoom: 1 }, captures,
  }, null, 2) + '\n');
} finally {
  await browser.close();
}
