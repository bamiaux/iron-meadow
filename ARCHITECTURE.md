# Terrain ownership and rendering

## Authoritative fields

`World` owns the ground heightfield at two-world-unit spacing. Soil thickness, moisture, material, scorch, and vegetation damage live at the same sample spacing. Ground elevation, material, normal, grade, water depth, water level, and the visible surface are separate queries. The seeded river footprint defines connectivity. A connected sample carries water only when the bed lies below the river surface. A dry crater can extend lower than the river.

The simulation uses the same fields for projectile intersection, vehicle motion, and fragment contact. Each suspension sample follows the bed. Longitudinal grade reduces uphill speed, and movement checks the slope of each attempted step. The changing terrain is also the source of vegetation root heights and terrain lighting normals.

## Geometry and invalidation

The orthographic view currently holds yaw fixed. At this yaw, a regular heightfield can be rasterized exactly along camera-aligned columns. Each connected strip is projected forward and its depth is interpolated at covered pixels. The nearest surface wins even when a steep face folds across a valley or crater floor in screen space. The resulting terrain depth seeds ply2d's shared scene depth buffer. Picking reads the winning terrain sample, so a click on an occluded crater bottom selects the foreground surface at that screen pixel.

An impact applies a seeded distance brush with an irregular bowl, a displaced rim, and material-sensitive depth limits. It records the union of old and new projected bounds, including the derivative halo. Only this region is cleared and rasterized again. The raster considers every strip that can enter that projection rectangle, including unchanged foreground geometry. The same edit refreshes adjacent normals, river wave cells, affected prop anchors, and vegetation chunks. Chunk revisions expose the rebuild to diagnostics and tests. The terrain shadow pass samples the current heightfield directly, so subsequent frames see new rims and walls.

Camera elevation is a view change and rebuilds the projection cache. Simulation coordinates, brush ownership, materials, and water connectivity all stay in world space.

## Follow-up

- For rotatable yaw, triangulate the same world chunks and use either CPU tile rasterization or an isolated WebGPU experiment. Keep authoritative edits and collision queries on the existing fields first. Compare steep-wall depth, pixel stability, and cache rebuild costs before moving any render pass.
- Extend the river footprint with local, connected spill propagation. Add a conservative spill budget and keep dry depressions separate from the river when no connecting path exists.
- Refine vehicle contact with per-bogie constraints and use higher-resolution local terrain shadows around cliff crests. Validate those changes on the ridge route and repeated craters before increasing world scale.

## P2 separation and rendering inputs

Crater height, capped track microrelief, ground material, permanent damage, and spring compression have independent storage. `groundElevation` samples the physical sum of macro height and microrelief. Crossing a rut never changes its material. The vegetation grid carries its own horizontal velocities and slower pressure recovery. Temporary pressure never writes to the damage field. Terrain updates batch rut projection separately from crater edits and keep the normal and visible-surface cache derived.

The vehicle sweep uses a world-space rounded rectangle, a scenery bucket lookup, and six terrain support points. It checks translation and rotation in small increments, projects obstructed translation along the contact tangent, and derives tread travel from resolved movement. A collider stays the same at every camera elevation, zoom, and framebuffer size. Projectile segments share scenery cylinders with vehicle collision, and scenery destruction changes both collision and rendering state.

The renderer exposes a diagnostic surface sample. For terrain it returns the albedo palette entry, material, world normal, and camera depth. For model pixels, ply2d provides depth, object category, and emission, while unlit color, normal, and material inputs remain in the voxel model and shade callback. A complete per-pixel G-buffer for voxel actors and foliage is future work. Ambient ramps run on material albedo before the framebuffer is presented. Terrain dither is keyed to the world sample. The cannon uses local subpixel coverage only, preserving the crisp surrounding scene.

Contact darkness and chassis occlusion use the actual terrain receiver. Directional vehicle shadows use a low-resolution ply2d pass of the articulated volumes in light space. Each terrain or water receiver looks up its own projected light ray and compares depth, so the hull and turret can cast across a slope or disappear behind its crest.

## P3 — Browser WebGPU and driving (planned, #8)

Baseline P2 is 6e7517b. The preceding sections describe the CPU implementation. Keep it playable throughout. Work sequentially through #11, #12, #6, #13 and #7, then report on #8. Preserve existing demos, controls, diagnostics and the static Vite build. One branch and one integrated PR are sufficient.

### #11 — Input before graphics

Record the current driving baseline. Feed keyboard and input replays through the same controller. Scripted pose demos are useful for visuals but cannot qualify handling. Normalize screen directions including diagonals, project onto the ground, and decouple desired velocity from chassis yaw. Remove the hard angle gate. Choose automatic forward/reverse with hysteresis. Keep suspension, track travel, collision footprint and rotation consistent with actual movement. Avoid sustained sideways skating. Preserve independent aim, fire and move orders.

On flat grass test 100 ms taps from rest across eight directions and multiple hull headings. Target visible progress within 100 ms, braking within 200 ms on release and predictable reversals. These are tuning targets. Measure first displacement and stopping distance, check walls, slopes, water and manual takeover. Play the build.

### #12 — One world, two renderers

Use TypeScript, WebGPU and WGSL in the browser. Expose ?renderer=ply2d and ?renderer=webgpu. Keep ply2d as default pending review. Show the actual backend and fallback reason. Handle missing adapters and device loss. Never count fallback frames as WebGPU evidence.

Share fixed-step simulation, asset descriptions, seeded inputs and world queries. Keep collision and water independent of rendering. Use an orthographic 3D camera and a depth-tested GPU pipeline. Render the editable heightfield with local updates, articulated voxel-derived geometry, scenery, grass, water, projectiles and effects. Verify steep faces, dry depressions, shoreline transitions, tracks, terrain picking and partial ridge occlusion. Preserve the existing editable terrain and environmental dynamics.

Prefer a compact deferred opaque pass with albedo/material, normal, depth and emission. Keep IDs where needed. Resolve transparency separately. Choose formats by measured need. No CPU full-frame readback in normal play. A GPU upscale of the CPU frame does not qualify.

### #6 and #13 — Art direction and depth

The result should read as dense original 2D pixel art at gameplay zoom. Aim for weathered industrial science fiction in a lush, gently moving landscape. Build machinery and animation procedurally. Use chipped ivory plates, deep cool recesses, layered moving parts and selective cyan or amber accents. Stagger radar, antenna, vents, fans and lights. Give braking, firing and cooling distinct secondary motion.

Separate roof, sidewalls, tracks and turret by value. Cast the turret shadow onto the hull and the vehicle silhouette onto uneven ground and foliage. Add tight tread contacts, ambient occlusion and restrained ground/sky bounce. Use material-specific hue ramps, selective contours, stable world/object dithering and nearest presentation at 640×360. Preserve alternate resolutions. Avoid faceted low-poly surfaces, blanket blur and noisy highlights. Check slow cannon rotation and zoom for shimmer. Keep fire luminous, late smoke irregular and charcoal-black, soil fragments visually distinct.

### #7 and #8 — Evidence and decision

Capture 30 seconds at ?demo=idle with fixed camera, parked vehicle and no input or explosions. Coordinate tall grass, flowers, trees, water and drifting particles through wind. Show gradual recovery behind tracks in the driving clip.

Compare identical seeds, ticks, camera and lighting across both backends. Also compare against P2 for handling and tank readability. Include tap/reversal input, slow turret sweep, slope, ford and dusk/night impacts. Test simulation parity, build and run browser tests. Document adapter, browser, resolution, P50/P95/P99, CPU time, GPU time when supported and memory estimates in PERFORMANCE.md. Target 60 FPS at 640×360. Distinguish software and hardware adapters. If hardware is unavailable, report the gap and provide reproducible commands.

Make matched images and short clips accessible for review via the PR or linked artifacts. Ignored local paths alone are insufficient. State which renderer should ship and why. Leave the default switch and merge for review.

### Follow-ups outside P3

#1–#5 cover controls, playback, diagnostics, presets and capture UI. #9 then #10 cover soil conservation, deposition, connected flooding and dam overflow. Later compare simple bounce against radiance cascades only if warranted. Hierarchical occupancy, slab distance fields, full volumetric terrain and a native rewrite are outside this milestone.

## P4.0 benchmark

**Queued.** P3 retains its scope, order and default. Start only after human visual review of P3 and selection of a reproducible WebGPU baseline. Reconcile this plan with the actual P3 implementation first. No renderer migration or production compiler is authorized by the benchmark.

Tracking issue [#14](https://github.com/bamiaux/iron-meadow/issues/14). Run #15 fixtures → #16 raster comparison → #17 conditional geometry → #18 conditional sprites → #19 qualification. A documented skip clears a conditional dependency. Do not wait for the full #1–#5 UI suite. Reuse its features when available.

### Decision and constraints

Find the simplest browser-native pipeline that makes original procedural machinery read as detailed 2D pixel art in motion. Preserve rich color, layered silhouettes, worn industrial materials and independently animated parts against a living landscape. Visible polygon facets, soft full-frame filtering, flickering details and a flat hull are failures. Keep the P3 control response and simulation. The implementation may use real 3D internally.

Keep a single parametric description of components, pivots, articulation, stable surface identities, palette, materials and animation clocks. Generate geometry and optional view assets from that description. Keep visual exaggeration out of collisions, picking semantics, firing and movement. A full compiler IR, neural training and hand-drawn frames are unnecessary for this experiment.

### #15 — Reference and fixtures

Pin the reviewed commit, build, seed, fixed ticks, input log, object transforms, camera, lights, quality and logical resolution. Replay keyboard taps, reversals, braking and manual takeover through the player controller. Check equivalent gameplay state at fixed ticks with effects toggled and each renderer selected. Separate cosmetic randomness. Store the fixture manifest, reference images and exact reproduction commands.

Use a high-resolution geometric reference with visible coverage, depth, normals and persistent component, surface and local-position data. This is a sampled reference. Reproject correspondences in object space, reject occluded or incompatible samples and downweight uncertain boundaries. Check both directions for disocclusion. Never penalize legitimate hiding, blinking or recoil as flicker. Test the scorer on a frozen pose, deliberately blinking pixels, a disappearing feature and a correct occlusion.

Use 640×360 as primary, 384×216 and 960×540 for checks. Capture at fixed simulated 60 Hz separately from timed live runs. Include:

- Full slow yaw at 0.2 degrees per frame through the wrap seam, fast turns and direction changes. Repeat at fractional pixel offsets, including near-axis cannon edges.
- Subpixel translation, moving camera, independent radar/turret, continuous zoom through LOD boundaries, close and normal RTS views. Test multiple camera elevations and pitch/roll up to ±20 degrees in fixtures where feasible.
- Ridge and crater crossings, grass occlusion, a thin cyan strip behind cover, ford, long sunset shadows, headlights, night impacts and late smoke. Include a stationary 30-second living scene.
- Separate tuning views from held-out trajectories, offsets, scales and a second procedural silhouette. Fix acceptance tolerances before tuning. Evaluate full frames and tracked unit crops at integer enlargement.

### #16 — Isolate sampling and resolve

| Variant | Only intended change |
| --- | --- |
| A | Qualified P3 WebGPU unchanged. Document any existing AA. |
| A1 | Conventional four-sample MSAA color resolve. |
| A2 | Same geometry and sample count, custom semantic resolve. |
| A3 | A2 with bounded offline geometry optimization. |
| A4 | Optional projection-dependent feature rules on A3. |
| B / C | Same articulated deferred sprites before / after cyclic optimization. |

Keep camera, materials, lights, palette and postprocessing matched. If explicit detail geometry is needed, run the same change in both A1 and A2 and retain an unmodified control. Include a 2×2 SSAA comparison if texture aliasing dominates. Verify adapter support, actual sample count, attachment formats and validation errors. Report unsupported paths separately.

Use a shared screen-sized multisampled visibility or G-buffer. Read depth and integer tags per sample in a subsequent WGSL pass. MSAA estimates geometric coverage. A painted detail inside one polygon needs explicit coverage evaluation, a separate primitive or additional shading samples. Do not assume a portable sample pattern. A 10-byte/sample layout costs 8.79 MiB raw at 640×360 × 4, excluding resolves, transient buffers and alignment. Four samples differ from 4×4 SSAA.

1. Determine visible samples by depth. Never promote a hidden emitter through cover.
2. Choose a crisp identity from visible coverage and bounded semantic priority. Preserve intentional single-pixel lights. Test neighborhood cleanup separately and respect depth boundaries.
3. Integrate visible emission independently of identity promotion. Keep the physical light source independent of sprite pixel count.

Anchor terrain dither in world space and mechanical details in component space. Compare contact shadows, turret self-shadowing and long directional shadows. Test slight angular quantization only as a separate ablation. Measure stepping and lag as well as flicker.

### #17–18 — Conditional experiments

- A3 runs only on demonstrated A2 failures. Search 3–5 bounded parameters such as barrel width, luminous strip width, vent count, spacing and bevel. Start with a small grid on 24–36 tuning views plus short motion segments. Reject silhouette drift, intersections and lost articulation. A4 is only for residual scale failures. Test bounded thickening, merging and removal with hysteresis. No changes to simulation dimensions.
- If motion artifacts or scaling costs persist, compare B and C to the best raster variant at every relevant zoom. Do not assign renderers by distance in advance. Bake parts independently with material, local normal, depth and coverage. Keep pivots registered and evaluate a separate shadow proxy because hidden faces are unavailable. Compare synchronized near shadows and continuous long shadows.
- Optimize C across the closed yaw cycle, including last-to-first. Use visibility-weighted correspondence, feature survival and cluster continuity under motion and silhouette constraints. Validate adaptive angle sampling against uniform spacing, including lookup quantization and mirror asymmetries. Relative rigid orientation has three degrees of freedom. Screen rotation preserves continuous visibility but changes pixel coverage. Test slope and camera combinations before expanding atlases. Reprojection and multilayer depth images stay deferred unless a specific disocclusion failure warrants them.

### #19 — Score and select

Report four quality measures separately by feature, scene and projected size:

1. Survival of visible critical features, with missing and false-visible rates.
2. Excess connected components and accidental isolated pixels, exempting intentional points.
3. Short A→B→A identity reversals per valid motion-compensated sample, within four frames.
4. Silhouette disagreement and visible landmark position/velocity errors against the reference. Include worst jumps and frozen intervals so a static sprite cannot win.

Review randomized matched clips at native speed and slow motion. Compare readability, contact, perceived volume and mechanical life. Reject simulation divergence, through-wall details and severe motion regressions. Retain the simplest non-dominated option with a repeatable visible benefit. Keep P3 if inconclusive. Record why each more complex option was skipped or rejected.

Use 1/100/500 visible units with spread and overlapping layouts. Report actual visible pixel counts, overdraw and projected sizes. Include a separate 100k-blade stress run. Use the same scripted workload, warm up, then collect at least three 30-second runs per primary case with capture off. Record browser, OS, adapter, power mode, viewport, seed and commit. Prefer an integrated GPU plus a discrete GPU when available. Clearly separate software results and missing hardware.

Publish frame P50/P95/P99, CPU submission, GPU timings when supported, missed refreshes, peak CPU/GPU memory estimates and cold/warm compilation and cache sizes. Separate measured values, allocation arithmetic and hypotheses. Target 60 FPS at 640×360. Keep quality, time, memory and compilation as separate trade-offs. Include raw results, matched frames, accessible clips and commands in or linked from PERFORMANCE.md. No silent quality reductions or default switch.

### Later decisions outside the benchmark

- P5 develops coherent wind, vegetation recovery, independent idle rhythms and reactive effects. P6 compares direct shadows, ambient occlusion and local chromatic bounce after palette quantization. Test radiance cascades only for remaining visible gaps. Column masks and slab distance fields remain experiments.
- P7 tests 1,000 active units, shared spatial queries and incremental navigation. Define traversal from slope, water depth and loose deposits. Invalidate separate dirty chunks with neighbor halos instead of one large rectangle. Keep projected caches renderer-local. Profile TypeScript before introducing workers or WASM.
- P8 (#9) accounts for excavated material in rim, airborne transfers, deposits and exports independently of particle count. P9 (#10) conserves water with shared edge fluxes, bounded outflow and residual handling. Test rest, breach, overflow, drainage and offscreen parity. Hydraulic erosion is outside scope.
