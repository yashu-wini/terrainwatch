# TerrainWatch — World Geographical Layout (Phase 1 Design)

**Project:** TerrainWatch — Interactive Landslide Awareness and Mountain Road Safety Simulator  
**Setting Inspiration:** Western Ghats mountain valley (Sringeri / Wayanad landscape character)  
**Document Purpose:** Establish the complete spatial, topographical, hydrological, and road-corridor design before implementing 3D terrain geometry.

---

## 1. Overall Geographical Concept

TerrainWatch takes place in a fictional **512 m × 512 m** Western Ghats monsoon valley (**"Kallubetta Valley"**), characterized by steep lateritic escarpments, exposed reddish-brown cut banks, granite/basalt outcrops, shola-forest flanks, incised seasonal *nalas* (mountain streams), a narrow winding ghat road, and a small valley-floor hamlet surrounded by plantation plots.

The valley is organized around a single coherent hydrological and slope-stability system:

- **North / Northeast High Escarpment:** A steep, unstable lateritic hillside (**Upper Landslide-Prone Slope**) rises above the central ghat corridor. Two natural gullies drain this slope southward toward the road.
- **Northwest Observation Spur:** Across a shallow headwater draw lies an elevated ridge (**Upper Ridge & Monitoring Area**) with a clear, unobstructed line-of-sight across the entire vulnerable slope and the road cut below.
- **Central Ghat Traverse:** A **Winding Mountain Road** enters from the high western ridge, descends gently beneath the toe of the vulnerable slope (passing a steep roadcut, masonry retaining wall, roadside drain, and **Main Culvert**), swings around an eastern hairpin bend, and descends to a small **Lower Settlement** road junction before exiting south.
- **Central-South Valley & Stream System:** Slope runoff passes **beneath the road via the Main Culvert**, cascades down a rocky ravine, merges with a western headwater stream, and flows south past the **Lower Settlement** toward the lower river basin.
- **Two Independent Candidate Higher-Ground Clearings:** Two elevated clearings (**Area A** on the western spur and **Area B** on the southeastern plantation crest) sit on opposite sides of the drainage/debris corridor so users in either experience can reach higher ground without crossing the anticipated debris path (classified as candidate areas only, pending Phase 1 terrain slope, drainage, and runout validation).

---

## 2. Coordinate System, Origin & World Bounds

- **Coordinate Convention:** Standard Three.js right-handed **Y-up**, `1 unit = 1 meter`.
  - **`-Z`:** North (upslope escarpment side)
  - **`+Z`:** South (down-valley outlet side)
  - **`-X`:** West
  - **`+X`:** East
  - **`+Y`:** Vertical elevation above valley datum (`0 m`)
- **World Bounds:** `512 m × 512 m`
  - `X ∈ [-256, +256]`
  - `Z ∈ [-256, +256]`
  - `Y ∈ [4 m, 112 m]` (vertical terrain range `~108 m`)
- **World Origin `(0, 0, 0)`:**
  - Horizontal `(X = 0, Z = 0)` sits at the heart of the central ghat valley, just south-west of the Main Culvert and roadcut overlook.
  - Vertical datum `Y = 0 m` lies slightly below the lowest southern valley outlet (`Y ≈ 4–5 m`) so all terrain elevations remain positive.

---

## 3. Top-Down ASCII Map

Orientation: **North (`-Z`) is UP**, **South (`+Z`) is DOWN**, **West (`-X`) is LEFT**, **East (`+X`) is RIGHT**.

```text
  X = -256                     -128                       0                        +128                     +256
Z=-256 +-------------------------+------------------------+-------------------------+------------------------+
       |  [Dense Shola Crest]    |   [West Draw]          |  [Escarpment Crest]     |  [NE Forested Ridge]   |
       |                         |                        |  Y ~ 98-112 m           |  Y ~ 92-108 m          |
       |                         |                        |                         |                        |
Z=-160 |     (2) UPPER RIDGE     |    West                |  (1) UPPER LANDSLIDE-   |   Rock                 |
       |     & MONITORING AREA   |    Headwater           |      PRONE SLOPE        |   Outcrops             |
       |     [Hut / Instruments] |    Draw       \        |   [Exposed Laterite]    |   & Forested           |
       |     (-135, 84, -120)====|================\=======|===> (Line of Sight)     |   Flank                |
       |           |             |     \           \      |    \           /        |                        |
       |        Walking          |      \ (West     \     |  Main        East       |                        |
       |         Trail           |       \ Stream)   \    |  Gully       Gully      |                        |
Z=-60  |           |             |        \           \   |    \       /            |                        |
       |           |             |         v           v  |     v     v             |                        |
       |           |         [W2](-85,45,-18)---[W3](-25,39,-35)==[CULVERT (+10,-37)]==[W5](+55,32,-32)       |
Z=0    |  [W0]====[W1]==========/                         |     |  (Roadcut & Wall) |             \          |
       | (-220,56,+10) (-155,51,-10)     (3) WINDING      |     v (Ravine)          |              [W6]      |
       |           |                      MOUNTAIN ROAD   |     |                   |          (+125,26,-5)  |
       |           v                                      |     |                   |                |       |
       |    (6A) HIGHER-GROUND                            |  Confluence             |                v       |
       |         AREA A                                   |  (-15, 13, +45)         |              [W7]      |
       |     (-160, 62, +35)                              |     |                   |         (+150,20,+55)  |
       |     [Candidate West Spur]                        |     | (4) VALLEY        |               /        |
Z=+90  |                                                  |     |     STREAM        |      [W8]----/         |
       |                                                  |     |                   | (+80,15,+85)           |
       |                                                  |     |      [W9] Junction|   /                    |
       |                                                  |     |=====(+15,11,+135)=|==/                     |
       |                                                  |     |    /              |                        |
       |                                                  |     |   /     (5) LOWER |     Track    (6B)      |
       |                                                  |     |  /     SETTLEMENT |--------> HIGHER-GROUND |
Z=+170 |                                                  |     | /      (X:+10..+105)          AREA B       |
       |                                                  |    [BRIDGE (-12.85,+178.09)]   (+135, 34, +145)|
       |                                                  |    / |  [Houses & Plantations]              |
       |                                                  |  [W10](-40,8,+230)  v [Outlet (-10,5,+235)]  |
Z=+256 +-------------------------+------------------------+-------------------------+------------------------+
```

---

## 4. Coordinate-Based Schematic & Elevation Profiles

### A. Coordinate Grid Schematic (Key Nodes in `(X, Y, Z)` meters)

```text
Z (North -> South)
-200 |                  (Slope Crown: +25, 102, -195)
     |
-120 |  [Monitor: -135, 84, -120]  ······· LOS ·······>  [Scarp Face: +20, 68, -115]
     |        |                                               |           /
 -60 |        | Trail                                      Main Gully   East Gully
     |        v                                               \         /
 -37 |  [W1: -155, 51, -10] ---> [W2: -85, 45, -18] ---> [W3]--[CULVERT: +10, 36r/32.5s, -37]--[W5]
     |        |                                                 |                                  \
 +35 |  [Area A: -160, 62, +35]                           [Confluence: -15, 13, +45]           [W7: +150, 20, +55]
     |                                                          |                                 /
+135 |                                                    [Stream: -15, 7.5, +135]   [W9 Junction: +15, 11, +135]
     |                                                          |        \             |                \
+145 |                                                    (West Bank)    \     [Settlement: +55, 12, +145] --> [Area B: +135, 34, +145]
     |                                                          |          \
+178 |                                               [BRIDGE: -12.85, 9.44r/6.42s, +178.09]
     |                                                     /         |
+230 |                                    [W10: -40, 8, +230]    [Outlet: -10, 5, +235]
     +-----------------------------------------------------------------------------------------------------------------> X (West -> East)
       -220    -160     -135      -85     -55   -40   -15   0   +10    +55          +105        +135   +150
```

### B. North-to-South Cross-Section Through the Debris & Drainage Axis (`X ≈ +10` to `-15`)

```text
Y (Elevation, m)
110 |  Escarpment Crest (Z=-230, Y=106m)  [~16.2 deg to Crown]
 90 |       \  Upper Scarp Crown (Z=-175, Y=90m)
 70 |        \___  Exposed Laterite Slope (~19.5 deg avg / 35.4% grade, Z=-115, Y=68m)
 50 |            \____  Slope Toe / Roadcut Crest (Z=-45, Y=44m) [~45 deg cut to deck]
 36 |                 [=== ROAD DECK (Y=36m) ===]  <-- 3.5m culvert clearance; Retaining Wall on +Z
 32 |                 [=== CULVERT BED (Y=32.5m) ===]
 20 |                      \  Rocky Ravine (Z=-5, Y=23m) [~17.5 deg]
 13 |                       \___ Confluence (Z=+45, Y=13m) [~10.5 deg] ---> [Settlement Y=9-14m]
  9 |                            \                           [=== BRIDGE DECK (Z=+178.1, Y=9.44m) ===]
  5 |                             \____ Lower Valley Stream (Z=+135..+235, Y=7.5 -> 6.42 under bridge -> 5.0m) [~1.4-3.5 deg]
    +----------------------------------------------------------------------------------------------> Z (m)
      -230   -175   -115    -45   -37   -5    +45             +135          +178.1         +235
```

---

## 5. Region-by-Region Elevation & Terrain Descriptions

### Region 1: Upper Landslide-Prone Slope (`X ∈ [-40, +110]`, `Z ∈ [-210, -45]`)
- **Elevation Range:** `Y ≈ 36–42 m` at the roadcut toe (`Z ≈ -45`) rising to `Y ≈ 96–108 m` at the upper crown (`Z ≈ -205`).
- **Slope Profile (Coordinate-Verified):**
  - **Macro Hillside Gradient:** `18.7°–24.2°` (`33.8%–45.0%` slope gradient) across the `160 m` horizontal run from `Z = -205` (`Y ≈ 96–108 m`) to `Z = -45` (`Y ≈ 36–42 m`).
  - **Central Scarp Profile:** `~19.5°` average (`35.4%` gradient) from the upper scarp crown (`Z = -175, Y = 90 m`) to the slope toe (`Z = -45, Y = 44 m`), with gully segments ranging from `19.2°` to `24.3°`.
  - **Local Steepening:** Stepped lateritic headscarp benches and gully sidewalls reach `28°–38°` locally, while the excavated **roadcut bank** (`Z = -45, Y = 44 m` down to road deck `Z = -37, Y = 36 m`) rises at `~45°` (`100%`).
- **Surface Composition:**
  - **Exposed Reddish-Brown Lateritic Face** (`X ∈ [-10, +75]`, `Z ∈ [-165, -60]`): Intentionally kept largely free of dense canopy so future ground cracks, soil slumping, and seepage remain clearly legible from both the Monitoring Ridge and the road.
  - **Rock Outcrops:** Weathered Western Ghats basalt/granite ribs along the west (`X ≈ -35..-15, Z ≈ -150..-80`) and east (`X ≈ +75..+105, Z ≈ -160..-85`) shoulders.
  - **Selective Vegetation:** Dense evergreen/shola tree cover framing the upper crest (`Z < -195`) and outer flanks (`X < -25`, `X > +85`), with isolated trees near the scarp edges to allow future tilting-tree cues.
  - **Gullies:** Two natural incised runoff channels (**Main Slope Gully** and **East Slope Gully**) converging just upslope of the Main Culvert.

### Region 2: Upper Ridge & Monitoring Area (`X ∈ [-190, -75]`, `Z ∈ [-175, -75]`)
- **Elevation Range:** `Y ≈ 78–92 m`, featuring a graded observation plateau (`~28 m × 24 m`) centered around `(-135, 84, -120)`.
- **Line-of-Sight:** Separated from Region 1 by the western headwater draw (`X ≈ -65`, `Y ≈ 48–62 m`), guaranteeing an unobstructed view across `~155 m` (`~5.9°` downward) onto the exposed scarp face and `~167 m` (`~16.0°` downward) onto the roadcut and culvert below.
- **Layout Capacity:** Space for a future monitoring hut, rain/tilt/displacement instruments, and an observation deck edge facing East (`+X`).
- **Walking Trail:** Begins at `(-135, 84, -120)` and runs south-southwest along the western ridge crest (`X ≈ -145..-160`) to **Candidate Higher-Ground Area A** `(-160, 62, +35)` and down a switchback to the road bend `W1 (-155, 51, -10)`.

### Region 3: Winding Mountain Road (`~689.1 m` horizontal / `~691.0 m` 3D polyline, `7.0 m` carriageway + `2.5 m` ditch/shoulder)
Smooth ghat traverse with realistic `2.7%–9.7%` grades:

| Waypoint | Coordinates `(X, Y, Z)` | Horiz. Length to Next | Grade to Next | Role / Geographical Feature |
| :--- | :--- | :--- | :--- | :--- |
| `W0` | `(-220, 56, +10)` | `68.0 m` | `7.4%` | West ghat entry; **Road Watch starting point** |
| `W1` | `(-155, 51, -10)` | `70.5 m` | `8.5%` | Western trailhead junction (access up to Monitoring Area & Area A) |
| `W2` | `(-85, 45, -18)` | `31.1 m` | `9.7%` | Open outer curve with clear forward view of the vulnerable slope |
| `W2b` | `(-55, 42, -26)` | `31.3 m` | `9.6%` | Secondary western tributary culvert (`road Y = 42.0 m`, `stream Y = 38.5 m`, `3.5 m` clearance) |
| `W3` | `(-25, 39, -35)` | `35.1 m` | `8.6%` | Start of steep **Roadcut & Masonry Retaining Wall** zone |
| `W4` | `(+10, 36, -37)` | `45.3 m` | `8.8%` | **Main Culvert Crossing** (`road Y = 36.0 m`, `streambed Y = 32.5 m`, `3.5 m` clearance) |
| `W5` | `(+55, 32, -32)` | `75.0 m` | `8.0%` | East end of roadcut; ditch turnout discharges east of bend |
| `W6` | `(+125, 26, -5)` | `65.0 m` | `9.2%` | Eastern sweeping shoulder curve |
| `W7` | `(+150, 20, +55)` | `76.2 m` | `6.6%` | Eastern hairpin bend turning back toward the lower valley |
| `W8` | `(+80, 15, +85)` | `82.0 m` | `4.9%` | Lower valley traverse (spur access toward Area B) |
| `W9` | `(+15, 11, +135)` | `109.8 m` | `2.7%` | **Lower Settlement Road Junction**; leads southwest across the **Lower-Valley Road Bridge** |
| `W10` | `(-40, 8, +230)` | — | — | Southern valley exit (west of the downstream stream outlet) |

- **Three Formal Road–Stream Crossings:**
  1. **Western Tributary Culvert (`W2b`, `(-55, -26)`):** `road Y = 42.0 m`, `streambed Y = 38.5 m` (`3.5 m` deck-to-bed difference).
  2. **Main Slope Culvert (`W4`, `(+10, -37)`):** `road Y = 36.0 m`, `streambed Y = 32.5 m` (`3.5 m` deck-to-bed difference).
  3. **Lower-Valley Road Bridge (`W9 → W10`):** Distinct small rural valley bridge spanning the `~15 m` wide downstream channel at a `~32.9°` skew angle:
     - **Centripetal Catmull-Rom Road Centerline Crossing (active terrain alignment):** `(-12.85, +178.09)` — `road deck Y = 9.44 m`, `streambed Y = 6.42 m` (`3.02 m` deck-to-bed elevation difference).
     - **Linear `W9 → W10` Chord Intersection (reference):** `(-12.62, +182.70)` — `road deck Y = 9.49 m`, `streambed Y = 6.31 m` (`3.19 m` deck-to-bed elevation difference).
     - **Clearance Note:** The `3.02 m` (`3.19 m` chord) figure is the centerline road-deck-to-streambed elevation difference; usable under-bridge soffit clearance will be less after accounting for structural bridge deck/girder thickness in Phase 2.

### Region 4: Stream and Drainage System
All channels maintain strictly monotonic downhill elevation (`Y` decreasing downstream) and stay within the `512 m × 512 m` world bounds:

1. **Main Slope Gully:** `(+5, 88, -175)` → `(+8, 66, -125)` → `(+10, 48, -75)` → `(+12, 34, -44)` (confluence with East Gully) → `(+10, 32.5, -37)` (**Main Culvert**, `3.5 m` below road deck `Y = 36.0 m`).
2. **East Slope Gully:** `(+55, 85, -165)` → `(+42, 62, -115)` → `(+25, 42, -60)` → joins Main Slope Gully at `(+12, 34, -44)`.
3. **Roadside Drainage Ditches:**
   - **West Roadcut Ditch (`W3 → W4`):** Runs downhill eastward along the north toe of the roadcut from `(-25, 38.6, -39)` to `(+10, 35.5, -40)` and drops into the **Main Culvert** inlet at `(+10, 32.5, -39)`.
   - **East Roadcut Ditch (`W4 → W5`):** Since the road descends eastward from `W4 (Y = 36 m)` to `W5 (Y = 32 m)`, runoff collected along `X ∈ [+12, +55]` drains downhill eastward (`Y ≈ 35.3 m → 31.6 m`) to a shoulder discharge turnout east of `W5 (+55, 31.6, -32)`.
4. **Western Headwater Tributary:** `(-75, 62, -145)` → `(-62, 48, -90)` → `(-55, 38.5, -26)` (secondary culvert, `3.5 m` below road deck `Y = 42.0 m`) → `(-35, 24, +10)` → joins main channel at the confluence.
5. **Downstream Ravine & Valley Stream:**
   - Exits Main Culvert outlet at `(+10, 31.5, -32)` → steep rocky ravine `(+5, 23, -5)` → `(-15, 13, +45)` (**Stream Confluence**) → `(-20, 10, +85)` → `(-15, 7.5, +135)` (passes **west** of the Lower Settlement) → flows beneath the **Lower-Valley Road Bridge** near `(-12.85, 6.42, +178.09)` → `(-10, 5.0, +235)` (southern valley exit east of `W10`).

### Region 5: Lower Settlement (`X ∈ [+10, +105]`, `Z ∈ [+105, +195]`)
- **Elevation Range:** Gentle alluvial terrace at `Y ≈ 9–14 m`, `2–5 m` above the adjacent valley stream channel (`Y ≈ 6–8 m`) on its western boundary.
- **Spatial Layout:**
  - **Road Junction** at `W9 (+15, 11, +135)` connecting the main ghat road with a short east-running village lane `(+20..+85, 11..13, +135..+155)`.
  - **Rural Houses & Small Structures:** Cluster footprints reserved along `X ∈ [+30, +80]`, `Z ∈ [+115, +175]`.
  - **Plantation Patches:** Gentle terraced slopes (`X ∈ [+60, +130]`, `Z ∈ [+140, +210]`, `Y ≈ 12–22 m`) suited for coffee/arecanut/spice vegetation.
  - **Utility Poles:** Corridor reserved along the road shoulder from `W9` north toward `W7` and south toward `W10`.
- **Risk Relationship:** Protected from direct high-velocity slope impact (which targets the `Z = -35` roadcut/culvert and `X ∈ [-25, +25], Z < +45` ravine), while remaining realistically vulnerable to **downstream muddy floodwater, sediment overflow from the valley stream (`X ≈ -15`), and road isolation** if the ghat road is blocked.

### Region 6: Candidate Higher-Ground Clearings (Unvalidated — Not Yet Labeled as Confirmed Safe Zones)
Both clearings are designated strictly as **candidate higher-ground locations** pending Phase 1 heightfield verification of local slope angles, drainage accumulation, and runout clearance:

- **Candidate Area A — Western Spur Clearing (`(-160, 62, +35)`):**
  - Bounds: `X ∈ [-185, -135]`, `Z ∈ [+5, +65]`, `Y ≈ 58–66 m`.
  - Elevated western spur clearing separated from the upper landslide slope and mapped gullies.
  - Reachable from **Slope Watch** (walking trail south from Monitoring Ridge) and from **Road Watch** west of the hazard zone (`W1` trailhead), **without crossing the anticipated debris path**.
- **Candidate Area B — Southeastern Plantation Crest (`(+135, 34, +145)`):**
  - Bounds: `X ∈ [+105, +165]`, `Z ∈ [+115, +175]`, `Y ≈ 32–38 m` (`~22 m` above the settlement).
  - Elevated eastern knoll clearing separated from the upper slope and downstream stream channel.
  - Reachable directly from the **Lower Settlement** via an eastern uphill track and from the **lower road (`W8–W9`)**, **without crossing the stream or anticipated debris path**.

---

## 6. Road, Drainage & Debris Relationships Summary

- **Visibility:** From `W0`, `W1`, and `W2`, drivers look diagonally across the open western draw directly at the exposed lateritic scarp. From the Monitoring Ridge `(-135, 84, -120)`, walkers overlook both the scarp and the roadcut corridor below.
- **Three Road–Stream Crossings:** Up-slope drainage passes through two hillside culverts (**Western Tributary Culvert** at `W2b (-55, -26)` and **Main Culvert** at `W4 (+10, -37)`), while downstream valley flow passes beneath the **Lower-Valley Road Bridge** between `W9` and `W10` (`(-12.85, +178.09)` spline / `(-12.62, +182.70)` chord).
- **Culvert Coupling:** The vulnerable slope's two main gullies converge straight into the **Main Culvert (`+10, 32.5, -37`)** beneath the road deck (`Y = 36 m`). If debris or sediment blocks this culvert, surface runoff spills directly over the road deck (`W3–W5`) and down the southern retaining wall. Downstream flood/turbidity discharge continues through the wider valley channel beneath the **Lower-Valley Road Bridge**.
- **Anticipated Debris Path:** Downslope failures from `X ∈ [-10, +75], Z ∈ [-165, -60]` follow the steepest gradient into the `W3–W5` roadcut/culvert zone (`X ∈ [-25, +45], Z ∈ [-42, -30]`), overtop the retaining wall into the central ravine (`X ∈ [-25, +25], Z ∈ [-30, +45]`), and travel down the valley stream channel (`X ∈ [-30, +5], Z ∈ [+45, +235]`).
- **Debris-Free Escape Corridors:** Both **Area A** (west of `X = -75`) and **Area B** (east of `X = +60` in the south valley) sit completely outside the debris and flood channel.

---

## 7. Starting Locations

| Experience | Start Coordinates `(X, Y, Z)` | Initial Facing Direction | Immediate Sightlines & Context |
| :--- | :--- | :--- | :--- |
| **Slope Watch** (On-Foot) | `(-132, 84, -118)` | East-Northeast (`+X, -Z`) | Stands at the Monitoring Ridge edge overlooking the exposed vulnerable slope, gullies, and roadcut below; direct trail access to Area A and road `W1`. |
| **Road Watch** (Vehicle) | `(-215, 55.6, +8.5)` (near `W0`) | East-Northeast toward `W1/W2` | Begins on the elevated western ghat approach with a clear forward panorama of the vulnerable slope ahead before descending toward the roadcut and culvert. |

---

## 8. Reserved Placement Zones for Future Warning Cues

No cues are implemented in Phase 1, but exposed surfaces and geometry clearances are reserved for all 10 future indicators:

| # | Future Warning Cue | Reserved Location & Bounds `(X, Y, Z)` | Geographical Rationale |
| :--- | :--- | :--- | :--- |
| 1 | **Tension cracks** | Upper scarp crown shelf `(0..+55, 82..96, -175..-145)` | Visible on bare upper soil from Monitoring Ridge; marks headscarp separation zone. |
| 2 | **Exposed & eroding soil** | Central laterite face `(-5..+65, 50..84, -145..-75)` | Unvegetated red-brown soil face visible from both Monitoring Ridge and `W1–W2`. |
| 3 | **Ground deformation** | Mid-lower bulging toe bench `(+5..+45, 42..55, -85..-55)` | Compression/heave zone directly above the roadcut bank. |
| 4 | **Tilting trees** | Scarp side margins `(-18..-8` & `+68..+80, 52..82, -150..-70)` | Isolated trees rooted on unstable margin blocks flanking the bare scarp. |
| 5 | **New seepage & wet patches** | Lower slope springs & roadcut face `(-10..+45, 39..62, -95..-40)` | Feeds directly into the Main Gully and uphill road drainage ditch. |
| 6 | **Small rockfall** | Flank outcrops `(-25, 70, -135)`, `(+78, 68, -120)` & roadcut `(-15..+35, 40..46, -42)` | Steep rocky ledges positioned directly above the road corridor. |
| 7 | **Muddy stream water** | Main Culvert outlet `(+10, 31.5, -32)` → valley stream `(-15, 7.5, +135)` | Allows progressive turbidity and sediment transport past the settlement. |
| 8 | **Damaged drainage** | West roadcut ditch `(-25..+10, 35.5..38.6, -40..-38.5)` & Culvert inlet `(+10, 32.5, -39)` | Natural choke point where eroded soil/stones block culvert flow. |
| 9 | **Road cracks & subsidence** | Road deck `W3–W5` `(-25..+55, 32..39, -38..-32)` | Road segment undercut by saturation and toe creep beneath the slope. |
| 10 | **Retaining-wall deformation** | Downslope wall `W3–W5` `(-25..+55, 32..39, -34..-28)` | Masonry wall carrying surcharge from the saturated roadbed and toe. |

---

## 9. Technical Design Recommendations for Implementation

1. **Terrain Representation (Hybrid Analytical + Baked Heightfield):**
   - Author the terrain as a **pure, deterministic TypeScript terrain module** (`sampleTerrain(x, z)`) combining:
     1. Macro ridge-and-valley elevation field (Western Ghats escarpment, Monitoring Spur, Area A/B spurs, lower valley terrace).
     2. Sculpted landslide scarp, gullies, and ravine profiles.
     3. Smooth **road-corridor carving** along a Catmull-Rom / cubic spline through `W0–W10` (blending road deck flat cross-section, uphill roadcut slope, and downhill fill/retaining embankment).
     4. Smooth **stream-channel carving** ensuring culvert clearance (`roadY - streamY >= 3.5 m` at `W4`).
   - Sample this continuous function once at startup into a **`257 × 257` `Float32Array` heightmap** (`2.0 m` cell spacing across `512 m × 512 m`, `66,049` vertices / `131,072` triangles).
   - **Why this works well:**
     - Real-time **bilinear height & normal queries** (`getHeight(x, z)`, `getSlopeAngle(x, z)`, `getGradient(x, z)`) run in $O(1)$ CPU time with zero GPU readback.
     - Precomputed **flow-direction / drainage-accumulation grid** can be derived directly from the `257 × 257` heightfield to validate runoff paths and drive future hydrology/erosion cues.
     - Terrain vertex colors or splat weights (laterite soil vs. exposed rock vs. grass/litter vs. stream bed) can be computed deterministically from elevation, slope angle, curvature, and distance-to-road/stream.

2. **Centralized Coordinate Registry (`src/config/worldLayout.ts`):**
   - Store world bounds, road spline waypoints `W0–W10`, stream polylines, culvert coordinates, monitoring plateau, settlement anchor, candidate higher-ground bounds, and player spawn points in one typed config module so Phase 2–7 modules never hardcode magic coordinates.

3. **Validation Checks Before Building Meshes in Phase 1B:**
   - Unit-test (via Vitest) that:
     - All stream polyline vertices decrease monotonically in `Y`.
     - Main Culvert `W4` maintains `>= 3.0 m` vertical clearance between road deck and streambed.
     - Road grade between consecutive spline samples stays within `<= 12%`.
     - Player spawn points and Areas A/B sit on valid, non-steep (`< 12°`) ground outside the debris path.
