# Performance and visual validation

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

## Remaining limitations

- The river can deepen within its connected footprint. Craters outside the seeded channel remain dry even if later excavation could connect them.
- Terrain meshes are heightfields with steep, connected rock faces. Overhangs and caves are outside this representation. Camera elevation is adjustable, and camera yaw is fixed.
- The CPU terrain shadow pass uses sparse ray samples. Some shadow edges and foliage silhouettes appear stepped during zoom or lighting transitions.
- Move orders use direct steering. Terrain grade constrains driving, and decorative scenery provides visual occlusion only.
- Particle pools bound sustained impact effects and can recycle older fragments under heavy repeated fire. The geometric damage persists until reset. P1 performance was measured at the default quality in Chromium.
