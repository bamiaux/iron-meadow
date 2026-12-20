import './style.css';
import { LIGHT_CLOCK, LIGHT_NAMES } from './lighting';
import { clamp, mix } from './math';
import { Renderer, phaseTime } from './renderer';
import type { Camera } from './renderer';
import { WebGpuRenderer } from './webgpu-renderer';
import { POLISH_DURATION, POLISH_SCENES } from './showcase';
import { Simulation, STEP } from './simulation';
import { START_X, START_Y, SURFACES, World, WORLD_H, WORLD_W } from './world';
import { VisualClock } from './visual-clock';
import { HonamiMotes, rotorConfig, TuftResponse, WindGrid } from './honami';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const plyCanvas = byId<HTMLCanvasElement>('world');
const gpuCanvas = byId<HTMLCanvasElement>('world-webgpu');
let canvas = plyCanvas;
const params = new URLSearchParams(location.search);
const demoParam = params.get('demo');
const demoMode = demoParam === 'destruction' || demoParam === 'verticality' || demoParam === 'polish' || demoParam === 'idle' ? demoParam : demoParam === '1' ? 'drive' : false;
const honamiScene = params.get('scene') === 'honami';
const grassDensityParam = params.get('grass');
const honamiGrassDensity = grassDensityParam === null ? .25 :
  Number.isFinite(Number(grassDensityParam)) ? clamp(Number(grassDensityParam), .0625, 1) : .25;
const inspect = params.get('inspect') === '1';
const paused = inspect && params.get('paused') === '1';

const field = byId('field'), hud = byId('hud');
const debug = byId('debug'), readout = byId('readout'), reticle = byId('reticle');
const rendererStatus = byId('renderer-status');
const speedLabel = byId('speed'), surfaceLabel = byId('surface'), lampLabel = byId('lamp-indicator');
const lightingLabel = byId('lighting'), timeLabel = byId('field-clock'), effectLabel = byId('effects'), skyIcon = byId('sky-icon');
const demoLabel = byId('demo'), phaseLabel = byId('demo-phase'), demoTime = byId('demo-time');
const azimuth = byId<HTMLInputElement>('azimuth'), elevation = byId<HTMLInputElement>('elevation');
const azimuthValue = byId('azimuth-value'), elevationValue = byId('elevation-value');
const cameraAngle = byId<HTMLInputElement>('camera-angle'), cameraAngleValue = byId('camera-angle-value'), charge = byId('charge');
const statsLabels = ['FPS', 'Frame time', 'P50 frame time', 'P95 frame time', 'Simulation', 'Vehicle raster', 'Vegetation', 'Water render',
  'Lighting', 'Terrain', 'Visible blades', 'Active particles', 'Track segments', 'Framebuffer',
  'Terrain edit', 'Projectiles + impulse', 'Impact particle update', 'Impact rendering', 'Total CPU render', 'Terrain revision'];
const statsValues = statsLabels.map(label => {
  const name = document.createElement('dt'), value = document.createElement('dd');
  name.textContent = label;
  readout.append(name, value);
  return value;
});
const newPhases = ['Grass and first impact', 'Crater traverse', 'Overlapping impacts', 'River and bank', 'Sunset impacts', 'Nightfall'];
const ridgePhases = ['Valley approach', 'Climb the ramp', 'Cross the plateau', 'Behind the ridge', 'Valley descent', 'Slope impact'];
const phases = ['Meadow run', 'Independent tracks', 'River entry', 'The far bank', 'Golden hour', 'Moonlit crossing'];
const idlePhases = ['Wind through the meadow'];

requestAnimationFrame(() => requestAnimationFrame(start));

async function start() {
  const world = new World();
  const sim = new Simulation(world);
  const visualClock = honamiScene ? new VisualClock() : null;
  const originalWindControl = honamiScene && params.get('control') === 'wind';
  const windGrid = honamiScene && !originalWindControl ? new WindGrid(9720) : null;
  const tuftResponse = windGrid ? new TuftResponse(9720) : null;
  let motes: HonamiMotes | null = null;
  let motesEnabled = Boolean(windGrid) && params.get('motes') === '1';
  const resetHonamiHistory = () => { sim.vegetation.reset(); windGrid?.reset(); tuftResponse?.reset(); motes?.reset(); };
  const plyRenderer = new Renderer(plyCanvas, world);
  plyRenderer.setHonamiGrassDensity(honamiGrassDensity);
  let renderer: Renderer | WebGpuRenderer = plyRenderer;
  const requestedRenderer = !honamiScene && params.get('renderer') === 'webgpu';
  let ready = false;
  const fallback = (reason: string) => {
    if (!(renderer instanceof WebGpuRenderer)) return;
    renderer = plyRenderer; canvas = plyCanvas; gpuCanvas.hidden = true; plyCanvas.hidden = false;
    rendererStatus.textContent = `ply2d fallback · WebGPU ${reason}`;
    rendererStatus.hidden = false;
    if (ready) render(1);
  };
  if (requestedRenderer) {
    const result = await WebGpuRenderer.create(gpuCanvas, world, fallback);
    if (result.renderer) {
      renderer = result.renderer; canvas = gpuCanvas; gpuCanvas.hidden = false; plyCanvas.hidden = true;
      rendererStatus.textContent = result.renderer.rendererStatus;
    } else {
      rendererStatus.textContent = `ply2d fallback · ${result.reason ?? 'WebGPU initialization failed'}`;
    }
  } else {
    rendererStatus.textContent = 'ply2d · CPU raster';
  }
  rendererStatus.hidden = false;
  if (honamiScene) {
    hud.hidden = true;
    reticle.hidden = true;
  }
  sim.demo = demoMode;
  demoLabel.hidden = !demoMode;
  const camera: Camera = { x: START_X + 31, y: START_Y - 38, zoom: 1, follow: true };
  const initialCamera = { ...camera };
  const fixedRidgeCamera = { x: 797, y: 689, zoom: 1.08, follow: false };
  if (demoMode === 'verticality') Object.assign(camera, fixedRidgeCamera);
  if (demoMode === 'polish' || demoMode === 'idle') camera.follow = false;
  if (honamiScene) Object.assign(camera, { x: 530, y: 1400, zoom: 1, follow: false });
  if (windGrid) motes = new HonamiMotes(9720, camera.x, camera.y,
    plyRenderer.width * .5 * plyRenderer.invScale, plyRenderer.height * .5 * plyRenderer.invScale / world.projection.squash);
  const stepHonami = (dt: number, tick: number) => {
    windGrid?.advance(dt, (tick + 1) * dt);
    if (windGrid && tuftResponse) {
      const rx = plyRenderer.width * .5 * plyRenderer.invScale + 64;
      const ry = plyRenderer.height * .5 * plyRenderer.invScale / world.projection.squash + 96;
      tuftResponse.update(windGrid, camera.x - rx, camera.y - ry, camera.x + rx, camera.y + ry, dt, (tick + 1) * dt);
    }
    if (windGrid && motes) motes.update(windGrid, dt);
  };
  const keys = new Set<string>();
  const aim = new Float64Array(3);
  let bounds = canvas.getBoundingClientRect();
  addEventListener('resize', () => { bounds = canvas.getBoundingClientRect(); });
  const map = byId<HTMLCanvasElement>('map');
  const mapCtx = map.getContext('2d', { alpha: false })!;
  const mapImage = mapCtx.createImageData(map.width, map.height);
  const mapColors = [[66, 138, 91], [154, 119, 130], [96, 104, 138], [40, 143, 166], [143, 83, 106], [113, 100, 145]];
  let mapRevision = -1;
  function refreshMap() {
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
    const wx = x / map.width * WORLD_W, wy = y / map.height * WORLD_H;
    const c = mapColors[world.surface(wx, wy)], h = world.groundElevation(wx, wy);
    const k = (y * map.width + x) * 4;
    mapImage.data[k] = c[0] + h * .90;
    mapImage.data[k + 1] = c[1] + h * .85;
    mapImage.data[k + 2] = c[2] + h * .7;
    mapImage.data[k + 3] = 255;
  }
  for (const prop of world.props) {
    if (prop.kind !== 0) continue;
    const i = ((prop.x / WORLD_W * map.width | 0) + (prop.y / WORLD_H * map.height | 0) * map.width) * 4;
    mapImage.data[i] *= .65; mapImage.data[i + 1] *= .70; mapImage.data[i + 2] *= .72;
  }

  mapRevision = world.revision;
  }

  let zoomTarget = camera.zoom, lightTarget = 0, dragX = 0, dragY = 0, mouseX = 0, mouseY = 0;
  let dragging = false, pointer = false, hudDirty = true, last = 0, acc = 0, hudAt = 0, simTime = 0;
  const frameSamples = new Float32Array(240);
  const sorted = new Float32Array(240);
  let frameCount = 0, frameCursor = 0, p50 = 0, p95 = 0, p99 = 0, fps = 0;

  const reset = () => {
    sim.reset();
    visualClock?.reset();
    resetHonamiHistory();
    canvas.style.cursor = '';
    sim.demo = demoMode;
    Object.assign(camera, honamiScene ? { x: 530, y: 1400, zoom: 1, follow: false } :
      demoMode === 'verticality' ? fixedRidgeCamera : initialCamera);
    if (demoMode === 'polish' || demoMode === 'idle') camera.follow = false;
    zoomTarget = camera.zoom;
    mapRevision = -1;
    renderer.lighting.manualAzimuth = renderer.lighting.manualElevation = null;
    lightTarget = 0;
    acc = 0;
    hudDirty = true;
  };

  function updateCamera(dt: number) {
    if (sim.demo === 'polish' && sim.polishIndex >= 0) {
      const scene = POLISH_SCENES[sim.polishIndex];
      const age = sim.tick * STEP - scene.start;
      camera.x = scene.cx + (sim.polishIndex === 6 ? Math.sin(age * .62) * 27 : 0);
      camera.y = scene.cy + (sim.polishIndex === 6 ? Math.sin(age * .77) * 13 : 0);
      camera.zoom = sim.polishIndex === 6 ? age < 2.65 ? .91 : age < 5.3 ? 1.36 : 1.72 : scene.zoom;
      if (sim.polishIndex === 5 && age >= 3.25) { camera.x = 826; camera.y = 710; camera.zoom = 1.27; }
      return;
    }
    if (camera.follow) {
      const t = 1 - Math.exp(-dt * 4.1);
      const lookX = 23 + Math.cos(sim.pose.heading) * 8 + Math.cos(sim.pose.heading) * sim.velocity * .29;
      const lookY = -38 + Math.sin(sim.pose.heading) * sim.velocity * .27 -
        Math.max(0, sim.pose.z - 11) * world.projection.lift / world.projection.squash * .62;
      camera.x = mix(camera.x, sim.pose.x + lookX, t);
      camera.y = mix(camera.y, sim.pose.y + lookY, t);
    }
    camera.zoom = mix(camera.zoom, zoomTarget, 1 - Math.exp(-dt * 12));
    camera.x = clamp(camera.x, 289 / camera.zoom, WORLD_W - 289 / camera.zoom);
    camera.y = clamp(camera.y, 255 / camera.zoom, WORLD_H - 272 / camera.zoom);
  }

  const driveInput = () => {
    const up = keys.has('KeyW') || keys.has('KeyZ') || keys.has('ArrowUp');
    const down = keys.has('KeyS') || keys.has('ArrowDown');
    const left = keys.has('KeyA') || keys.has('KeyQ') || keys.has('ArrowLeft');
    const right = keys.has('KeyD') || keys.has('ArrowRight');
    const x = Number(right) - Number(left), y = (Number(down) - Number(up)) / world.projection.squash;
    sim.setDriveInput(x,y);
  };

  function pick(clientX: number, clientY: number) {
    renderer.unproject((clientX - bounds.left) * canvas.width / bounds.width,
      (clientY - bounds.top) * canvas.height / bounds.height, aim);
  }

  function renderHUD(frameTime: number) {
    hudDirty = false;
    speedLabel.textContent = Math.round(Math.abs(sim.velocity) * 1.39).toString().padStart(2, '0');
    surfaceLabel.textContent = SURFACES[sim.surface];
    lampLabel.classList.toggle('active', sim.headlights);
    const preset = Math.round(sim.lighting);
    lightingLabel.textContent = LIGHT_NAMES[preset];
    timeLabel.textContent = LIGHT_CLOCK[preset] + ' LOCAL';
    skyIcon.textContent = preset === 2 ? '☾' : preset === 1 ? '◒' : '✷';
    charge.style.setProperty('--charge', String(1 - sim.destruction.cooldown / .64));
    if (sim.demo) {
      const timeline = sim.demo === 'idle' ? idlePhases : sim.demo === 'verticality' ? ridgePhases : sim.demo === 'destruction' ? newPhases : phases;
      const duration = sim.demo === 'polish' ? POLISH_DURATION : sim.demo === 'verticality' ? 39 : sim.demo === 'destruction' ? 34 : 30;
      phaseLabel.textContent = sim.demo === 'polish' ? POLISH_SCENES[Math.max(0,sim.polishIndex)].name :
        timeline[Math.min(timeline.length - 1, Math.floor(sim.tick * STEP * timeline.length / duration))];
      demoTime.textContent = Math.min(duration, Math.floor(sim.tick * STEP)).toString().padStart(2, '0') + '/' + duration;
    }
    if (!hud.hidden) {
      if (mapRevision !== world.revision) refreshMap();
      mapCtx.putImageData(mapImage, 0, 0);
      mapCtx.strokeStyle = '#ece6b887';
      mapCtx.strokeRect(renderer.viewL / WORLD_W * map.width, renderer.viewT / WORLD_H * map.height,
        (renderer.viewR - renderer.viewL) / WORLD_W * map.width, (renderer.viewB - renderer.viewT) / WORLD_H * map.height);
      const x = sim.pose.x / WORLD_W * map.width, y = sim.pose.y / WORLD_H * map.height;
      mapCtx.save();
      mapCtx.translate(x, y); mapCtx.rotate(sim.pose.heading);
      mapCtx.fillStyle = '#f5dc8c';
      mapCtx.beginPath(); mapCtx.moveTo(4, 0); mapCtx.lineTo(-2, -2.6); mapCtx.lineTo(-2, 2.6); mapCtx.closePath(); mapCtx.fill();
      mapCtx.restore();
    }
    if (debug.hidden) return;
    if (frameCount) {
      sorted.fill(0);
      sorted.set(frameSamples);
      sorted.sort();
      const start = sorted.length - frameCount;
      p50 = sorted[start + Math.floor((frameCount - 1) * .5)];
      p95 = sorted[start + Math.floor((frameCount - 1) * .95)];
      p99 = sorted[start + Math.floor((frameCount - 1) * .99)];
      let total = 0;
      for (let i = start; i < sorted.length; i++) total += sorted[i];
      fps = 1000 * frameCount / total;
    }
    const m = renderer.metrics;
    const ms = (n: number) => n.toFixed(2) + ' ms';
    const values = [fps.toFixed(1), ms(frameTime), ms(p50), ms(p95), ms(simTime), ms(m.vehicle), ms(m.vegetation),
      ms(m.water), ms(m.lighting), ms(m.terrain), m.grass.toString(), (sim.particles.active + sim.destruction.activeFragments).toString(),
      sim.tracks.active.toString(), renderer.width + ' × ' + renderer.height, ms(world.editMs),
      ms(sim.destruction.projectileMs), ms(sim.destruction.particleMs), ms(m.effects), ms(m.render), world.revision.toString()];
    for (let i = 0; i < values.length; i++) statsValues[i].textContent = values[i];
    effectLabel.textContent = sim.effects ? 'Effects on' : 'Effects off';
    if (document.activeElement !== azimuth) azimuth.value = renderer.lighting.azimuth.toFixed(0);
    if (document.activeElement !== elevation) elevation.value = renderer.lighting.elevation.toFixed(0);
    azimuthValue.textContent = azimuth.value + '°';
    elevationValue.textContent = elevation.value + '°';
  }

  function render(alpha: number) {
    renderer.render(sim, sim.interpolate(alpha), camera,
      honamiScene ? visualClock!.seconds : phaseTime(Math.max(0, sim.tick - 1) + alpha), alpha, honamiScene,
      windGrid ?? undefined, tuftResponse ?? undefined, motesEnabled ? motes ?? undefined : undefined);
  }

  let lastHonamiFrame = 0;
  function honamiLoop(now: number) {
    const elapsed = lastHonamiFrame ? Math.min((now - lastHonamiFrame) / 1000, .25) : 1 / 60;
    lastHonamiFrame = now;
    visualClock!.frame(elapsed, stepHonami);
    render(1);
    if (visualClock!.tick < 45 * 60) requestAnimationFrame(honamiLoop);
  }

  function step() {
    if (!sim.demo) {
      driveInput();
      sim.lighting = mix(sim.lighting, lightTarget, 1 - Math.exp(-STEP * 1.67));
      if (Math.abs(sim.lighting - lightTarget) < .001) sim.lighting = lightTarget;
    }
    sim.update();
    updateCamera(STEP);
  }

  function loop(now: number) {
    const dt = last ? Math.min((now - last) / 1000, .15) : STEP;
    const frameTime = last ? now - last : 0;
    last = now;
    if (frameTime > 0) {
      frameSamples[frameCursor] = frameTime;
      frameCursor = (frameCursor + 1) % frameSamples.length;
      frameCount = Math.min(frameCount + 1, frameSamples.length);
    }
    if (pointer && !dragging && !sim.demo) {
      pick(mouseX, mouseY);
      sim.aimX = aim[0]; sim.aimY = aim[1];
    }
    const mark = performance.now();
    acc += dt;
    while (acc >= STEP) { step(); acc -= STEP; }
    simTime = performance.now() - mark;
    render(acc / STEP);
    if (hudDirty || now - hudAt > 142) { renderHUD(frameTime); hudAt = now; }
    requestAnimationFrame(loop);
  }
  ready = true;

  const driving = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyZ', 'KeyQ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  addEventListener('keydown', e => {
    if (honamiScene) { e.preventDefault(); return; }
    if ((e.target as HTMLElement).tagName === 'INPUT' && !e.code.startsWith('F') && e.code !== 'Escape') return;
    if (driving.includes(e.code)) {
      keys.add(e.code); e.preventDefault();
      if (sim.demo && !paused) { if (sim.demo === 'polish') { camera.follow = true; zoomTarget = camera.zoom; } sim.demo = false; lightTarget = Math.round(sim.lighting); demoLabel.hidden = true; }
    }
    if (e.repeat) return;
    switch (e.code) {
      case 'Space':
        e.preventDefault(); camera.follow = true; camera.x = sim.pose.x + 31; camera.y = sim.pose.y - 38; break;
      case 'KeyL':
        if (sim.demo && !paused) { if (sim.demo === 'polish') { camera.follow = true; zoomTarget = camera.zoom; } sim.demo = false; lightTarget = Math.round(sim.lighting); demoLabel.hidden = true; }
        sim.headlights = !sim.headlights;
        break;
      case 'KeyT':
        lightTarget = (Math.round(sim.demo ? sim.lighting : lightTarget) + 1) % 3;
        renderer.lighting.manualAzimuth = renderer.lighting.manualElevation = null;
        if (sim.demo) { sim.demo = false; demoLabel.hidden = true; }
        break;
      case 'F1': e.preventDefault(); debug.hidden = !debug.hidden; break;
      case 'F2': e.preventDefault(); sim.effects = !sim.effects; break;
      case 'F3': e.preventDefault(); renderer.cycleResolution(); break;
      case 'KeyR': reset(); demoLabel.hidden = !sim.demo; break;
      case 'KeyH': hud.hidden = !hud.hidden; reticle.hidden = true; break;
      default: return;
    }
    hudDirty = true;
    if (paused) { render(1); renderHUD(0); }
  });

  addEventListener('keyup', e => { if (!honamiScene) keys.delete(e.code); });
  addEventListener('blur', () => { keys.clear(); dragging = false; field.classList.remove('panning'); });
  const bindCanvas = (target: HTMLCanvasElement) => {
    target.addEventListener('contextmenu', e => { if (target === canvas) e.preventDefault(); });
    target.addEventListener('pointermove', e => {
    if (honamiScene || target !== canvas) return;
    mouseX = e.clientX; mouseY = e.clientY; pointer = true;
    if (dragging) {
      camera.x -= (e.clientX - dragX) * canvas.width / bounds.width * renderer.invScale;
      camera.y -= (e.clientY - dragY) * canvas.height / bounds.height * renderer.invScale / world.projection.squash;
      dragX = e.clientX; dragY = e.clientY;
      return;
    }
    if (!sim.demo) {
      sim.aim = true;
      reticle.hidden = hud.hidden;
      reticle.style.left = e.clientX + 'px'; reticle.style.top = e.clientY + 'px';
      canvas.style.cursor = hud.hidden ? 'crosshair' : 'none';
    }
    });
    target.addEventListener('pointerleave', () => { if (target === canvas) { pointer = false; reticle.hidden = true; } });
    target.addEventListener('pointerdown', e => {
    if (honamiScene || target !== canvas) return;
    if (e.button === 1) {
      e.preventDefault(); dragging = true; camera.follow = false;
      dragX = e.clientX; dragY = e.clientY; reticle.hidden = true;
      target.setPointerCapture(e.pointerId);
      field.classList.add('panning');
    } else if (e.button === 2) {
      e.preventDefault();
      if (sim.demo && !paused) { if (sim.demo === 'polish') { camera.follow = true; zoomTarget = camera.zoom; } sim.demo = false; lightTarget = Math.round(sim.lighting); demoLabel.hidden = true; }
      pick(e.clientX, e.clientY);
      sim.targetX = clamp(aim[0], 17, WORLD_W - 17); sim.targetY = clamp(aim[1], 17, WORLD_H - 17);
      sim.target = true;
    } else if (e.button === 0) {
      if (sim.demo && !paused) { if (sim.demo === 'polish') { camera.follow = true; zoomTarget = camera.zoom; } sim.demo = false; lightTarget = Math.round(sim.lighting); demoLabel.hidden = true; }
      pick(e.clientX, e.clientY);
      sim.destruction.request(aim[0], aim[1]);
    }
    });
    target.addEventListener('pointerup', stopPan);
    target.addEventListener('lostpointercapture', stopPan);
    target.addEventListener('wheel', e => {
      if (honamiScene || target !== canvas) return;
      e.preventDefault();
      zoomTarget = clamp(zoomTarget * Math.exp(-e.deltaY * .0011), .67, 1.8);
    }, { passive: false });
  };
  function stopPan() { dragging = false; field.classList.remove('panning'); }
  bindCanvas(plyCanvas); bindCanvas(gpuCanvas);
  azimuth.addEventListener('input', () => { renderer.lighting.manualAzimuth = Number(azimuth.value); hudDirty = true; });
  elevation.addEventListener('input', () => { renderer.lighting.manualElevation = Number(elevation.value); hudDirty = true; });

  cameraAngle.value = world.projection.elevation.toFixed(0);
  cameraAngleValue.textContent = cameraAngle.value + '°';
  cameraAngle.addEventListener('input', () => { cameraAngleValue.textContent = cameraAngle.value + '°'; });
  cameraAngle.addEventListener('change', () => { renderer.setCameraElevation(Number(cameraAngle.value)); render(1); hudDirty = true; });

  if (inspect) {
    const state = () => ({
      tick: sim.tick, x: sim.pose.x, y: sim.pose.y, heading: sim.pose.heading, turret: sim.pose.turret, speed: sim.velocity,
      moveVX: sim.moveVX, moveVY: sim.moveVY,
      z: sim.pose.z, left: sim.pose.left, right: sim.pose.right, leftDistance: sim.trackDistances[0],
      rightDistance: sim.trackDistances[1], surface: sim.surface, waterDepth: sim.submerged, waveEnergy: sim.water.energy,
      particles: sim.particles.active, spray: sim.particles.totalSpray, maxSpray: sim.maxSpray, tracks: sim.tracks.active,
      leftTracks: sim.tracks.left, rightTracks: sim.tracks.right, wetTracks: sim.tracks.wetStamps, lighting: sim.lighting, headlights: sim.headlights,
      effects: sim.effects, width: renderer.width, height: renderer.height, fps, p50, p95, p99, metrics: { ...renderer.metrics },
      renderer: renderer instanceof WebGpuRenderer ? renderer.rendererStatus : 'ply2d · CPU raster',
      scene: honamiScene ? 'honami' : null, seed: honamiScene ? 9720 : null,
      grassDensity: honamiScene ? honamiGrassDensity : null,
      visualTick: visualClock?.tick ?? null, visualTime: visualClock?.seconds ?? null,
      control: honamiScene ? originalWindControl : null, windSamples: windGrid?.sampleCount ?? 0,
      activeTufts: tuftResponse?.count ?? 0,
      motes: motesEnabled, moteCount: motesEnabled ? motes?.count ?? 0 : 0,
      rotors: honamiScene && !originalWindControl ? rotorConfig(visualClock!.seconds) : null,
      fixtureGround: honamiScene ? world.surface(camera.x, camera.y) : null,
      gpuTime: renderer instanceof WebGpuRenderer ? renderer.gpuTime : null,
      rendererMemoryBytes: renderer instanceof WebGpuRenderer ? renderer.memoryEstimateBytes : null,
      camera: { ...camera }, simTime, showcase: sim.polishIndex, rutRevision: world.rutRevision,
      rutSamples: world.rutSamples, rutMs: world.rutMs, springs: sim.vegetation.count,
      memory: (performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }).memory?.usedJSHeapSize ?? null,
      pitch: sim.pose.pitch, roll: sim.pose.roll, blocked: sim.blocked, reverse: sim.reverse,
      crushed: sim.collision.crushes, sceneryHits: sim.destruction.sceneryHits, recoil: sim.destruction.recoil,
      landHits: sim.destruction.landHits, waterHits: sim.destruction.waterHits, shoreHits: sim.destruction.shoreHits,
      fired: sim.destruction.fired, projectiles: sim.destruction.activeShots, impactParticles: sim.destruction.activeFragments,
      particleCapacity: sim.destruction.fragments.length / 12, lastImpact: [sim.destruction.lastX, sim.destruction.lastY, sim.destruction.lastZ],
      edit: world.lastEdit, revision: world.revision, atlasSamples: world.atlasSamples, editMs: world.editMs,
      peakEditMs: sim.destruction.peakEditMs, projectileMs: sim.destruction.projectileMs, impactParticleMs: sim.destruction.particleMs,
      vehiclePixels: renderer.vehiclePixels(), occludedChassis: occludedChassis(),
      litPixels: renderer.beam.reduce((n, v) => n + Number(v > 3), 0),
    });
    function occludedChassis() {
      let hidden = 0;
      const p = sim.pose;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        const x = p.x + i * 7, y = p.y + j * 7, z = p.z + 7;
        const sx = Math.floor(renderer.projectX(x)), sy = Math.floor(renderer.projectY(y,z));
        if (sx < 0 || sx >= renderer.width || sy < 0 || sy >= renderer.height) continue;
        if (renderer.terrainDepthAt(sx,sy) > renderer.depth(y,z) + 1.7) hidden++;
      }
      return hidden;
    }
    const query = (x: number, y: number) => {
      const normal = new Float32Array(3);
      world.surfaceNormal(x, y, normal);
      return { ground: world.groundElevation(x,y), visible: world.visibleSurfaceElevation(x,y),
        water: world.waterDepth(x,y), waterSurface: world.waterSurfaceElevation(x,y), material: world.groundMaterial(x,y),
        surface: world.surface(x,y), normal: [...normal], pass: world.traversability(x,y),
        chunkRevision: world.chunks[(x >> 5) + (y >> 5) * (WORLD_W / 32)]?.revision };
    };
    const advance = (seconds: number) => {
      if (!paused) throw new Error('Advancing requires paused inspection mode');
      if (honamiScene) throw new Error('Gameplay is frozen in the Honami fixture; use ironMeadow.honami.seek');
      const end = clamp(Math.round(seconds * 60),sim.tick,(demoMode === 'polish' ? POLISH_DURATION + 2 : 45) * 60);
      while (sim.tick < end) step();
      render(1);
      renderHUD(0);
      return state();
    };
    const replayInput = (x: number, y: number, ticks: number, heading?: number, position?: [number,number]) => {
      if (!paused) throw new Error('Input replay requires paused inspection mode');
      if (honamiScene) throw new Error('Driving is frozen in the Honami fixture');
      if (position) {
        sim.reset(); mapRevision = -1;
        sim.pose.x = position[0]; sim.pose.y = position[1]; sim.pose.z = world.groundElevation(position[0],position[1]);
        Object.assign(sim.previous,sim.pose); Object.assign(sim.visual,sim.pose);
      }
      sim.demo = false;
      if (heading !== undefined) {
        sim.pose.heading = sim.previous.heading = sim.visual.heading = heading;
        sim.yawRate = sim.velocity = sim.moveVX = sim.moveVY = 0;
        sim.reverse = false;
      }
      sim.setDriveInput(x,y);
      for (let i = 0; i < ticks; i++) { sim.update(); updateCamera(STEP); }
      render(1);
      return state();
    };
    Object.assign(window, { ironMeadow: {
      state, advance, replayInput, clock: () => sim.tick, terrain: query,
      honami: visualClock ? {
        reset() { visualClock.reset(); resetHonamiHistory(); render(1); return { tick: visualClock.tick, seconds: visualClock.seconds }; },
        seek(seconds: number) {
          if (!paused) throw new Error('Seeking Honami requires paused inspection mode');
          const tick = visualClock.advanceTo(clamp(seconds, 0, 45), stepHonami, resetHonamiHistory);
          render(1);
          return { tick, seconds: visualClock.seconds, simulationTick: sim.tick, camera: { ...camera } };
        },
        cadence(seconds: number, framesPerSecond: number) {
          if (!paused) throw new Error('Replaying Honami requires paused inspection mode');
          visualClock.reset(); resetHonamiHistory();
          let elapsed = 0;
          const frame = 1 / clamp(framesPerSecond, 1, 240);
          while (elapsed + 1e-10 < seconds) {
            const dt = Math.min(frame, seconds - elapsed);
            visualClock.frame(dt, stepHonami);
            elapsed += dt;
          }
          render(1);
          return { tick: visualClock.tick, seconds: visualClock.seconds, simulationTick: sim.tick };
        },
        benchmark(startSeconds: number, durationSeconds: number, framesPerSecond = 60) {
          if (!paused) throw new Error('Benchmarking Honami requires paused inspection mode');
          const rate = clamp(framesPerSecond, 1, 240);
          const start = clamp(startSeconds, 0, 45);
          const duration = clamp(durationSeconds, 0, 45 - start);
          const count = Math.round(duration * rate);
          const frame = 1 / rate;
          visualClock.reset(); resetHonamiHistory();
          visualClock.advanceTo(start, stepHonami, resetHonamiHistory);
          const frameMs: number[] = [], renderMs: number[] = [], vegetationMs: number[] = [];
          for (let i = 0; i < count; i++) {
            const mark = performance.now();
            visualClock.frame(frame, stepHonami);
            render(1);
            frameMs.push(performance.now() - mark);
            renderMs.push(renderer.metrics.render);
            vegetationMs.push(renderer.metrics.vegetation);
          }
          const stats = (values: number[]) => {
            const ordered = values.slice().sort((a, b) => a - b);
            const percentile = (q: number) => ordered.length ? ordered[Math.ceil(ordered.length * q) - 1] : 0;
            return { p50: percentile(.5), p95: percentile(.95), p99: percentile(.99), mean: values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0 };
          };
          const field = windGrid?.diagnostics();
          return {
            seed: 9720, control: originalWindControl, camera: { ...camera },
            startTick: Math.round(start * 60), endTick: visualClock.tick, frames: count,
            seconds: visualClock.seconds - start, frame: stats(frameMs), render: stats(renderMs), vegetation: stats(vegetationMs),
            grass: renderer.metrics.grass, activeTufts: tuftResponse?.count ?? 0,
            maxResidual: field?.max ?? null, finite: field?.finite ?? true,
            simulationTick: sim.tick, frameMs, renderMs, vegetationMs,
          };
        },
        state() { return { tick: visualClock.tick, seconds: visualClock.seconds, simulationTick: sim.tick, camera: { ...camera } }; },
        sampleWind(x: number, y: number) { return windGrid?.sampleAt(x, y) ?? null; },
        probeDiagonal(x: number, y: number) {
          const field = new WindGrid(9720);
          field.setDiagonalTestField();
          return field.sampleAt(x, y);
        },
        injectTestImpulse(x: number, y: number, vx: number, vy: number, radius: number) {
          if (!paused) throw new Error('Wind probes require paused inspection mode');
          if (!windGrid) throw new Error('The original-wind control has no residual field');
          visualClock.reset(); resetHonamiHistory(); windGrid.injectImpulse(x, y, vx, vy, radius); render(1);
          return windGrid.diagnostics();
        },
        residualAt(x: number, y: number) { return windGrid?.residualAt(x, y) ?? null; },
        windDiagnostics() { return windGrid?.diagnostics() ?? null; },
        tuftAt(x: number, y: number) { return tuftResponse?.responseAt(x, y) ?? null; },
        rotorAt(seconds: number) { return rotorConfig(clamp(seconds, 0, 45)); },
        setTiltShading(enabled: boolean) {
          if (!paused || !honamiScene || !(renderer instanceof Renderer)) throw new Error('Tilt shading comparison requires the paused CPU Honami fixture');
          renderer.setHonamiTiltShading(enabled); render(1);
        },
        setMotes(enabled: boolean) { motesEnabled = Boolean(windGrid) && enabled; render(1); },
        moteState() {
          if (!motes) return null;
          return Array.from({ length: motes.count }, (_, i) => [motes!.x[i], motes!.y[i], motes!.height[i], motes!.tone[i]]);
        },
      } : null,
      async captureFrame(target: HTMLCanvasElement, lastFrame = false) {
        if (renderer instanceof WebGpuRenderer) {
          if (lastFrame) await renderer.captureCurrentTo(target);
          else await renderer.captureTo(target, sim, sim.interpolate(1), camera, phaseTime(Math.max(0, sim.tick - 1)));
        } else {
          target.width = renderer.width; target.height = renderer.height;
          target.getContext('2d')!.drawImage(canvas,0,0);
        }
      },
      surfacePixel: (x: number,y: number) => renderer.surfaceSample(x,y),
      depression: (x: number,y: number) => world.trackDepression(x,y),
      grassAt(x: number,y: number) {
        const sample = new Float32Array(3);
        sim.vegetation.sample(x,y,sample);
        return [...sample];
      },
      turretAt(angle: number, x: number, y: number, zoom: number, preferredPlane?: boolean) {
        if (!paused) throw new Error('Turret capture requires paused inspection mode');
        if (honamiScene) throw new Error('Vehicle controls are excluded from the Honami fixture');
        sim.pose.turret = sim.previous.turret = angle;
        if (preferredPlane !== undefined) renderer.preferCannonPlane(preferredPlane);
        Object.assign(camera,{ x,y,zoom,follow: false });
        render(1);
      },
      canStep(x: number, y: number, tx: number, ty: number) { return world.canStep(x,y,tx,ty); },
      impact(x: number, y: number) {
        if (!paused) throw new Error('Impact requires paused inspection mode');
        if (honamiScene) throw new Error('Terrain edits are excluded from the Honami fixture');
        sim.destruction.impact(x,y);
        render(1);
        return state();
      },
      cameraAt(x: number, y: number, zoom: number) {
        if (!paused) throw new Error('Camera changes require paused inspection mode');
        Object.assign(camera, { x, y, zoom, follow: false });
        render(1);
      },
      sampleProjection(x: number, y: number) {
        const out = new Float64Array(3), z = world.visibleSurfaceElevation(x,y);
        const sx = renderer.projectX(x), sy = renderer.projectY(y,z);
        renderer.unproject(sx, sy, out);
        return { input: [x,y,z], screen: [sx,sy], picked: [...out], hitScreen: [renderer.projectX(out[0]), renderer.projectY(out[1],out[2])] };
      },
      seek(seconds: number) {
        if (!paused) throw new Error('Seek requires paused inspection mode');
        reset();
        sim.demo = demoMode || 'drive';
        return advance(seconds);
      },
    } });
  }
  render(1);
  renderHUD(0);
  byId('loading').hidden = true;
  if (honamiScene && !paused) requestAnimationFrame(honamiLoop);
  else if (!paused) requestAnimationFrame(loop);
}
