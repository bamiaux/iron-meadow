import { expect, test } from '@playwright/test';

const paused = (page, demo = 'destruction') => page.goto('/?demo=' + demo + '&inspect=1&paused=1');
const state = page => page.evaluate(() => window.ironMeadow.state());
const seek = (page, seconds) => page.evaluate(s => window.ironMeadow.seek(s), seconds);

test('excavation is local, persistent and independent of the connected river', async ({ page }) => {
  await paused(page);
  await expect(page.locator('#loading')).toBeHidden();
  const result = await page.evaluate(() => {
    const g = window.ironMeadow, x = 919, y = 880;
    const before = g.terrain(x, y), far = g.terrain(1260, 900), river = g.terrain(1047, 840);
    g.impact(x, y);
    const first = g.terrain(x, y), firstState = g.state();
    const pick = g.sampleProjection(x, y);
    let visibleBrushSamples = 0;
    for (let a = -26; a <= 26; a += 3) {
      for (let b = -34; b <= 20; b += 3) {
        const sample = g.sampleProjection(x + a, y + b);
        if (Math.abs(sample.input[1] - sample.picked[1]) < 2 && g.terrain(x + a, sample.picked[1]).material === 4) {
          visibleBrushSamples++;
        }
      }
    }
    g.impact(x + 4, y);
    const overlap = g.terrain(x, y);
    for (let i = 0; i < 12; i++) g.impact(x + Math.sin(i) * 5, y + Math.cos(i) * 5);
    const repeated = g.terrain(x, y), bounded = g.state();
    const afterFar = g.terrain(1260, 900), afterRiver = g.terrain(1047, 840);
    g.seek(0);
    return { before, first, firstState, pick, visibleBrushSamples, overlap, repeated, bounded, far, afterFar, river, afterRiver,
      reset: g.terrain(x, y) };
  });
  const { before, first, firstState, pick, visibleBrushSamples, overlap, repeated, bounded, far, afterFar, river, afterRiver, reset } = result;
  expect(first.ground).toBeLessThan(0);
  expect(first.visible).toBe(first.ground);
  expect(first.water).toBe(0);
  expect(first.waterSurface).toBeNull();
  expect(first.material).toBe(4);
  expect(first.chunkRevision).toBeGreaterThan(0);
  expect(firstState.atlasSamples).toBeGreaterThan(1000);
  expect(firstState.atlasSamples).toBeLessThan(28000);
  expect(firstState.edit.x0).toBeLessThan(919);
  expect(firstState.edit.x1).toBeGreaterThan(919);
  expect(pick.picked[1]).toBeGreaterThan(pick.input[1] + 8);
  expect(pick.picked[2]).toBeGreaterThan(pick.input[2] + 8);
  expect(Math.abs(pick.hitScreen[1] - pick.screen[1])).toBeLessThan(1.1);
  expect(visibleBrushSamples).toBeGreaterThan(10);
  expect(overlap.ground).toBeLessThan(first.ground);
  expect(repeated.ground).toBeGreaterThanOrEqual(before.ground - 34);
  expect(repeated.water).toBe(0);
  expect(bounded.revision).toBe(14);
  expect(bounded.impactParticles).toBe(bounded.particleCapacity);
  expect(afterFar).toEqual(far);
  expect(afterRiver).toEqual(river);
  expect(river.surface).toBe(3);
  expect(river.material).not.toBe(3);
  expect(river.water).toBeGreaterThan(1);
  expect(reset).toEqual(before);
});

test('the plateau has a traversable grade and a steep obstructing cliff', async ({ page }) => {
  await paused(page, 'verticality');
  await expect(page.locator('#loading')).toBeHidden();
  const terrain = await page.evaluate(() => {
    const g = window.ironMeadow;
    const summit = g.terrain(729, 736), valley = g.terrain(837, 874);
    let blocked = 0, passable = 0;
    for (let y = 805; y < 883; y += 1) if (!g.canStep(729, y, 729, y + 1)) blocked++;
    for (let x = 792; x < 867; x += 1) if (g.canStep(x, 738, x - 1, 738)) passable++;
    const slope = g.sampleProjection(829, 738);
    return { summit, valley, blocked, passable, slope };
  });
  expect(terrain.summit.ground - terrain.valley.ground).toBeGreaterThan(40);
  expect(terrain.blocked).toBeGreaterThan(4);
  expect(terrain.passable).toBeGreaterThan(65);
  expect(Math.abs(terrain.slope.picked[1] - terrain.slope.input[1])).toBeLessThan(4);
  await page.keyboard.press('F1');
  await page.locator('#camera-angle').evaluate(el => {
    el.value = '51';
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('change'));
  });
  await expect(page.locator('#camera-angle-value')).toHaveText('51°');
  const high = await page.evaluate(() => window.ironMeadow.sampleProjection(829, 738));
  expect(Math.abs(high.screen[1] - terrain.slope.screen[1])).toBeGreaterThan(3);
});

test('a left click launches a projectile and permanently deforms the world', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/?inspect=1');
  await expect(page.locator('#loading')).toBeHidden();
  const projected = await page.evaluate(() => window.ironMeadow.sampleProjection(920, 887));
  await page.locator('#world').click({ position: { x: projected.screen[0] * 2, y: projected.screen[1] * 2 } });
  await expect.poll(async () => (await state(page)).fired).toBe(1);
  await expect.poll(async () => (await state(page)).landHits).toBe(1);
  await expect.poll(async () => (await state(page)).impactParticles).toBeGreaterThan(30);
  const end = await state(page);
  expect(end.revision).toBe(1);
  expect(Math.abs(end.lastImpact[0] - 920)).toBeLessThan(4);
  expect(Math.abs(end.lastImpact[1] - 887)).toBeLessThan(4);
  expect(errors).toEqual([]);
});

test('the destruction demo crosses its first crater and replays deterministically', async ({ page }) => {
  test.setTimeout(45000);
  await paused(page);
  await expect(page.locator('#loading')).toBeHidden();
  const before = await seek(page, 2.4);
  const pit = await seek(page, 8.9);
  expect(pit.landHits).toBeGreaterThan(0);
  expect(pit.z).toBeLessThan(before.z - 5);
  const impact = await seek(page, 21.3);
  expect(impact.landHits).toBeGreaterThan(2);
  expect(impact.waterHits).toBeGreaterThan(0);
  expect(impact.shoreHits).toBeGreaterThan(0);
  const night = await seek(page, 31.7);
  expect(night.lighting).toBeCloseTo(2);
  expect(night.fired).toBeGreaterThanOrEqual(7);
  expect(night.impactParticles).toBeLessThanOrEqual(night.particleCapacity);
  const frame = await page.locator('#world').evaluate(canvas => canvas.toDataURL());
  await seek(page, 0);
  const replay = await seek(page, 31.7);
  expect(replay.lastImpact).toEqual(night.lastImpact);
  expect(replay.revision).toBe(night.revision);
  expect(await page.locator('#world').evaluate(canvas => canvas.toDataURL())).toBe(frame);
});

test('the ridge route climbs, occludes the moving vehicle and excavates an elevated slope', async ({ page }) => {
  test.setTimeout(40000);
  await paused(page, 'verticality');
  await expect(page.locator('#loading')).toBeHidden();
  const valley = await seek(page, 0);
  const crest = await seek(page, 13);
  expect(crest.z - valley.z).toBeGreaterThan(56);
  expect(Math.abs(crest.pitch)).toBeGreaterThan(.12);
  const occluded = await seek(page, 21.4);
  expect(occluded.occludedChassis).toBeGreaterThan(8);
  expect(occluded.vehiclePixels).toBeLessThan(crest.vehiclePixels * .71);
  expect(occluded.speed).toBeGreaterThan(4);
  const descent = await seek(page, 25.1);
  expect(descent.z).toBeLessThan(crest.z - 50);
  const slope = await seek(page, 30.4);
  expect(slope.landHits).toBe(1);
  expect(slope.lastImpact[2]).toBeGreaterThan(40);
  expect(slope.blocked).toBe(0);
});
