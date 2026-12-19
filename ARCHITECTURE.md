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
