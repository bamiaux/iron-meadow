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

## P3 — Browser WebGPU and driving (#8)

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

### P3 validation status

The opt-in WebGPU backend, shared simulation, input changes, matched captures, and software-adapter browser tests are ready for review. Keep `ply2d` as the shipping default. This host exposes an NVIDIA RTX 2080 SUPER through Vulkan, but Chromium 159 and Firefox 162 both return no WebGPU adapter; no hardware-WebGPU performance result is available. The SwiftShader path verifies rendering and gameplay parity but misses the 60 FPS target, so it cannot qualify hardware performance. The matched captures also show differences in river coverage and steep-face shading. See [P3 evidence](README.md#p3-webgpu-evidence) and [P3 performance results](PERFORMANCE.md#p3-webgpu-and-driving).

On a host with a browser-visible hardware adapter, run `just gpu-info`, then `nix shell nixpkgs#chromium nixpkgs#ffmpeg -c bash -c 'IRON_CHROMIUM="$(command -v chromium)" node tests/capture-p3.mjs'` to collect hardware measurements. `just evidence-p3` captures the reproducible SwiftShader path; `just firefox-webgpu` checks Firefox adapter and compute support.

### Follow-ups outside P3

#1–#5 cover controls, playback, diagnostics, presets and capture UI. #9 then #10 cover soil conservation, deposition, connected flooding and dam overflow. Later compare simple bounce against radiance cascades only if warranted. Hierarchical occupancy, slab distance fields, full volumetric terrain and a native rewrite are outside this milestone.
