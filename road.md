# Landslide Simulation on the W0–W10 Mountain Road Corridor: Hazard Progression, Physical Impacts, and Road Watch Driver Perception

**Scope:** This document explains how **TerrainWatch** simulates monsoon-triggered landslides across the Kallubetta Valley mountain highway (`W0–W10`) and how the **Road Watch** gameplay & vehicle subsystem perceives, reacts to, renders, and logs those road hazards in real time.

---

## 1. Mountain Road Corridor & Vulnerable Infrastructure

All road geometry and crossings are defined in [`src/config/worldLayout.ts`](src/config/worldLayout.ts) (`ROAD_CORRIDOR`, `CULVERTS`, `BRIDGES`):

- **Spline Alignment (`W0 → W10`):** Sampled with a centripetal Catmull-Rom spline (`60` samples/segment in [`createRoadWatchContext`](src/gameplay/roadWatchPhysics.ts) and [`src/environment/roadGeometry.ts`](src/environment/roadGeometry.ts)), descending continuously from **`W0 (-220, 56, 10)`** (elevation `56 m`) to **`W10 (-40, 8, 230)`** (elevation `8 m`), covering a total route length of ~`690 m`.
- **Cross-Section Profile:** Flat `7.0 m` paved carriageway (`carriagewayHalfWidth = 3.5 m`, `+0.16 m` deck lift above terrain), flanked by `5.0 m` half-width shoulders and cut-and-fill slopes extending out to `13.5 m` along the mountain roadcut.
- **High-Risk Roadcut Zone (`W3–W5`):** Runs directly beneath the exposed **Region 1** lateritic escarpment (`W3 (-25, 39, -35)` → `W4 (10, 36, -37)` → `W5 (55, 32, -32)`), where steep uphill cut slopes, natural gullies, and drainage crossings converge onto the carriageway.
- **Critical Drainage Crossings:**
  1. **Western Tributary Culvert (`W2b` at `(-55, -26)`):** `36–42 m` elevation corridor (`clearanceMeters = 3.5 m`; western catchment stays clear of the main slide).
  2. **Main Slope Culvert (`W4` at `(+10, -37)`):** Directly receives `mainSlopeGully` and `eastSlopeGully` runoff (`roadDeckY = 36.0 m`, `streambedY = 32.5 m`, `clearanceMeters = 3.5 m`) and experiences choke overflow during landslide surges.
  3. **Lower-Valley Road Bridge (`W9 → W10` at `(-12.85, +178.09)`):** Spans the `15 m` wide downstream ravine (`deckToBedHeightMeters = 3.02 m`).

```mermaid
flowchart LR
    SIM["Shared Simulation Engine (simulationEngine.ts + landslideModel.ts)"] -->|"4-beat events + failureZone"| ADAPT["adaptSimulationEventsForRoadWatch (spatialCueAdapter.ts)"]
    ADAPT -->|"Places beats 12-38 m ahead & syncs roadDamage"| RD["RoadDamageState (blockedRouteStart/End, mudCoverage, crackIntensity)"]
    RD --> PHYS["Road Watch Physics (roadWatchPhysics.ts)"]
    PHYS -->|"evaluateRoadSurfaceAt + bumper check"| SURF["Perception: tractionFactor, vibrationIntensity, roadCondition, blockedAhead"]
    SURF --> ASS["Assisted Driving (stepRoadWatchAssisted): Caution Speeds + Safe Stop"]
    SURF --> MAN["Manual Driving (stepRoadWatchVehicle): Slip, Vibration + Bumper Stop"]
    ADAPT --> VIS["3D Road & Audio Perception (RoadDamageModule, NearPathCracks, WarningCues, Web Audio)"]
    PHYS --> HUD["HUD Telemetry, Spatial Danger Banner, Action Pill & ObservationLogger"]
```

---

## 2. How the Landslide Simulation Impacts the Road

Road impacts come from two tightly coupled layers that preserve deterministic seeded behaviour while ensuring hazards happen ahead of the moving vehicle:

### 2.1 Underlying Landslide Road Damage (`src/simulation/landslideModel.ts`)
- In the macro failure model (`buildSeededFailureZone(seed)`), the Region 1 slope failure runs down toward `targetRoadX ∈ [-6, 36]`, `targetRoadZ = -36.5` (the `W3–W5` corridor).
- As `stepLandslideState` advances through `pre-failure-escalation` → `initial-detachment` → `main-movement` → `debris-flow-propagation` → `road-drainage-consequences` → `stabilization-aftermath`, six road damage channels evolve smoothly:
  - `crackIntensity`: `clamp(preFailureIntensity * 0.38 + scarpSeparation * 0.62, 0, 1)`
  - `shoulderErosion`: `clamp(preFailureIntensity * 0.22 + massDisplacement * 0.78, 0, 1)`
  - `mudCoverage`: rain-runoff film (`runoffIntensity > 0.35`) surging to `0.88+` via `smoothstep(5.5, 16.5, postTriggerSeconds)`
  - `debrisObstruction`: `triggered ? clamp(smoothstep(7.0, 17.5, postTriggerSeconds), 0, 1) : 0`
  - `fallenTreeObstruction`: `triggered ? clamp(smoothstep(6.0, 15.5, postTriggerSeconds), 0, 1) : 0`
  - `culvertOverflowOnRoad`: `triggered ? clamp(w4ChokeSurge * 0.95 * aftermathDrain, 0, 1) : 0`
- **No Premature Road Closure:** `roadDamage.blocked` remains `false` during early rain and cracking; it activates only when physical debris reaches the carriageway (`debrisObstruction >= 0.14 || fallenTreeObstruction >= 0.16`).

### 2.2 Dynamic Path-Ahead Alignment (`adaptSimulationEventsForRoadWatch` in `src/simulation/spatialCueAdapter.ts`)
To prevent the vehicle from finishing `W0–W10` before hazards appear—or having events trigger far behind the vehicle—`TerrainScene.tsx` calls `adaptSimulationEventsForRoadWatch` on every active frame using `roadObserverArcRef.current`:
1. Each of the seed's **4 disaster beats** locks deterministically on its first `'active'` frame at an arc distance **`12–38 m` ahead** of the vehicle (`18–38 m` for `road-blockage` / `main-landslide`, `12–30 m` for precursors, spaced `>= 9.5 m` apart along `W0–W10`).
2. Upslope shoulder cues (`tree-fall`, `rockfall-debris`, `ground-shaking`) offset `-2.6` to `-4.0 m` laterally onto the uphill roadcut bank; road deck cues sit directly on the carriageway.
3. **Live `roadDamage` Synchronization:** Whenever a `road-blockage` or `main-landslide` beat activates ahead at route arc `arc`:
   - `roadDamage.affectedCenterX / affectedCenterZ` snap to that exact road spline point.
   - `blockedRouteStartMeters = Math.max(0, arc - 6.5)`
   - `blockedRouteEndMeters = Math.min(totalLength, arc + 14.0)`
   - `safeStopRouteMeters = Math.max(0, startMeters - 6.0)`
   - `beatObstruction = clamp((blockBeat.progress - 0.15) / 0.65, 0, 1)` drives `mudCoverage`, `debrisObstruction`, `fallenTreeObstruction` (when `tree-fall` is present), and `blocked` (`beatObstruction >= 0.25`).

This guarantees that **rendered 3D road debris, HUD alerts, Assisted braking, and Manual bumper collisions all agree on the exact same hazard location along `W0–W10`**.

---

## 3. How Road Watch Perceives and Responds to the Simulation

The **Road Watch** experience perceives the landslide simulation through **five integrated channels** (`src/gameplay/roadWatchPhysics.ts`, `src/gameplay/RoadWatchController.tsx`, `src/hazards/`, `src/audio/`, `src/App.tsx`):

### 3.1 Surface Condition, Traction Loss & Chassis Vibration Perception (`evaluateRoadSurfaceAt`)
On every physics step (`dt <= 0.05 s`), the vehicle samples the road surface under its tires (`evaluateRoadSurfaceAt`):

| Perceived Metric | Formula / Threshold | Driving & Visual Effect |
|---|---|---|
| **Local Mud (`mudFactor`)** | Within `30 m` of `(affectedCenterX, affectedCenterZ)`, scaled by `mudCoverage` | Reduces traction, adds rolling mud drag (`mudFactor * 2.8`), introduces mild steering pull (`mudSlipYaw`) |
| **Local Cracks (`crackFactor`)** | Within `32 m` of hazard center, scaled by `crackIntensity` | Reduces traction up to `14%` and drives chassis bump vibration |
| **Grip (`tractionFactor`)** | `clamp(1 - mudFactor * 0.56 - crackFactor * 0.14, 0.38, 1)` | Scales acceleration (`ROAD_WATCH_ACCEL * traction`), braking (`lerp(0.52, 1, traction)`), steering rate (`lerp(0.65, 1, traction)`), and max speed (`20.0 m/s * lerp(0.62, 1.0, traction)`) |
| **Vibration (`vibrationIntensity`)** | Scales with `crackFactor * 0.75 + mudFactor * 0.35 + (culvertOverflowOnRoad > 0.25 && d < 18 ? 0.3 : 0)` weighted by speed | Drives physical jeep bounce in `RoadWatchController`: vertical oscillation `±0.045 m` and body roll oscillation `±0.018 rad` |
| **Road Condition (`roadCondition`)** | `'blocked'` (`insideBlockedZone` or `blocked && d < 18`) → `'muddy-slick'` (`mudFactor >= 0.28`) → `'damaged'` (`crackFactor >= 0.22`) → `'clear'` | Updates HUD banners, action alerts, and observation logs |

### 3.2 Front-Bumper Obstruction Detection & Physical Collision
- The utility jeep's front bumper offset is explicitly modeled via **`VEHICLE_BUMPER_HALF_LENGTH = 1.95 m`**.
- An obstruction becomes impassable (`hasImpassableRoadObstruction`) once:
  `rd.blocked || rd.debrisObstruction >= 0.08 || rd.fallenTreeObstruction >= 0.1`
- **`blockedAhead`** triggers as soon as the front bumper is upstream of `blockedRouteStartMeters` within `75 m` (`routeDistance + 1.95 + 0.25 < blockedRouteStartMeters`).
- **`insideBlockedZone`** detects overlap across `[blockedRouteStartMeters, blockedRouteEndMeters]`.
- In **Manual Driving (`stepRoadWatchVehicle`)**, if the vehicle's forward motion crosses `upstreamContactArc = blockedRouteStartMeters - 1.95` (or reverses from downstream into `downstreamContactArc = blockedRouteEndMeters + 1.95`), velocity immediately zeroes (`speed = 0`) and position clamps cleanly to the contact edge—**the vehicle never passes through fallen trees or boulders and never teleports across the pile**, while still letting the player reverse (`S`) out of danger.

### 3.3 Assisted Driving vs. Manual Driving Behaviour
- **Assisted Driving (`stepRoadWatchAssisted`, cruise presets `20 / 28 / 36 km/h`, default `20 km/h`):**
  1. **Curve Look-Ahead:** Samples `routeDistance + 12 m` to scale speed smoothly on bends (`curveSpeedFactor ∈ [0.58, 1.0]`).
  2. **Early Monsoon Hazard Caution:** Once `preFailureIntensity >= 0.14` or `crackIntensity >= 0.12` ahead (`distToHazardZone > 0`), caps speed smoothly down (`4.85 m/s` within `> 95 m` approach, `2.85–4.85 m/s` inside `95 m`, and `1.35–3.4 m/s` inside `48 m` when main slide is active).
  3. **Kinematic Obstruction Braking:** When `obstacleDetectedAhead` becomes true inside `52 m` of `stopLineDistance`, imposes `hazardStopCap = sqrt(2 * 5.2 * distToStopLine)` and decelerates cleanly (`16.0 m/s²`), illuminating rear taillights (`brakingLights = true`).
  4. **Safe Standstill (`assistedHaltedForHazard = true`):** Holds at `barrierFaceDistance = blockedRouteStartMeters - 1.95 - 2.5` (leaving a `2.5 m` visual safety buffer in front of the bumper) with `speed = 0`. Users can toggle `M` to switch between Assisted and Manual at any moment.
- **Manual Driving (`W/S/A/D/Space`):**
  - Full acceleration (`11.5 m/s²`, max `20.0 m/s` ~ `72 km/h`), braking (`22.0 m/s²`), reverse (`7.5 m/s²`, max `-7.0 m/s`), handbrake (`32.0 m/s²`), steering (`1.65 rad/s`), and road-corridor containment (`ROAD_WATCH_CORRIDOR_HALF_WIDTH = 3.0 m`) keeping the jeep on the `±3.45 m` paved deck.

### 3.4 Visual Perception from the Vehicle Chase Camera (`RoadWatchController.tsx`)
- **Camera Framing:** Follows `10.5 m` behind the vehicle at `Math.max(s.y + 4.3, camGroundY + 2.4)` looking `5.2 m` ahead of the vehicle (`s.y + 1.45`), smoothed via `1 - exp(-7.5 * dt)` (press `C` to snap-reset behind the vehicle).
- **Road & Slope Hazard Meshes Perceived Ahead:**
  - **Near-Path Asphalt Hairline Cracks (`NearPathCracksModule` + `nearPathCracks.ts`):** Subtle dark multi-segment pavement seams (`0.026–0.048 m` wide) stamped flush onto the carriageway `2.5–4.1 m` ahead of the vehicle center once wetting starts.
  - **Warning Cues (`WarningCues.tsx`):** Adapted `pavement-crack` fractures, `mud-accumulation` road-conforming puddles, `road-water-crossing` UV-scrolled continuous muddy streams running perpendicular across the asphalt, `roadside-debris` soil/rock piles, and upslope `tilting-tree` / `small-rockfall`.
  - **Major Road Failure (`RoadDamageModule.tsx` & `VegetationFailureModule.tsx`):** `8` wide pavement cracks, a `-0.15` to `-0.65 m` downslope shoulder erosion slump wedge, a spreading mud slurry deck sheet, `10` dodecahedral rubble mounds across lanes, and `3` snapped roadside tree trunks dropping from `+5.2 m` onto the carriageway.
  - **W4 Culvert Overflow (`HydrologyResponseModule.tsx`):** Continuous terrain/road-conforming overflow sheet and downstream muddy surge plume at `W4`.
  - **3D Chassis Feedback:** Steerable front wheels, spinning tire rotations (`wheelSpinRadians`), pitch/roll conforming to road deck slope (`sampleVehiclePoseAngles`), vibration shake on damaged surfaces, and bright brake taillights (`emissiveIntensity = 1.8`).

### 3.5 Spatial Audio, HUD Alerts & Observation Logging
- **3D Spatial Audio (`disasterAudioPlanner.ts` & `monsoonAudio.ts`):** `AudioContext.listener` tracks the chase camera pose every frame. Moving roadside boulders / debris play **`boulders_moving.mp3`**, mud flows / water crossings / main slide play **`mud-sluge.mp3`**, and tilting or falling roadside timber plays **`tree-break.mp3`** cleanly from the hazard's world coordinates.
- **HUD Telemetry & Driver Action Alerts (`App.tsx`, `spatialCueAdapter.ts`):**
  - Top-left HUD displays `Mode: Assisted/Manual`, `Speed (km/h)`, `Route W0→W10 (%)`, `Elev (m)`, `hazard-banner` from `evaluateActiveSpatialDangerWarning('road-watch', ...)` (e.g., `DANGER: Road blocked X m ahead`, `DANGER: Falling tree ahead`, `DANGER: Rockfall & mud debris ahead`).
  - Bottom-center driver action pill (`.evac-guide-pill`) displays bold, non-ambiguous instructions: **`VEHICLE HALTED — Road blocked by landslide debris ahead`**, **`STOP NOW — Road blocked X m ahead`**, **`SLOW DOWN — Mud & water crossing road ahead`**, or **`CAUTION — Cracked & unstable pavement ahead`**.
- **Read-Only Telemetry Logging (`ObservationLogger`):** Records Road Watch movement samples (`x, y, z`, `speedMps`, `routeDistanceMeters`, `driveMode`, `roadCondition`, `blockedAhead`, `assistedHaltedForHazard`, `routeCompleted`) alongside runtime-resolved disaster events (`road_blockage`, `w4_culvert_overflow`, adapted road cues) for CSV/JSON validation.
