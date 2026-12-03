# TerrainWatch — Change Log

A single running record of every change made to the project, ordered by Change Number.

---

## Change #1 — Initial Project Foundation
- **Date:** 2026-12-01
- **What Changed:**
  - Initialized a fresh React (`19.3.1`), TypeScript (`7.0.2`), Vite (`8.4.0`), and Three.js (`0.187.0`) / React Three Fiber (`9.8.2`) project in an empty workspace.
  - Created `package.json`, `tsconfig.json`, `vite.config.ts`, `.gitignore`, `index.html`, `src/vite-env.d.ts`, `src/index.css`, `src/main.tsx`, and `src/App.tsx`.
  - Mounted a bare `<Canvas>` viewport with a neutral background and title overlay (no terrain, scenery, controls, or simulation logic yet).
- **What Works:**
  - `tsc --noEmit` passes with zero errors.
  - `npm.cmd run build` builds the production bundle cleanly.
  - `vite preview` serves the built app (`HTTP 200`).
- **What Was Fixed:**
  - N/A (initial setup from scratch).

---

## Change #2 — Vitest Test Runner Setup
- **Date:** 2026-12-01
- **What Changed:**
  - Installed `vitest@^5.1.2` as a dev dependency in `package.json`.
  - Added `"test": "vitest run"` script to `package.json`.
  - Added `vitest.config.ts` (`environment: 'node'`, `include: ['src/**/*.test.{ts,tsx}']`).
  - Added minimal smoke test in `src/smoke.test.ts`.
- **What Works:**
  - `npm.cmd test` executes Vitest and passes (`1` test file, `1` test).
  - `npm.cmd run build` continues to pass (`tsc --noEmit` + `vite build`).
- **What Was Fixed:**
  - Completed the missing Vitest test runner requirement from the initial foundation setup.


---

## Change #3 — Phase 1 Geographical Layout Design
- **Date:** 2026-12-01
- **What Changed:**
  - Created `WORLD_LAYOUT.md` defining the 512 m × 512 m Western Ghats fictional mountain valley (`Kallubetta Valley`), Y-up coordinate conventions, top-down ASCII map, coordinate schematic, elevation cross-section, all six interconnected regions, road waypoints (`W0–W10`), drainage/culvert hierarchy, starting positions, reserved locations for all 10 future warning cues, and heightfield technical recommendations.
- **What Works:**
  - Complete spatial specification ready for review prior to Phase 1 terrain mesh generation; existing app build and Vitest suite remain untouched.
- **What Was Fixed:**
  - N/A (new design documentation).


---

## Change #4 — Phase 1 Geographical Layout Math & Consistency Corrections
- **Date:** 2026-12-01
- **What Changed:**
  - Updated `WORLD_LAYOUT.md` after verifying all coordinates, slope angles, road distances/grades, culvert clearances, and stream profiles:
    - Recalculated Region 1 and cross-section slope angles from the actual coordinates (`18.7°–24.2°` macro hillside, `~19.5°` / `35.4%` central crown-to-toe scarp, `28°–38°` local benches/gullies, `~45°` roadcut bank).
    - Replaced any "stable" wording on Area A and Area B (including the ASCII map) with strictly unvalidated **candidate higher-ground clearings** pending Phase 1 terrain slope, drainage, and debris-path validation.
    - Verified all coordinates lie within `X ∈ [-256, +256]` and `Z ∈ [-256, +256]` (`512 m × 512 m`).
    - Added horizontal segment lengths to the `W0–W10` table, fixed `W2 → W2b → W3` grades (`9.7%` and `9.6%`) and `W0→W1` (`7.4%`) / `W3→W4` (`8.6%`) rounding, updated total road polyline length (`~689.1 m` horizontal / `~691.0 m` 3D), and aligned Road Watch start `(-215, 55.6, +8.5)` onto the `W0–W1` centerline.
    - Corrected the roadside ditch hydrology so `W3–W4` (`X ∈ [-25, +10]`) drains east into the Main Culvert inlet (`+10, 32.5, -39`) while `W4–W5` (`X ∈ [+12, +55]`) drains downhill eastward past `W5`, and aligned Cue #8–#10 coordinate bounds.
- **What Works:**
  - All stream polylines are strictly monotonically decreasing in `Y`, both road culverts have `3.5 m` vertical clearance, and all descriptive slopes, road grades, and coordinates are internally consistent.
- **What Was Fixed:**
  - Fixed the Region 1 / cross-section slope angle mismatch (degrees vs. percent gradient), removed premature stability claims on Candidate Areas A & B, corrected `W2–W2b–W3` table entries and total road length, and fixed the `W4–W5` uphill ditch drainage direction.


---

## Change #5 — Phase 1 Task 2: Mathematical Terrain Foundation
- **Date:** 2026-12-01
- **What Changed:**
  - Created centralized layout configuration `src/config/worldLayout.ts` encoding all approved bounds, landmarks, road waypoints (`W0–W10`), culverts, stream polylines, candidate higher-ground areas (`validatedSafe: false`), and spawns from `WORLD_LAYOUT.md`.
  - Created deterministic terrain math & spline helpers (`src/terrain/mathHelpers.ts`), types (`src/terrain/terrainTypes.ts`), 5-layer analytical terrain height function (`src/terrain/terrainHeightFunction.ts`), `257 × 257` heightfield generator and bilinear/gradient/slope/normal query utilities (`src/terrain/terrainGrid.ts`), and barrel module (`src/terrain/index.ts`).
  - Added automated terrain foundation validation suite in `src/terrain/terrainFoundation.test.ts` (`9` tests).
  - Created `TERRAIN_FOUNDATION.md` documenting the height function, grid, query API, and known limitations.
- **What Works:**
  - `npm.cmd test` passes (`2` test files, `10` tests passing).
  - `npm.cmd run typecheck` (`tsc --noEmit`) passes with zero errors.
  - `npm.cmd run build` builds cleanly.
- **What Was Fixed / Discovered:**
  - Adjusted `LANDMARKS.scarpToe` X coordinate to `-8` (within the cross-section band `X ∈ [-15, +10]`) so the toe-crest landmark sits on the roadcut crest beside the `X = +12` gully floor rather than inside the gully bottom.
  - Tightened lower-valley road shoulder blend around `W9–W10` and `(-12.6, 182.7)` after test verification revealed that `W9 (+15, 11, +135) → W10 (-40, 8, +230)` crosses the lower valley stream `(-15, 7.5, +135) → (-10, 5.0, +235)` at `(-12.6, +182.7)` (a `~3.2 m` crossing not reflected in the ASCII map of `WORLD_LAYOUT.md`, reported for review).


---

## Change #6 — Phase 1 Task 2A: Formalize Lower-Valley Road Bridge (`W9 → W10` Crossing)
- **Date:** 2026-12-01
- **What Changed:**
  - Verified exact crossing coordinates for `W9 (+15, 11, +135) → W10 (-40, 8, +230)` over the downstream valley stream `(-15, 7.5, +135) → (-10, 5.0, +235)`:
    - Active centripetal Catmull-Rom road spline intersection: `(-12.8456, +178.0878)` (`road Y = 9.4446 m`, `streambed Y = 6.4228 m`, `3.0218 m` deck-to-bed elevation difference).
    - Linear `W9 → W10` chord intersection: `(-12.6151, +182.6987)` (`road Y = 9.4937 m`, `streambed Y = 6.3075 m`, `3.1862 m` deck-to-bed elevation difference, `32.93°` skew angle).
  - Updated `WORLD_LAYOUT.md` (ASCII map, coordinate schematic, cross-section, Region 3, Region 4, and Section 6) to document the **Lower-Valley Road Bridge** as the third crossing while preserving `W9` and `W10` coordinates and keeping the `W4` and `W2b` culverts distinct.
  - Added `BridgeLocation` and `BRIDGES` (`lower-valley-bridge`) to `src/config/worldLayout.ts`, keeping `CULVERTS` unchanged.
  - Updated `applyRoadCorridor` in `src/terrain/terrainHeightFunction.ts` to read `layout.bridges` instead of hardcoded crossing coordinates.
  - Updated `TERRAIN_FOUNDATION.md` and added bridge crossing tests in `src/terrain/terrainFoundation.test.ts`.
- **What Works:**
  - `npm.cmd test`, `npm.cmd run typecheck`, and `npm.cmd run build` all pass cleanly (`11` tests across `2` test files).
- **What Was Fixed:**
  - Replaced the earlier hardcoded `(-12.6, 182.7)` linear-approximation offset in `terrainHeightFunction.ts` with the centralized `layout.bridges` spline intersection `(-12.8456, 178.0878)` and resolved the ASCII map / crossing documentation discrepancy in `WORLD_LAYOUT.md`.
  - Tightened bridge-span road shoulder blending (`bridgeMask`) so earthen embankment fill does not spill into the skewed stream approaches (`Z ≈ 166..192`), and tapered the `lowerBasin` depression southward (`Z > 105`) so the western and eastern floodplain banks remain cleanly above the incised `6.42 m -> 5.0 m` valley stream channel.


---

## Change #7 — Phase 1 Task 3: Visible 3D Terrain Mesh & Viewport Scene
- **Date:** 2026-12-01
- **What Changed:**
  - Created `src/terrain/terrainMeshGeometry.ts` (`buildTerrainGeometry`) generating a single indexed Three.js `BufferGeometry` directly from the `257 × 257` heightfield (`66,049` vertices, `131,072` indexed triangles, alternating quad diagonals for isotropic shading, area-weighted smooth vertex normals, and restrained elevation/slope/region vertex colors).
  - Exported `buildTerrainGeometry` from `src/terrain/index.ts`.
  - Created `src/terrain/TerrainMesh.tsx` rendering the terrain in one draw call with `meshStandardMaterial` (`vertexColors`) and automatic geometry disposal.
  - Created `src/scene/OrbitCameraControls.tsx` (using Three.js built-in `OrbitControls` with zero new dependencies) and `src/scene/TerrainScene.tsx` (sky background, far distance fog, hemisphere ambient light, and shadow-casting directional light).
  - Updated `src/App.tsx` and `src/index.css` to mount the full-valley perspective camera (`(-250, 215, 295)` targeting `(0, 36, -10)`) with soft shadows enabled and orbit hint overlay.
  - Added `src/terrain/terrainMeshGeometry.test.ts` (`5` geometry validation tests) and updated `TERRAIN_FOUNDATION.md`.
- **What Works:**
  - `npm.cmd test`, `npm.cmd run typecheck`, and `npm.cmd run build` pass cleanly (`16` tests across `3` test files).
- **What Was Fixed:**
  - Destructured `target` coordinates inside `OrbitCameraControls` so inline array props do not re-create `OrbitControls` across re-renders.


---

## Change #8 — Accelerated Task 1: Complete Static Environment
- **Date:** 2026-12-01
- **What Changed:**
  - Created `src/environment/seededRng.ts` (`createSeededRng`, `clusterDensity2D`) for deterministic placement.
  - Created `src/environment/roadGeometry.ts` and `src/environment/RoadAndCrossings.tsx`: extruded `W0–W10` road surface ribbon, gravel shoulders, dashed centerline markings, `W3–W5` masonry retaining wall, `W4` and `W2b` culvert headwalls/wingwalls/portals, and the Lower-Valley Road Bridge deck/parapets/abutments at `(-12.85, +178.09)`.
  - Created `src/environment/StreamNetwork.tsx`: indexed dark blue-green water ribbons along all 4 `STREAM_PATHS` polylines, aligned with carved terrain beds and passing beneath both culverts and the bridge.
  - Created `src/environment/settlementLayout.ts`, `src/environment/placementRules.ts`, and `src/environment/VegetationAndRocks.tsx`: non-uniform Western Ghats `InstancedMesh` flora and geology (tall rainforest trees, broadleaf shola trees, lower-valley palms, bushes, grass clumps, coffee/spice plantation rows, and weathered rocks/boulders) masked off roads, streams, clearings, and the exposed scarp face.
  - Created `src/environment/SettlementAndShelters.tsx`: Region 2 Monitoring Hut + weather mast, rain gauge, and observation rail; Region 5 village spur lane, 6 grounded rural houses, and utility poles; Region 6 **Candidate Shelter A** and **Candidate Shelter B** pavilions with `CanvasTexture` signboards explicitly labeled as unvalidated candidate shelters.
  - Integrated all environment components into `src/scene/TerrainScene.tsx` sharing one memoized `TerrainHeightfield`, added `src/environment/index.ts`, and added `src/environment/environmentFoundation.test.ts` (`4` tests).
- **What Works:**
  - `npm.cmd test`, `npm.cmd run typecheck`, and `npm.cmd run build` pass cleanly (`20` tests across `4` test files).
- **What Was Fixed:**
  - N/A (new environment implementation).


---

## Change #9 — Urgent Static Environment Repairs (Before Task 2)
- **Date:** 2026-12-01
- **What Changed:**
  - **Road Visibility (`W0–W10`):** Widened the terrain roadbed flat bench in `src/terrain/terrainHeightFunction.ts` (`effectiveBenchHalf = 5.1 m` outside crossings) so `2 m` grid triangles never ramp above the `±3.45 m` carriageway; updated `src/environment/roadGeometry.ts` to clamp asphalt ribbon edges strictly above `max(splineY, terrainY) + 0.16 m` with `polygonOffset` on road, shoulder, and centerline materials in `src/environment/RoadAndCrossings.tsx`.
  - **Camera & Terrain Boundaries:** Added solid perimeter side skirts (`buildTerrainSkirtGeometry` in `src/terrain/terrainMeshGeometry.ts`, rendered in `src/terrain/TerrainMesh.tsx`) down to `Y = -12 m`, and updated `src/scene/OrbitCameraControls.tsx` to clamp both orbit target bounds and camera height above `sampleTerrainHeight(heightfield, x, z) + 6.0 m` every frame.
  - **Road-Obstructing Vegetation:** Increased road clearance for all trees and palms (`9.5 m` + margin) and around culverts (`12 m`) and the lower-valley bridge (`14 m`) in `src/environment/placementRules.ts`, and embedded trunks slightly deeper (`-0.45 m`).
  - **Winding Gullies & Scarp Coloring:** Added `buildWindingStreamPolyline` in `src/terrain/mathHelpers.ts` shared by both `applyStreamCarving` (`src/terrain/terrainHeightFunction.ts`) and `src/environment/StreamNetwork.tsx` so the two slope gullies wind naturally with slimmer channel water; raised the steep-rock color threshold in `src/terrain/terrainMeshGeometry.ts` (`31°–44°`) to remove broad brown bands around Candidate Area A and the `W0–W7` hillside shoulders.
  - **Lighting:** Boosted `hemisphereLight` intensity (`1.08`) with brighter ground bounce and added a soft non-shadow fill directional light in `src/scene/TerrainScene.tsx`, and lifted shaded tree/trunk tones in `src/environment/VegetationAndRocks.tsx`.
  - **Tests:** Added road-ribbon clearance (`0` buried vertices across `W0–W10`) and stricter tree-clearance checks in `src/environment/environmentFoundation.test.ts`.
- **What Works:**
  - Continuous asphalt road ribbon and centerline visible across `W0–W10`, terrain skirts seal all 4 perimeter edges, orbit camera stays above terrain everywhere, gullies wind naturally, and all tests/typecheck/build pass.
- **What Was Fixed:**
  - Fixed buried `W0–W7` asphalt road, under-terrain camera clipping and open floating terrain slab, road-edge tree encroachment, ruler-straight gullies, overly broad brown roadcut/Area A coloration, and dark shadow contrast.


---

## Change #10 — Accelerated Task 2: Both Playable Experiences (Slope Watch & Road Watch)
- **Date:** 2026-12-01
- **What Changed:**
  - Created `src/gameplay/types.ts` and `src/gameplay/index.ts` defining `ExperienceMode` (`overview`, `slope-watch`, `road-watch`) and controller/physics contracts.
  - Created `src/gameplay/slopeWatchPhysics.ts` and `src/gameplay/SlopeWatchController.tsx`: first-person exploration spawning at `SPAWN_POINTS.slopeWatch` (`(-132, 84, -118)`), `WASD`/Arrow movement, `Shift` brisk walk, pointer-lock mouse look (plus click-drag fallback), automatic pause on `Escape` / pointer-lock release, terrain-following eye height (`+1.7 m`), steep-slope climbing restrictions (`> 38°` uphill / `> 46°`), world-bound clamping, and obstacle collision sliding against trees, boulders, monitoring hut, houses, and shelter columns.
  - Created `src/gameplay/roadWatchPhysics.ts` and `src/gameplay/RoadWatchController.tsx`: drivable forest/survey utility jeep spawning at `SPAWN_POINTS.roadWatch` (`(-215, 55.6, +8.5)`), `W` accelerate, `S` brake/reverse, `A/D` steer, `Space` handbrake, terrain-aligned pitch/roll, steerable/spinning wheels, brake-reactive taillights, road-corridor containment (`<= 3.0 m` from `W0–W10` spline), and smooth terrain-clamped third-person chase camera.
  - Updated `src/environment/VegetationAndRocks.tsx`, `src/scene/OrbitCameraControls.tsx`, `src/scene/TerrainScene.tsx`, `src/App.tsx`, and `src/index.css` so all three modes share the exact same persistent terrain, road, streams, vegetation, and structures without rebuilding the world, with clean mode switching, live telemetry, pause/resume modal, and reset/return-to-overview controls.
  - Added `src/gameplay/gameplayControllers.test.ts` (`8` tests).
- **What Works:**
  - `npm.cmd test`, `npm.cmd run typecheck`, and `npm.cmd run build` pass cleanly (`29` tests across `5` test files).
- **What Was Fixed:**
  - N/A (new playable experience controllers and UI).


---

## Change #11 — Urgent Road Continuity & Settlement Placement Fix
- **Date:** 2026-12-01
- **What Changed:**
  - **Road Continuity (`W0–W10`):** Increased spline station density in `src/environment/roadGeometry.ts` (`28 -> 60` samples per segment, `661` stations spanning `W0` to `W10`), aligned `buildCenterLineGeometry` above `max(splineY, groundY) + 0.21 m` so markings never dip below asphalt on curves, lowered the Lower-Valley Bridge structural deck slab (`y = -0.05 -> -0.22 m` in `src/environment/RoadAndCrossings.tsx`) so the asphalt carriageway and dashed centerline continue cleanly across the bridge deck instead of being buried under the concrete box, and pulled back the Overview camera (`(-265, 240, 345)` targeting `(-10, 32, 10)` in `src/App.tsx` and `src/scene/OrbitCameraControls.tsx` / `src/scene/TerrainScene.tsx`) so both `W0` and `W10` endpoints frame cleanly.
  - **Settlement & Pole Road Exclusion:** Relocated `house-1` in `src/environment/settlementLayout.ts` from `(32, 124)` (`4.38 m` from `W8 → W9`, clipping the road edge) to `(42, 176)` on the flat lower settlement terrace (`~41 m` from the ghat road, `~35 m` from the village lane, elevation `~11.8 m`), added explicit `HOUSE_ROAD_MIN_CLEARANCE` (`13.0 m`) and `HOUSE_LANE_MIN_CLEARANCE` (`8.0 m`) filtering in `src/environment/SettlementAndShelters.tsx`, and replaced hardcoded utility pole coordinates (three of which sat `1.2–3.1 m` inside the carriageway) with spline-offset placement (`+5.6 m` outside the road shoulder).
  - **Tests:** Updated `src/environment/environmentFoundation.test.ts` to assert full `W0–W10` endpoint span, zero buried edge/quarter/center/centerline points, and road/lane clearance for every house.
- **What Works:**
  - Continuous visible asphalt and dashed centerline from `W0` through both culverts and the bridge to `W10`, zero houses or utility poles intersecting the road, and all tests/typecheck/build pass.
- **What Was Fixed:**
  - Fixed `house-1` and 3 utility poles obstructing the road, fixed the concrete bridge deck slab covering `24 m` of asphalt/centerline on `W9 → W10`, and improved spline density + overview camera framing for `W0–W10`.


---

## Change #12 — Accelerated Task 2 Complete: Road Watch Assisted Driving & Enterable House
- **Date:** 2026-12-01
- **What Changed:**
  - **Road Watch Assisted Driving & Camera Reset:** Extended `src/gameplay/types.ts`, `src/gameplay/roadWatchPhysics.ts` (`createRoadWatchContext` matching `60` samples/segment across the full `W0–W10` spline, `findClosestRouteDistance`, `sampleRoadSplineAtDistance`, `stepRoadWatchAssisted`), and `src/gameplay/RoadWatchController.tsx` with automatic spline following from `W0` all the way to `W10`, curve speed moderation, `25 / 40 / 55 km/h` cruising speed selector, pause/resume, seamless `Assisted ↔ Manual` switching (`M` key or UI button), and third-person chase camera reset (`C` key or `Reset Cam` button).
  - **Enterable Settlement House (`house-2`):** Updated `src/environment/settlementLayout.ts`, `src/environment/index.ts`, and `src/environment/SettlementAndShelters.tsx` (`EnterableRuralHouse`, `WallWithWindow`, `computeHouseFoundation`, `sampleEnterableHouseFloorY`, `worldToHouseLocal`) to give `house-2` at `(52, 125)` a grounded interior floor, front entrance steps, `1.6 m`-wide open doorway with swung wooden door leaf, glazed windows in three walls, timber ceiling, warm interior point light, and procedural table, chairs, bed, and storage shelf while keeping all other houses exterior-only.
  - **Interior Wall & Furniture Collisions:** Updated `src/gameplay/slopeWatchPhysics.ts` and `src/gameplay/SlopeWatchController.tsx` (`buildSlopeWatchEnvironment`, `resolveOrientedHouseCollisions`) so the Slope Watch player walks smoothly up the entrance steps through the doorway and collides cleanly with interior walls and furniture.
  - **UI & Tests:** Updated `src/scene/TerrainScene.tsx`, `src/App.tsx`, `src/index.css`, and `src/gameplay/gameplayControllers.test.ts` (`10` tests covering Slope Watch exploration, entering/exiting `house-2` + interior collisions, Manual driving, full `W0 → W10` Assisted Driving completion, and `Assisted ↔ Manual` handoff).
- **What Works:**
  - `npm.cmd test`, `npm.cmd run typecheck`, and `npm.cmd run build` pass cleanly (`32` tests across `5` test files).
- **What Was Fixed:**
  - Unified Road Watch spline sampling density (`60` samples/segment) with `roadGeometry.ts` so vehicle physics and the visible `W0–W10` road match 1:1.


---

## Change #13 — Task 3: Shared Simulation Clock, Rainfall Progression & Landslide Warning Cues
- **Date:** 2026-12-01
- **What Changed:**
  - **Shared Simulation Core (`src/simulation/`):** Created `simulationTypes.ts`, `cueCatalog.ts`, `eventDirector.ts`, `simulationEngine.ts`, and `index.ts` providing one central simulation clock, deterministic seeded PRNG schedules (`gradual-monsoon`, `sparse-warning`, `intense-squall` episode signatures), event lifecycle transitions (`scheduled`, `active`, `completed`, `cancelled`), gradual monsoon rainfall intensity vs. cumulative rainfall integration, soil wetness proxy, and strict separation between warning cues and major landslide failure (`landslideTriggered: false`).
  - **Monsoon Atmosphere & Stream Response:** Created `src/hazards/MonsoonAtmosphere.tsx` (sky/fog darkening, adapted lighting, and camera-centered falling rain streaks scaled by rainfall intensity) and updated `src/environment/StreamNetwork.tsx` so water ribbons gradually turn silt-laden brown (`turbidity`) and swell (`flowMultiplier`) as runoff rises.
  - **Warning Cues (`src/hazards/WarningCues.tsx`, `src/hazards/index.ts`):** Implemented independently controlled, terrain-grounded cues driven strictly by Event Director state: slope-toe seepage patches, upper scarp runoff rills, widening upper-crown tension cracks, toe ground bulge & minor scarp slump, tilting scarp-margin trees (`TILTING_TREE_ANCHORS` excluded from static trees in `src/environment/placementRules.ts`), small roadcut rockfall fragments, and `W3–W5` road cues (pavement cracks, shoulder mud fan, storm runoff crossing `W4`, and roadside debris).
  - **Audio, HUD & Developer Debug Panel:** Added procedural Web Audio rain & subtle earth-cracking rumbles (`src/audio/monsoonAudio.ts`), collapsible developer verification panel (`src/app/DebugSimulationPanel.tsx`) with seed presets, time-scale controls (`1x / 2x / 5x`), and event table, and wired shared simulation persistence across mode switches in `src/scene/TerrainScene.tsx`, `src/App.tsx`, and `src/index.css`.
  - **Tests:** Added `src/simulation/simulationEngine.test.ts` (`7` tests).
- **What Works:**
  - `npm.cmd test`, `npm.cmd run typecheck`, and `npm.cmd run build` pass cleanly (`39` tests across `6` test files).
- **What Was Fixed:**
  - N/A (new shared simulation and warning-cue system).


---

## Change #14 — Task 4: Modular Landslide Simulation, Environmental Destruction & Dual-Mode Gameplay
- **Date:** 2026-12-01
- **What Changed:**
  - **Shared Landslide Event State & Candidate Shelter Validation (`src/simulation/`):** Added `landslideModel.ts`, `shelterEvaluation.ts`, and extended `simulationTypes.ts`, `simulationEngine.ts`, and `index.ts` so all disaster modules subscribe to one deterministic seeded `LandslideState` (`monitoring` -> `pre-failure-escalation` -> `initial-detachment` -> `main-movement` -> `debris-flow-propagation` -> `road-drainage-consequences` -> `stabilization-aftermath`). Validated Candidate Higher Ground Areas A & B against terrain slope, failure runout, drainage channels, and road blockage.
  - **Modular Environmental Destruction (`src/hazards/`, `src/environment/`):** Implemented independently controllable systems driven by shared `SimulationState`:
    - Module A (`TerrainFailureModule.tsx`): widening crown fissures, irregular stratified scarp face with exposed roots/rock ledges, and segmented hummocky soil lobes sliding downslope along terrain gradients (`failureZoneUtils.ts`).
    - Module B (`VegetationAndRocks.tsx`, `VegetationFailureModule.tsx`): failure-zone trees progressively tilting, riding displaced ground, uprooting with exposed root plates, and falling onto the slope and `W3–W5` carriageway while unaffected trees stay standing.
    - Module C (`DebrisMovementModule.tsx`): instanced boulders and wet soil clods traveling at size/type-appropriate speeds down gullies and accumulating at the slope toe and roadcut.
    - Module D (`StreamNetwork.tsx`, `HydrologyResponseModule.tsx`): per-channel stage rise and heavy sediment coloration, turbulent eddies, `W4` culvert discharge surge, and localized overflow onto the road deck at `W4` without flooding unrelated streams.
    - Module E (`RoadDamageModule.tsx`): localized `W3–W5` asphalt cracking, shoulder slumping, mud slurry, and piled debris obstruction.
  - **Module F Gameplay & Extended Debug UI (`src/gameplay/`, `src/scene/TerrainScene.tsx`, `src/app/DebugSimulationPanel.tsx`, `src/App.tsx`, `src/index.css`):** Added Slope Watch ground tremor, footing slip/downslope slide on moving ground, caught failure state, and validated shelter evacuation feedback (`area-a` / `area-b`); added Road Watch surface vibration, muddy slick traction reduction, impassable debris collision blocking, and Assisted Driving safe braking halt ahead of `W3–W5` debris; extended `DebugSimulationPanel` with landslide phase, active modules, failure-zone extent, debris progression, stream/W4 overflow, road obstruction, and player/vehicle hazard proximity.
  - **Tests:** Added `src/simulation/landslideSimulation.test.ts` (`8` tests covering all 6 landslide phases, seed determinism & variation, spatial localization, `W4` culvert overflow vs non-overflowing western tributary, shelter evaluation, Slope Watch footing/caught/shelter outcomes, Road Watch traction/blockage/Assisted halt, and controlled reset).
- **What Works:**
  - `npm.cmd test`, `npm.cmd run typecheck`, and `npm.cmd run build` pass cleanly (`47` tests across `7` test files).
- **What Was Fixed:**
  - Replaced `distanceToPolyline2D` with `projectOntoPolyline` in `shelterEvaluation.ts` and corrected `TerrainGradient` field names (`dhdx`/`dhdz`) in `slopeWatchPhysics.ts`.


---

## Change #15 — Read-Only Movement and Disaster Event Observation Log
- **Date:** 2026-12-02
- **What Changed:**
  - **Independent Passive Observation System (`src/observation/`):** Created `observationTypes.ts`, `runtimePositionResolvers.ts`, `observationLogger.ts`, `observationExport.ts`, and `index.ts` to passively sample player and vehicle world positions (`X, Y, Z`), movement states, cumulative distance travelled, road route distance, speed, and Assisted/Manual mode every `1.25 s` plus key state transitions, alongside runtime disaster event coordinates, start/end paths, metrics, timestamps, and simulation seeds.
  - **Read-Only Observation Log UI (`src/app/ObservationLogPanel.tsx`, `src/index.css`):** Added a collapsible bottom-left panel (`Obs Log (O)` / `O` shortcut, accessible across Overview, Slope Watch, and Road Watch even while paused) organized into **User Movement Log** and **Disaster Event Log** tabs with local **Export CSV** and **Export JSON** downloads containing simulation `seed`, `runId`, and `mode`.
  - **Passive Controller & Scene Wiring (`SlopeWatchController.tsx`, `RoadWatchController.tsx`, `TerrainScene.tsx`, `App.tsx`):** Hooked read-only observers into `useFrame` updates without altering simulation time, physics, seeds, event timing, visuals, or controls, and ensured clean run separation on `New Run` / seed changes.
  - **Tests:** Added `src/observation/observationLogger.test.ts` (`5` tests).
- **What Works:**
  - `vitest`, `tsc --noEmit`, and `vite build` pass cleanly (`52` tests across `8` test files).
- **What Was Fixed:**
  - N/A (new strictly read-only observation and export subsystem).


---

## Change #16 — Visibility, Timing & Experience Correction (45–60 s Window)
- **Date:** 2026-12-02
- **What Changed:**
  - **Compressed Demonstration Timeline (`src/simulation/`):** Adjusted `evaluateMonsoonIntensityMmHr`, `deriveSimulationStage`, infiltration, and cue ramp timing in `simulationEngine.ts`; compressed Event Director schedule windows in `eventDirector.ts` (`2–9.5 s` hydrological/seepage/stream cues, `9.5–17 s` ground cracks/bulging/tilting trees, `18.5–25.5 s` rockfall/rumbling/W3–W5 road cues, `rampWindow` `2.5–5.5 s`, initial cue `progress = 0.2`); and compressed `landslideModel.ts` trigger (`29.5–33.3 s`) & phase durations so detachment/main movement run `30–40 s`, debris flow/road blockage/W4 culvert overflow run `38–56 s`, and stabilization begins `~56 s+`.
  - **Slope Watch Overlook Spawn (`src/config/worldLayout.ts`, `src/gameplay/slopeWatchPhysics.ts`):** Moved `SPAWN_POINTS.slopeWatch` to the gentle (`5.5°`) W2b–W3 roadside overlook `(-40, 40.6, -26)` looking Northeast (`yaw = -0.88`, `pitch = 0.08`) with unobstructed line-of-sight across the roadcut, early warning cues (`30–60 m` away), `W4` culvert (`51 m`), and Region 1 scarp (`~104 m`), plus natural pathing east along `W3–W4` or west back to Area A.
  - **Road Watch Approach Pacing (`src/gameplay/roadWatchPhysics.ts`, `src/App.tsx`):** Updated default Assisted Driving cruise speed to `20 km/h` (`[20, 28, 36] km/h`) with monsoon hazard approach caution (`4.85 m/s`) once pre-failure/cracking escalates, ensuring the vehicle arrives at `W3` during `30–40 s` and halts safely (`assistedHaltedForHazard = true` at `~206.9 m`) ahead of the `W3–W5` debris blockage instead of finishing `W10` beforehand.
  - **Cue Visual Scale & Progress Milestones (`src/hazards/WarningCues.tsx`, `src/observation/runtimePositionResolvers.ts`):** Enlarged seepage patches, runoff rills, crown cracks, ground bulge, scarp slump, tilting-tree lean (`~24–25°`), roadcut rockfalls, and `W3–W5` road cues; added `started / progressing / completed` cue logging milestones; regenerated `log.md` across both modes.
  - **Tests:** Updated timing/spawn assertions across `simulationEngine.test.ts`, `landslideSimulation.test.ts`, and `gameplayControllers.test.ts` (including verifying full `W0` start in Assisted Driving halts safely before blockage).
- **What Works:**
  - `npx.cmd vitest run`, `npx.cmd tsc --noEmit`, and `npx.cmd vite build` pass (`52` tests across `8` test files).
- **What Was Fixed:**
  - Fixed Road Watch completing `W0–W10` before disaster onset, fixed 5 cues cancelling prematurely at `0%` due to slow wetness buildup, and fixed distant `152 m+` Slope Watch starting placement.


---

## Change #17 — Spatially Adaptive Landslide Experience, Terrain Resistance & GSI Evacuation
- **Date:** 2026-12-02
- **What Changed:**
  - **Rule-Based Seeded Simulation (`src/simulation/`):** Replaced fixed-timer activation with rule-based physical progression metrics (`slopeInstabilityIndex`, `deformationEnergy`, `sedimentFluxIndex`) and seeded trigger rules (`minCumulativeMm`, `minWetnessThreshold`, `minInstabilityThreshold`, `minRunoffThreshold`, `triggerInstabilityThreshold`) across `simulationTypes.ts`, `eventDirector.ts`, `simulationEngine.ts`, and `landslideModel.ts` so every valid seed (`1042`, `2077`, `4096`, random seeds) drives a complete, deterministic landslide without mass cancellations.
  - **Spatially Adaptive Event Director (`src/simulation/spatialCueAdapter.ts`, `src/scene/TerrainScene.tsx`):** Evaluated Slope Watch observer position to adapt eligible active warning cues onto physically valid, visible nearby sloping terrain (preferring `~8–13 m` clearance, `>= 7 m` safety buffer, stream/road snapping where appropriate, escape-corridor preservation, and zero fabricated hazards inside safe flat clearings) while preserving shared Road Watch scenario coordinates.
  - **Enhanced Visual Progression (`src/hazards/WarningCues.tsx`, `src/hazards/HydrologyResponseModule.tsx`):** Upgraded ground cracks into irregular multi-branching fissures with exposed soil edges; added root heave/exposure and stronger tilt on creeping trees plus spatially adapted local tilting trees; added animated downhill muddy water slugs & sediment flecks traveling through gullies and ravines plus animated downhill overland runoff streaks.
  - **Terrain-Dependent Movement Feedback & Directional Audio (`src/gameplay/slopeWatchPhysics.ts`, `SlopeWatchController.tsx`, `src/audio/monsoonAudio.ts`):** Added `evaluateSlopeTerrainFeedback` classifying `stable`, `wet-muddy`, `unstable`, and `moving-debris` terrain resistance, speed moderation, soft muddy step bob, intermittent unstable footing slip, proximity tremor, and continuous directional stereo-panned low-frequency ground rumble.
  - **GSI Evacuation & Route Validation (`src/simulation/shelterEvaluation.ts`, `App.tsx`, `src/observation/`):** Implemented `evaluateEvacuationGuidance` assessing Candidate Areas A & B against active slide runout, gullies, downstream valleys, blocked roads, and indoor shelter-in-place scenarios (never crossing active flow paths), plus full multi-seed Observation Log capture & exports (`terrainFootState`, `speedMultiplier`, `rumbleIntensity`, `nearestEventDistanceMeters`, `recommendedEvacuationTarget`, `routeSafetyStatus`).
  - **Tests:** Added `src/simulation/spatialAdaptiveEvacuation.test.ts` (`4` tests).
- **What Works:**
  - `npx.cmd vitest run`, `npx.cmd tsc --noEmit`, and `npx.cmd vite build` pass cleanly (`56` tests across `9` test files). Multi-seed observation verification recorded across `1042`, `2077`, and `4096` in `log.md`.
- **What Was Fixed:**
  - Addressed `30–142 m` distant cue spawning in Slope Watch, added moving water/mud animations rather than static tint shifts, and prevented evacuation guidance from routing users across active flow paths.



---

## Change #18 — RNG Decoupling, Muddy Stream Rendering, Blockage/Collision Fixes & 4-Beat Path-Ahead Events
- **Date:** 2026-12-03
- **What Changed:**
  - **RNG Decoupling & Random Seed Controls (`src/simulation/landslideModel.ts`, `src/app/DebugSimulationPanel.tsx`, `src/App.tsx`):** Decoupled `buildSeededFailureZone` onto an independent deterministic salt (`seed ^ 0x7f4a7c15`), exposed a Random Seed trigger button and active `Seed #...` HUD badge, and improved spatial cue hashing in `src/simulation/spatialCueAdapter.ts` (FNV-1a hash of cue ID + seed + identity with `>= 5.5 m` separation between independent cues).
  - **Continuous Muddy Water Streams (`src/hazards/mudStreamUtils.ts`, `src/hazards/WarningCues.tsx`, `src/hazards/HydrologyResponseModule.tsx`, `src/environment/StreamNetwork.tsx`, `src/hazards/RoadDamageModule.tsx`):** Replaced discrete muddy sphere/box droplets with continuous terrain- and road-conforming UV-scrolled muddy stream ribbons and culvert/overland overflow sheets.
  - **Road Watch Blockage, Assisted Braking & Bumper Collision (`src/simulation/simulationEngine.ts`, `src/gameplay/roadWatchPhysics.ts`, `RoadWatchController.tsx`, `src/App.tsx`):** Synced `roadDamage.blocked` with actual debris/fallen-tree obstruction thresholds (`debrisObstruction >= 0.14 || fallenTreeObstruction >= 0.16`) so blockage does not trigger prematurely, implemented front-bumper (`1.95 m`) obstruction detection in both Assisted and Manual driving with smooth kinematic braking ahead of impassable debris, and generalized `App.tsx` hazard status banners beyond `W3–W5`.
  - **Slope Watch Landslide & Debris Visibility (`src/hazards/DebrisMovementModule.tsx`, `src/hazards/TerrainFailureModule.tsx`, `src/environment/VegetationAndRocks.tsx`, `src/hazards/VegetationFailureModule.tsx`):** Added `frustumCulled={false}` on dynamic instanced landslide/debris meshes, increased scarp exposure contrast, and expanded fissures (`5`), soil/turf lobes (`7`), boulders (`44`), and clods (`60`).
  - **4-Beat Seed-Based Dynamic Path-Ahead Events (`src/simulation/simulationTypes.ts`, `src/simulation/eventDirector.ts`, `src/simulation/spatialCueAdapter.ts`, `src/gameplay/slopeWatchPhysics.ts`, `src/scene/TerrainScene.tsx`):** Replaced near-identical cue timelines with a deterministic 4-beat seed planner (3 precursor/road beats + `main-landslide`, distinct cue types, `road-blockage` excluded from beat #1), placed Slope Watch beats in front of the observer's heading/FOV (`observerYaw`) and Road Watch beats `+12..38 m` ahead along `W0–W10` synced with `roadDamage`, and added active `evaluateActiveSpatialDangerWarning` HUD alerts.
  - **Tests:** Expanded/updated `simulationEngine.test.ts`, `spatialAdaptiveEvacuation.test.ts`, and `landslideSimulation.test.ts`.
- **What Works:**
  - `vitest` (`57` tests across `9` test files), `tsc --noEmit`, and `vite build` pass cleanly.
- **What Was Fixed:**
  - Fixed mathematically coupled storm/failure-zone RNG draws, spherical/globular mud droplets, premature Road Watch blockage and vehicle pass-through, Slope Watch instanced landslide frustum culling, and identical event ordering across seeds.
