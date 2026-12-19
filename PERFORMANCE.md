# Performance and visual validation

Measured with the Vite production build in headless Chromium 156.0.8078.4 on an AMD Ryzen 9 3900X desktop-class CPU. The browser viewport was 1280 × 720, with effects and the F1 diagnostics enabled. The capture script sampled seven points on the live 30-second route at the default quality, then sampled the alternate resolutions at the moonlit ford.

Frame percentiles use browser animation-frame intervals over up to 240 frames. Each render-stage timing measures CPU work within its own pass. The animation-frame intervals also reflect the browser's refresh cadence.

| Logical resolution | Scene | Rolling FPS | Frame P50 | Frame P95 | Visible grass |
| --- | --- | ---: | ---: | ---: | ---: |
| 640 × 360 | Full demo | 59.2–60.0 | 16.7 ms | 16.7–16.8 ms | 20,064–20,738 |
| 384 × 216 | Moonlit ford | 60.0 | 16.7 ms | 16.8 ms | 21,545 |
| 960 × 540 | Moonlit ford | 49.7 | 16.7 ms | 33.4 ms | 20,186 |

At 640 × 360 the median of the seven individual CPU samples was 0.3 ms for simulation, 0.7 ms for vehicle rasterization, 2.5 ms for vegetation, 1.5 ms for water rendering, 0.4 ms for lighting, and 3.3 ms for terrain. Vegetation counts include culled-in blades whose pixels may be occluded. The Playwright runs passed all three smoke tests and recorded zero browser console errors.

[Raw timing data](evidence/measurements.json) · [Deterministic checkpoints](evidence/demo-checkpoints.json) · [Telemetry screenshot](evidence/10-telemetry.png)

## Remaining limitations

- The shallow-water effect uses pixel highlights and a height field. Reflection detail is limited to procedural surface glints, and spray reads best in motion or at a closer zoom.
- Projected shadows use approximate canopy and hull shapes. Tree and rock silhouettes can show stepped pixels at fractional zoom.
- Trees and rocks are visual occluders. Move orders use direct steering, and the vehicle can drive through scenery.
- The highest quality setting missed 60 FPS in the measured night scene. The full-screen view crops the sides on tall or narrow displays.
