# Performance and visual validation

## Honami CPU meadow

Honami measurements use Chrome 158.0.8127.88 on Linux 6.18.68 with an AMD Ryzen 5 9600X, a 640 × 360 CSS viewport, and a 640 × 360 `ply2d` backbuffer. The browser device scale factor was 2; the renderer remained at its fixed logical 640 × 360 output. Both paths use seed 9720, camera `(530, 1400, 1)`, and a 60 Hz visual clock. Each value pools three repeated fixed-clock runs after a one-second warm-up. The density sweep uses the same deterministic seed mask in treatment and control.

| Grass density | Blades | Phase | Original-wind frame P50 / P95 | Honami frame P50 / P95 | Honami vegetation P50 / P95 |
| ---: | ---: | --- | ---: | ---: | ---: |
| 25% | 8,123 | Rotor hover, 22–27 s | 2.8 / 2.9 ms | 4.0 / 4.0 ms | 1.2 / 1.3 ms |
| 25% | 8,123 | Departure, 28–35 s | 2.8 / 2.9 ms | 4.0 / 4.1 ms | 1.2 / 1.3 ms |
| 37.5% | 12,153 | Rotor hover, 22–27 s | 3.3 / 3.3 ms | 4.5 / 4.6 ms | 1.7 / 1.8 ms |
| 37.5% | 12,153 | Departure, 28–35 s | 3.3 / 3.4 ms | 4.5 / 4.6 ms | 1.7 / 1.8 ms |
| 50% | 16,126 | Rotor hover, 22–27 s | 3.7 / 3.8 ms | 5.0 / 5.1 ms | 2.3 / 2.4 ms |
| 50% | 16,126 | Departure, 28–35 s | 3.7 / 3.8 ms | 5.0 / 5.1 ms | 2.3 / 2.3 ms |

The fixture defaults to 25% (8,123 blades); `?grass=0.375` and `?grass=0.5` expose the midpoint and previous density for device-side comparison. The normal tank scene keeps its full density. At 25%, the Honami CPU render pass measures 3.0 / 3.1 ms P50 / P95, against 2.8 / 2.9 ms for the original-wind control. The samples cover 900 hover frames and 1,260 departure frames per path at each density, and keep gameplay simulation tick at zero. Wind residuals remained finite in every Honami sample. Focused tuft probes confirm visible flattening above 0.12 during lateral travel and below 0.08 by 44 s. These synchronous samples use Chrome 158 on Linux and are not measurements from an iOS device or compositor-scheduled frame intervals. Reproduce the sweep with `IRON_GRASS_DENSITIES=0.25,0.375,0.5 npm run measure:honami` while the Vite server runs. Raw measurements are in [evidence/honami/measurements.json](evidence/honami/measurements.json).

## P3 WebGPU and driving

Measurements use Chromium 159.0.8154.107 on an AMD Ryzen 9 3900X, with a 1280 × 720 browser viewport and 640 × 360 logical output. The WebGPU measurements use the clearly identified SwiftShader software adapter. P50/P95/P99 are rolling browser frame intervals; CPU render time measures command submission and does not include GPU execution.

| Backend | Adapter | FPS | Frame P50 / P95 / P99 | CPU render / simulation | GPU time | Renderer memory estimate |
| --- | --- | ---: | --- | --- | --- | ---: |
| `ply2d` | CPU raster | 59.8 | 16.7 / 16.8 / 16.8 ms | 12.9 / 0.3 ms | — | — |
| WebGPU | SwiftShader software | 1.67 | 600.0 / 633.3 / 633.3 ms | 1.6 / 2.2 ms | 561.1 ms | 73,464,560 bytes (70.1 MiB) |

The WebGPU run advanced 2.25 simulation seconds during its 10-second wall-clock sample. Its JavaScript heap was 100.5 MB at the start and 20.1 MB at the end; the renderer estimate includes retained CPU arrays and GPU allocations, not total browser or driver memory. The software result is far below the 60 FPS target and is not representative of hardware WebGPU performance.

`bifrost-gpu vulkaninfo --summary` reports an NVIDIA GeForce RTX 2080 SUPER through Mesa Dozen, but neither Chromium 159 nor Firefox 162 exposes a WebGPU adapter on this host. Both browsers expose `navigator.gpu`, but `requestAdapter()` returns null; the app visibly selects its `ply2d` fallback. The Firefox check also confirmed that `VK_DRIVER_FILES` and `WGPU_ALLOW_UNDERLYING_NONCOMPLIANT_ADAPTER=1` reach the Firefox process. No hardware-WebGPU frame rate or memory result was collected.

The driving comparison uses five Playwright repetitions per build at 1280 × 720. P2 is commit `6e7517b`; P3 is commit `40751ee`. Each tap waits 100 ms after pressing `D`, then records the browser key event interval; event timing averaged about 115 ms. Reversal holds `D` for 300 ms, releases it, then holds `A` until signed speed becomes negative.

| Mean across five repetitions | P2 | P3 |
| --- | ---: | ---: |
| Tap key interval | 115.5 ms | 115.1 ms |
| First horizontal displacement | 0.24 world units | 0.86 world units |
| Stop after release | 30.4 ms | 25.8 ms |
| Reverse to negative signed speed | 194.8 ms | 57.8 ms |

Input replays also cover all 32 combinations of eight screen directions and four hull headings, plus slope, ford, cliff, wall, and manual takeover cases. The matched capture script verifies that each of its eight scene pairs has the same simulation state, tick, camera, and lighting before saving the images. The idle test confirms the vehicle and camera stay fixed while the world changes over the 30-second demo. The 30-second WebGPU clip contains 901 deterministically captured source frames; the `ply2d` clip is recorded from the live browser canvas.

Matched frames show differing water coverage and steep-face shading between the renderers despite identical scene state. Keep `ply2d` as the default until a browser-visible hardware adapter is qualified against the performance target and the visual differences are reviewed. WebGPU remains opt-in. The [P3 evidence index](README.md#p3-webgpu-evidence) links the images, clips, control data, and raw measurements. Use `just browser-tests-software`, `just evidence-p3`, and `just firefox-webgpu` to reproduce the available checks. For a hardware-capable browser, use the command in [the P3 validation notes](ARCHITECTURE.md#p3-validation-status).

## P2 methodology

Build with `npm run build` then run `npm run evidence:p2 -- --benchmark-only --route=1` for the original driving route and repeat with `--route=polish` for the showcase. Each route is sampled with diagnostics open at 640 × 360 and a 1280 × 720 browser viewport. The raw P2 data, video and screenshots are local under `evidence/p2/`. Chrome DevTools Protocol reports JavaScript heap use and backing storage separately. The FPS and P95 figures use rolling browser frame intervals. CPU pass times measure the rendering work itself.

## P2 results at 640 × 360

Headless Chromium 156.0.8078.4 on an AMD Ryzen 9 3900X. The original route comparison uses the same browser, CPU, display size, and logical resolution as P1.

| Build and route | Rolling FPS | Frame P50 | Frame P95 | Median CPU render |
| --- | ---: | ---: | ---: | ---: |
| P1, original drive | 59.0–60.0 | 16.7 ms | 16.7–16.8 ms | 11.5 ms |
| P2, original drive | 59.0–60.0 | 16.7 ms | 16.7–16.8 ms | 13.0 ms |
| P2, polish showcase | 55.8–60.0 | 16.7 ms | 16.7–33.3 ms | 12.6 ms |

P2 adds about 1.5 ms to the median render on the original route. The showcase's worst sampled window was the mature daylight smoke phase. Its sampled render took 20.2 ms and the rolling window fell to 55.8 FPS. The original drive and the first four showcase samples stayed near 60 FPS. The alternate framebuffers are covered by the browser controls and simulation-independence tests. These measurements cover the default framebuffer only.

| P2 metric | Original drive | Polish showcase |
| --- | ---: | ---: |
| Median vegetation pass | 3.7 ms | 3.1 ms |
| Median lighting pass | 1.7 ms | 2.0 ms |
| Median vehicle pass | 1.1 ms | 1.4 ms |
| Maximum sampled rut refresh | 0.3 ms, 1,073 samples | 0.4 ms, 1,521 samples |
| Peak active particles at sampled checkpoints | 56 | 227 |
| JavaScript heap used | 7.2–9.6 MiB | 5.2–9.1 MiB |
| Backing storage | 133.9–135.0 MiB | 133.9–135.2 MiB |

The measurements include the terrain atlas, water, vegetation and impact buffers. Chromium's heap and backing storage measurements omit other browser process memory. The production build and all 16 Chromium tests passed. The two benchmark runs logged zero browser console errors. Sampled rut timings are snapshots of the most recent refresh. The flora count depends on camera composition and counts blades eligible for rendering, including blades behind terrain and the vehicle.

## P2 limitations

- The hull and scenery colliders simplify the detailed render meshes. Move orders use direct steering and contact sliding, so an obstacle that requires a detour still needs a new destination or manual input.
- The six support points approximate suspension. Height and collision follow new track depressions immediately, while rut normals and visible terrain refresh in local batches every six ticks.
- Smoke and its terrain shadow remain stylized CPU effects. The heaviest impact phase can miss the 60 FPS refresh cadence.
- Deferred terrain inputs are available through the diagnostic probe. Model and vegetation normals and albedo remain in the source render inputs, and a complete deferred framebuffer is future work.

## Cannon coverage

The matched P1/P2 script samples 50 small yaw increments at each zoom, with camera position and lighting fixed. It counts bright cyan pixels in a region along the projected barrel. The table shows mean absolute frame-to-frame change divided by mean bright coverage. The metric captures changes in emission coverage during rotation, including legitimate changes in visible barrel area.

| Zoom | P1 | P2 automatic planes | P2 with XY preference |
| --- | ---: | ---: | ---: |
| 0.90× | 12.28% | 7.46% | 6.91% |
| 1.35× | 6.77% | 4.20% | 3.79% |
| 1.72× | 6.63% | 2.42% | 2.48% |

The continuous strips and local 2× raster account for most of the reduction. The `planeHysteresis` preference improves the two lower zoom samples and makes a small difference in the other direction at high zoom. The showcase also moves the camera and steps through three zoom levels. The cannon is sampled separately, while the rest of the framebuffer retains its normal pixel grid.

## P1 baseline

P1 was measured using the production build in headless Chromium 156.0.8078.4 on an AMD Ryzen 9 3900X. The browser displayed 1280 × 720 with the 640 × 360 logical framebuffer, effects enabled, and F1 telemetry open. P0 measurements used the same machine and browser. Each sample summarizes up to 240 animation-frame intervals. Pass timings are CPU measurements within the browser.

| Build and route | Rolling FPS | Frame P50 | Frame P95 | Visible grass |
| --- | ---: | ---: | ---: | ---: |
| P0, original driving demo | 59.2–60.0 | 16.7 ms | 16.7–16.8 ms | 20,064–20,738 |
| P1, original driving demo | 59.0–60.0 | 16.7 ms | 16.7–16.8 ms | 16,469–18,590 |
| P1, destruction demo | 57.5–60.0 | 16.7 ms | 16.7–16.8 ms | 15,989–17,373 |

The first sample of each P1 route includes startup and warm-up. Later samples of the destruction route held about 60 FPS. Higher ground, exposed cliffs, and excavation replace some plant-covered pixels. This reduces culled-in blade counts along the route without lowering the blade-placement density. Counts include blades whose pixels may be occluded.

| CPU pass | P0 driving median | P1 driving median | P1 destruction median |
| --- | ---: | ---: | ---: |
| Simulation | 0.3 ms | 0.2 ms | 0.3 ms |
| Vehicle rasterization | 0.7 ms | 0.7 ms | 0.7 ms |
| Vegetation | 2.5 ms | 2.3 ms | 2.3 ms |
| Terrain render | 3.3 ms | 3.9 ms | 3.8 ms |
| Water render | 1.5 ms | 1.4 ms | 1.2 ms |
| Lighting | 0.4 ms | 1.0 ms | 1.0 ms |
| Impact effect rendering | — | — | 0.4 ms |
| Total CPU render | — | 11.5 ms | 11.0 ms |

Projectile and impulse update and impact particle update each measured 0–0.1 ms at the sampled destruction checkpoints. These are sample times, not worst-case timings. The live destruction run recorded a **17.1 ms** peak terrain edit. Individually captured edits took **2.0–7.7 ms** and refreshed approximately **11,400–22,100** projected samples per observed crater. A first edit can exceed one frame budget even when rolling frame percentiles remain near the target.

The terrain route recorded the tank rising from **12.3** world units to **76.7** at the photographed crest. The ridge hid **13 of 25** sampled chassis points while the vehicle remained in motion. The destruction route drove the tank below river level at **−6.7** without changing the dry crater's water classification. The production capture recorded zero browser console errors. All eight Chromium tests passed, including the three P0 smoke tests.

[Raw P1 timings](evidence/p1/measurements.json) · [P1 route checkpoints](evidence/p1/checkpoints.json) · [Telemetry screenshot](evidence/p1/17-telemetry.png) · [P0 baseline data](evidence/measurements.json)

### P1 limitations at the time of measurement

- The river can deepen within its connected footprint. Craters outside the seeded channel remain dry even if later excavation could connect them.
- Terrain meshes are heightfields with steep, connected rock faces. Overhangs and caves are outside this representation. Camera elevation is adjustable, and camera yaw is fixed.
- The CPU terrain shadow pass uses sparse ray samples. Some shadow edges and foliage silhouettes appear stepped during zoom or lighting transitions.
- Move orders use direct steering. Terrain grade constrains driving, and decorative scenery provides visual occlusion only.
- Particle pools bound sustained impact effects and can recycle older fragments under heavy repeated fire. The geometric damage persists until reset. P1 performance was measured at the default quality in Chromium.
