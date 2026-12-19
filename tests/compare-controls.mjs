import { chromium } from '@playwright/test';
import { cpus } from 'node:os';
import { writeFile } from 'node:fs/promises';

const runs = [
  { name: 'P2', commit: '6e7517b', origin: process.env.IRON_P2_URL || 'http://127.0.0.1:4186' },
  { name: 'P3', commit: process.env.IRON_P3_COMMIT || '40751ee', origin: process.env.IRON_P3_URL || 'http://127.0.0.1:4173' },
];
const browser = await chromium.launch({ executablePath: process.env.IRON_CHROMIUM });
const samples = [];

async function state(page) { return page.evaluate(() => window.ironMeadow.state()); }

try {
  for (const run of runs) for (let repetition = 0; repetition < 5; repetition++) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(`${run.origin}/?renderer=ply2d&inspect=1`);
    await page.waitForFunction(() => window.ironMeadow && document.querySelector('#loading')?.hidden);
    await page.evaluate(() => {
      window.__p3KeyTimes = new Map();
      window.__p3Tap = null;
      window.addEventListener('keydown', event => {
        if (event.key.toLowerCase() === 'd' && !event.repeat) window.__p3KeyTimes.set('down', event.timeStamp);
      });
      window.addEventListener('keyup', event => {
        if (event.key.toLowerCase() === 'd') {
          window.__p3KeyTimes.set('up', event.timeStamp);
          window.__p3Tap = window.ironMeadow.state();
        }
      });
    });
    const start = await state(page);
    await page.keyboard.down('d');
    await page.waitForTimeout(100);
    await page.keyboard.up('d');
    const { tap, tapDurationMs } = await page.evaluate(() => ({
      tap: window.__p3Tap,
      tapDurationMs: window.__p3KeyTimes.get('up') - window.__p3KeyTimes.get('down'),
    }));
    const release = await state(page);
    const stopStarted = Date.now();
    let stopped = release;
    while (Date.now() - stopStarted < 2000) {
      await page.waitForTimeout(10);
      stopped = await state(page);
      if (Math.abs(stopped.speed) < .5) break;
    }
    const afterStop = Date.now();
    await page.keyboard.down('d');
    await page.waitForTimeout(300);
    const beforeReverse = await state(page);
    await page.keyboard.up('d');
    const reverseStarted = Date.now();
    await page.keyboard.down('a');
    let reversed = beforeReverse;
    while (Date.now() - reverseStarted < 2000) {
      await page.waitForTimeout(10);
      reversed = await state(page);
      if (reversed.speed < 0) break;
    }
    await page.keyboard.up('a');
    samples.push({ renderer: run.name, commit: run.commit, repetition, browser: browser.version(),
      tapDurationMs, ticksHeld: tap.tick - start.tick,
      tapDx: tap.x - start.x, tapDy: tap.y - start.y, tapSpeed: tap.speed,
      releaseSpeed: release.speed, stopMs: afterStop - stopStarted,
      stopDistance: Math.hypot(stopped.x - release.x, stopped.y - release.y),
      reverseStartSpeed: beforeReverse.speed, reverseMs: Date.now() - reverseStarted, reverseSpeed: reversed.speed });
    await page.close();
  }
} finally {
  await browser.close();
}

const summarize = name => {
  const rows = samples.filter(sample => sample.renderer === name);
  const mean = key => rows.reduce((total, row) => total + row[key], 0) / rows.length;
  return { renderer: name, repetitions: rows.length, meanTapDurationMs: mean('tapDurationMs'), meanTapTicks: mean('ticksHeld'),
    meanTapDx: mean('tapDx'), meanTapSpeed: mean('tapSpeed'),
    meanStopMs: mean('stopMs'), meanStopDistance: mean('stopDistance'), meanReverseMs: mean('reverseMs') };
};
const report = { cpu: cpus()[0].model, viewport: '1280 × 720', keys: { tap: 'D for 100 ms', reversal: 'D for 300 ms, then hold A until signed speed is negative' },
  summaries: [summarize('P2'), summarize('P3')], samples };
await writeFile('evidence/p3/controls-vs-p2.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
