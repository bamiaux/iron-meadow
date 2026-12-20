import { cpus, platform, release, totalmem } from 'node:os';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = process.env.IRON_HONAMI_URL ?? 'http://127.0.0.1:5173';
const output = 'evidence/honami/measurements.json';
const scenarios = [
  { name: 'rotor-hover', start: 22, duration: 5 },
  { name: 'departure', start: 28, duration: 7 },
];
const repetitions = 3;
const rate = 60;

const stats = values => {
  const sorted = values.slice().sort((a, b) => a - b);
  const percentile = q => sorted[Math.ceil(sorted.length * q) - 1] ?? 0;
  return {
    count: values.length,
    p50: percentile(.5), p95: percentile(.95), p99: percentile(.99),
    mean: values.reduce((sum, value) => sum + value, 0) / (values.length || 1),
  };
};

const launch = { headless: true };
if (process.env.IRON_CHROMIUM) launch.executablePath = process.env.IRON_CHROMIUM;
const browser = await chromium.launch(launch);
const results = [];

try {
  for (const control of [true, false]) {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 2 });
    const url = new URL('/', origin);
    url.searchParams.set('renderer', 'ply2d');
    url.searchParams.set('scene', 'honami');
    url.searchParams.set('inspect', '1');
    url.searchParams.set('paused', '1');
    if (control) url.searchParams.set('control', 'wind');
    await page.goto(url.href);
    await page.waitForFunction(() => window.ironMeadow?.honami);
    for (const scenario of scenarios) {
      await page.evaluate(({ start, duration, rate }) => window.ironMeadow.honami.benchmark(start, duration, rate), {
        start: scenario.start, duration: Math.min(1, scenario.duration), rate,
      });
      const runs = [];
      for (let repetition = 0; repetition < repetitions; repetition++) {
        runs.push(await page.evaluate(({ start, duration, rate }) => window.ironMeadow.honami.benchmark(start, duration, rate), {
          start: scenario.start, duration: scenario.duration, rate,
        }));
      }
      for (const key of ['frameMs', 'renderMs', 'vegetationMs']) {
        if (runs.some(run => run[key].some(value => !Number.isFinite(value)))) {
          throw new Error(`${scenario.name} produced a non-finite ${key} sample`);
        }
      }
      const frameMs = runs.flatMap(run => run.frameMs);
      const renderMs = runs.flatMap(run => run.renderMs);
      const vegetationMs = runs.flatMap(run => run.vegetationMs);
      results.push({
        name: scenario.name, control, startSeconds: scenario.start,
        durationSeconds: scenario.duration, rate, repetitions,
        frames: frameMs.length, frame: stats(frameMs), render: stats(renderMs), vegetation: stats(vegetationMs),
        grass: runs.at(-1).grass, activeTufts: runs.at(-1).activeTufts,
        maxResidual: runs.at(-1).maxResidual, finite: runs.every(run => run.finite),
        simulationTick: runs.at(-1).simulationTick,
        raw: { frameMs, renderMs, vegetationMs },
      });
    }
    await page.close();
  }
  await mkdir('evidence/honami', { recursive: true });
  await writeFile(output, JSON.stringify({
    measuredAt: new Date().toISOString(),
    environment: {
      browser: browser.version(), platform: platform(), release: release(),
      cpu: cpus()[0]?.model ?? 'unknown', logicalCores: cpus().length,
      totalMemoryBytes: totalmem(), viewport: { width: 640, height: 360, deviceScaleFactor: 1 },
      deviceScaleFactor: 2, logicalOutput: { width: 640, height: 360 }, seed: 9720, renderer: 'ply2d CPU raster',
      camera: { x: 530, y: 1400, zoom: 1 },
    },
    methodology: 'Three repeated deterministic samples per scene. Each sample advances the fixed 60 Hz visual clock from the listed start, then records every update plus CPU render at the same seed and camera. Each scene is warmed once for one simulated second. The gameplay simulation remains at tick zero.',
    results,
  }, null, 2) + '\n');
  console.log(JSON.stringify(results.map(({ name, control, frame, render, vegetation, grass }) => ({
    name, control, frames: frame.count,
    frameP50P95: [frame.p50, frame.p95],
    renderP50P95: [render.p50, render.p95],
    vegetationP50P95: [vegetation.p50, vegetation.p95], grass,
  })), null, 2));
} finally {
  await browser.close();
}
