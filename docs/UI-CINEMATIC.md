# Cinematic UI

The visual identity comes from the existing Home artwork: plum shadows, wine-red actions, ivory text and warm gold accents. `apps/web/src/ui/game-theme.css` owns the shared tokens. Home, chapter selection, loading, device gate, pause settings, HUD accents and navigation controls consume these tokens. The full-city map retains its geographic palette and semantic POI colors; its panels and actions use the game identity through scoped overrides in `navigation.css`. The original imported `hcm-map.css` stays intact.

## Artwork

Three original illustrations were generated with the built-in image_gen tool. Prompts, original source paths and output metadata are recorded in `assets/chapter-screens/artwork.json`. Final assets live in `apps/web/public/assets/chapters/`, with native 1672px, responsive 1280px and 560px cover variants in WebP. The Home logo is reused from `apps/web/public/assets/title-screen/`.

## Behavior and performance

`ChapterSelect` reads chapter availability from `CHAPTERS`; unavailable chapters stay disabled. Its native buttons preserve the original game entry route. Enter starts the available story; Escape returns home. The chapter menu does not import the 3D runtime or request the city atlas.

`ChapterLoading` consumes the existing runtime progress callback. It has no simulated progress, timer or extra render loop. It displays player-facing status copy, an accessible native progress bar and real percentage, and unmounts when the runtime is ready. Failed startup has a return action and expandable error details. Art remains decorative, so asset failure does not disable navigation.

No simulation, NPC, traffic, streaming, navigation algorithm or chapter loading behavior was changed for this presentation work.

## Local verification

- `npm run build`
- `npm test` (38 tests)
- `node tools/qa/campaign-n2n.mjs http://127.0.0.1:5190/ qa-out/campaign-final`
- `node tools/qa/title-screen-n2n.mjs http://127.0.0.1:5190/ qa-out/title-screen`
- `node tools/qa/navigation-n2n.mjs http://127.0.0.1:5190/ qa-out/navigation-theme-final webgpu`

Campaign captures cover 1920x1080, 1600x900, 1366x768, 1280x720, 1280x1024 and 3440x1440. Runtime verification uses real local WebGPU, movement, map open/close, pause/exit and an intentionally failed local collision request to test recovery. Reports and screenshots are in the ignored `qa-out` directory. No deployment is part of this change.