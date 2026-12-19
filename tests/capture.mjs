import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { availableParallelism, cpus } from 'node:os';

const origin = process.env.IRON_URL || 'http://127.0.0.1:4181';
const server = process.env.IRON_URL ? null : spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4181', '--strictPort'], { stdio: 'inherit' });
const frames = [[0, '01-field'], [4.6, '02-grass'], [8.8, '03-turn'], [12.5, '04-river-entry'],
  [14.15, '05-crossing'], [16.12, '06-muddy-bank'], [18.6, '07-wet-tracks'], [23.9, '08-golden-hour'], [29.9, '09-headlights']];
const changes = [];
const errors = [];
let browser;
try {
  for (let i = 0; i < 80; i++) {
    if (await fetch(origin).then(r => r.ok).catch(() => false)) break;
    await new Promise(resolve => setTimeout(resolve, 125));
  }
  browser = await chromium.launch({ executablePath: process.env.IRON_CHROMIUM });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await mkdir('evidence', { recursive: true });
  await page.goto(origin + '/?demo=1&inspect=1&paused=1');
  await page.waitForFunction(() => window.ironMeadow);
  for (const [seconds, name] of frames) {
    const state = await page.evaluate(s => window.ironMeadow.seek(s), seconds);
    changes.push({ seconds, name, ...state });
    if (seconds === 0) await page.keyboard.press('h');
    await page.screenshot({ path: 'evidence/' + name + '.png' });
    if (seconds === 0) await page.keyboard.press('h');
    console.log(name, 'x/y', state.x.toFixed(1), state.y.toFixed(1), 'surface', state.surface,
      'wave', state.waveEnergy.toFixed(1), 'spray', state.spray, 'grass', state.metrics.grass, 'headlight pixels', state.litPixels);
  }
  await page.evaluate(() => window.ironMeadow.seek(4.6));
  await page.keyboard.press('F2');
  await page.screenshot({ path: 'evidence/11-grass-effects-off.png' });
  if (!process.argv.includes('--frames-only')) {
    await page.goto(origin + '/?demo=1&inspect=1');
    await page.waitForFunction(() => window.ironMeadow);
    await page.keyboard.press('F1');
    const samples = [];
    for (const tick of [240, 480, 720, 900, 1140, 1440, 1740]) {
      await page.waitForFunction(t => window.ironMeadow.state().tick >= t, tick, { timeout: 90000 });
      samples.push(await page.evaluate(() => window.ironMeadow.state()));
    }
    await page.screenshot({ path: 'evidence/10-telemetry.png' });
    const qualities = [];
    for (const width of [960, 384]) {
      await page.keyboard.press('F3');
      await page.waitForFunction(w => window.ironMeadow.state().width === w, width);
      await page.waitForTimeout(4750);
      qualities.push(await page.evaluate(() => window.ironMeadow.state()));
    }
    const performance = { cpu: cpus()[0].model, logicalCpus: availableParallelism(), browser: browser.version(),
      viewport: '1280 × 720', samples, qualities, errors };
    await writeFile('evidence/measurements.json', JSON.stringify(performance, null, 2) + '\n');
    console.log(JSON.stringify(samples.map(s => ({ tick: s.tick, fps: s.fps, p50: s.p50, p95: s.p95, grass: s.metrics.grass }))));
  }
  if (errors.length) throw new Error(errors.join('\n'));
  await writeFile('evidence/demo-checkpoints.json', JSON.stringify(changes.map(({metrics, simTime, ...s}) => ({...s, visibleGrass: metrics.grass, simTime})), null, 2) + '\n');
} finally {
  await browser?.close();
  server?.kill();
}
