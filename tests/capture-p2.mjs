import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { cpus } from 'node:os';

const origin = process.env.IRON_URL || 'http://127.0.0.1:4183';
const server = process.env.IRON_URL ? null : spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4183', '--strictPort'], { stdio: 'inherit' });
const probe = process.argv.includes('--probe');
const quick = probe || process.argv.includes('--frames-only');
const video = process.argv.includes('--video');
const videoOnly = process.argv.includes('--video-only');
const benchmarkOnly = process.argv.includes('--benchmark-only');
const route = process.argv.find(arg => arg.startsWith('--route='))?.split('=')[1];
const root = probe ? '/tmp/iron-p2-probe' : 'evidence/p2';
const errors = [];
let browser;
try {
  for (let i = 0; i < 80; i++) {
    if (await fetch(origin).then(r => r.ok).catch(() => false)) break;
    await new Promise(resolve => setTimeout(resolve,125));
  }
  await mkdir(root, {recursive:true});
  browser = await chromium.launch({ executablePath: process.env.IRON_CHROMIUM, args: ['--enable-precise-memory-info'] });
  const page = await browser.newPage({ viewport: { width:1280, height:720 } });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  async function load(demo, paused = false) {
    await page.goto(origin + '/?demo=' + demo + '&inspect=1' + (paused ? '&paused=1' : ''));
    await page.waitForFunction(() => window.ironMeadow);
  }

  if (!videoOnly && !benchmarkOnly) {
    await load('polish',true);
    const frames = [[0,'01-daylight'], [3.1,'02-idle-wind'],[7.4,'03-grass-parting'],[10.0,'04-two-trails'],
      [13.5,'05-recovery'],[17.45,'06-mud-pivot'],[23.1,'07-rock-contact'],[26.35,'08-tree-contact'],
      [28.85,'09-cliff-contact'],[31.25,'10-slope-shadow'],[36.55,'11-cannon-traverse'],[40.98,'12-ignition'],
      [41.28,'13-fire'], [42.85,'14-charcoal-smoke'],[46.25,'15-dissipated'],[48.19,'16-night-fire']];
    const checkpoints = [];
    for (const [seconds,name] of frames) {
      const state = await page.evaluate(t => {
        const game = window.ironMeadow;
        game.seek(t);
        if (t === 0) game.cameraAt(868,859,1);
        return game.state();
      },seconds);
      checkpoints.push({seconds,name,...state});
      if (seconds === 0) await page.keyboard.press('h');
      await page.screenshot({path:root + '/' + name + '.png'});
      if (seconds === 0) await page.keyboard.press('h');
      console.log(name, 'xy',Math.round(state.x),Math.round(state.y),'z',state.z.toFixed(1), 'blocked',
        state.blocked,'edits',state.landHits,'particles',state.impactParticles,'rut',state.rutRevision);
    }
    if (probe) {
      await load('verticality',true);
      for (let t = 10; t <= 33; t += .75) {
        const s = await page.evaluate(t => window.ironMeadow.seek(t), t);
        console.log('ridge',t,Math.round(s.x),Math.round(s.y),s.z.toFixed(1),s.speed.toFixed(1),
          s.blocked,'hide',s.occludedChassis, s.vehiclePixels, 'hit', s.landHits, s.sceneryHits, s.lastImpact.map(Math.round));
      }
    }
    await writeFile(root + '/checkpoints.json',JSON.stringify(checkpoints,null,2) + '\n');

  }
  if (!quick && !videoOnly) {
      const live = [];
      const cdp = await page.context().newCDPSession(page);
      for (const demo of route ? [route] : ['1','polish']) {
        await load(demo);
        await page.keyboard.press('F1');
        const times = demo === '1' ? [5,13,22] : [5,10,17,22,29,35,41.25,43,48.55];
        for (const t of times) {
          await page.waitForFunction(t => window.ironMeadow.clock() >= t,t * 60,{timeout:85000});
          live.push({demo,time:t,...await page.evaluate(() => window.ironMeadow.state()), heap:await cdp.send('Runtime.getHeapUsage')});
        }
      }
      if (route !== '1') await page.screenshot({path:root + '/17-telemetry.png'});
      await writeFile(root + (route === '1' ? '/measurements-driving.json' : '/measurements.json'),JSON.stringify({browser:browser.version(),cpu:cpus()[0].model,
        viewport:'1280 × 720', live, errors},null,2) + '\n');
      console.log(live.map(s=>[s.demo,s.time,s.fps.toFixed(1),s.p95.toFixed(1),s.metrics.render.toFixed(1),s.memory]));
  }

  if (video || videoOnly) {
    await load('polish');
    const data = await page.evaluate(async () => {
      const canvas = document.getElementById('world');
      const stream = canvas.captureStream(60);
      const recorder = new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:3200000});
      const chunks = [];
      recorder.ondataavailable = ({data}) => { if (data.size) chunks.push(data); };
      const finished = new Promise((resolve,reject) => {
        recorder.onerror = reject;
        recorder.onstop = () => {
          const reader = new FileReader();
          reader.onerror = reject;
          reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.readAsDataURL(new Blob(chunks,{type:'video/webm'}));
        };
      });
      recorder.start();
      await new Promise(resolve => {
        const check = () => window.ironMeadow.clock() >= 53 * 60 ? resolve() : requestAnimationFrame(check);
        check();
      });
      recorder.stop();
      return finished;
    });
    await writeFile(root + '/polish.webm', Buffer.from(data,'base64'));
    console.log('Gameplay video saved');
  }
  if (errors.length) throw new Error(errors.join('\n'));
} finally {
  await browser?.close();
  server?.kill();
}
