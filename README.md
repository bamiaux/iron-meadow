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
npm run compare:cannon
```

Use `npm run evidence:p2 -- --frames-only` for screenshots and replay data, or `npm run evidence:p2 -- --video-only` to record the P2 showcase from the browser canvas. The capture script starts a local production preview. Set `IRON_CHROMIUM` to use an existing compatible Chromium executable. The P0 and P1 capture utilities remain available through `npm run evidence` and `npm run evidence:p1`.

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
