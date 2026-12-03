# TerrainWatch — Complete A-to-Z Technical & Simulation Documentation

**Project:** TerrainWatch — Interactive Landslide Awareness and Mountain Road Safety Simulator (`terrainwatch` v0.1.0)  
**Setting:** Kallubetta Valley (Western Ghats-inspired monsoon hillslope, roadcut highway `W0–W10`, settlement terrace, gullies, culvert & valley bridge)  
**Purpose of This Document:** Complete end-to-end engineering reference covering the exact problem statement, system architecture, full file inventory, tools and dependencies, mathematical terrain engine, simulation logic, disaster modules, spatial adaptation, evacuation guidance, 3D audio, observation logging, controls, and test verification.

---

## 1. Exact Problem Statement

### 1.1 Real-World Hazard & Educational Gap
Monsoon-triggered landslides in steep mountain corridors (such as Western Ghats roadcuts) rarely happen instantaneously without precursors. Communities, pedestrians, and drivers frequently miss or misinterpret early physical warning signs—toe seepage, surface runoff rills, turbid culvert flow, hairline ground cracks, soil heave, tilting trees, and minor rockfalls—or react unsafely once a failure begins (sheltering blindly without checking runout paths, or driving into mud-slick and debris-blocked road sections).

### 1.2 Engineering & Simulation Problems Solved by TerrainWatch
TerrainWatch was designed to solve five concrete technical and user-experience problems in a single deterministic, browser-based 3D simulator:

1. **Shared Deterministic World Without Visual/Physics Drift:**  
   All three modes (**Overview**, **Slope Watch** on foot, and **Road Watch** driving) must share the exact same `512 m × 512 m` terrain heightfield, road spline (`W0–W10`), culvert/bridge clearances, vegetation, houses, and simulation clock without resetting or desynchronizing when switching views.
2. **Observable Warning-to-Failure Progression in a Practical Session (~45–60 s):**  
   Early monsoon rain, wetting, physical precursor cues, initial scarp detachment, main slide movement, boulder debris propagation, culvert overflow, and road blockage must unfold cohesively within a ~45–60 second interactive demonstration window so neither pedestrians nor drivers finish before hazards occur.
3. **Genuine Seed-Based Replay Variability (No Identical Runs):**  
   Each simulation seed must deterministically alter the monsoon storm signature, failure-zone geometry, and a **4-beat disaster plan** (selecting different combinations, timings, cue types, and spatial anchors) while guaranteeing every seed produces a complete, uncancelled landslide experience.
4. **Spatial Observability & Terrain-Adaptive Feedback:**  
   In large `512 m × 512 m` terrain, fixed-coordinate cues can happen out of sight behind hills or far from the user. Events and hairline path cracks must adapt cleanly to valid sloping/road surfaces ahead of the player/vehicle (preserving safe shelter clearings, house interiors, road clearance, and escape corridors), while terrain footing slows walking on wet mud/unstable ground and vehicles brake/collide cleanly with road debris.
5. **Scientifically Grounded Evacuation & Telemetry Verification:**  
   Evacuation guidance must dynamically evaluate Candidate Areas A & B against actual slide runout, overflowing gullies, and blocked roads (switching to shelter-in-place or lateral high ground rather than routing users across active flow paths), backed by prominent 3D spatial disaster audio and a strictly read-only movement/disaster **Observation Logger** (`CSV`/`JSON` export).

---

## 2. System Architecture

TerrainWatch runs **100% locally in the browser** (zero runtime backend, zero external CDNs or network asset fetches). A single root shell (`App.tsx`) owns the shared terrain heightfield, static environment placements, shared `SimulationState`, `ObservationLogger`, and Web Audio controller (`MonsoonAudioController`), synchronizing them across the React HUD and the Three.js `@react-three/fiber` scene (`TerrainScene.tsx`).

```mermaid
flowchart TD
    APP["App.tsx (HUD, Seed/Mode Controls, Audio Unlock, Observation & Debug Panels)"] -->|"heightfield, placements, simulation, audioControllerRef"| SCENE["TerrainScene.tsx (R3F Canvas Loop & Live Adaptation)"]

    subgraph CoreData["Deterministic World & Simulation Core"]
        CFG["worldLayout.ts (Bounds, Road W0-W10, Streams, Shelters, Spawns)"]
        TERR["terrainGrid.ts + terrainHeightFunction.ts (257x257 Float32 Heightfield)"]
        ENV["placementRules.ts + settlementLayout.ts (Seeded Trees, Rocks, Houses)"]
        SIM["simulationEngine.ts + eventDirector.ts + landslideModel.ts (4-Beat Planner & Physics)"]
        ADAPT["spatialCueAdapter.ts + shelterEvaluation.ts (Path-Ahead Placement & GSI Evacuation)"]
    end

    CFG --> TERR
    TERR --> ENV
    TERR --> SIM
    SIM --> ADAPT

    SCENE -->|"useFrame stepSimulationState + adaptSimulationEvents"| ADAPT
    ADAPT -->|"displaySimulation / liveObservedSimRef"| MODS["3D Hazard Modules (WarningCues, NearPathCracks, Terrain/Veg/Debris/Hydro/Road)"]
    SCENE -->|"slope-watch"| SW["SlopeWatchController + slopeWatchPhysics.ts"]
    SCENE -->|"road-watch"| RW["RoadWatchController + roadWatchPhysics.ts"]
    SCENE -->|"evaluateDesiredDisasterAudioCues"| AUD["disasterAudioPlanner.ts + monsoonAudio.ts (3D Spatial Web Audio)"]
    SCENE -->|"read-only useFrame observe"| OBS["ObservationLogger + runtimePositionResolvers.ts (CSV / JSON Export)"]
```

### Key Architectural Principles
- **Single Source of Truth (`worldLayout.ts`):** Every coordinate, road waypoint (`W0–W10`), culvert (`W2b`, `W4`), valley bridge (`W9–W10`), stream polyline, candidate shelter (`area-a`, `area-b`), and spawn point comes from `DEFAULT_WORLD_LAYOUT`.
- **Immutable Step Simulation (`simulationEngine.ts`):** Physics and disaster state advance via pure step functions (`stepSimulationState`, `stepLandslideState`, `stepSlopeWatchPlayer`, `stepRoadWatchAssisted`, `stepRoadWatchVehicle`).
- **Live Adaptation Inside `useFrame`:** `TerrainScene.tsx` advances `simRef.current` every animation frame, runs `adaptSimulationEventsForObserver` (Slope Watch) or `adaptSimulationEventsForRoadWatch` (Road Watch), passes `liveObservedSimRef.current` directly to controllers/audio/logger without React state lag, and syncs React HUD state every `0.04 s` (`25 Hz`).
- **Strictly Passive Observation (`observation/`):** `ObservationLogger` records frame samples (`1250 ms` movement interval plus immediate disaster milestone transitions) without mutating simulation clocks, seeds, physics, or positions.

---

## 3. Tools, Tech Stack & Dependencies

### 3.1 Runtime Dependencies (`package.json`)
| Package | Version Constraint | Role in Project |
|---|---|---|
| `react` | `^19.3.1` | Component UI shell, HUD overlays, Pause modal, Debug & Observation panels |
| `react-dom` | `^19.3.1` | DOM mounting (`src/main.tsx`) |
| `three` | `^0.187.0` | 3D WebGL engine, `BufferGeometry`, `InstancedMesh`, procedural `CanvasTexture`, vector/quaternion math |
| `@react-three/fiber` | `^9.8.2` | Declarative React renderer for Three.js (`<Canvas>`, `useFrame`, `useThree`) |

*(Note: `@react-three/drei` is intentionally not used; camera OrbitControls uses Three.js's built-in `three/examples/jsm/controls/OrbitControls.js`, and there are zero external network presets or CDN fonts.)*

### 3.2 Development & Build Tooling (`package.json`)
| Tool / Package | Version Constraint | Role in Project |
|---|---|---|
| `typescript` | `^7.0.2` | Strict static type checking (`strict: true`, `noUnusedLocals`, `noUnusedParameters`, `noUncheckedSideEffectImports`) |
| `vite` | `^8.4.0` | ES-module dev server (`npm run dev`), `?url` MP3 asset bundling, production bundler (`vite build`) |
| `@vitejs/plugin-react` | `^6.3.0` | React JSX transform & Fast Refresh |
| `vitest` | `^5.1.2` | Fast Node-environment unit & integration test runner (`vitest.config.ts`) |
| `@types/react`, `@types/react-dom`, `@types/three` | `^19.3.3`, `^19.3.0`, `^0.187.0` | Type definitions |

### 3.3 Browser Web APIs Used
- **WebGL (`<Canvas shadows dpr={[1, 2]}>`)** for real-time 3D terrain, lighting, directional shadow maps (`2048 × 2048`), instanced foliage/debris, and mudflow shaders/textures.
- **Web Audio API (`AudioContext`, `AudioBufferSourceNode`, `PannerNode`, `GainNode`, `AudioListener`)** for positional 3D disaster audio playback (`tree-break.mp3`, `boulders_moving.mp3`, `mud-sluge.mp3`) and procedural event rumbles, unlocked on first `pointerdown`/`keydown`.
- **Pointer Lock API** (`requestPointerLock` / `exitPointerLock`) for first-person look in Slope Watch, with click-drag fallback.
- **Web Crypto API (`crypto.getRandomValues`)** for the HUD **Random Seed** generator (`100–9999`), with `Date.now()` LCG fallback.
- **Blob / Download API** for exporting `ObservationLogPanel` snapshots as `.csv` and `.json`.

### 3.4 NPM Scripts
- `npm run dev` — Starts local Vite dev server (`vite`).
- `npm run typecheck` — Runs `tsc --noEmit`.
- `npm run test` — Runs `vitest run` (`11` test files, `66` tests).
- `npm run build` — Runs `tsc --noEmit && vite build` (outputs to `dist/`).
- `npm run preview` — Serves the compiled `dist/` bundle locally.

---

## 4. Complete File & Directory Inventory

### 4.1 Project Root Files
| File | Size | Purpose |
|---|---|---|
| `index.html` | `360 B` | Single-page HTML shell loading `/src/main.tsx` |
| `package.json` | `739 B` | Dependencies and `dev` / `build` / `typecheck` / `test` / `preview` scripts |
| `package-lock.json` | `61,402 B` | Locked dependency tree |
| `tsconfig.json` | `581 B` | Strict ES2023 + `vite/client` TypeScript config (`include: ["src"]`) |
| `vite.config.ts` | `136 B` | Vite React plugin configuration |
| `vitest.config.ts` | `162 B` | Vitest Node environment targeting `src/**/*.test.{ts,tsx}` |
| `.gitignore` | `45 B` | Git ignore rules |
| `tree-break.mp3` | `170,496 B` | Root audio asset: tree snapping / falling cue |
| `boulders_moving.mp3` | `292,571 B` | Root audio asset: rockfall & sliding boulder debris cue |
| `mud-sluge.mp3` | `240,000 B` | Root audio asset: main landslide, slurry & muddy runoff cue |
| `WORLD_LAYOUT.md` | `26,422 B` | Spatial layout blueprint (bounds, road waypoints, culverts, settlement, shelters) |
| `TERRAIN_FOUNDATION.md` | `7,750 B` | Phase 1 heightfield math, grid spec, and terrain geometry documentation |
| `CHANGELOG.md` | `37,264 B` | Chronological implementation history (Changes #1–#18) |
| `log.md` | `60,578 B` | Multi-seed verification observation log snapshot |
| `PROJECT_DOCUMENTATION.md` | — | This A-to-Z technical reference document |

### 4.2 `src/` Directory Breakdown (`70` files)

#### Entry & App Shell
- `src/main.tsx` (`339 B`) — React 19 `createRoot` entry point.
- `src/vite-env.d.ts` (`38 B`) — Vite client ambient types (enabling `?url` asset imports).
- `src/App.tsx` (`22,556 B`) — Root component owning `heightfield`, `placements`, `simulation`, `mode`, `paused`, `audioRef`, `observationLogger`, HUD banners, mode/seed controls, and `<Canvas>`.
- `src/index.css` (`7,962 B`) — Dark HUD, mode bar, hazard warning banners, debug panel, observation log modal, crosshair, and pause overlay styling.
- `src/smoke.test.ts` (`204 B`) — Smoke test sanity check.
- `src/app/DebugSimulationPanel.tsx` (`8,234 B`) — Collapsible developer telemetry panel (`` ` `` shortcut) showing seed, signature, rainfall metrics, landslide phase, active modules, speed scales (`1x`/`2x`/`5x`), preset seeds (`1042`, `2077`, `4096`), and live Event Director records.
- `src/app/ObservationLogPanel.tsx` (`7,242 B`) — Collapsible read-only log viewer (`O` shortcut) with **User Movement Log** and **Disaster Event Log** tabs plus `Export CSV` / `Export JSON`.

#### Configuration (`src/config/`)
- `src/config/worldLayout.ts` (`7,741 B`) — Centralized typed `DEFAULT_WORLD_LAYOUT`: world bounds (`[-256, 256]`), region boxes (`vulnerableSlope`, `exposedScarpFace`, `monitoringPlateau`, `lowerSettlement`, `candidateAreaA/B`), waypoints `W0–W10`, culverts `W2b` & `W4`, bridge `W9–W10`, stream polylines, and spawns.

#### Terrain Subsystem (`src/terrain/`)
- `src/terrain/index.ts` (`657 B`) — Public barrel exports for terrain queries and mesh builder.
- `src/terrain/terrainTypes.ts` (`1,048 B`) — `TerrainHeightfield`, `TerrainSample` interfaces.
- `src/terrain/mathHelpers.ts` (`7,420 B`) — `clamp`, `lerp`, `smoothstep`, `smootherstep`, segment-distance projection, polyline projection (`projectOntoPolyline`), `sampleCentripetalCatmullRom`, `buildWindingStreamPolyline`.
- `src/terrain/terrainHeightFunction.ts` (`13,907 B`) — Analytical 5-layer Western Ghats height function (`sampleAnalyticalTerrainHeight`).
- `src/terrain/terrainGrid.ts` (`5,090 B`) — `257 × 257` heightfield generator (`createTerrainHeightfield`), bilinear height sampling, finite-difference gradient, slope degrees, surface normal, and combined `sampleTerrainPoint`.
- `src/terrain/terrainMeshGeometry.ts` (`10,376 B`) — Single-mesh `BufferGeometry` builder (`66,049` vertices, `131,072` triangles) and `computeTerrainVertexColors`.
- `src/terrain/TerrainMesh.tsx` (`1,642 B`) — React Three Fiber mesh wrapper with geometry lifecycle disposal.
- `src/terrain/terrainFoundation.test.ts` (`13,968 B`) & `src/terrain/terrainMeshGeometry.test.ts` (`5,362 B`) — `15` terrain math & mesh tests.

#### Static Environment (`src/environment/`)
- `src/environment/index.ts` (`937 B`) — Environment barrel exports.
- `src/environment/seededRng.ts` (`788 B`) — Deterministic 32-bit `Mulberry32` PRNG (`createSeededRng`).
- `src/environment/settlementLayout.ts` (`5,625 B`) — Footprints & floor elevations for `SETTLEMENT_HOUSES` (`house-1` to `house-6`, with `house-2` enterable), `MONITORING_STATION`, `VILLAGE_LANE_POINTS`, `PLANTATION_PATCH_BOUNDS`, and `CANDIDATE_SHELTERS`.
- `src/environment/placementRules.ts` (`11,479 B`) — Seeded procedural placement of `tallTrees`, `broadleafTrees`, `palms`, `shrubs`, `rocks`, and `plantationRows` respecting slope, road, stream, and settlement clearances.
- `src/environment/roadGeometry.ts` (`10,394 B`) — Extruded carriageway ribbon (`+0.16 m` deck lift), curbs, center lane markings, `W2b`/`W4` culvert headwalls/barrels, and `W9–W10` valley bridge structure.
- `src/environment/RoadAndCrossings.tsx` (`7,834 B`) — R3F rendering for paved road, culverts, bridge, and markings.
- `src/environment/StreamNetwork.tsx` (`8,158 B`) — Continuous winding water ribbons with dynamic turbidity tint and UV flow animation.
- `src/environment/VegetationAndRocks.tsx` (`13,526 B`) — `InstancedMesh` rendering for forest canopy/trunks/rocks plus dynamic Module B tilting/uprooting of trees inside the active failure zone.
- `src/environment/SettlementAndShelters.tsx` (`26,238 B`) — Houses (including detailed enterable `house-2` with 1.6 m south doorway, interior furniture, monitoring station hut, weather mast, rain gauge, and open wooden shelter canopies A & B).
- `src/environment/environmentFoundation.test.ts` (`8,946 B`) — `5` static environment placement & determinism tests.

#### Simulation & Event Subsystem (`src/simulation/`)
- `src/simulation/index.ts` (`1,257 B`) — Simulation barrel exports.
- `src/simulation/simulationTypes.ts` (`6,171 B`) — Types for `SimulationStage`, `DisasterBeatKind`, `CueType`, `SimulationEvent`, `RainfallState`, `LandslidePhase`, `FailureZoneConfig`, `ChannelHydrologyState`, `RoadDamageState`, and `SimulationState`.
- `src/simulation/cueCatalog.ts` (`5,757 B`) — Baseline catalog of 15 scientifically grounded GSI/NIDM warning cues and `TILTING_TREE_ANCHORS`.
- `src/simulation/eventDirector.ts` (`6,819 B`) — Deterministic episode signature selector (`selectEpisodeSignature`) and 4-beat seeded planner (`createSeededEventSchedule`).
- `src/simulation/simulationEngine.ts` (`9,161 B`) — Central simulation clock (`stepSimulationState`), monsoon squall rainfall model (`evaluateMonsoonIntensityMmHr`), infiltration/wetness/instability accumulation, rule-based cue activation, and landslide sync.
- `src/simulation/landslideModel.ts` (`13,490 B`) — Independent seeded failure-zone generator (`buildSeededFailureZone`), 7-phase landslide progression (`stepLandslideState`), 4-channel hydrology model, and road damage/blockage state.
- `src/simulation/spatialCueAdapter.ts` (`28,760 B`) — Slope Watch FOV/line-of-sight anchor solver (`adaptSimulationEventsForObserver`), Road Watch path-ahead anchor & road-damage sync (`adaptSimulationEventsForRoadWatch`), and proximity danger warning evaluator (`evaluateActiveSpatialDangerWarning`).
- `src/simulation/shelterEvaluation.ts` (`13,381 B`) — Multi-criteria safety validation of Candidate Areas A & B (`evaluateCandidateShelters`) and hazard-aware route evaluator (`evaluateEvacuationGuidance`).
- `src/simulation/simulationEngine.test.ts` (`6,978 B`), `src/simulation/landslideSimulation.test.ts` (`12,814 B`), `src/simulation/spatialAdaptiveEvacuation.test.ts` (`14,510 B`) — `20` simulation, progression, spatial placement, and evacuation tests.

#### Visual Hazard Modules (`src/hazards/`)
- `src/hazards/index.ts` (`1,035 B`) — Hazard module barrel exports.
- `src/hazards/failureZoneUtils.ts` (`6,730 B`) — `sampleFailureSpine`, `projectPointOntoFailureZone`, `evaluateLocalGroundInstability`, and `evaluateSlideSurfaceDisplacement`.
- `src/hazards/mudStreamUtils.ts` (`12,847 B`) — Procedural tileable muddy flow texture (`createMuddyFlowTexture`), ground/road surface sampling (`sampleGroundOrRoadSurfaceY`), and conforming ribbon/puddle/surge `BufferGeometry` builders.
- `src/hazards/MonsoonAtmosphere.tsx` (`4,808 B`) — Dynamic overcast sky/fog darkening and camera-centered 750-streak slanted monsoon rainfall (`THREE.LineSegments`).
- `src/hazards/WarningCues.tsx` (`26,140 B`) — Renders all active warning cues (`BranchingGroundCrack`, `ConformingMudStream`, `ConformingMudPatch`, tilting trees with root heave, bulge, scarp slump, rockfalls, pavement cracks, roadside debris).
- `src/hazards/nearPathCracks.ts` (`7,004 B`), `src/hazards/NearPathCracksModule.tsx` (`5,992 B`), `src/hazards/nearPathCracks.test.ts` (`5,096 B`) — Real-time hairline cracks placed `1.25–2.15 m` ahead on foot (`2.5–4.1 m` ahead of vehicle) + `4` unit tests.
- `src/hazards/TerrainFailureModule.tsx` (`15,341 B`) — Module A: Exposed scarp crescent shelf, 5 stepped crown tension fissures, and 7 moving displaced soil/turf slide lobes.
- `src/hazards/VegetationFailureModule.tsx` (`5,362 B`) — Module B supplement: 8 upturned root wads on the slope + 3 snapped roadside trunks toppling across the damaged carriageway.
- `src/hazards/DebrisMovementModule.tsx` (`6,081 B`) — Module C: Instanced 44 boulders + 60 wet mud clods (`frustumCulled={false}`) moving downslope at size-tiered speeds.
- `src/hazards/HydrologyResponseModule.tsx` (`6,663 B`) — Module D: Continuous terrain-conforming muddy sediment surge ribbons along `mainSlopeGully`, `eastSlopeGully`, `downstreamRavineAndValley`, W4 culvert plume, and W4 road overflow sheet.
- `src/hazards/RoadDamageModule.tsx` (`5,812 B`) — Module E: Asphalt cracks, downslope shoulder slump, mud slurry sheet, and 10 accumulated rubble mounds across the impacted road span.

#### Gameplay & Scene Controllers (`src/gameplay/`, `src/scene/`)
- `src/gameplay/index.ts` (`1,219 B`) & `src/gameplay/types.ts` (`2,335 B`) — Shared gameplay types (`ExperienceMode`, `RoadDriveMode`, `TerrainFootState`, `SlopeWatchState`, `RoadWatchState`).
- `src/gameplay/slopeWatchPhysics.ts` (`20,108 B`) & `src/gameplay/SlopeWatchController.tsx` (`12,694 B`) — First-person exploration physics (`5.5 m/s` walk, `8.5 m/s` sprint, `38°`/`46°` slope limits), `evaluateSlopeTerrainFeedback`, house-2 interior collision, hazard caught/sheltered checks, camera tremor/mud bob, and `SlopeWatchTelemetry`.
- `src/gameplay/roadWatchPhysics.ts` (`21,999 B`) & `src/gameplay/RoadWatchController.tsx` (`15,989 B`) — Utility vehicle physics (`20.0 m/s` max forward, `11.5 m/s²` accel, `32.0 m/s²` handbrake), traction modulation, front-bumper (`1.95 m`) debris collision, Assisted Driving curve & obstruction braking, 3D vehicle model with spinning wheels/brake lights, and chase camera.
- `src/gameplay/gameplayControllers.test.ts` (`13,674 B`) — `11` controller, house entry, terrain sharing, and assisted-braking tests.
- `src/scene/TerrainScene.tsx` (`11,117 B`) & `src/scene/OrbitCameraControls.tsx` (`2,459 B`) — Main R3F scene coordinator and overview orbit camera.

#### Audio Subsystem (`src/audio/`)
- `src/audio/disasterAudioPlanner.ts` (`8,782 B`) — Maps active adapted beats & landslide modules to `tree-break`, `boulders-moving`, and `mud-sluge` with exact live 3D coordinates and attenuation parameters.
- `src/audio/monsoonAudio.ts` (`13,085 B`) — Web Audio engine importing root MP3s via `?url`, preloading/decoding buffers on user gesture, updating `AudioListener` & `PannerNode` (`equalpower`, `inverse`), trimming MP3 loop edges (`0.04 s`), preventing frame restarts, and cleanly fading out on completion/pause/reset.
- `src/audio/disasterAudioPlanner.test.ts` (`12,136 B`) — `5` tests covering exact root asset loading, seed sequences (`2500`, `303`, `7777`), Slope/Road spatial coordinates, and mocked `AudioContext` non-duplication/reset cleanup.

#### Passive Observation Logger (`src/observation/`)
- `src/observation/index.ts` (`592 B`) & `src/observation/observationTypes.ts` (`2,014 B`) — Telemetry snapshot interfaces (`MovementLogEntry`, `DisasterEventLogEntry`, `ObservationLogSnapshot`).
- `src/observation/runtimePositionResolvers.ts` (`18,934 B`) — Resolves moving runtime coordinates for cues, landslide mass, debris front, W4 culvert overflow, and road blockage.
- `src/observation/observationLogger.ts` (`12,876 B`) — Read-only throttled logger + milestone emitter.
- `src/observation/observationExport.ts` (`6,997 B`) — Serializes logs to structured `JSON` and `CSV`.
- `src/observation/observationLogger.test.ts` (`9,600 B`) — `5` logger & non-interference tests.

---

## 5. How the Simulation Logic Works (A to Z)

### 5.1 Deterministic Terrain & World Generation
1. `createTerrainHeightfield` samples `sampleAnalyticalTerrainHeight(x, z)` across a `257 × 257` grid (`2.0 m` spacing, `X, Z ∈ [-256, 256]`, `Y ∈ [4, 112] m`).
2. Five deterministic analytical layers compose the terrain: macro ridge/valley geometry → Region 1 stepped escarpment & rock outcrops (`Z = -230 → 106 m`, `-45 → 44 m`) → flat monitoring/settlement/shelter plateaus → incised stream channels (`mainSlopeGully`, `eastSlopeGully`, `westernTributary`, `downstreamRavineAndValley`) → Catmull-Rom `W0–W10` road corridor (`7.0 m` carriageway + cut-and-fill shoulders).
3. `generateEnvironmentPlacements` runs deterministic `Mulberry32` passes (`createSeededRng`) to place forest trees, shrubs, boulders, and lower-valley plantation rows while enforcing stream/road/house exclusion rules.

### 5.2 Seed-Driven Randomisation & Orthogonal Salts
Every simulation seed produces a deterministic run while decoupling independent physical dimensions via distinct 32-bit XOR salts:
- `selectEpisodeSignature(seed)` (`seed ^ 0x9e3779b9`) → chooses `'sparse-warning'` (`p < 0.25`), `'gradual-monsoon'` (`0.25 ≤ p < 0.65`), or `'intense-squall'` (`p ≥ 0.65`).
- `createSeededEventSchedule(seed)` (`seed`) → generates the 4-beat event plan.
- `evaluateMonsoonIntensityMmHr(..., seed, ...)` (`seed ^ 0x517cc1b7`) → sets squall phase waves.
- `createInitialLandslideState` thresholds (`seed ^ 0x3c6ef372`) → varies instability trigger thresholds (`~0.48–0.57`).
- `buildSeededFailureZone(seed)` (`seed ^ 0x7f4a7c15`) → places crown (`X ∈ [12, 42]`, `Z ∈ [-162, -148]`), mid-slope (`Z ∈ [-114, -102]`), toe (`Z ∈ [-52, -45]`), slide half-width (`14–19 m`), depth (`2.6–3.6 m`), and road convergence (`targetRoadZ = -36.5`) independently from storm signature.

### 5.3 Monsoon Rainfall, Infiltration & Instability Physics (`simulationEngine.ts`)
Time steps `dtSeconds` are clamped to `[0, 0.1] s` (`simDt = clampedRealDt * timeScale`). Each real simulation second equals `1/40` compressed monsoon hour (`90` compressed monsoon seconds per sim second):
1. **Rainfall Rate (`intensityMmHr`):** Calm until `0.8 s`, ramping quickly over `~4.5 s` with dual sinusoidal squalls scaled by signature (`intense-squall`: `1.25×`, `gradual-monsoon`: `1.0×`, `sparse-warning`: `0.85×`).
2. **Cumulative Rain & Soil Wetness:**
   $$\text{cumulativeMm} += \text{intensityMmHr} \cdot \text{simDt} \cdot \frac{1}{40}$$
   $$\text{infiltration} = \frac{\text{intensityMmHr}}{48} \cdot 0.032 \cdot \text{simDt}, \qquad \text{drainage} = 0.003 \cdot \text{soilWetnessIndex} \cdot \text{simDt}$$
   `soilWetnessIndex` starts at `0.12` and saturates up to `0.96`.
3. **Runoff, Instability & Deformation Indices:**
   - `runoffIntensity` eases toward `clamp((intensityMmHr / 45) * 0.58 + soilWetnessIndex * 0.52, 0.04, 1.0)`.
   - `slopeInstabilityIndex` eases toward `clamp(soilWetnessIndex * 0.72 + clamp(cumulativeMm / 26, 0, 1) * 0.22 + runoffIntensity * 0.18, 0.02, 1.0)`.
   - `deformationEnergy` accumulates proportionally to `max(0, slopeInstabilityIndex - 0.22)`.
   - `sedimentFluxIndex` combines `runoffIntensity * 0.55 + slopeInstabilityIndex * 0.45`.

### 5.4 Seed-Based 4-Beat Event Director (`eventDirector.ts`)
Instead of fixed scripted timelines, each run selects **exactly 4 observable event beats** across staggered windows (`[4.2–7.8 s]`, `[9.2–13.6 s]`, `[14.8–20.2 s]`, `[20.8–27.2 s]`):
1. Picks 3 distinct precursor beats shuffled from: `'ground-shaking'`, `'tree-fall'`, `'ground-cracks'`, `'rockfall-debris'`, and `'road-blockage'`.
2. Inserts `'main-landslide'` at beat #3 (`35%`) or beat #4 (`65%`), and ensures `'road-blockage'` is never beat #1 (so vehicles always drive smoothly through an early beat before road closure).
3. Maps each beat to a catalog cue type and rule thresholds (`minWetnessThreshold`, `minCumulativeMm`, `minInstabilityThreshold`, `minRunoffThreshold`).
4. In `stepSimulationState`, a scheduled beat activates (`status = 'active'`, `progress = 0.22`) only when `elapsedSeconds >= scheduledTimeSec` **and** all physical thresholds are satisfied (with a `20 s` late cancellation fallback). Active beats ramp smoothly to `1.0` over `min(5.0, max(2.2, durationSec * 0.22))` and transition to `'completed'` after `durationSec` (`24 s` precursors, `32 s` main/blockage).

**Example Verified Seed Sequences:**
- **Seed `2500` (`gradual-monsoon`):** `tree-fall (5.2 s)` → `rockfall-debris (13.4 s)` → `ground-shaking (17.8 s)` → `main-landslide (21.3 s)`
- **Seed `303` (`intense-squall`):** `ground-shaking (6.6 s)` → `ground-cracks (11.2 s)` → `tree-fall (17.5 s)` → `main-landslide (24.3 s)`
- **Seed `7777` (`sparse-warning`):** `rockfall-debris (5.2 s)` → `road-blockage (12.9 s)` → `main-landslide (16.2 s)` → `tree-fall (24.1 s)`

### 5.5 Spatial Cue Adaptation & Path-Ahead Placement (`spatialCueAdapter.ts`)
Once a beat transitions to `'active'`, its coordinates are locked deterministically on its first active frame using a 32-bit FNV-1a cue hash (`seed ^ hashCueString32(...)`):
- **Slope Watch (`adaptSimulationEventsForObserver`):**
  - Searches a forward-facing cone aligned with the player's `observerYaw` (`dot >= 0.42` preferred, fallback `0.05`) at `9–28 m` ahead, requiring clear terrain line-of-sight (`hasClearSightline`), slope `8.5°–56°` (`12°–56°` for deformation/rock cues), `>= 5.5 m` separation between independent cues, off paved asphalt (`>= 4.5 m`), clear of houses/shelters, and outside the player's escape corridor toward validated high ground.
  - Inside House #2, anchors fall back safely onto the exterior slope outside the building.
- **Road Watch (`adaptSimulationEventsForRoadWatch`):**
  - Places each active beat `12–38 m` ahead along the `W0–W10` road spline (`vehicleRouteDistance + baseLead`, `>= 9.5 m` apart), offsetting shoulder cues (`tree-fall`, `rockfall-debris`, `ground-shaking`) `-2.6..-4.0 m` onto the upslope roadcut bank.
  - Synchronizes `landslide.roadDamage` (`affectedCenterX/Z`, `blockedRouteStartMeters`, `blockedRouteEndMeters`, `safeStopRouteMeters`, `debrisObstruction`, `fallenTreeObstruction`, `blocked`) to the active `road-blockage` or `main-landslide` beat so visual debris and vehicle collision match dynamically anywhere along `W0–W10`.
- **Proximity Danger Warnings (`evaluateActiveSpatialDangerWarning`):** Triggers contextual `WARNING` / `DANGER` HUD alerts when approaching active beat danger radii (`15–28 m`), entering moving landslide ground, or driving within `48–60 m` of an upcoming road hazard/blockage.

### 5.6 Near-Path Hairline Cracks (`nearPathCracks.ts`, `NearPathCracksModule.tsx`)
As soon as early ground wetting begins (`soilWetnessIndex >= 0.16 || elapsedSeconds >= 3.5`), slight multi-segment hairline cracks (`0.026–0.048 m` wide, `0.42–0.78 m` segment length) anchor directly in world coordinates **`1.25–2.15 m`** ahead of the walking observer in Slope Watch (or **`2.5–4.1 m`** ahead of the vehicle in Road Watch). They conform flush to terrain/road normals (`sampleGroundOrRoadSurfaceY`), never spawn inside House #2 or flat safe shelter clearings, and recycle cleanly (max `10` active).

### 5.7 Landslide Progression, Hydrology & Road Damage (`landslideModel.ts`)
1. **7 Phases (`stepLandslideState`):**
   - `monitoring` → `pre-failure-escalation` (`instabilityIndex >= 0.25` or `t >= 9s & wetness >= 0.24`)
   - Triggers when `elapsedSeconds >= triggerTimeSec` (synced with the `main-landslide` beat) and `instabilityIndex >= threshold || soilWetnessIndex >= 0.28` (or `triggerTimeSec + 2.5 s` failsafe):
   - `initial-detachment` (`0–3.5 s` post-trigger) → `main-movement` (`3.5–9.5 s`) → `debris-flow-propagation` (`9.5–16.5 s`) → `road-drainage-consequences` (`16.5–25.0 s`) → `stabilization-aftermath` (`25.0 s+`).
2. **Normalized Kinematics:**
   - `scarpSeparation = smoothstep(0, 6.5, postTriggerSeconds)`
   - `massDisplacement = smoothstep(1.5, 12.5, postTriggerSeconds)`
   - `debrisProgress = smoothstep(4.0, 17.5, postTriggerSeconds)`
   - `aftermathSettled = clamp((postTriggerSeconds - 25) / 7, 0, 1)`
3. **Channel Hydrology:** Region 1 channels (`mainSlopeGully`, `eastSlopeGully`, `downstreamRavineAndValley`) surge and trigger `W4` culvert choke overflow (`w4ChokeSurge = smoothstep(9.5, 19.5, postTriggerSeconds)`), whereas `westernTributary` rises with rain only and never overflows.
4. **Road Obstruction:** `roadDamage.blocked` activates strictly once `debrisObstruction >= 0.14 || fallenTreeObstruction >= 0.16` (or Road Watch beat obstruction `>= 0.25`), preventing premature blockage before debris arrives.

### 5.8 Gameplay Physics & Collision
- **Slope Watch (`slopeWatchPhysics.ts`):**
  - First-person `5.5 m/s` walk (`8.5 m/s` brisk walk) constrained by uphill (`38°`) / overall (`46°`) slope limits and circular/oriented colliders (trees, rocks, houses, shelter posts, and `house-2` walls + furniture + `1.6 m` south doorway).
  - `evaluateSlopeTerrainFeedback` classifies footing into `'stable'` (`1.0×`), `'wet-muddy'` (`0.74–0.90×` speed + subtle step bob), `'unstable'` (`0.70–0.85×` speed + tremor vibration & downslope slip jitter), and `'moving-debris'` (`0.44–0.65×` speed + strong downslope push).
- **Road Watch (`roadWatchPhysics.ts`):**
  - Utility vehicle (`W0 → W10` spline, `~690 m` total length, `~2.4 m` front-bumper half-length `VEHICLE_BUMPER_HALF_LENGTH = 1.95 m` + `2.5 m` clearance).
  - **Assisted Mode (`20` / `28` / `36 km/h`):** Follows spline tangents, slows into curves, applies monsoon caution speeds as cracking/failure escalates ahead, computes kinematic stopping cap `sqrt(2 * 5.2 * distToStopLine)` within `52 m` of obstruction, and halts cleanly (`assistedHaltedForHazard = true`) at `barrierFaceDistance`.
  - **Manual Mode (`W/S/A/D/Space`):** Enforces full front-bumper collision against impassable road debris and blocks driving through blocked spans (allowing reverse escape), while wet mud reduces `tractionFactor` (`0.52–0.92`) and steering grip.

### 5.9 GSI / NIDM Evacuation Guidance (`shelterEvaluation.ts`)
- **Site Screening (`evaluateCandidateShelters`):** Validates Candidate Areas A & B against `slope <= 20°`, `>= 90 m` from failure zone, `>= 45 m` from stream channels, `>= 75 m` from road blockage, and `elevation >= 28 m`.
- **Dynamic Route Safety (`evaluateEvacuationGuidance`):** Samples 18 points from the player's live `(x, z)` to each validated candidate shelter:
  - Rejects routes crossing the failure runout corridor, overflowing gullies (`< 14–18 m`), or blocked/flooded road (`< 20 m`).
  - If inside `house-2` with no safe outdoor corridor, recommends **`shelter-in-place`** (*move away from hillside wall, shelter beneath sturdy furniture*).
  - If outside with no safe path to A or B, recommends **`lateral-high-ground`** (*evacuate perpendicular to slide/gully flow*).
  - Once within `26 m` of a safely reachable validated area, confirms **`reached-safe-ground`**.

### 5.10 3D Spatial Disaster Audio (`disasterAudioPlanner.ts`, `monsoonAudio.ts`)
- Imports `tree-break.mp3`, `boulders_moving.mp3`, and `mud-sluge.mp3` directly from project root via Vite `?url` assets and decodes them into `AudioBuffer`s on first user interaction.
- Updates `AudioContext.listener` from live Three.js camera pose in both Slope Watch and Road Watch and routes cues through `PannerNode` (`panningModel: 'equalpower'`, `distanceModel: 'inverse'`).
- Maps active events strictly to physical meaning (`tree-break.mp3` for falling/uprooting trees, `boulders_moving.mp3` for moving rocks/boulders, `mud-sluge.mp3` for main landslide & mud/slurry flows), trims `0.04 s` MP3 loop edges to prevent seam clicks, prevents duplicate restarts, and fades out smoothly on completion/pause/mute/reset.

### 5.11 Controls & Keyboard Shortcuts
- **Global:** `` ` `` toggles Developer Debug panel · `O` toggles Read-Only Observation Log panel · `Sound On/Off` · `New Run` · `Random Seed`
- **Overview:** Left-drag orbit · Scroll zoom · Right-drag pan
- **Slope Watch:** Click canvas to lock mouse · `WASD`/Arrows move · `Shift` brisk walk · Walk through House #2 south doorway · `Esc`/`P` pause
- **Road Watch:** `M` toggle Assisted/Manual · `W/S` throttle/brake/reverse · `A/D` steer · `Space` handbrake · `C` reset chase camera · `Esc`/`P` pause

---

## 6. Verification & Test Suite Summary

All automated checks pass across the complete codebase (`node_modules\.bin\vitest.cmd run`, `npm.cmd run typecheck`, `npm.cmd run build`):
- **Total Passing Tests:** `66 / 66` across `11` test files (`terrainFoundation`, `terrainMeshGeometry`, `environmentFoundation`, `simulationEngine`, `landslideSimulation`, `spatialAdaptiveEvacuation`, `gameplayControllers`, `observationLogger`, `disasterAudioPlanner`, `nearPathCracks`, `smoke`).
- **Typecheck (`tsc --noEmit`):** `0` TypeScript errors under strict mode.
- **Production Build (`vite build`):** Bundles `82` modules + all three MP3 assets into `dist/` cleanly.
