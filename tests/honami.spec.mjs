import { expect, test } from '@playwright/test';

test('Honami is a frozen CPU fixture with deterministic wind, wakes and optional motes', async ({ page }) => {
  test.setTimeout(60000);
  await page.addInitScript(() => {
    window.honamiPixelDigest = () => {
      const data = document.querySelector('#world').getContext('2d').getImageData(0,0,640,360).data;
      let value = 2166136261;
      for (let i = 0; i < data.length; i++) value = Math.imul(value ^ data[i], 16777619);
      return (value >>> 0).toString(16);
    };
  });
  await page.setViewportSize({ width: 640, height: 360 });
  await page.goto('/?renderer=webgpu&scene=honami&inspect=1&paused=1');
  await page.waitForFunction(() => window.ironMeadow?.honami);

  const initial = await page.evaluate(() => window.ironMeadow.state());
  expect(initial.renderer).toBe('ply2d · CPU raster');
  expect(initial.scene).toBe('honami');
  expect(initial.seed).toBe(9720);
  expect(initial.width).toBe(640);
  expect(initial.height).toBe(360);
  expect(initial.grassDensity).toBe(.25);
  expect(initial.metrics.grass).toBeGreaterThan(7000);
  expect(initial.metrics.grass).toBeLessThan(9000);
  expect(initial.fixtureGround).toBe(0);
  expect(initial.tick).toBe(0);
  expect(initial.vehiclePixels).toBe(0);
  expect(initial.particles).toBe(0);
  expect(initial.tracks).toBe(0);
  await expect(page.locator('#hud')).toBeHidden();
  await expect(page.locator('#world-webgpu')).toBeHidden();

  const replays = await page.evaluate(() => {
    const h = window.ironMeadow.honami;
    const a = h.cadence(12, 30), hashA = window.honamiPixelDigest();
    const b = h.cadence(12, 144), hashB = window.honamiPixelDigest();
    return { a, b, hashA, hashB, state: window.ironMeadow.state() };
  });
  expect(replays.a).toMatchObject({ tick: 720, seconds: 12, simulationTick: 0 });
  expect(replays.b).toMatchObject({ tick: 720, seconds: 12, simulationTick: 0 });
  expect(replays.hashB).toBe(replays.hashA);
  expect(replays.state.tick).toBe(0);

  const benchmark = await page.evaluate(() => window.ironMeadow.honami.benchmark(22, 1, 60));
  expect(benchmark.frames).toBe(60);
  expect(benchmark.endTick - benchmark.startTick).toBe(60);
  expect(benchmark.frameMs.every(Number.isFinite)).toBe(true);
  expect(benchmark.renderMs.every(Number.isFinite)).toBe(true);
  expect(benchmark.vegetationMs.every(Number.isFinite)).toBe(true);
  expect(benchmark.finite).toBe(true);
  expect(benchmark.simulationTick).toBe(0);

  const grid = await page.evaluate(() => {
    const h = window.ironMeadow.honami;
    const left = h.probeDiagonal(31.999,77.25), right = h.probeDiagonal(32.001,77.25);
    const before = h.sampleWind(880,1392);
    window.ironMeadow.cameraAt(900,1250,1.1);
    const after = h.sampleWind(880,1392);
    window.ironMeadow.cameraAt(530,1400,1);
    return { left, right, before, after };
  });
  expect(Math.abs(grid.left[0] - grid.right[0])).toBeLessThan(.001);
  expect(Math.abs(grid.left[1] - grid.right[1])).toBeLessThan(.001);
  expect(grid.after).toEqual(grid.before);

  const wake = await page.evaluate(() => {
    const h = window.ironMeadow.honami;
    const start = h.injectTestImpulse(900,700,3,.2,96);
    h.seek(2); const moved = h.windDiagnostics();
    h.seek(5); const faded = h.windDiagnostics();
    h.injectTestImpulse(1880,900,6,0,70);
    h.seek(5);
    return { start, moved, faded, west: h.residualAt(32,900), final: h.windDiagnostics() };
  });
  expect(wake.moved.x).toBeGreaterThan(wake.start.x + 32);
  expect(wake.moved.max).toBeLessThan(wake.start.max);
  expect(wake.faded.max).toBeLessThan(wake.moved.max);
  expect(wake.west).toEqual([0,0]);
  expect(wake.final.finite).toBe(true);

  const tufts = await page.evaluate(() => {
    const h = window.ironMeadow.honami, probes = [520,680];
    h.reset(); h.seek(20);
    const ambient = probes.map(x => h.tuftAt(x,1400));
    h.injectTestImpulse(600,1400,4,.8,220);
    const pulse = probes.map(x => h.residualAt(x,1400));
    h.seek(.1);
    const early = probes.map(x => h.tuftAt(x,1400));
    h.seek(20);
    const settled = probes.map(x => h.tuftAt(x,1400));
    return { probes, ambient, pulse, early, settled };
  });
  expect(Math.abs(tufts.pulse[0][0] - tufts.pulse[1][0])).toBeLessThan(.01);
  expect(Math.abs(tufts.pulse[0][1] - tufts.pulse[1][1])).toBeLessThan(.01);
  expect(Math.abs(tufts.early[0].stiffness - tufts.early[1].stiffness)).toBeGreaterThan(1);
  expect(Math.abs(Math.hypot(...tufts.early[0].bend) - Math.hypot(...tufts.early[1].bend))).toBeGreaterThan(.1);
  expect(tufts.early.map(t => t.root)).toEqual([[520,1400],[680,1400]]);
  expect(Math.max(...tufts.settled.map((t,i) => Math.hypot(t.bend[0] - tufts.ambient[i].bend[0],
    t.bend[1] - tufts.ambient[i].bend[1])))).toBeLessThan(.1);

  const gusts = await page.evaluate(() => {
    const h = window.ironMeadow.honami;
    const collect = () => {
      h.reset();
      const probes = [470,570,670].map(x => ({ x, windPeak: -Infinity, windTime: 0,
        tuftPeak: -Infinity, tuftTime: 0, root: null, rootStable: true }));
      for (let seconds = 5; seconds <= 15.001; seconds += .25) {
        h.seek(seconds);
        for (const probe of probes) {
          const value = h.sampleWind(probe.x,1400)[0];
          if (value > probe.windPeak) { probe.windPeak = value; probe.windTime = seconds; }
          const tuft = h.tuftAt(probe.x,1400), bend = Math.hypot(...tuft.bend);
          if (probe.root === null) probe.root = tuft.root;
          else probe.rootStable &&= tuft.root[0] === probe.root[0] && tuft.root[1] === probe.root[1];
          if (bend > probe.tuftPeak) { probe.tuftPeak = bend; probe.tuftTime = seconds; }
        }
      }
      return probes;
    };
    const first = collect(), replay = collect();
    return { first, replay };
  });
  expect(gusts.replay).toEqual(gusts.first);
  expect(gusts.first[0].windTime).toBeLessThan(gusts.first[1].windTime);
  expect(gusts.first[1].windTime).toBeLessThan(gusts.first[2].windTime);
  expect(gusts.first[0].tuftTime).toBeLessThan(gusts.first[1].tuftTime);
  expect(gusts.first[1].tuftTime).toBeLessThan(gusts.first[2].tuftTime);
  expect(gusts.first.every(probe => probe.rootStable)).toBe(true);

  const vortices = await page.evaluate(() => {
    const h = window.ironMeadow.honami;
    h.reset(); h.seek(23);
    const config = h.rotorAt(23), left = config.x - config.separation, right = config.x + config.separation;
    const sample = (x,y) => h.residualAt(x,y);
    return { config, leftOut: sample(left-config.radius,config.y), rightOut: sample(right+config.radius,config.y),
      leftTop: sample(left,config.y-config.radius), leftBottom: sample(left,config.y+config.radius),
      rightTop: sample(right,config.y-config.radius), rightBottom: sample(right,config.y+config.radius),
      hubs: [sample(left,config.y),sample(right,config.y)], finite: h.windDiagnostics().finite };
  });
  expect(vortices.leftOut[0]).toBeLessThan(0);
  expect(vortices.rightOut[0]).toBeGreaterThan(0);
  expect(vortices.leftTop[0]).toBeGreaterThan(vortices.leftBottom[0]);
  expect(vortices.rightTop[0]).toBeLessThan(vortices.rightBottom[0]);
  expect(vortices.hubs.flat().every(Number.isFinite)).toBe(true);
  expect(vortices.finite).toBe(true);

  const tilt = await page.evaluate(() => {
    const h = window.ironMeadow.honami;
    const pixels = () => new Uint8ClampedArray(document.querySelector('#world').getContext('2d').getImageData(0,0,640,360).data);
    h.setTiltShading(true);
    h.cadence(23,30); const hash30 = window.honamiPixelDigest();
    h.cadence(23,144); const hash144 = window.honamiPixelDigest();
    h.setTiltShading(false); const off = window.honamiPixelDigest(), offPixels = pixels();
    h.setTiltShading(true); const on = window.honamiPixelDigest(), onPixels = pixels();
    h.setTiltShading(false); h.setTiltShading(true);
    const repeated = window.honamiPixelDigest();
    let changedPixels = 0;
    for (let i = 0; i < onPixels.length; i += 4) {
      if (offPixels[i] !== onPixels[i] || offPixels[i+1] !== onPixels[i+1] || offPixels[i+2] !== onPixels[i+2]) changedPixels++;
    }
    return { hash30, hash144, off, on, repeated, changedPixels };
  });
  expect(tilt.hash30).toBe(tilt.hash144);
  expect(tilt.off).not.toBe(tilt.on);
  expect(tilt.on).toBe(tilt.repeated);
  expect(tilt.changedPixels).toBeGreaterThan(1000);

  const departure = await page.evaluate(() => {
    const h = window.ironMeadow.honami, samples = [];
    h.reset();
    for (const seconds of [28,29.9,35,44]) {
      h.seek(seconds);
      const state = window.ironMeadow.state();
      const rotor = h.rotorAt(seconds);
      samples.push({ seconds, x: state.rotors.x, strength: state.rotors.strength,
        maxResidual: h.windDiagnostics().max,
        tufts: [h.tuftAt(rotor.x - rotor.separation, rotor.y),h.tuftAt(rotor.x + rotor.separation, rotor.y)] });
    }
    return { samples, game: window.ironMeadow.state() };
  });
  expect(departure.samples[1].x).toBeGreaterThan(departure.samples[0].x + 50);
  expect(departure.samples[0].tufts.some(t => t.flatten > .12)).toBe(true);
  expect(departure.samples[1].tufts.some(t => t.flatten > .12)).toBe(true);
  expect(departure.samples[2].strength).toBe(0);
  expect(departure.samples[2].maxResidual).toBeLessThan(departure.samples[1].maxResidual);
  expect(departure.samples[3].maxResidual).toBeLessThan(departure.samples[2].maxResidual);
  expect(departure.samples[3].tufts.every(t => t.flatten < .08)).toBe(true);
  expect(departure.samples[3].tufts.flatMap(t => t.velocity).every(v => Math.abs(v) < .1)).toBe(true);
  expect(departure.game.tick).toBe(0);
  expect(departure.game.vehiclePixels).toBe(0);
  expect(departure.game.particles).toBe(0);

  const motes = await page.evaluate(() => {
    const h = window.ironMeadow.honami;
    h.reset(); const start = h.moteState(), grassStart = h.tuftAt(570,1400);
    h.seek(12); const finish = h.moteState();
    const grassFinish = h.tuftAt(570,1400);
    const dx = finish.map((m,i) => m[0] - start[i][0]).sort((a,b) => a-b);
    h.setMotes(false); const off = window.honamiPixelDigest();
    h.setMotes(true); const on = window.honamiPixelDigest();
    h.setMotes(false); const offAgain = window.honamiPixelDigest();
    return { count: start.length, medianDx: dx[dx.length >> 1], grassStart, grassFinish, off, on, offAgain };
  });
  expect(motes.count).toBe(44);
  expect(motes.medianDx).toBeGreaterThan(50);
  expect(motes.grassStart.bend).toEqual([0,0]);
  expect(Math.hypot(...motes.grassFinish.bend)).toBeGreaterThan(1);
  expect(motes.grassFinish.root).toEqual([568,1400]);
  expect(motes.on).not.toBe(motes.off);
  expect(motes.offAgain).toBe(motes.off);

  await page.goto('/?renderer=ply2d&scene=honami&control=wind&inspect=1&paused=1');
  await page.waitForFunction(() => window.ironMeadow?.honami);
  const controlGrass = await page.evaluate(() => window.ironMeadow.state().metrics.grass);
  expect(controlGrass).toBe(initial.metrics.grass);

  await page.goto('/?renderer=ply2d&scene=honami&grass=0.5&inspect=1&paused=1');
  await page.waitForFunction(() => window.ironMeadow?.honami);
  const halfGrass = await page.evaluate(() => window.ironMeadow.state().metrics.grass);
  await page.goto('/?renderer=ply2d&scene=honami&grass=0.375&inspect=1&paused=1');
  await page.waitForFunction(() => window.ironMeadow?.honami);
  const midpointGrass = await page.evaluate(() => window.ironMeadow.state().metrics.grass);
  expect(halfGrass).toBeGreaterThan(midpointGrass);
  expect(midpointGrass).toBeGreaterThan(initial.metrics.grass);
});

test('the ordinary CPU ford remains playable and compresses rooted grass', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?renderer=ply2d&inspect=1&paused=1');
  await page.waitForFunction(() => window.ironMeadow);
  const before = await page.evaluate(() => ({ state: window.ironMeadow.state(), grass: window.ironMeadow.grassAt(837,874) }));
  expect(before.state.scene).toBeNull();
  expect(before.state.renderer).toBe('ply2d · CPU raster');
  expect(before.state.vehiclePixels).toBeGreaterThan(0);
  const driven = await page.evaluate(() => {
    const result = window.ironMeadow.replayInput(1,0,180);
    return { state: result, grass: window.ironMeadow.grassAt(837,874) };
  });
  expect(driven.state.x).toBeGreaterThan(before.state.x + 5);
  expect(driven.state.tracks).toBeGreaterThan(0);
  expect(driven.state.vehiclePixels).toBeGreaterThan(0);
  expect(driven.grass[2]).toBeGreaterThan(before.grass[2]);
});
