import { chromium } from '@playwright/test';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import { cpus } from 'node:os';
import { join } from 'node:path';

const origin = process.env.IRON_URL || 'http://127.0.0.1:4184';
const server = process.env.IRON_URL ? null : spawn(process.execPath,
  ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4184', '--strictPort'], { stdio: 'inherit' });
const output = 'evidence/p3';
const errors = [];
const backendArgs = process.env.IRON_WEBGPU === 'swiftshader'
  ? ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-features=Vulkan,WebGPUDeveloperFeatures'] : [];
let browser;

try {
  for (let i = 0; i < 80; i++) {
    if (await fetch(origin).then(response => response.ok).catch(() => false)) break;
    await new Promise(resolve => setTimeout(resolve, 125));
  }
  await mkdir(output, { recursive: true });
  browser = await chromium.launch({ executablePath: process.env.IRON_CHROMIUM, args: backendArgs });

  async function open(backend, demo, paused = true) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.setDefaultTimeout(90000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${origin}/?renderer=${backend}&demo=${demo}&inspect=1${paused ? '&paused=1' : ''}`);
    await page.waitForFunction(() => window.ironMeadow);
    const status = await page.locator('#renderer-status').innerText();
    if (backend === 'webgpu' && !status.endsWith('· WebGPU')) throw new Error(`WebGPU was not selected: ${status}`);
    if (backend === 'ply2d' && !status.startsWith('ply2d')) throw new Error(`ply2d was not selected: ${status}`);
    return { page, status };
  }

  async function snapshot(page, backend, name, state) {
    if (backend === 'webgpu') {
      const frame = await page.evaluate(async () => {
        const target = document.createElement('canvas');
        await window.ironMeadow.captureFrame(target);
        return target.toDataURL();
      });
      await page.evaluate(data => {
        const canvas = document.getElementById('world-webgpu');
        const image = document.createElement('img');
        image.id = 'evidence-webgpu-frame';
        image.src = data;
        image.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;image-rendering:pixelated';
        canvas.style.visibility = 'hidden';
        document.getElementById('field').insertBefore(image, document.getElementById('hud'));
      }, frame);
      await page.screenshot({ path: `${output}/${name}-webgpu.png` });
      await page.evaluate(() => {
        document.getElementById('evidence-webgpu-frame')?.remove();
        document.getElementById('world-webgpu').style.visibility = '';
      });
    } else {
      await page.screenshot({ path: `${output}/${name}-ply2d.png` });
    }
    return { backend, name, status: await page.locator('#renderer-status').innerText(), ...state };
  }

  const manifest = { browser: browser.version(), viewport: '1280 × 720', logicalResolution: '640 × 360', seed: 1, captures: [] };
  for (const backend of ['ply2d', 'webgpu']) {
    const { page, status } = await open(backend, 'idle');
    const still = await page.evaluate(() => window.ironMeadow.state());
    manifest.captures.push(await snapshot(page, backend, 'idle-000', { tick: still.tick, camera: still.camera, lighting: still.lighting }));
    const idle = await page.evaluate(() => window.ironMeadow.advance(30));
    manifest.captures.push(await snapshot(page, backend, 'idle-030', { tick: idle.tick, camera: idle.camera, lighting: idle.lighting,
      tank: [idle.x, idle.y, idle.heading], particles: idle.particles, explosions: idle.fired }));
    await page.close();

    for (const scene of [
      { demo: '1', seconds: 15, name: 'ford' },
      { demo: 'verticality', seconds: 13, name: 'ridge' },
    ]) {
      const route = await open(backend, scene.demo);
      let state = await route.page.evaluate(seconds => window.ironMeadow.seek(seconds), scene.seconds);
      if (scene.name === 'ford') await route.page.evaluate(({x,y}) => window.ironMeadow.cameraAt(x + 25,y - 38,1.1), state);
      else await route.page.evaluate(() => window.ironMeadow.cameraAt(797,689,1.08));
      state = await route.page.evaluate(() => window.ironMeadow.state());
      manifest.captures.push(await snapshot(route.page, backend, scene.name, { tick: state.tick, camera: state.camera,
        lighting: state.lighting, tank: [state.x,state.y,state.z], surface: state.surface, blocked: state.blocked }));
      await route.page.close();
    }

    const polish = await open(backend, 'polish');
    for (const scene of [
      { seconds: 36.05, name: 'turret-early' }, { seconds: 36.75, name: 'turret-late' },
      { seconds: 43, name: 'dusk-impact' }, { seconds: 48.19, name: 'night-impact' },
    ]) {
      const state = await polish.page.evaluate(seconds => window.ironMeadow.seek(seconds), scene.seconds);
      await polish.page.evaluate(() => window.ironMeadow.cameraAt(868,859,1));
      const final = await polish.page.evaluate(() => window.ironMeadow.state());
      manifest.captures.push(await snapshot(polish.page, backend, scene.name, { tick: final.tick, camera: final.camera,
        lighting: final.lighting, turret: final.turret, tank: [final.x,final.y,final.z], fired: final.fired,
        fragments: final.impactParticles, requestedTime: scene.seconds }));
    }
    await polish.page.close();
  }

  const capturePairs = new Map();
  for (const capture of manifest.captures) {
    const pair = capturePairs.get(capture.name) || {};
    pair[capture.backend] = capture;
    capturePairs.set(capture.name, pair);
  }
  if (capturePairs.size !== 8 || [...capturePairs.values()].some(pair => !pair.ply2d || !pair.webgpu)) {
    throw new Error('Each scene must have one capture from both renderers');
  }
  const captureState = ({ backend, status, ...state }) => state;
  for (const pair of capturePairs.values()) {
    if (JSON.stringify(captureState(pair.ply2d)) !== JSON.stringify(captureState(pair.webgpu))) {
      throw new Error(`Matched capture state differs for ${pair.ply2d.name}`);
    }
  }

  const videos = [];
  for (const backend of ['ply2d', 'webgpu']) {
    const videoRun = await open(backend, 'idle', backend === 'webgpu');
    const path = `${output}/idle-${backend}-30s.webm`;
    let start, end, wallSeconds, sourceFrames;
    if (backend === 'ply2d') {
      const video = await videoRun.page.evaluate(async () => {
        const canvas = document.getElementById('world');
        const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 1800000 });
        const chunks = [];
        recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
        const finished = new Promise((resolve, reject) => {
          recorder.onerror = reject;
          recorder.onstop = () => {
            const reader = new FileReader();
            reader.onerror = reject;
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.readAsDataURL(new Blob(chunks, { type: 'video/webm' }));
          };
        });
        const start = window.ironMeadow.clock();
        const wallStart = performance.now();
        recorder.start();
        await new Promise(resolve => {
          const check = () => window.ironMeadow.clock() >= start + 1800 ? resolve() : requestAnimationFrame(check);
          check();
        });
        recorder.stop();
        return { data: await finished, start, end: window.ironMeadow.clock(), wallSeconds: (performance.now() - wallStart) / 1000 };
      });
      start = video.start;
      end = video.end;
      wallSeconds = video.wallSeconds;
      await writeFile(path, Buffer.from(video.data, 'base64'));
    } else {
      const frameDirectory = `/tmp/iron-meadow-p3-${process.pid}`;
      await rm(frameDirectory, { recursive: true, force: true });
      await mkdir(frameDirectory, { recursive: true });
      start = await videoRun.page.evaluate(() => window.ironMeadow.clock());
      const wallStart = Date.now();
      const frameCount = 901;
      await videoRun.page.evaluate(() => { window.__p3CaptureCanvas = document.createElement('canvas'); });
      for (let index = 0; index < frameCount; index++) {
        const frame = await videoRun.page.evaluate(async seconds => {
          if (seconds > 0) window.ironMeadow.advance(seconds);
          await window.ironMeadow.captureFrame(window.__p3CaptureCanvas, true);
          return window.__p3CaptureCanvas.toDataURL('image/jpeg', .92).split(',')[1];
        }, index * 30 / (frameCount - 1));
        await writeFile(join(frameDirectory, `frame-${String(index).padStart(6, '0')}.jpg`), Buffer.from(frame, 'base64'));
      }
      end = await videoRun.page.evaluate(() => window.ironMeadow.clock());
      wallSeconds = (Date.now() - wallStart) / 1000;
      sourceFrames = frameCount;
      if (end - start !== 1800) throw new Error(`WebGPU idle capture covered ${end - start} ticks instead of 1800`);
      const captureRate = (frameCount - 1) / 30;
      execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-framerate', captureRate.toFixed(6),
        '-i', join(frameDirectory, 'frame-%06d.jpg'), '-vf', 'fps=30', '-t', '30',
        '-c:v', 'libvpx', '-deadline', 'good', '-cpu-used', '3', '-b:v', '1800k', path], { stdio: 'inherit' });
      await rm(frameDirectory, { recursive: true, force: true });
    }
    videos.push({ backend, status: videoRun.status, startTick: start, endTick: end, wallSeconds, sourceFrames, path });
    await videoRun.page.close();
  }
  manifest.videos = videos;

  const measurements = { browser: browser.version(), cpu: cpus()[0].model, viewport: '1280 × 720', logicalResolution: '640 × 360', runs: [] };
  for (const backend of ['ply2d', 'webgpu']) {
    const run = await open(backend, 'idle', false);
    const page = run.page;
    const cdp = await page.context().newCDPSession(page);
    await page.keyboard.press('F1');
    const start = await page.evaluate(() => window.ironMeadow.state());
    const startHeap = await cdp.send('Runtime.getHeapUsage');
    await page.waitForTimeout(10000);
    const end = await page.evaluate(() => window.ironMeadow.state());
    const heap = await cdp.send('Runtime.getHeapUsage');
    const adapterClass = backend !== 'webgpu' ? null : /swiftshader|llvmpipe|lavapipe|software/i.test(run.status) ? 'software' :
      /nvidia|geforce|amd|radeon|intel|apple|microsoft direct3d12/i.test(run.status) ? 'hardware' : 'unknown';
    measurements.runs.push({ backend, status: run.status, adapterClass, startTick: start.tick, endTick: end.tick,
      elapsedSimulationSeconds: (end.tick - start.tick) / 60, fps: end.fps, frameP50Ms: end.p50, frameP95Ms: end.p95, frameP99Ms: end.p99,
      cpuRenderSubmitMs: end.metrics.render, cpuSimulationMs: end.simTime, gpuTimeMs: end.gpuTime,
      rendererEstimateBytes: end.rendererMemoryBytes, jsHeapStart: startHeap, jsHeapEnd: heap });
    await cdp.detach();
    await page.close();
  }
  await writeFile(`${output}/captures.json`, JSON.stringify(manifest, null, 2) + '\n');
  await writeFile(`${output}/measurements.json`, JSON.stringify(measurements, null, 2) + '\n');
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(JSON.stringify({ screenshots: manifest.captures.length, videos, measurements: measurements.runs }, null, 2));
} finally {
  await browser?.close();
  server?.kill();
}
