import './style.css';
import { LIGHT_CLOCK, LIGHT_NAMES } from './lighting';
import { clamp, mix, SQUASH } from './math';
import { Renderer, phaseTime } from './renderer';
import type { Camera } from './renderer';
import { Simulation, STEP } from './simulation';
import { START_X, START_Y, SURFACES, World, WORLD_H, WORLD_W } from './world';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = byId<HTMLCanvasElement>('world');
const params = new URLSearchParams(location.search);
const demoMode = params.get('demo') === '1', inspect = params.get('inspect') === '1';
const paused = inspect && params.get('paused') === '1';

const field = byId('field'), hud = byId('hud');
const debug = byId('debug'), readout = byId('readout'), reticle = byId('reticle');
const speedLabel = byId('speed'), surfaceLabel = byId('surface'), lampLabel = byId('lamp-indicator');
const lightingLabel = byId('lighting'), timeLabel = byId('field-clock'), effectLabel = byId('effects'), skyIcon = byId('sky-icon');
const demoLabel = byId('demo'), phaseLabel = byId('demo-phase'), demoTime = byId('demo-time');
const azimuth = byId<HTMLInputElement>('azimuth'), elevation = byId<HTMLInputElement>('elevation');
const azimuthValue = byId('azimuth-value'), elevationValue = byId('elevation-value');
const statsLabels = ['FPS', 'Frame time', 'P50 frame time', 'P95 frame time', 'Simulation', 'Vehicle raster', 'Vegetation', 'Water render',
  'Lighting', 'Terrain', 'Visible blades', 'Active particles', 'Track segments', 'Framebuffer'];
const statsValues = statsLabels.map(label => {
  const name = document.createElement('dt'), value = document.createElement('dd');
  name.textContent = label;
  readout.append(name, value);
  return value;
});
const phases = ['Meadow run', 'Independent tracks', 'River entry', 'The far bank', 'Golden hour', 'Moonlit crossing'];

requestAnimationFrame(() => requestAnimationFrame(start));

function start() {
  const world = new World();
  const sim = new Simulation(world);
  const renderer = new Renderer(canvas, world);
  sim.demo = demoMode;
  demoLabel.hidden = !demoMode;
  const camera: Camera = { x: START_X + 31, y: START_Y - 15, zoom: 1, follow: true };
  const keys = new Set<string>();
  const aim = new Float64Array(2);
  let bounds = canvas.getBoundingClientRect();
  addEventListener('resize', () => { bounds = canvas.getBoundingClientRect(); });
  const map = byId<HTMLCanvasElement>('map');
  const mapCtx = map.getContext('2d', { alpha: false })!;
  const mapImage = mapCtx.createImageData(map.width, map.height);
  const mapColors = [[117, 129, 83], [156, 137, 95], [104, 115, 93], [58, 122, 113]];
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
    const wx = x / map.width * WORLD_W, wy = y / map.height * WORLD_H;
    const c = mapColors[world.surface(wx, wy)], h = world.height(wx, wy);
    const k = (y * map.width + x) * 4;
    mapImage.data[k] = c[0] + h * 1.35;
    mapImage.data[k + 1] = c[1] + h * 1.30;
    mapImage.data[k + 2] = c[2] + h * .7;
    mapImage.data[k + 3] = 255;
  }
  for (const prop of world.props) {
    if (prop.kind !== 0) continue;
    const i = ((prop.x / WORLD_W * map.width | 0) + (prop.y / WORLD_H * map.height | 0) * map.width) * 4;
    mapImage.data[i] *= .65; mapImage.data[i + 1] *= .70; mapImage.data[i + 2] *= .72;
  }

  let zoomTarget = 1, lightTarget = 0, dragX = 0, dragY = 0, mouseX = 0, mouseY = 0;
  let dragging = false, pointer = false, hudDirty = true, last = 0, acc = 0, hudAt = 0, simTime = 0;
  const frameSamples = new Float32Array(240);
  const sorted = new Float32Array(240);
  let frameCount = 0, frameCursor = 0, p50 = 0, p95 = 0, fps = 0;

  const reset = () => {
    sim.reset();
    canvas.style.cursor = '';
    sim.demo = demoMode;
    camera.x = START_X + 31; camera.y = START_Y - 15; camera.zoom = zoomTarget = 1; camera.follow = true;
    renderer.lighting.manualAzimuth = renderer.lighting.manualElevation = null;
    lightTarget = 0;
    acc = 0;
    hudDirty = true;
  };

  function updateCamera(dt: number) {
    if (camera.follow) {
      const t = 1 - Math.exp(-dt * 4.1);
      const lookX = 23 + Math.cos(sim.pose.heading) * 8 + Math.cos(sim.pose.heading) * sim.velocity * .29;
      const lookY = -15 + Math.sin(sim.pose.heading) * sim.velocity * .27;
      camera.x = mix(camera.x, sim.pose.x + lookX, t);
      camera.y = mix(camera.y, sim.pose.y + lookY, t);
    }
    camera.zoom = mix(camera.zoom, zoomTarget, 1 - Math.exp(-dt * 12));
    camera.x = clamp(camera.x, 289 / camera.zoom, WORLD_W - 289 / camera.zoom);
    camera.y = clamp(camera.y, 255 / camera.zoom, WORLD_H - 272 / camera.zoom);
  }

  const driveInput = () => {
    const forward = keys.has('KeyW') || keys.has('KeyZ') || keys.has('ArrowUp');
    const backward = keys.has('KeyS') || keys.has('ArrowDown');
    const left = keys.has('KeyA') || keys.has('KeyQ') || keys.has('ArrowLeft');
    const right = keys.has('KeyD') || keys.has('ArrowRight');
    sim.throttle = Number(forward) - Number(backward);
    sim.steer = Number(right) - Number(left);
    if (forward || backward || left || right) sim.target = false;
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
    if (sim.demo) {
      phaseLabel.textContent = phases[Math.min(phases.length - 1, Math.floor(sim.tick * STEP / 5))];
      demoTime.textContent = Math.min(30, Math.floor(sim.tick * STEP)).toString().padStart(2, '0') + '/30';
    }
    if (!hud.hidden) {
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
      let total = 0;
      for (let i = start; i < sorted.length; i++) total += sorted[i];
      fps = 1000 * frameCount / total;
    }
    const m = renderer.metrics;
    const ms = (n: number) => n.toFixed(2) + ' ms';
    const values = [fps.toFixed(1), ms(frameTime), ms(p50), ms(p95), ms(simTime), ms(m.vehicle), ms(m.vegetation),
      ms(m.water), ms(m.lighting), ms(m.terrain), m.grass.toString(), sim.particles.active.toString(),
      sim.tracks.active.toString(), renderer.width + ' × ' + renderer.height];
    for (let i = 0; i < values.length; i++) statsValues[i].textContent = values[i];
    effectLabel.textContent = sim.effects ? 'Effects on' : 'Effects off';
    if (document.activeElement !== azimuth) azimuth.value = renderer.lighting.azimuth.toFixed(0);
    if (document.activeElement !== elevation) elevation.value = renderer.lighting.elevation.toFixed(0);
    azimuthValue.textContent = azimuth.value + '°';
    elevationValue.textContent = elevation.value + '°';
  }

  function render(alpha: number) {
    renderer.render(sim, sim.interpolate(alpha), camera, phaseTime(Math.max(0, sim.tick - 1) + alpha));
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

  const driving = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyZ', 'KeyQ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  addEventListener('keydown', e => {
    if ((e.target as HTMLElement).tagName === 'INPUT' && !e.code.startsWith('F') && e.code !== 'Escape') return;
    if (driving.includes(e.code)) {
      keys.add(e.code); e.preventDefault();
      if (sim.demo && !paused) { sim.demo = false; lightTarget = Math.round(sim.lighting); demoLabel.hidden = true; }
    }
    if (e.repeat) return;
    switch (e.code) {
      case 'Space':
        e.preventDefault(); camera.follow = true; camera.x = sim.pose.x + 31; camera.y = sim.pose.y - 15; break;
      case 'KeyL':
        if (sim.demo && !paused) { sim.demo = false; lightTarget = Math.round(sim.lighting); demoLabel.hidden = true; }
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

  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); dragging = false; field.classList.remove('panning'); });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointermove', e => {
    mouseX = e.clientX; mouseY = e.clientY; pointer = true;
    if (dragging) {
      camera.x -= (e.clientX - dragX) * canvas.width / bounds.width * renderer.invScale;
      camera.y -= (e.clientY - dragY) * canvas.height / bounds.height * renderer.invScale / SQUASH;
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
  canvas.addEventListener('pointerleave', () => { pointer = false; reticle.hidden = true; });
  canvas.addEventListener('pointerdown', e => {
    if (e.button === 1) {
      e.preventDefault(); dragging = true; camera.follow = false;
      dragX = e.clientX; dragY = e.clientY; reticle.hidden = true;
      canvas.setPointerCapture(e.pointerId);
      field.classList.add('panning');
    } else if (e.button === 2) {
      e.preventDefault();
      if (sim.demo && !paused) { sim.demo = false; lightTarget = Math.round(sim.lighting); demoLabel.hidden = true; }
      pick(e.clientX, e.clientY);
      sim.targetX = clamp(aim[0], 17, WORLD_W - 17); sim.targetY = clamp(aim[1], 17, WORLD_H - 17);
      sim.target = true;
    }
  });
  function stopPan() { dragging = false; field.classList.remove('panning'); }
  canvas.addEventListener('pointerup', stopPan);
  canvas.addEventListener('lostpointercapture', stopPan);
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    zoomTarget = clamp(zoomTarget * Math.exp(-e.deltaY * .0011), .67, 1.8);
  }, { passive: false });
  azimuth.addEventListener('input', () => { renderer.lighting.manualAzimuth = Number(azimuth.value); hudDirty = true; });
  elevation.addEventListener('input', () => { renderer.lighting.manualElevation = Number(elevation.value); hudDirty = true; });

  if (inspect) {
    const state = () => ({
      tick: sim.tick, x: sim.pose.x, y: sim.pose.y, heading: sim.pose.heading, turret: sim.pose.turret, speed: sim.velocity,
      z: sim.pose.z, left: sim.pose.left, right: sim.pose.right, leftDistance: sim.trackDistances[0],
      rightDistance: sim.trackDistances[1], surface: sim.surface, waterDepth: sim.submerged, waveEnergy: sim.water.energy,
      particles: sim.particles.active, spray: sim.particles.totalSpray, maxSpray: sim.maxSpray, tracks: sim.tracks.active,
      leftTracks: sim.tracks.left, rightTracks: sim.tracks.right, wetTracks: sim.tracks.wetStamps, lighting: sim.lighting, headlights: sim.headlights,
      effects: sim.effects, width: renderer.width, height: renderer.height, fps, p50, p95, metrics: { ...renderer.metrics },
      camera: { ...camera }, simTime,
      litPixels: renderer.beam.reduce((n, v) => n + Number(v > 3), 0),
    });
    Object.assign(window, { ironMeadow: {
      state,
      seek(seconds: number) {
        if (!paused) throw new Error('Seek requires paused inspection mode');
        reset();
        sim.demo = true;
        const end = clamp(Math.round(seconds * 60), 0, 1800);
        for (let n = 0; n < end; n++) step();
        render(1);
        renderHUD(0);
        return state();
      },
    } });
  }
  render(1);
  renderHUD(0);
  byId('loading').hidden = true;
  if (!paused) requestAnimationFrame(loop);
}
