import { expect, test } from '@playwright/test';

const state = page => page.evaluate(() => window.ironMeadow.state());

test('a live 100 ms keyboard tap moves the hull toward the screen direction', async ({ page }) => {
  await page.goto('/?inspect=1');
  await expect(page.locator('#loading')).toBeHidden();
  const start = await state(page);
  await page.keyboard.down('d');
  await page.waitForTimeout(100);
  const tap = await state(page);
  await page.keyboard.up('d');
  expect(tap.x - start.x).toBeGreaterThan(.2);
  expect(Math.abs(tap.y - start.y)).toBeLessThan(tap.x - start.x);
});

test('manual steering takes over from move orders', async ({ page }) => {
  await page.goto('/?inspect=1');
  await expect(page.locator('#loading')).toBeHidden();
  const start = await state(page);
  await page.locator('#world').click({ button: 'right', position: { x: 690, y: 380 } });
  await page.keyboard.down('KeyW');
  await expect.poll(async () => (await state(page)).y).toBeLessThan(start.y - 2);
  await page.keyboard.up('KeyW');
});

test('screen-direction taps make progress from four hull headings and brake after release', async ({ page }) => {
  await page.goto('/?inspect=1&paused=1');
  await expect(page.locator('#loading')).toBeHidden();
  const directions = [
    [0,-1], [Math.SQRT1_2,-Math.SQRT1_2], [1,0], [Math.SQRT1_2,Math.SQRT1_2],
    [0,1], [-Math.SQRT1_2,Math.SQRT1_2], [-1,0], [-Math.SQRT1_2,-Math.SQRT1_2],
  ];
  const headings = [0, Math.PI / 2, Math.PI, Math.PI * 1.5];
  const origin = [382, 334];
  const ground = await page.evaluate(([x,y]) => window.ironMeadow.terrain(x,y), origin);
  expect(ground.surface).toBe(0);
  expect(ground.pass).toBeGreaterThan(0);
  const samples = [];
  for (const heading of headings) for (const [sx,sy] of directions) {
    const tap = await page.evaluate(({x,y,h,origin}) => window.ironMeadow.replayInput(x,y/.64,6,h,origin),
      {x:sx,y:sy,h:heading,origin});
    const dx = tap.x - origin[0], dy = tap.y - origin[1];
    const distance = Math.hypot(dx,dy);
    const alignment = (dx*sx + dy*.64*sy) / Math.max(.001,distance);
    expect(distance, `100 ms tap at heading ${heading}, direction ${sx},${sy}`).toBeGreaterThan(.20);
    expect(alignment).toBeGreaterThan(.12);
    samples.push({heading,direction:[sx,sy],distance,alignment});
  }
  const moving = await state(page);
  const stopped = await page.evaluate(() => window.ironMeadow.replayInput(0,0,12), null);
  expect(Math.abs(stopped.speed)).toBeLessThan(1);
  expect(Math.hypot(stopped.x-moving.x,stopped.y-moving.y)).toBeLessThan(1.2);
  const forward = await page.evaluate(() => window.ironMeadow.replayInput(1,0,60,0), null);
  const reverse = await page.evaluate(() => window.ironMeadow.replayInput(-1,0,60,0), null);
  expect(reverse.x).toBeLessThan(forward.x);
  expect(reverse.reverse).toBe(true);
  expect(samples).toHaveLength(32);
});

test('screen-direction input keeps moving on a slope and ford and respects a cliff face', async ({ page }) => {
  await page.goto('/?inspect=1&paused=1');
  await expect(page.locator('#loading')).toBeHidden();
  const slope = await page.evaluate(() => window.ironMeadow.replayInput(1,0,6,0,[729,736]));
  expect(slope.z).toBeGreaterThan(80);
  expect(slope.x).toBeGreaterThan(729.2);
  const ford = await page.evaluate(() => window.ironMeadow.replayInput(1,0,6,0,[1047,840]));
  expect(ford.surface).toBe(3);
  expect(ford.x).toBeGreaterThan(1047.2);
  const cliff = await page.evaluate(() => window.ironMeadow.replayInput(0,1,6,Math.PI/2,[729,874]));
  expect(cliff.blocked).toBeGreaterThan(0);
  expect(cliff.y).toBeLessThan(875);
});

test('the idle demo keeps the camera and vehicle fixed while the world moves', async ({ page }) => {
  await page.goto('/?demo=idle&inspect=1&paused=1');
  await expect(page.locator('#loading')).toBeHidden();
  const start = await state(page);
  const frame = await page.locator('#world').evaluate(canvas => canvas.toDataURL());
  await page.evaluate(() => window.ironMeadow.advance(15));
  const middle = await state(page);
  const movingFrame = await page.locator('#world').evaluate(canvas => canvas.toDataURL());
  expect(middle.x).toBe(start.x);
  expect(middle.y).toBe(start.y);
  expect(middle.camera).toEqual(start.camera);
  expect(movingFrame).not.toBe(frame);
  await page.evaluate(() => window.ironMeadow.advance(30));
  await expect(page.locator('#demo-phase')).toHaveText('Wind through the meadow');
  await expect(page.locator('#demo-time')).toHaveText('30/30');
});

test('renderer selection reports WebGPU or a visible ply2d fallback', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?renderer=webgpu&inspect=1');
  await expect(page.locator('#loading')).toBeHidden({ timeout: 30000 });
  const status = await page.locator('#renderer-status').innerText();
  if (process.env.IRON_WEBGPU === 'swiftshader') {
    expect(status).toMatch(/· WebGPU$/);
    await expect(page.locator('#world-webgpu')).toBeVisible();
    await expect(page.locator('#world')).toBeHidden();
  } else if (status.endsWith('· WebGPU')) {
    await expect(page.locator('#world-webgpu')).toBeVisible();
    await expect(page.locator('#world')).toBeHidden();
  } else {
    expect(status).toMatch(/^ply2d fallback · .+/);
    await expect(page.locator('#world')).toBeVisible();
    await expect(page.locator('#world-webgpu')).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test('WebGPU produces a readable frame and reports supported GPU timing', async ({ page }) => {
  test.skip(process.env.IRON_WEBGPU !== 'swiftshader', 'Run with IRON_WEBGPU=swiftshader to inspect GPU output');
  await page.goto('/?renderer=webgpu&demo=idle&inspect=1&paused=1');
  await expect(page.locator('#renderer-status')).toContainText('· WebGPU');
  const image = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    await window.ironMeadow.captureFrame(canvas);
    const pixels = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    const colors = new Set();
    for (let i = 0; i < pixels.length; i += 16) colors.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
    return { width: canvas.width, height: canvas.height, colors: colors.size };
  });
  expect(image).toMatchObject({ width: 640, height: 360 });
  expect(image.colors).toBeGreaterThan(100);
  await expect.poll(async () => (await state(page)).gpuTime).toBeGreaterThan(0);
  expect((await state(page)).rendererMemoryBytes).toBeGreaterThan(0);
});

test('ply2d and WebGPU share the same fixed-step gameplay and terrain queries', async ({ page }) => {
  test.skip(process.env.IRON_WEBGPU !== 'swiftshader', 'Run with IRON_WEBGPU=swiftshader to exercise the GPU backend');
  const keys = ['tick','x','y','heading','turret','speed','moveVX','moveVY','reverse','z','left','right','leftDistance',
    'rightDistance','surface','waterDepth','waveEnergy','particles','spray','maxSpray','tracks','leftTracks','rightTracks',
    'wetTracks','lighting','headlights','effects','rutRevision','rutSamples','springs','pitch','roll','blocked','crushed',
    'sceneryHits','recoil','landHits','waterHits','shoreHits','fired','projectiles','impactParticles','particleCapacity',
    'lastImpact','edit','revision','atlasSamples','editMs','peakEditMs','projectileMs','impactParticleMs'];
  async function replay(renderer) {
    await page.goto(`/?renderer=${renderer}&demo=verticality&inspect=1&paused=1`);
    await expect(page.locator('#loading')).toBeHidden();
    if (renderer === 'webgpu') await expect(page.locator('#renderer-status')).toContainText('· WebGPU');
    return page.evaluate(keys => {
      const state = window.ironMeadow.seek(15);
      const gameplay = Object.fromEntries(keys.map(key => [key, state[key]]));
      return { gameplay, terrain: window.ironMeadow.terrain(797, 689), projection: window.ironMeadow.sampleProjection(797, 689) };
    }, keys);
  }
  const ply = await replay('ply2d');
  const gpu = await replay('webgpu');
  expect(gpu).toEqual(ply);
});
