import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { cpus } from 'node:os';

const origin = process.env.IRON_URL || 'http://127.0.0.1:4182';
const server = process.env.IRON_URL ? null : spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4182', '--strictPort'], { stdio: 'inherit' });
const probe = process.argv.includes('--probe');
const quick = process.argv.includes('--frames-only') || probe;
const video = process.argv.includes('--video');
const output = probe ? '/tmp/iron-p1-probe' : 'evidence/p1';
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
  await mkdir(output, { recursive: true });
  const run = async (demo, frames, locked = false) => {
    await page.goto(origin + '/?demo=' + demo + '&inspect=1&paused=1');
    await page.waitForFunction(() => window.ironMeadow);
    const states = [];
    for (const [seconds, name] of frames) {
      const state = await page.evaluate(({ seconds, locked, name }) => {
        const game = window.ironMeadow;
        game.seek(seconds);
        if (locked) game.cameraAt(name === '01-daylight' ? 868 : 945, name === '01-daylight' ? 859 : 824, 1);
        return game.state();
      }, { seconds, locked, name });
      if (name === '01-daylight') await page.keyboard.press('h');
      if (name) await page.screenshot({ path: output + '/' + name + '.png' });
      if (name === '01-daylight') await page.keyboard.press('h');
      states.push({ seconds, name, ...state });
      console.log(demo, seconds, name, 'xyz', ...[state.x, state.y, state.z].map(x => x.toFixed(1)), 'hits', state.landHits,
        state.waterHits, state.shoreHits, 'last', state.lastImpact.map(x => x.toFixed(0)).join('/'),
        'hidden', state.occludedChassis, state.vehiclePixels, 'blocked', state.blocked);
    }
    return states;
  };
  const damageFrames = [[0, '01-daylight'], [2.4, '02-before'], [3.32, '03-fireball'], [6.35, '04-crater'],
    [9.05, '05-traverse'], [14.2, '06-overlap'], [18.0, '07-water'], [21.15, '08-shore'],
    [24.12, '09-sunset'], [29.55, '10-night']];
  const ridgeFrames = [[0, '11-valley'], [8, '12-climb'], [13, '13-crest'], [21.4, '14-occluded'],
    [25.1, '15-descent'], [30.4, '16-slope-impact']];
  if (probe) {
    for (const t of [3.1, 3.4, 3.55, 11.6, 12, 12.5, 13.3, 13.6, 16.8, 17.4, 19.7, 20.5, 24.5, 29.9, 33]) damageFrames.push([t, '']);
    for (const t of [3, 5, 10, 11, 12, 14, 15, 16, 18, 19, 20, 21, 24, 25, 27, 29, 33, 38]) ridgeFrames.push([t, '']);
  }
  const route = await run('destruction', damageFrames, true);
  const ridge = await run('verticality', ridgeFrames);
  await writeFile(output + '/checkpoints.json', JSON.stringify({ route, ridge }, null, 2) + '\n');

  if (!quick) {
    const samples = [];
    for (const [demo, times] of [['1', [4, 12, 24]], ['destruction', [4, 9.5, 14.2, 17.5, 20.5, 24.7, 30]]]) {
      await page.goto(origin + '/?demo=' + demo + '&inspect=1');
      await page.waitForFunction(() => window.ironMeadow);
      await page.keyboard.press('F1');
      for (const seconds of times) {
        await page.waitForFunction(t => window.ironMeadow.clock() >= t, seconds * 60, { timeout: 90000 });
        samples.push({ demo, seconds, ...await page.evaluate(() => window.ironMeadow.state()) });
      }
      if (demo === 'destruction') await page.screenshot({ path: output + '/17-telemetry.png' });
    }
    await writeFile(output + '/measurements.json', JSON.stringify({
      cpu: cpus()[0].model, browser: browser.version(), viewport: '1280 × 720', samples, errors,
    }, null, 2) + '\n');
    console.log(samples.map(s => [s.demo, s.seconds, s.fps.toFixed(1), s.p95.toFixed(1)]));
  }
  if (video) {
    await page.goto(origin + '/?demo=destruction&inspect=1');
    await page.waitForFunction(() => window.ironMeadow);
    const base64 = await page.evaluate(async () => {
      const stream = document.querySelector('#world').captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 2400000 });
      const chunks = [];
      recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
      const finished = new Promise((resolve, reject) => {
        recorder.onerror = reject;
        recorder.onstop = async () => {
          const reader = new FileReader();
          reader.onerror = reject;
          reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.readAsDataURL(new Blob(chunks, { type: 'video/webm' }));
        };
      });
      recorder.start();
      await new Promise(resolve => setTimeout(resolve, 33500));
      recorder.stop();
      return finished;
    });
    await writeFile(output + '/destruction.webm', Buffer.from(base64, 'base64'));
  }
  if (errors.length) throw new Error(errors.join('\n'));
} finally {
  await browser?.close();
  server?.kill();
}
