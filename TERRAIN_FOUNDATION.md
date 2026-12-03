# TerrainWatch — Mathematical Terrain Foundation (Phase 1, Task 2)

**Purpose:** Documents the deterministic mathematical heightfield, centralized layout integration, spatial query utilities, and validation limits for **Phase 1**. No 3D meshes, scenery, water, warning cues, or gameplay logic are included yet.

---

## 1. Grid Dimensions & Coordinate Convention

- **Coordinate System:** Standard Three.js right-handed **Y-up**, `1 unit = 1 meter`.
  - **`-Z`:** North (upslope escarpment)
  - **`+Z`:** South (down-valley outlet)
  - **`-X`:** West
  - **`+X`:** East
- **World Extent:** `512 m × 512 m` (`X ∈ [-256, +256]`, `Z ∈ [-256, +256]`).
- **Elevation Range:** Clamped within `[4 m, 112 m]` (`Y`).
- **Grid Specification (`src/terrain/terrainGrid.ts`):**
  - **Resolution:** `257 × 257` samples (`66,049` vertices).
  - **Spacing:** `2.0 m` uniform interval along X and Z.
  - **Storage:** Row-major `Float32Array` indexed by `iz * resolution + ix`, where `x = -256 + ix * 2` and `z = -256 + iz * 2`.

All world bounds, region boxes, landmarks, road waypoints (`W0–W10`), culvert and bridge crossing locations, stream polylines, candidate higher-ground areas, and spawn coordinates are centralized in [`src/config/worldLayout.ts`](src/config/worldLayout.ts), matching [`WORLD_LAYOUT.md`](WORLD_LAYOUT.md).

---

## 2. Deterministic Terrain Height Function

[`sampleAnalyticalTerrainHeight`](src/terrain/terrainHeightFunction.ts) composes the valley height deterministically in five ordered layers (with zero uncontrolled random noise):

1. **Macro Ridge-and-Valley Field (`computeMacroValleyHeight`):**
   - North-to-south Western Ghats escarpment drop (`Z = -256` to `+256`).
   - Western headwater draw (`X ≈ -63`) separating the northwest **Monitoring Ridge** spur from the central landslide-prone hillside.
   - Western ridge spine connecting the Monitoring Ridge south toward **Candidate Area A**, northeast ridge flank, lower valley basin, settlement alluvial terrace, and **Candidate Area B** knoll.
2. **Escarpment, Stepped Benches & Rock Outcrops (`applyScarpAndOutcrops`):**
   - Shapes Region 1 (`X ∈ [-40, +110]`, `Z ∈ [-240, -45]`) to match the approved cross-section (`Z = -230 → 106 m`, `-175 → 90 m`, `-115 → 68 m`, `-45 → 44 m`).
   - Adds deterministic sinusoidal bench relief across the exposed scarp face (`X ∈ [-10, +75]`, `Z ∈ [-165, -60]`) and flanking outcrop shoulders at `(-25, 70, -135)` and `(+78, 68, -120)`.
3. **Graded Plateaus (`applyGradedPlateaus`):**
   - Levels the `28 m × 24 m` **Monitoring Plateau** (`(-135, 84, -120)`), grades the **Lower Settlement** terrace (`(55, 12, 145)`), and shapes gentle plateau tops on **Candidate Area A** (`(-160, 62, +35)`) and **Candidate Area B** (`(+135, 34, +145)`).
4. **Stream, Gully & Ravine Carving (`applyStreamCarving`):**
   - Smoothly carves channels down to the monotonically descending polyline elevations for `mainSlopeGully`, `eastSlopeGully`, `westernTributary`, and `downstreamRavineAndValley`.
   - Deterministic multi-octave trigonometric micro-relief (`deterministicMicroRelief`) is attenuated on graded plateaus and streambeds.
5. **Road Corridor Carving (`applyRoadCorridor`):**
   - Samples `W0–W10` with a centripetal Catmull-Rom spline (`alpha = 0.5`).
   - Enforces a flat `7.0 m` drivable carriageway (`halfWidth = 3.5 m`), blends cut-and-fill shoulders (`~8.5 m` in the lower valley, `13.5 m` on upper slopes), indents a shallow uphill roadside ditch along `W3–W5`, and tightens shoulder fill near stream crossings so culvert inlets/outlets remain open.

---

## 3. Terrain Query Utilities

Exported from [`src/terrain/index.ts`](src/terrain/index.ts):

- `createTerrainHeightfield(layout?)` — Samples the `257 × 257` `Float32Array` heightfield.
- `getGridHeight(grid, ix, iz)` — Direct clamped grid-index lookup.
- `sampleTerrainHeight(grid, x, z)` — Clamped bilinear elevation interpolation at arbitrary `(x, z)` coordinates.
- `sampleTerrainGradient(grid, x, z, stepMeters?)` — Central finite-difference partial derivatives `(dh/dx, dh/dz)`.
- `sampleTerrainSlopeDegrees(grid, x, z)` — Local slope magnitude in degrees (`atan(||∇h||)`).
- `sampleTerrainNormal(grid, x, z)` — Normalized Y-up surface normal `{ x, y, z }`.
- `sampleTerrainPoint(grid, x, z)` — Combined height, gradient, slope (radians, degrees, percent), and unit normal sample.
- `buildTerrainGeometry(grid, layout?)` — Converts the `257 × 257` heightfield into a single indexed Three.js `BufferGeometry` (`66,049` vertices, `131,072` triangles, `Uint32Array` indices, smooth area-weighted vertex normals, and linear-space elevation/slope/region vertex colors).

---

## 4. Visible 3D Terrain Mesh & Initial Scene (Phase 1, Task 3)

- **Mesh Component ([`src/terrain/TerrainMesh.tsx`](src/terrain/TerrainMesh.tsx)):** Renders the full `512 × 512 m` valley in a single draw call using `<meshStandardMaterial vertexColors roughness={0.92} metalness={0.02} />`, with automatic `BufferGeometry` disposal on unmount.
- **Restrained Surface Coloring (`computeTerrainVertexColors`):** Distinguishes lower-valley greens, muted forested slopes, upper-ridge tones, exposed reddish-brown lateritic scarp soil (`Region 1`), weathered rock outcrops/roadcut faces, incised channel beds, and the compacted-earth road corridor footprint without separate scenery or road meshes.
- **Scene & Camera ([`src/scene/TerrainScene.tsx`](src/scene/TerrainScene.tsx), [`src/scene/OrbitCameraControls.tsx`](src/scene/OrbitCameraControls.tsx), [`src/App.tsx`](src/App.tsx)):** Perspective camera positioned at `(-250, 215, 295)` (`fov = 45°`, `near = 1`, `far = 2200`) looking toward `(0, 36, -10)`, lit by hemisphere sky/ground bounce, soft-shadow directional sunlight (`2048 × 2048`), neutral sky background with far distance fog, and Three.js built-in `OrbitControls` with damping and terrain-safe polar angle clamping.

---

## 5. Known Limitations & Items Requiring Later Validation

1. **2.5D Heightfield Crossing Representation (Culverts & Lower-Valley Bridge):**
   - Because a heightfield `y = h(x, z)` is single-valued, the road deck spans continuously across all three stream crossings:
     - **Western Tributary Culvert (`W2b`, `(-55, -26)`):** `road Y = 42.0 m`, `streambed Y = 38.5 m` (`3.5 m` deck-to-bed difference).
     - **Main Slope Culvert (`W4`, `(+10, -37)`):** `road Y = 36.0 m`, `streambed Y = 32.5 m` (`3.5 m` deck-to-bed difference).
     - **Lower-Valley Road Bridge (`W9 → W10`):** Crosses the `~15 m` wide downstream valley channel at **`(-12.85, +178.09)`** along the active centripetal Catmull-Rom road spline (`road Y = 9.44 m`, `streambed Y = 6.42 m`, `3.02 m` deck-to-bed difference; linear `W9 → W10` chord intersects at `(-12.62, +182.70)` with `9.49 m` road / `6.31 m` bed / `3.19 m` difference; `~32.9°` skew angle).
   - Immediately upstream and downstream of each crossing, the terrain carves cleanly down to the stream channel without shoulder fill obstructing the flow path. Physical culvert barrels, headwalls, bridge abutments, and deck structures (which define final usable soffit clearance beneath the `3.02 m` deck-to-bed gap) will be built in Phase 2.
2. **Sub-Grid Features (`2.0 m` Spacing):**
   - Narrow features (`< 2 m`, such as the `~0.9 m` roadcut drainage ditch and sharp road curbs) are approximated smoothly by the `2 m` grid and will receive crisp 3D geometry in Phase 2.
3. **Candidate Higher-Ground Areas A & B:**
   - Both clearings remain explicitly marked `validatedSafe: false` in `worldLayout.ts`. Full grid-wide drainage flow accumulation, watershed delineation, and debris-runout checks are deferred to later validation before designating either area as a safe zone.
