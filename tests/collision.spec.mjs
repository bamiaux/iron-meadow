import { expect, test } from '@playwright/test';

test('round hull sweeps forward, reverse and diagonally without axis bias', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { SceneryCollision, VehicleCollision } = await import('/src/collision.ts');
    const prop = (x,y) => ({x,y,z:0,kind:2,size:1,damage:0,crushed:0,variant:0});
    const sweep = (rock, pose, dx, dy) => {
      const collision = new VehicleCollision(new SceneryCollision({ props:[rock], groundElevation: () => 0 }));
      for (let i=0;i<5;i++) collision.move(pose,dx,dy,0);
      return {pose, clearance: collision.clearance(pose), blocks: collision.blocks};
    };
    return {
      forward:sweep(prop(166,100),{x:100,y:100,heading:0},40,0),
      reverse:sweep(prop(166,100),{x:100,y:100,heading:Math.PI},40,0),
      diagonal:sweep(prop(152,115),{x:100,y:100,heading:0},24,12),
      mirrored:sweep(prop(152,85),{x:100,y:100,heading:0},24,-12),
    };
  });
  const {forward, reverse, diagonal, mirrored} = result;
  expect(forward.pose.x).toBeCloseTo(128.5, 0);
  expect(reverse.pose.x).toBeCloseTo(forward.pose.x, 3);
  expect(forward.pose.y).toBe(100);
  expect(Math.abs(forward.clearance)).toBeLessThan(.05);
  expect(diagonal.blocks).toBeGreaterThan(0);
  expect(Math.abs(diagonal.pose.y - 100)).toBeGreaterThan(20);
  expect(diagonal.pose.x).toBeCloseTo(mirrored.pose.x, 4);
  expect(diagonal.pose.y + mirrored.pose.y).toBeCloseTo(200, 4);
});

test('rotation, narrow passages, boundaries and both tracks constrain motion', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { SceneryCollision, VehicleCollision } = await import('/src/collision.ts');
    const rock = (x,y) => ({x,y,z:0,kind:2,size:1,damage:0,crushed:0,variant:0});
    const solve = (props, pose, dx, dy, turn, groundElevation = () => 0) => {
      const collision = new VehicleCollision(new SceneryCollision({props,groundElevation}));
      collision.move(pose,dx,dy,turn);
      return pose;
    };
    return {
      rotation: solve([rock(126,131)],{x:100,y:100,heading:0},0,0,1.08),
      narrow: solve([rock(146,71),rock(146,129)],{x:100,y:100,heading:0},100,0,0),
      wide: solve([rock(146,64),rock(146,136)],{x:100,y:100,heading:0},100,0,0),
      boundary: solve([],{x:46,y:125,heading:0},-70,16,0),
      ledge: solve([],{x:100,y:100,heading:0},60,0,0,(x,y) => x >= 142 && y >= 110 ? 24 : 0),
      grade: solve([],{x:100,y:100,heading:0},60,0,0,x => Math.max(0,(x - 130) * .63)),
    };
  });
  expect(result.rotation.heading).toBeGreaterThan(0);
  expect(result.rotation.heading).toBeLessThan(1.0);
  expect(result.narrow.x).toBeLessThan(146);
  expect(result.wide.x).toBeCloseTo(200, 3);
  expect(result.boundary.x).toBeCloseTo(27, 0);
  expect(result.boundary.y).toBeGreaterThan(137);
  expect(result.ledge.x).toBeLessThan(124);
  expect(result.grade.x).toBeCloseTo(160, 3);
});

test('brush yields to the hull, solids intercept projectiles, and destroyed blockers clear the lane', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { SceneryCollision, VehicleCollision } = await import('/src/collision.ts');
    const bush = {x:130,y:100,z:0,kind:1,size:.8,damage:0,crushed:0,variant:0};
    const tree = {x:168,y:100,z:0,kind:0,size:1,damage:0,crushed:0,variant:0};
    const scenery = new SceneryCollision({props:[bush,tree], groundElevation: () => 0});
    const vehicle = new VehicleCollision(scenery), pose = { x:100,y:100,heading:0 }, point = new Float64Array(3);
    vehicle.move(pose,100,0,0);
    const stopped = pose.x;
    const hit = scenery.sweepShot(122,100,22,182,100,22,point) === tree;
    const over = scenery.sweepShot(122,100,52,182,100,52,point) === undefined;
    tree.damage = 1;
    const cleared = scenery.sweepShot(122,100,22,182,100,22,point) === undefined;
    vehicle.move(pose,60,0,0);
    return { crushed:bush.crushed, hit, over, cleared, stopped, final:pose.x};
  });
  expect(result.crushed).toBe(1);
  expect(result.hit).toBe(true);
  expect(result.over).toBe(true);
  expect(result.cleared).toBe(true);
  expect(result.stopped).toBeLessThan(140);
  expect(result.final).toBeGreaterThan(185);
});
