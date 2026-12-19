import { expect, test } from '@playwright/test';

test('bending and compression recover independently of physical ruts', async ({ page }) => {
  await page.goto('/?demo=polish&inspect=1&paused=1');
  await expect(page.locator('#loading')).toBeHidden();
  const result = await page.evaluate(() => {
    const meadow = window.ironMeadow;
    const at = (x,y) => ({ spring:meadow.grassAt(x,y), rut:meadow.depression(x,y), ground:meadow.terrain(x,y).ground });
    const before = at(905,842);
    const driving = meadow.seek(7.23);
    const path = [];
    for (let x = 862; x <= 886; x += 2) for (let y = 827; y < 879; y += 2) {
      const current = at(x,y);
      if (current.rut > .28) path.push({x,y,...current});
    }
    path.sort((a,b) => b.spring[2] - a.spring[2]);
    const mostPressed = path[0];
    const rested = meadow.seek(13.45);
    const recovered = at(mostPressed.x,mostPressed.y);
    meadow.seek(0);
    return { before, driving, trail: path, mostPressed, recovered, rested, reset: at(905,842) };
  });
  const {before,driving,trail,mostPressed,recovered,rested,reset} = result;
  expect(driving.rutRevision).toBeGreaterThan(5);
  expect(driving.rutSamples).toBeLessThan(4500);
  expect(trail.length).toBeGreaterThan(30);
  expect(mostPressed.spring[2]).toBeGreaterThan(.30);
  expect(recovered.spring[2]).toBeLessThan(mostPressed.spring[2] * .53);
  expect(recovered.rut).toBeCloseTo(mostPressed.rut,1);
  expect(Math.abs(rested.speed)).toBeLessThan(.2);
  expect(reset).toEqual(before);
});

test('the terrain lighting sample exposes world data independently of display color', async ({ page }) => {
  await page.goto('/?inspect=1&paused=1');
  await expect(page.locator('#loading')).toBeHidden();
  const samples = await page.evaluate(() => {
    const g = window.ironMeadow;
    const terrain = [];
    for (let y = 90; y < 270; y += 12) for (let x = 180; x < 475; x += 13) {
      const p = g.surfacePixel(x,y);
      if (p?.objectId === 0) terrain.push(p);
    }
    return terrain;
  });
  expect(samples.length).toBeGreaterThan(20);
  expect(samples.every(p => p.albedo.length === 3 && p.normal.length === 3 && Number.isFinite(p.depth))).toBe(true);
  expect(samples.some(p => p.material === 3)).toBe(true);
  expect(samples.some(p => p.material !== 3 && p.normal[2] < .91)).toBe(true);
});

test('the mud chapter reverses and pivots with independent track travel', async ({ page }) => {
  await page.goto('/?demo=polish&inspect=1&paused=1');
  await expect(page.locator('#loading')).toBeHidden();
  const result = await page.evaluate(() => {
    const g = window.ironMeadow;
    const start = g.seek(14.03), reverse = g.seek(15.61), pivot = g.seek(17.42);
    return {start,reverse,pivot};
  });
  const {start,reverse,pivot} = result;
  expect(reverse.surface).toBe(2);
  expect(reverse.speed).toBeLessThan(-5);
  expect(reverse.y).toBeLessThan(start.y - 7);
  expect(pivot.surface).toBe(2);
  expect(Math.abs(pivot.heading - reverse.heading)).toBeGreaterThan(.9);
  expect((pivot.left - reverse.left) * (pivot.right - reverse.right)).toBeLessThan(0);
});

test('rut depth saturates by material and leaves solid rock untouched', async ({ page }) => {
  await page.goto('/?inspect=1&paused=1');
  await expect(page.locator('#loading')).toBeHidden();
  const surfaces = await page.evaluate(async () => {
    const {World} = await import('/src/world.ts');
    const world = new World();
    const found = new Map();
    for (let y = 735; y < 980; y += 2) for (let x = 686; x < 1110; x += 2) {
      const m = world.groundMaterial(x,y);
      if (found.has(m) || ![0,1,2,5].includes(m) || world.waterDepth(x,y) > 0) continue;
      if (world.groundMaterial(x+2,y) === m && world.groundMaterial(x,y+2) === m) found.set(m,[x,y]);
    }
    const result = [];
    for (const [material,[x,y]] of found) {
      const start = world.groundElevation(x,y);
      for (let i=0;i<100;i++) world.pressTrack(x,y,0,1);
      world.flushTracks();
      const depth = world.trackDepression(x,y);
      const change = start - world.groundElevation(x,y);
      for (let i=0;i<20;i++) world.pressTrack(x,y,0,1);
      world.flushTracks();
      result.push({material,depth,change,after:world.trackDepression(x,y)});
    }
    return Object.fromEntries(result.map(item=>[item.material,item]));
  });
  const grass = surfaces[0], dirt = surfaces[1], mud = surfaces[2], rock = surfaces[5];
  expect(mud.depth).toBeGreaterThan(grass.depth);
  expect(grass.depth).toBeGreaterThan(dirt.depth);
  expect(dirt.depth).toBeGreaterThan(.1);
  expect(rock.depth).toBe(0);
  for (const surface of [grass,dirt,mud,rock]) {
    expect(surface.change).toBeCloseTo(surface.depth, 4);
    expect(surface.after).toBe(surface.depth);
  }
});

test('quality and effect comparison leave the physical route and track depth unchanged', async ({ page }) => {
  await page.goto('/?demo=polish&inspect=1&paused=1');
  await expect(page.locator('#loading')).toBeHidden();
  const baseline = await page.evaluate(() => {
    const g = window.ironMeadow;
    const s = g.seek(17.4);
    return { x:s.x,y:s.y,z:s.z,heading:s.heading,left:s.left,right:s.right,ruts:s.rutRevision,blocked:s.blocked,
      spring:g.grassAt(915,841),ground:g.terrain(915,841).ground };
  });
  await page.evaluate(() => window.ironMeadow.seek(0));
  await page.keyboard.press('F2');
  await page.keyboard.press('F3');
  const altered = await page.evaluate(() => {
    const g = window.ironMeadow;
    const s = g.advance(17.4);
    if (s.effects || s.width !== 960) throw new Error('Graphics fixture did not switch settings');
    return { x:s.x,y:s.y,z:s.z,heading:s.heading,left:s.left,right:s.right,ruts:s.rutRevision,blocked:s.blocked,
      spring:g.grassAt(915,841),ground:g.terrain(915,841).ground };
  });
  expect(altered).toEqual(baseline);
});
