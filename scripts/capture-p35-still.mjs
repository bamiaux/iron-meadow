import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import { dirname, join } from 'node:path';

const origin = process.env.IRON_URL || 'http://127.0.0.1:4185';
const backend = process.env.IRON_RENDERER || 'webgpu';
const name = process.env.IRON_CAPTURE_NAME || 'reference';
const seconds = Number(process.env.IRON_CAPTURE_SECONDS || 15);
const output = process.env.IRON_CAPTURE_OUTPUT || `evidence/p3.5/${name}-${backend}.png`;
const sourceRevision = process.env.IRON_SOURCE_REVISION || execFileSync('git', ['rev-parse', '--short', 'HEAD']).toString().trim();
const expectCoverage = process.env.IRON_EXPECT_COVERAGE === '1';
const server = process.env.IRON_URL ? null : spawn(process.execPath,
  ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '4185', '--strictPort'], { stdio: 'inherit' });
const swiftShader = process.env.IRON_WEBGPU === 'swiftshader';
const launchArgs = swiftShader
  ? ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--enable-features=Vulkan,WebGPUDeveloperFeatures'] : [];
let browser;

try {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await fetch(origin).then(response => response.ok).catch(() => false)) break;
    if (attempt === 79) throw new Error(`Dev server did not start at ${origin}`);
    await new Promise(resolve => setTimeout(resolve, 125));
  }
  browser = await chromium.launch({ executablePath: process.env.IRON_CHROMIUM, args: launchArgs });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${origin}/?renderer=${backend}&demo=idle&inspect=1&paused=1`);
  await page.waitForFunction(() => window.ironMeadow);
  const status = await page.locator('#renderer-status').innerText();
  if (backend === 'webgpu' && !status.endsWith('· WebGPU')) throw new Error(`WebGPU was not selected: ${status}`);
  if (backend === 'ply2d' && !status.startsWith('ply2d · CPU raster')) throw new Error(`ply2d was not selected: ${status}`);

  await page.evaluate(() => window.ironMeadow.replayInput(0, 0, 0, -1.3186687592849293,
    [1068.4728711721607, 835.8775229157782]));
  await page.evaluate(time => window.ironMeadow.advance(time), seconds);
  await page.evaluate(() => window.ironMeadow.cameraAt(1093.4728711721607, 797.8775229157782, 1.1));
  const state = await page.evaluate(() => window.ironMeadow.state());
  await page.keyboard.press('h');
  const frame = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    await window.ironMeadow.captureFrame(canvas, true);
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let lowerEdgeClearPixels = 0;
    for (let y = canvas.height - 20; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
      const i = (y * canvas.width + x) * 4;
      if (Math.abs(pixels[i] - 11) <= 1 && Math.abs(pixels[i + 1] - 24) <= 1 && Math.abs(pixels[i + 2] - 20) <= 1) {
        lowerEdgeClearPixels++;
      }
    }
    return { data: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height, lowerEdgeClearPixels };
  });
  if (frame.width !== 640 || frame.height !== 360) throw new Error(`Unexpected logical output ${frame.width}x${frame.height}`);
  if (errors.length) throw new Error(errors.join('\n'));
  if (expectCoverage && frame.lowerEdgeClearPixels > 0) {
    throw new Error(`Lower-edge terrain coverage has ${frame.lowerEdgeClearPixels} clear-color pixels`);
  }

  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, Buffer.from(frame.data.split(',')[1], 'base64'));
  const metadata = {
    capture: name,
    backend,
    adapter: status,
    browser: browser.version(),
    logicalResolution: `${frame.width} × ${frame.height}`,
    viewport: '1280 × 720',
    seed: 1,
    note: 'Same fixed procedural seeds and reference label as P3 evidence.',
    sourceRevision,
    tank: { x: state.x, y: state.y, z: state.z, heading: state.heading, turret: state.turret },
    camera: state.camera,
    daylight: state.lighting,
    visualTimeSeconds: state.tick / 60,
    tick: state.tick,
    worldRevision: state.revision,
    hud: 'hidden',
    lowerEdgeClearPixels: frame.lowerEdgeClearPixels,
    output,
    replayCommand: `nix shell nixpkgs#chromium -c bash -c 'IRON_CHROMIUM="$(command -v chromium)" IRON_WEBGPU=swiftshader IRON_RENDERER=${backend} IRON_CAPTURE_NAME=${name} IRON_CAPTURE_SECONDS=${seconds} IRON_SOURCE_REVISION=${sourceRevision} IRON_EXPECT_COVERAGE=${Number(expectCoverage)} node scripts/capture-p35-still.mjs'`,
  };
  await writeFile(output.replace(/\.png$/, '.json'), `${JSON.stringify(metadata, null, 2)}\n`);
  console.log(JSON.stringify(metadata, null, 2));
} finally {
  await browser?.close();
  if (server) server.kill('SIGTERM');
}
