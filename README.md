# Iron Meadow

Iron Meadow is a browser-native sprite-stacking field test for the IM-19 Kestrel, an ivory-and-navy heavy vehicle on a flowering frontier. Climb the cliffside ramps, ford the turquoise river, and use the fictional pulse cannon to cut permanent craters into the landscape.

![Kestrel Basin, P1 baseline](evidence/p1/01-daylight.png)

## Run locally

Use Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

Open [the local game](http://127.0.0.1:5173).

| Demo | What it shows |
| --- | --- |
| [P2 showcase](http://127.0.0.1:5173/?demo=polish) | Wind, grass recovery, mud maneuvers, scenery contacts, cliff travel, zoomed cannon traverse, and day and night impacts. |
| [Destruction](http://127.0.0.1:5173/?demo=destruction) | Grass, geometric craters, overlapping impacts, splash plumes, and sunset and night flashes. |
| [Verticality](http://127.0.0.1:5173/?demo=verticality) | A ridge climb, terrain occlusion, a descent into the river valley, and a crater at elevation. |
| [Original 30-second route](http://127.0.0.1:5173/?demo=1) | Independent treads, grass deformation, the ford, wet tracks, and headlights. |

Press **R** to replay the current route. Driving, firing, or issuing a move command resumes player control.

```sh
npm run build
npm run preview
```

The build produces a static site in `dist/`. The runtime uses bundled code and generates its terrain, models, and interface assets locally.

## Controls

| Input | Action |
| --- | --- |
| WASD, ZQSD, or arrow keys | Move in screen directions. Diagonals are normalized. The hull turns and chooses forward or reverse travel automatically. |
| Mouse | Aim the turret independently. |
| Left-click | Fire toward the visible terrain under the cursor. The turret aligns before firing. |
| Right-click | Drive toward the selected point. |
| Mouse wheel | Zoom. |
| Middle-button drag | Pan and release vehicle follow. |
| Space | Recenter and resume vehicle follow. |
| L | Toggle both headlights. |
| T | Transition between sunny afternoon, golden hour, and moonlit night. |
| F1 | Show performance telemetry and controls for sun azimuth, sun elevation, and camera elevation. |
| F2 | Compare the scene with environmental effects disabled or enabled. |
| F3 | Cycle 640 × 360, 960 × 540, and 384 × 216. |
| R | Reset the scene. |
| H | Hide or show the overlay. |

## Terrain and rendering

The 60 Hz simulation interpolates the vehicle at render time. The Kestrel uses ply2d volumes for its turret, recoil rails, hull, and independent track assemblies. A depth-tested terrain raster uses the same scene depth as ply2d, vegetation, water, and impacts. Ground height and connected water are separate, so excavating below river level can leave a dry crater. [Terrain architecture](ARCHITECTURE.md)

The renderer and gallery were technical reference material. The vehicle, terrain, and effects are original procedural assets. [ply2d source and examples](https://github.com/danielwh2/ply2d), [Sprite-stacking gallery](https://sprite-stacking.dev/gallery)

## Browser validation

```sh
npx playwright install chromium
npm test
npm run build
npm run evidence:p2
npm run evidence:honami
npm run measure:honami
npm run compare:cannon
npm run compare:controls
just browser-tests-software
just evidence-p3
```

Use `npm run evidence:p2 -- --frames-only` for screenshots and replay data, or `npm run evidence:p2 -- --video-only` to record the P2 showcase from the browser canvas. The capture script starts a local production preview. Set `IRON_CHROMIUM` to use an existing compatible Chromium executable. The P0 and P1 capture utilities remain available through `npm run evidence` and `npm run evidence:p1`.

## Honami grass test

Open the [CPU-only Honami fixture](http://127.0.0.1:5173/?renderer=ply2d&scene=honami) to watch the fixed-camera meadow. It keeps gameplay at tick zero, hides the interface and aircraft, and runs its seeded 45-second visual clock independently of the ordinary game. The default 25% density draws 8,123 blades in the matched composition; the normal tank scene keeps its full grass density. Compare the [25% default](http://127.0.0.1:5173/?renderer=ply2d&scene=honami&grass=0.25), [37.5% midpoint](http://127.0.0.1:5173/?renderer=ply2d&scene=honami&grass=0.375), and [50%](http://127.0.0.1:5173/?renderer=ply2d&scene=honami&grass=0.5) candidates on the target device. The mask and captured seeds stay deterministic. Use `npm run evidence:honami` and `npm run measure:honami` with the Vite server running to regenerate the stills and CPU measurements; set `IRON_GRASS_DENSITIES=0.25,0.375,0.5` for the density comparison.

| Review | Evidence |
| --- | --- |
| Matched original-wind control and Honami | 23 s: [control](evidence/honami/control-23.png) · [Honami](evidence/honami/honami-23.png); 28 s: [control](evidence/honami/control-28.png) · [Honami](evidence/honami/honami-28.png); 30 s: [control](evidence/honami/control-30.png) · [Honami](evidence/honami/honami-30.png); 35 s: [control](evidence/honami/control-35.png) · [Honami](evidence/honami/honami-35.png); 44 s: [control](evidence/honami/control-44.png) · [Honami](evidence/honami/honami-44.png) |
| Grass-only timeline | [12 s](evidence/honami/honami-12.png) · [23 s](evidence/honami/honami-23.png) · [28 s](evidence/honami/honami-28.png) · [30 s](evidence/honami/honami-30.png) · [35 s](evidence/honami/honami-35.png) · [44 s](evidence/honami/honami-44.png) |
| Matched sample metadata | [Capture hashes and camera](evidence/honami/captures.json) |
| CPU measurements | [Raw samples](evidence/honami/measurements.json) · [Method and summary](PERFORMANCE.md#honami-cpu-meadow) |

| Grass-only judgment at 1× | Result | Evidence |
| --- | --- | --- |
| Locate the invisible pair | **Pass, approximate** | Two separate radial clumps appear together by 30 s; their exact centers are weak in a single still. |
| Follow travel direction | **Pass** | The flattened patches and wake move right between 28 s and 35 s. |
| Tell when it leaves | **Pass** | Injection is zero at 35 s; residual motion fades toward the matched control by 44 s. |

Please review the matched timeline above for human legibility, especially whether the two footprints locate the pair reliably at gameplay zoom.

## P3 WebGPU evidence

P3 keeps `ply2d` as the default. WebGPU is selected with `?renderer=webgpu`; a missing adapter is shown as a visible `ply2d` fallback. The matched captures use the same seed, tick, camera, lighting, viewport, and logical resolution. The scripts record the actual backend and classify software versus hardware adapters. See [P3 measurements and hardware limits](PERFORMANCE.md).

`just evidence-p3` captures the software WebGPU path with Chromium and ffmpeg. To capture a supported hardware adapter, run `npm run build`, then run `npm run evidence:p3` with `IRON_CHROMIUM` set and `IRON_WEBGPU` unset. The capture script fails if Chromium falls back to `ply2d`. `just firefox-webgpu` probes Firefox's hardware adapter and compute path where the `bifrost-gpu` wrapper is available.

`npm run compare:controls` expects the P2 baseline commit `6e7517b` at `http://127.0.0.1:4186` and P3 at `http://127.0.0.1:4173`; use `IRON_P2_URL` and `IRON_P3_URL` to select other running builds.

| Scene | `ply2d` | WebGPU |
| --- | --- | --- |
| Idle, tick 0 | [PNG](evidence/p3/idle-000-ply2d.png) | [PNG](evidence/p3/idle-000-webgpu.png) |
| Idle, tick 1800 | [PNG](evidence/p3/idle-030-ply2d.png) | [PNG](evidence/p3/idle-030-webgpu.png) |
| Fixed-camera 30-second idle | [WebM](evidence/p3/idle-ply2d-30s.webm) | [WebM](evidence/p3/idle-webgpu-30s.webm) |
| Ford | [PNG](evidence/p3/ford-ply2d.png) | [PNG](evidence/p3/ford-webgpu.png) |
| Ridge | [PNG](evidence/p3/ridge-ply2d.png) | [PNG](evidence/p3/ridge-webgpu.png) |
| Turret sweep | [Early](evidence/p3/turret-early-ply2d.png) · [Late](evidence/p3/turret-late-ply2d.png) | [Early](evidence/p3/turret-early-webgpu.png) · [Late](evidence/p3/turret-late-webgpu.png) |
| Dusk and night impact | [Dusk](evidence/p3/dusk-impact-ply2d.png) · [Night](evidence/p3/night-impact-ply2d.png) | [Dusk](evidence/p3/dusk-impact-webgpu.png) · [Night](evidence/p3/night-impact-webgpu.png) |
| Handling comparison | [P2 vs P3 data](evidence/p3/controls-vs-p2.json) | [Capture manifest](evidence/p3/captures.json) |
| P2 tank-readability reference | [P2 daylight, commit `6e7517b`](evidence/p3/p2-daylight.png) | [P3 `ply2d`](evidence/p3/idle-000-ply2d.png) · [P3 WebGPU](evidence/p3/idle-000-webgpu.png) |
| Renderer measurements | [Measurements](evidence/p3/measurements.json) | [Firefox adapter report](evidence/p3/firefox-webgpu-check.json) · [Fallback screenshot](evidence/p3/firefox-no-adapter-fallback.png) |

The P2 tank reference is from commit `6e7517b` in Chromium 156. The P3 captures use Chromium 159 and a camera y-coordinate 23 world units different, so use this pair to inspect tank readability rather than pixel-level alignment.

## P2 evidence

The capture scripts write the P2 evidence to the ignored local directory `evidence/p2/`. Run them to regenerate these artifacts.

| Scene | Browser evidence |
| --- | --- |
| Matching daylight composition | [P1](evidence/p1/01-daylight.png) · P2 (`01-daylight.png`) |
| Living grass and tracks | Idle wind (`02-idle-wind.png`) · Parting grass (`03-grass-parting.png`) · Twin trails (`04-two-trails.png`) · Recovery (`05-recovery.png`) |
| Footprint and grounding | Mud pivot (`06-mud-pivot.png`) · Rock contact (`07-rock-contact.png`) · Tree contact (`08-tree-contact.png`) · Cliff contact (`09-cliff-contact.png`) · Slope shadow (`10-slope-shadow.png`) |
| Cannon stability | Matched P1 (`cannon-p1.png`) · Matched P2 (`cannon-p2.png`) · Sweep data (`cannon-comparison.json`) |
| Impacts | Ignition (`12-ignition.png`) · Fire (`13-fire.png`) · Charcoal smoke (`14-charcoal-smoke.png`) · Dissipation (`15-dissipated.png`) · Night illumination (`16-night-fire.png`) |
| Motion and timing | Browser gameplay video (`polish.webm`) · [Performance and limitations](PERFORMANCE.md) |

## P1 evidence

| View | Evidence |
| --- | --- |
| Matching daylight composition | [P0](evidence/01-field.png) · [P1](evidence/p1/01-daylight.png) |
| The first crater at a fixed camera | [Before](evidence/p1/02-before.png) · [Fireball](evidence/p1/03-fireball.png) · [After](evidence/p1/04-crater.png) |
| Terrain deformation | [Vehicle in the dry crater](evidence/p1/05-traverse.png) · [Overlapping impacts](evidence/p1/06-overlap.png) |
| Water and local light | [Splash plume](evidence/p1/07-water.png) · [Shore impact](evidence/p1/08-shore.png) · [Sunset](evidence/p1/09-sunset.png) · [Night](evidence/p1/10-night.png) |
| Vertical terrain | [Valley](evidence/p1/11-valley.png) · [Ramp](evidence/p1/12-climb.png) · [Crest](evidence/p1/13-crest.png) · [Ridge occlusion](evidence/p1/14-occluded.png) · [Descent](evidence/p1/15-descent.png) · [Slope impact](evidence/p1/16-slope-impact.png) |
| Browser recording | [Destruction gameplay video](evidence/p1/destruction.webm) |
| Measurements | [Telemetry](evidence/p1/17-telemetry.png) · [Performance and limitations](PERFORMANCE.md) |
