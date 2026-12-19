# Iron Meadow

Iron Meadow is a playable sprite-stacking field test for one tracked vehicle in a continuous, reactive meadow. Drive the IM-19 Kestrel from the overgrown road through the grass and ford the river. The scene starts in daylight with both banks in view.

![Iron Meadow at the Kestrel Basin ford](evidence/01-field.png)

## Run locally

Use Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

Open [the local game](http://127.0.0.1:5173). The [30-second demonstration](http://127.0.0.1:5173/?demo=1) drives through the meadow, turns, crosses the ford, leaves wet treads on the far bank, and returns toward the water as the lighting changes. Press **R** to replay it. Steering manually or issuing a move command takes over from the script.

```sh
npm run build
npm run preview
```

The build produces a static site in `dist/`. The runtime uses bundled code and generates its terrain, models, and interface assets locally.

## Controls

| Input | Action |
| --- | --- |
| WASD, ZQSD, or arrow keys | Drive, brake, reverse, and steer. Steer at rest to pivot. |
| Mouse | Aim the turret independently. |
| Right-click | Drive toward the selected point. |
| Mouse wheel | Zoom. |
| Middle-button drag | Pan and release vehicle follow. |
| Space | Recenter and resume vehicle follow. |
| L | Toggle both headlights. |
| T | Transition between sunny afternoon, golden hour, and moonlit night. |
| F1 | Show performance telemetry and sun azimuth and elevation controls. |
| F2 | Compare the scene with environmental effects disabled or enabled. |
| F3 | Cycle 640 × 360, 960 × 540, and 384 × 216. |
| R | Reset the scene. |
| H | Hide or show the overlay. |

## Renderer and simulation

The fixed 60 Hz simulation interpolates the vehicle pose at render time. The terrain projection, blades, scenery, and vehicle share ply2d's depth buffer. The turret, barrel, hull, and both tracks use ply2d's volume rasterizer. The world spans roughly three default views in each direction and includes three shallow sections of the river.

The two treads stamp independently as their signed travel accumulates. Land imprints last up to 75 simulated seconds, and wet impressions dry sooner. The water simulation uses a bank-masked damped height field driven by bow, tread, and particle impacts. Grass bends from a moving wind field and nearby vehicle motion. Its short-lived compression and persistent tread marks are sampled in world coordinates.

The low-level renderer, upstream examples, and community gallery were reference material. The Kestrel and landscape are original procedural assets. [ply2d source and examples](https://github.com/danielwh2/ply2d), [Sprite-stacking gallery](https://sprite-stacking.dev/gallery)

## Browser validation

```sh
npx playwright install chromium
npm test
npm run build
npm run evidence
```

The evidence script starts a local production preview, captures deterministic demo checkpoints, and records live browser timing. Use `npm run evidence -- --frames-only` for screenshots and checkpoint data. Set `IRON_CHROMIUM` to use an existing compatible Chromium executable.

| Scene | Capture |
| --- | --- |
| Immediately playable starting view | [Field composition](evidence/01-field.png) |
| Grass bending and recovering behind the vehicle | [Grass and treads](evidence/02-grass.png), [same moment with effects off](evidence/11-grass-effects-off.png) |
| Tight turn and independent impressions | [Turn](evidence/03-turn.png) |
| River entry and bow waves | [Entry](evidence/04-river-entry.png) |
| Submersion, wake, and splashes | [Crossing](evidence/05-crossing.png) |
| Soft riverbank and wet treads | [Muddy exit](evidence/06-muddy-bank.png), [Wet tracks](evidence/07-wet-tracks.png) |
| Lighting transitions and headlights | [Golden hour](evidence/08-golden-hour.png), [Moonlit ford](evidence/09-headlights.png) |
| Diagnostics | [Telemetry](evidence/10-telemetry.png), [Performance and limitations](PERFORMANCE.md) |
