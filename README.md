# TerrainWatch — Landslide Awareness & Mountain Road Safety Simulator

**TerrainWatch** is a real-time, deterministic 3D browser simulator built with **React**, **TypeScript**, **Three.js (`@react-three/fiber`)**, and **Web Audio**. Set in **Kallubetta Valley** (a Western Ghats monsoon hillslope corridor with a winding highway `W0–W10`, culverts, a valley bridge, settlement houses, and candidate shelters), TerrainWatch helps pedestrians and drivers recognize early landslide warning signs, feel unstable terrain, navigate blocked mountain roads safely, and follow scientifically grounded evacuation guidance.

---

## Project Overview

Rather than relying on static cutscenes or random timers, TerrainWatch couples rainfall, soil infiltration, slope instability, event placement, terrain feedback, 3D spatial sound, and evacuation logic to one shared deterministic simulation clock:

- **Three Synchronized Modes (Shared World & Clock):**
  - **Overview:** Free orbital camera overlooking the `512 m × 512 m` valley, exposed Region 1 scarp, roadcut `W3–W5`, culverts (`W2b`, `W4`), lower-valley bridge (`W9–W10`), and settlement terrace.
  - **Slope Watch (On-Foot Exploration):** First-person walking exploration with terrain-dependent footing resistance (`Firm`, `Wet Mud`, `Unstable Tremor`, `Moving Debris`), hairline near-path cracks appearing `1.25–2.15 m` ahead on the trail, an enterable settlement building (**House #2**), and dynamic GSI/NIDM evacuation route checks toward validated higher-ground clearings.
  - **Road Watch (Mountain Highway Driving):** Drivable utility vehicle along the complete `W0 → W10` spline in **Assisted** (`20` / `28` / `36 km/h` with curve pacing & automatic hazard braking) or **Manual** driving, featuring mud-slick traction loss, front-bumper collision with landslide debris & fallen timber, and hairline asphalt cracks ahead on the road.
- **Seed-Based 4-Beat Disaster Planner:** Every seed generates a distinct storm signature (`sparse-warning`, `gradual-monsoon`, or `intense-squall`), failure-zone geometry, and a deterministic 4-beat sequence of precursor warnings and main landslide failure within a `~45–60 s` session.
- **Positional 3D Disaster Audio:** Integrates [tree-break.mp3](tree-break.mp3), [boulders_moving.mp3](boulders_moving.mp3), and [mud-sluge.mp3](mud-sluge.mp3) spatialized via Web Audio `PannerNode` and synced strictly to live event activation and landslide progression.
- **Passive Observation Logger (`O`):** Records timestamped player/vehicle movement and disaster milestone coordinates (`CSV` / `JSON` export) without altering simulation physics.

---

## Quick Start (Local Setup)

### Prerequisites
- **Node.js** (v18+ recommended) and **npm**

### Install & Run
```bash
npm install
npm run dev
```
Open the local URL printed by Vite (typically `http://localhost:5173/`).

### Verification & Production Build
```bash
npm test         # Runs Vitest suite (66 tests across 11 files)
npm run typecheck
npm run build    # Typechecks and builds dist/
npm run preview  # Serves the built production bundle locally
```

---

## Three Seeds to Run & Compare

Click **Slope Watch** or **Road Watch** (to unlock Web Audio and start the simulation clock), then press `` ` `` (or click **`Dev Debug (`)`**) at the bottom-right, enter a seed in **`Test Seed`**, and click **`Apply`**:

### 1. Seed `2500` — Early Tree Fall → Rockfall → Tremor → Main Landslide
- **Episode Signature:** `gradual-monsoon`
- **What Happens:**
  - `5.2 s`: Root-heaved tree tilting/snapping ahead (**`tree-break.mp3`**)
  - `13.4 s`: Small rockfall fragments sliding (**`boulders_moving.mp3`**)
  - `17.8 s`: Subsurface ground shaking & earth cracking rumble
  - `21.3 s`: Main landslide detachment & mudslide surge (**`mud-sluge.mp3`**, followed by gully boulder flow)

### 2. Seed `303` — Subsurface Shaking → Ground Cracks → Timber Snap → Squall Landslide
- **Episode Signature:** `intense-squall`
- **What Happens:**
  - `6.6 s`: Deep hillslope ground shaking & acoustic cracking rumble
  - `11.2 s`: Spreading ground bulge & deformation
  - `17.5 s`: Slope-margin tree tilting/breaking (**`tree-break.mp3`**)
  - `24.3 s`: Minor scarp slump & major landslide failure (**`mud-sluge.mp3`**, transitioning into **`boulders_moving.mp3`** debris runout)

### 3. Seed `7777` — Immediate Rockfall → Road Blockage → Main Failure → Late Tree Fall
- **Episode Signature:** `sparse-warning`
- **What Happens:**
  - `5.2 s`: Loose clasts & roadcut rockfall immediately ahead (**`boulders_moving.mp3`**)
  - `12.9 s`: Roadside debris & carriageway obstruction (**`boulders_moving.mp3`**; great for testing Road Watch Assisted braking)
  - `16.2 s`: Early main landslide detachment & mudslide (**`mud-sluge.mp3`**)
  - `24.1 s`: Tilting tree collapse late in the sequence (**`tree-break.mp3`**)

*(You can also click **`Random Seed`** in the top-right bar or `#1042` / `#2077` / `#4096` in the debug panel to explore additional deterministic scenarios.)*

---

## Controls & Shortcuts

- **Top-Right Mode Bar:** Switch `Overview` / `Slope Watch` / `Road Watch`, toggle `Sound On/Off`, restart with `New Run`, or generate a `Random Seed`.
- **Overview:** Left-drag to orbit · Scroll to zoom · Right-drag to pan.
- **Slope Watch:** Click viewport to lock mouse · `WASD` / Arrow keys to move · `Shift` for brisk walk · Walk through **House #2**'s south doorway to shelter indoors · `Esc` / `P` to pause.
- **Road Watch:** `M` to switch `Assisted` / `Manual` · `W`/`S` throttle/brake/reverse · `A`/`D` steer · `Space` handbrake · `C` reset chase camera · `Esc` / `P` to pause.
- **Developer & Telemetry Panels:** `` ` `` toggles Developer Simulation Debug · `O` toggles Read-Only Observation Log (`Export CSV` / `Export JSON`).

---

## Further Documentation

- [`PROJECT_DOCUMENTATION.md`](PROJECT_DOCUMENTATION.md) — Complete A-to-Z technical reference (problem statement, architecture, full file inventory, tools, mathematical terrain & landslide formulas, physics, evacuation logic, and audio design).
- [`WORLD_LAYOUT.md`](WORLD_LAYOUT.md) — Coordinate convention, regions, road waypoints `W0–W10`, culverts, bridge, and settlement layout.
- [`TERRAIN_FOUNDATION.md`](TERRAIN_FOUNDATION.md) — Analytical heightfield layers, `257 × 257` grid math, and query utilities.
- [`CHANGELOG.md`](CHANGELOG.md) — Chronological implementation history.
