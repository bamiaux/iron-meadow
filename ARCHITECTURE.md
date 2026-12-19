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

A future WebGPU experiment can consume the authoritative fields and source voxel materials, rasterize visible terrain into deferred attachments, and evaluate hierarchical column occupancy as a separate backend. The current browser renderer and collision system require no graph traversal, volumetric acceleration structure, or real-time global illumination dependency.
