import { expect, test } from '@playwright/test';

test('grass tufts and dry-ground flower drifts repeat from the world seed', async ({ page }) => {
  await page.goto('/?inspect=1&paused=1');
  await expect(page.locator('#loading')).toBeHidden();
  const result = await page.evaluate(async () => {
    const { World } = await import('/src/world.ts');
    const first = new World(), second = new World();
    let repeatable = true, waterRoots = 0, invalidFlowers = 0, minHeight = Infinity, maxHeight = -Infinity;
    const flowers = [0, 0, 0, 0];
    for (let chunkIndex = 0; chunkIndex < first.chunks.length; chunkIndex++) {
      const a = first.chunks[chunkIndex].blades, b = second.chunks[chunkIndex].blades;
      if (a.length !== b.length) { repeatable = false; continue; }
      for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) repeatable = false;
        if (i % 8 !== 0) continue;
        const x = a[i], y = a[i + 1], flower = a[i + 5];
        const wet = first.waterDepth(x, y) > 0;
        minHeight = Math.min(minHeight, a[i + 3]);
        maxHeight = Math.max(maxHeight, a[i + 3]);
        if (wet) waterRoots++;
        if (flower) {
          flowers[flower]++;
          if (wet || first.groundMaterial(x, y) !== 0) invalidFlowers++;
        }
      }
    }
    return { repeatable, waterRoots, invalidFlowers, flowers, minHeight, maxHeight };
  });
  expect(result.repeatable).toBe(true);
  expect(result.waterRoots).toBe(0);
  expect(result.invalidFlowers).toBe(0);
  expect(result.flowers.slice(1).every(count => count > 0)).toBe(true);
  expect(result.maxHeight - result.minHeight).toBeGreaterThan(10);
});

test('a shared wind front moves downfield across fixed world samples', async ({ page }) => {
  await page.goto('/?inspect=1&paused=1');
  await expect(page.locator('#loading')).toBeHidden();
  const peaks = await page.evaluate(async () => {
    const { windX } = await import('/src/vegetation.ts');
    return [10.5, 12, 13.5].map(time => {
      let peak = -Infinity, position = 0;
      for (let x = 850; x <= 1450; x += 2) {
        const gust = windX(x, 835, time);
        if (gust > peak) { peak = gust; position = x; }
      }
      return { position, peak };
    });
  });
  expect(peaks[1].position - peaks[0].position).toBeGreaterThan(100);
  expect(peaks[2].position - peaks[1].position).toBeGreaterThan(100);
  expect(peaks[2].peak - peaks[0].peak).toBeLessThan(.08);
});
