<!-- Multi-Seed Spatial Adaptation, Terrain Feedback & Evacuation Observation Verification (Seeds 1042, 2077, 4096) -->

# TerrainWatch Observation Log

- **Run ID:** `#1`
- **Simulation Seed:** `1042`
- **Active Mode:** `slope-watch`
- **Run Started (ISO):** `2026-12-02T18:00:29.814Z`
- **Exported (ISO):** `2026-12-02T18:00:30.812Z`
- **Movement Entries:** 17
- **Disaster Event Entries:** 70

## 1. User Movement Log

| Time (s) | Mode | State | Drive | Speed (km/h) | Dist (m) | Route (m) | Terrain | Nearest Cue (m) | Evac Target / Route | X | Y | Z | Details |
|---:|---|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| 0.10 | slope-watch | stationary | - | - | 0.0 | - | stable | 999.0 | area-a (monitoring-standby) | -40.00 | 40.63 | -26.00 | Slope Watch (stationary) · evac -> area-a (monitoring-standby) |
| 4.00 | slope-watch | walking | - | - | 0.5 | - | wet-muddy | 8.5 | area-a (monitoring-standby) | -39.53 | 40.59 | -26.12 | Slope Watch (walking) · terrain wet-muddy (88% pace) · evac -> area-a (monitoring-standby) |
| 7.60 | slope-watch | stationary | - | - | 17.2 | - | wet-muddy | 8.2 | area-a (monitoring-standby) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain wet-muddy (86% pace) · evac -> area-a (monitoring-standby) |
| 11.60 | slope-watch | stationary | - | - | 17.2 | - | unstable | 8.2 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 15.60 | slope-watch | stationary | - | - | 17.2 | - | unstable | 8.2 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 19.60 | slope-watch | stationary | - | - | 17.2 | - | unstable | 8.2 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 23.60 | slope-watch | stationary | - | - | 17.2 | - | unstable | 8.2 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 27.60 | slope-watch | stationary | - | - | 17.2 | - | unstable | 8.2 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 31.60 | slope-watch | stationary | - | - | 17.2 | - | unstable | 8.2 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 35.60 | slope-watch | stationary | - | - | 17.2 | - | unstable | 8.2 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (78% pace) · rumble 42% · evac -> area-a (safe-corridor) |
| 39.60 | slope-watch | stationary | - | - | 17.2 | - | unstable | 8.2 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (78% pace) · rumble 46% · evac -> area-a (safe-corridor) |
| 43.60 | slope-watch | stationary | - | - | 17.2 | - | unstable | 8.2 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (78% pace) · rumble 46% · evac -> area-a (safe-corridor) |
| 44.00 | slope-watch | walking | - | - | 17.7 | - | unstable | 8.1 | area-a (safe-corridor) | -23.68 | 38.97 | -30.44 | Slope Watch (walking) · terrain unstable (78% pace) · rumble 46% · evac -> area-a (safe-corridor) |
| 48.00 | slope-watch | walking | - | - | 34.8 | - | stable | 17.6 | area-a (safe-corridor) | -39.90 | 40.29 | -36.09 | Slope Watch (walking) · rumble 16% · evac -> area-a (safe-corridor) |
| 52.00 | slope-watch | walking | - | - | 54.0 | - | wet-muddy | 24.1 | area-a (safe-corridor) | -58.10 | 40.97 | -42.14 | Slope Watch (walking) · terrain wet-muddy (76% pace) · evac -> area-a (safe-corridor) |
| 56.00 | slope-watch | stationary | - | - | 70.8 | - | unstable | 36.3 | area-a (safe-corridor) | -74.03 | 43.20 | -47.28 | Slope Watch (stationary) · terrain unstable (81% pace) · rumble 33% · evac -> area-a (safe-corridor) |
| 60.00 | slope-watch | stationary | - | - | 70.8 | - | unstable | 36.3 | area-a (safe-corridor) | -74.03 | 43.22 | -47.28 | Slope Watch (stationary) · terrain unstable (81% pace) · rumble 33% · evac -> area-a (safe-corridor) |

## 2. Disaster Event Log

| Time (s) | Category | Event | Status | Runtime X | Runtime Y | Runtime Z | Start -> End XZ | Details |
|---:|---|---|---|---|---:|---:|---:|---|---|
| 3.90 | warning-cue | New Toe Seepage & Wet Patches | started | -37.29 | 40.39 | -17.94 | - | New Toe Seepage & Wet Patches (started, 22%) |
| 4.50 | warning-cue | Muddy / Turbid Stream Water | started | -51.17 | 35.87 | -19.10 | - | Muddy / Turbid Stream Water (started, 22%) |
| 4.60 | warning-cue | Muddy / Turbid Stream Water | progressing | -51.17 | 35.87 | -19.10 | - | Muddy / Turbid Stream Water (progressing, 64%) |
| 4.60 | hydrology | Muddy Sediment-Laden Gully Flow | started | 10.00 | 32.34 | -44.00 | (5.0, -175.0) -> (10.0, -37.0) | Main gully sediment 43%, stage +0.09m |
| 5.00 | warning-cue | Surface Runoff & Sheetwash Rill | started | 21.80 | 60.33 | -96.08 | (24.0, -104.0) -> (14.0, -68.0) | Surface Runoff & Sheetwash Rill (started, 22%) |
| 5.20 | warning-cue | New Toe Seepage & Wet Patches | progressing | -37.29 | 40.39 | -17.94 | - | New Toe Seepage & Wet Patches (progressing, 56%) |
| 6.20 | hydrology | Downstream Ravine Sediment & Stage Rise | started | 9.00 | 29.79 | -26.60 | (10.0, -37.0) -> (-10.0, 235.0) | Downstream stage +0.14m, sediment 62% |
| 6.30 | warning-cue | Surface Runoff & Sheetwash Rill | progressing | 18.37 | 54.28 | -83.72 | (24.0, -104.0) -> (14.0, -68.0) | Surface Runoff & Sheetwash Rill (progressing, 56%) |
| 8.60 | warning-cue | Culvert Flow Fluctuation | started | -49.34 | 34.57 | -15.81 | - | Culvert Flow Fluctuation (started, 22%) |
| 8.60 | culvert-discharge | W4 Culvert Discharge Surge | active | 10.00 | 32.93 | -31.20 | - | Culvert W4 discharge at 1.68x baseline |
| 9.10 | terrain-failure | Crown Tension Fissures & Ground Cracks | started | 35.92 | 82.42 | -151.99 | (36.2, -153.1) -> (31.6, -134.0) | Upper scarp cracks started (sep 0%) |
| 9.60 | warning-cue | Localized Toe Ground Bulging | started | -16.99 | 44.06 | -24.58 | - | Localized Toe Ground Bulging (started, 22%) |
| 10.00 | warning-cue | Localized Toe Ground Bulging | progressing | -16.99 | 44.06 | -24.58 | - | Localized Toe Ground Bulging (progressing, 56%) |
| 10.50 | warning-cue | Culvert Flow Fluctuation | progressing | -49.34 | 34.57 | -15.81 | - | Culvert Flow Fluctuation (progressing, 56%) |
| 11.50 | warning-cue | Upper Crown Tension Cracks | started | -17.80 | 44.87 | -23.79 | - | Upper Crown Tension Cracks (started, 22%) |
| 11.70 | warning-cue | Upper Crown Tension Cracks | progressing | -17.80 | 44.87 | -23.79 | - | Upper Crown Tension Cracks (progressing, 56%) |
| 12.30 | warning-cue | Minor Scarp Soil Slump | started | -18.82 | 45.10 | -23.05 | - | Minor Scarp Soil Slump (started, 22%) |
| 12.40 | warning-cue | Minor Scarp Soil Slump | progressing | -18.82 | 45.10 | -23.05 | - | Minor Scarp Soil Slump (progressing, 72%) |
| 12.70 | warning-cue | Tilting Scarp-Margin Tree (West) | started | -18.82 | 45.10 | -23.05 | - | Tilting Scarp-Margin Tree (West) (started, 22%) |
| 13.40 | warning-cue | Tilting Scarp-Margin Tree (West) | progressing | -18.82 | 45.10 | -23.05 | - | Tilting Scarp-Margin Tree (West) (progressing, 56%) |
| 15.00 | warning-cue | Tilting Scarp-Margin Tree (East) | started | -18.82 | 45.10 | -23.05 | - | Tilting Scarp-Margin Tree (East) (started, 22%) |
| 15.10 | warning-cue | Tilting Scarp-Margin Tree (East) | progressing | -18.82 | 45.10 | -23.05 | - | Tilting Scarp-Margin Tree (East) (progressing, 75%) |
| 16.70 | vegetation-failure | Failure-Zone Tree Tilting | started | 23.92 | 67.82 | -115.65 | (23.9, -115.7) -> (17.4, -48.9) | Root-zone creep tilting failure-corridor trees |
| 17.90 | road-damage | W3–W5 Road Pavement Cracking | started | 17.93 | 35.30 | -36.74 | - | Pavement cracking at 20% intensity |
| 18.80 | warning-cue | Localized Road Pavement Cracks | started | -11.53 | 37.97 | -36.64 | - | Localized Road Pavement Cracks (started, 22%) |
| 19.70 | warning-cue | Localized Road Pavement Cracks | progressing | -11.53 | 37.97 | -36.64 | - | Localized Road Pavement Cracks (progressing, 56%) |
| 19.70 | warning-cue | Storm Runoff Crossing Road Edge | started | -11.53 | 37.97 | -36.64 | - | Storm Runoff Crossing Road Edge (started, 22%) |
| 20.10 | warning-cue | Storm Runoff Crossing Road Edge | progressing | -11.53 | 37.97 | -36.64 | - | Storm Runoff Crossing Road Edge (progressing, 56%) |
| 20.60 | warning-cue | Roadside Mud & Silt Accumulation | started | -12.00 | 38.00 | -37.20 | - | Roadside Mud & Silt Accumulation (started, 22%) |
| 21.30 | warning-cue | Subtle Earth Cracking & Stone Tumble | started | -18.82 | 45.10 | -23.05 | - | Subtle Earth Cracking & Stone Tumble (started, 22%) |
| 21.40 | warning-cue | Subtle Earth Cracking & Stone Tumble | progressing | -18.82 | 45.10 | -23.05 | - | Subtle Earth Cracking & Stone Tumble (progressing, 100%) |
| 21.70 | warning-cue | Small Rock & Soil Debris on Shoulder | started | -11.53 | 37.97 | -36.64 | - | Small Rock & Soil Debris on Shoulder (started, 22%) |
| 22.80 | warning-cue | Roadside Mud & Silt Accumulation | progressing | -12.00 | 38.00 | -37.20 | - | Roadside Mud & Silt Accumulation (progressing, 56%) |
| 23.90 | warning-cue | Small Rock & Soil Debris on Shoulder | progressing | -11.53 | 37.97 | -36.64 | - | Small Rock & Soil Debris on Shoulder (progressing, 56%) |
| 27.10 | terrain-failure | Initial Slope Detachment | started | 32.57 | 74.35 | -138.09 | (35.5, -150.3) -> (22.1, -45.1) | Headscarp detached (0% separation) |
| 27.90 | terrain-failure | Crown Tension Fissures & Ground Cracks | opening | 35.83 | 82.24 | -151.60 | (36.2, -153.1) -> (31.6, -134.0) | Upper scarp cracks opening (sep 5%) |
| 29.20 | warning-cue | Culvert Flow Fluctuation | completed | -49.34 | 34.57 | -15.81 | - | Culvert Flow Fluctuation (completed, 100%) |
| 29.40 | terrain-failure | Main Slope Mass Movement | started | 28.44 | 67.08 | -111.10 | (28.4, -111.1) -> (22.1, -45.1) | Displaced slope core at u=0.34 (2%) |
| 30.00 | warning-cue | Subtle Earth Cracking & Stone Tumble | completed | -18.82 | 45.10 | -23.05 | - | Subtle Earth Cracking & Stone Tumble (completed, 100%) |
| 30.70 | terrain-failure | Crown Tension Fissures & Ground Cracks | widened | 34.27 | 78.72 | -145.19 | (36.2, -153.1) -> (31.6, -134.0) | Upper scarp cracks widened (sep 60%) |
| 31.00 | vegetation-failure | Tree Uprooting & Slope Transport | progressing | 23.37 | 67.19 | -111.96 | (23.9, -115.7) -> (17.4, -48.9) | Slope trees uprooting (16% slide displacement) |
| 31.10 | road-damage | W3–W5 Road Shoulder Collapse | active | 17.93 | 35.30 | -36.74 | - | Downslope shoulder slump 35% |
| 31.80 | terrain-failure | Main Slope Mass Movement | progressing | 28.28 | 66.78 | -109.96 | (28.4, -111.1) -> (22.1, -45.1) | Displaced slope core at u=0.36 (25%) |
| 31.90 | warning-cue | Muddy / Turbid Stream Water | completed | -51.17 | 35.87 | -19.10 | - | Muddy / Turbid Stream Water (completed, 100%) |
| 32.30 | debris-movement | Boulder & Soil Debris-Flow Propagation | started | 33.01 | 75.68 | -139.95 | (33.5, -141.9) -> (18.0, -36.7) | Debris front at u=0.15 (1%) |
| 33.00 | warning-cue | New Toe Seepage & Wet Patches | completed | -37.29 | 40.39 | -17.94 | - | New Toe Seepage & Wet Patches (completed, 100%) |
| 33.60 | terrain-failure | Main Slope Mass Movement | progressing | 25.19 | 48.49 | -79.19 | (28.4, -111.1) -> (22.1, -45.1) | Displaced slope core at u=0.49 (51%) |
| 33.80 | warning-cue | Localized Toe Ground Bulging | completed | -16.99 | 44.06 | -24.58 | - | Localized Toe Ground Bulging (completed, 100%) |
| 34.10 | warning-cue | Surface Runoff & Sheetwash Rill | completed | 14.00 | 45.67 | -68.00 | (24.0, -104.0) -> (14.0, -68.0) | Surface Runoff & Sheetwash Rill (completed, 100%) |
| 34.10 | road-damage | Mud Slurry on W3–W5 Carriageway | active | 17.93 | 35.30 | -36.74 | - | Mud coverage 30% across carriageway |
| 34.90 | vegetation-failure | Tree Uprooting & Slope Transport | completed | 20.44 | 53.95 | -80.55 | (23.9, -115.7) -> (17.4, -48.9) | Slope trees fallen (70% slide displacement) |
| 35.20 | warning-cue | Minor Scarp Soil Slump | completed | -18.82 | 45.10 | -23.05 | - | Minor Scarp Soil Slump (completed, 100%) |
| 35.30 | terrain-failure | Main Slope Mass Movement | progressing | 22.36 | 37.78 | -47.26 | (28.4, -111.1) -> (22.1, -45.1) | Displaced slope core at u=0.63 (76%) |
| 35.50 | warning-cue | Upper Crown Tension Cracks | completed | -17.80 | 44.87 | -23.79 | - | Upper Crown Tension Cracks (completed, 100%) |
| 35.50 | debris-movement | Boulder & Soil Debris-Flow Propagation | progressing | 27.28 | 67.26 | -110.80 | (33.5, -141.9) -> (18.0, -36.7) | Debris front at u=0.35 (26%) |
| 37.20 | warning-cue | Tilting Scarp-Margin Tree (West) | completed | -18.82 | 45.10 | -23.05 | - | Tilting Scarp-Margin Tree (West) (completed, 100%) |
| 37.30 | road-damage | Road Blocked by Landslide Debris | blocked | 17.93 | 35.30 | -36.74 | - | Carriageway impassable (223–265 m) |
| 37.50 | vegetation-failure | Fallen Trees Blocking W3–W5 Road | completed | 17.92 | 35.70 | -36.50 | - | Fallen roadside trees obstructing carriageway (46%) |
| 37.60 | debris-movement | Boulder & Soil Debris-Flow Propagation | progressing | 22.36 | 41.18 | -58.60 | (33.5, -141.9) -> (18.0, -36.7) | Debris front at u=0.56 (51%) |
| 37.70 | warning-cue | Tilting Scarp-Margin Tree (East) | completed | -18.82 | 45.10 | -23.05 | - | Tilting Scarp-Margin Tree (East) (completed, 100%) |
| 38.30 | culvert-discharge | Localized W4 Culvert Overflow Across Road | started | 11.50 | 36.17 | -36.80 | - | W4 culvert overflow 8% over deck |
| 39.60 | debris-movement | Boulder & Soil Debris-Flow Propagation | progressing | 20.34 | 36.16 | -41.09 | (33.5, -141.9) -> (18.0, -36.7) | Debris front at u=0.76 (75%) |
| 41.90 | warning-cue | Storm Runoff Crossing Road Edge | completed | -11.53 | 37.97 | -36.64 | - | Storm Runoff Crossing Road Edge (completed, 100%) |
| 41.90 | debris-movement | Debris-Flow Toe & Road Accumulation | completed | 18.19 | 35.63 | -36.90 | (33.5, -141.9) -> (18.0, -36.7) | Debris front at u=0.92 (95%) |
| 42.80 | culvert-discharge | Localized W4 Culvert Overflow Across Road | overflowing | 11.50 | 36.17 | -36.80 | - | W4 culvert overflow 66% over deck |
| 43.50 | warning-cue | Localized Road Pavement Cracks | completed | -11.53 | 37.97 | -36.64 | - | Localized Road Pavement Cracks (completed, 100%) |
| 44.40 | hydrology | Downstream Ravine Sediment & Stage Rise | progressing | -10.00 | 5.01 | 235.00 | (10.0, -37.0) -> (-10.0, 235.0) | Downstream stage +0.65m, sediment 98% |
| 44.60 | warning-cue | Roadside Mud & Silt Accumulation | completed | -12.00 | 38.00 | -37.20 | - | Roadside Mud & Silt Accumulation (completed, 100%) |
| 45.70 | warning-cue | Small Rock & Soil Debris on Shoulder | completed | -11.53 | 37.97 | -36.64 | - | Small Rock & Soil Debris on Shoulder (completed, 100%) |
| 52.00 | terrain-failure | Main Slope Mass Movement | completed | 22.10 | 36.19 | -45.14 | (28.4, -111.1) -> (22.1, -45.1) | Displaced slope core at u=0.70 (100%) |

---

# TerrainWatch Observation Log (Road Watch — Seed 1042)

- **Run ID:** `#1`
- **Simulation Seed:** `1042`
- **Active Mode:** `road-watch`
- **Run Started (ISO):** `2026-12-02T18:00:30.707Z`
- **Exported (ISO):** `2026-12-02T18:00:30.813Z`
- **Movement Entries:** 13
- **Disaster Event Entries:** 70

## 1. User Movement Log

| Time (s) | Mode | State | Drive | Speed (km/h) | Dist (m) | Route (m) | Terrain | Nearest Cue (m) | Evac Target / Route | X | Y | Z | Details |
|---:|---|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| 0.10 | road-watch | assisted-cruising | assisted | 3 | 0.0 | 5.3 | - | - | - | -214.97 | 55.77 | 8.41 | Road Watch (assisted: assisted-cruising) · 3 km/h · route 5 m |
| 5.10 | road-watch | assisted-cruising | assisted | 20 | 26.3 | 31.5 | - | - | - | -190.09 | 53.89 | 0.04 | Road Watch (assisted: assisted-cruising) · 20 km/h · route 32 m |
| 10.10 | road-watch | assisted-cruising | assisted | 19 | 53.5 | 58.8 | - | - | - | -164.01 | 51.88 | -7.90 | Road Watch (assisted: assisted-cruising) · 19 km/h · route 59 m |
| 15.10 | road-watch | assisted-cruising | assisted | 17 | 79.1 | 84.4 | - | - | - | -138.87 | 49.83 | -12.55 | Road Watch (assisted: assisted-cruising) · 17 km/h · route 84 m |
| 20.10 | road-watch | assisted-cruising | assisted | 17 | 103.4 | 108.6 | - | - | - | -114.72 | 47.79 | -14.76 | Road Watch (assisted: assisted-cruising) · 17 km/h · route 109 m |
| 25.10 | road-watch | assisted-cruising | assisted | 17 | 127.6 | 132.9 | - | - | - | -90.59 | 45.67 | -17.09 | Road Watch (assisted: assisted-cruising) · 17 km/h · route 133 m |
| 30.10 | road-watch | assisted-cruising | assisted | 17 | 151.9 | 157.1 | - | - | - | -66.96 | 43.38 | -22.45 | Road Watch (assisted: assisted-cruising) · 17 km/h · route 157 m |
| 35.10 | road-watch | assisted-cruising | assisted | 17 | 176.1 | 181.4 | - | - | - | -43.80 | 41.02 | -29.63 | Road Watch (assisted: assisted-cruising) · 17 km/h · route 181 m |
| 40.10 | road-watch | assisted-cruising | assisted | 7 | 196.9 | 202.2 | - | - | - | -23.77 | 39.05 | -35.21 | Road Watch (assisted: assisted-cruising) · 7 km/h · route 202 m · road blocked ahead |
| 44.10 | road-watch | assisted-halted-for-hazard | assisted | 0 | 201.2 | 206.5 | - | - | - | -19.56 | 38.67 | -35.83 | Road Watch (assisted: assisted-halted-for-hazard) · 0 km/h · route 206 m · surface blocked |
| 49.10 | road-watch | assisted-halted-for-hazard | assisted | 0 | 201.2 | 206.5 | - | - | - | -19.56 | 38.67 | -35.83 | Road Watch (assisted: assisted-halted-for-hazard) · 0 km/h · route 206 m · surface blocked |
| 54.10 | road-watch | assisted-halted-for-hazard | assisted | 0 | 201.2 | 206.5 | - | - | - | -19.56 | 38.67 | -35.83 | Road Watch (assisted: assisted-halted-for-hazard) · 0 km/h · route 206 m · surface blocked |
| 59.10 | road-watch | assisted-halted-for-hazard | assisted | 0 | 201.2 | 206.5 | - | - | - | -19.56 | 38.67 | -35.83 | Road Watch (assisted: assisted-halted-for-hazard) · 0 km/h · route 206 m · surface blocked |

## 2. Disaster Event Log

| Time (s) | Category | Event | Status | Runtime X | Runtime Y | Runtime Z | Start -> End XZ | Details |
|---:|---|---|---|---|---:|---:|---:|---|---|
| 3.90 | warning-cue | New Toe Seepage & Wet Patches | started | 16.00 | 47.36 | -64.00 | - | New Toe Seepage & Wet Patches (started, 22%) |
| 4.50 | warning-cue | Muddy / Turbid Stream Water | started | 10.00 | 32.74 | -31.00 | - | Muddy / Turbid Stream Water (started, 22%) |
| 4.60 | warning-cue | Muddy / Turbid Stream Water | progressing | 10.00 | 32.74 | -31.00 | - | Muddy / Turbid Stream Water (progressing, 64%) |
| 4.60 | hydrology | Muddy Sediment-Laden Gully Flow | started | 10.00 | 32.34 | -44.00 | (5.0, -175.0) -> (10.0, -37.0) | Main gully sediment 43%, stage +0.09m |
| 5.00 | warning-cue | Surface Runoff & Sheetwash Rill | started | 21.80 | 60.33 | -96.08 | (24.0, -104.0) -> (14.0, -68.0) | Surface Runoff & Sheetwash Rill (started, 22%) |
| 5.20 | warning-cue | New Toe Seepage & Wet Patches | progressing | 16.00 | 47.36 | -64.00 | - | New Toe Seepage & Wet Patches (progressing, 56%) |
| 6.20 | hydrology | Downstream Ravine Sediment & Stage Rise | started | 9.00 | 29.79 | -26.60 | (10.0, -37.0) -> (-10.0, 235.0) | Downstream stage +0.14m, sediment 62% |
| 6.30 | warning-cue | Surface Runoff & Sheetwash Rill | progressing | 18.37 | 54.28 | -83.72 | (24.0, -104.0) -> (14.0, -68.0) | Surface Runoff & Sheetwash Rill (progressing, 56%) |
| 8.60 | warning-cue | Culvert Flow Fluctuation | started | 10.00 | 34.74 | -42.00 | - | Culvert Flow Fluctuation (started, 22%) |
| 8.60 | culvert-discharge | W4 Culvert Discharge Surge | active | 10.00 | 32.93 | -31.20 | - | Culvert W4 discharge at 1.68x baseline |
| 9.10 | terrain-failure | Crown Tension Fissures & Ground Cracks | started | 35.92 | 82.42 | -151.99 | (36.2, -153.1) -> (31.6, -134.0) | Upper scarp cracks started (sep 0%) |
| 9.60 | warning-cue | Localized Toe Ground Bulging | started | 22.00 | 41.86 | -62.00 | - | Localized Toe Ground Bulging (started, 22%) |
| 10.00 | warning-cue | Localized Toe Ground Bulging | progressing | 22.00 | 41.86 | -62.00 | - | Localized Toe Ground Bulging (progressing, 56%) |
| 10.50 | warning-cue | Culvert Flow Fluctuation | progressing | 10.00 | 34.74 | -42.00 | - | Culvert Flow Fluctuation (progressing, 56%) |
| 11.50 | warning-cue | Upper Crown Tension Cracks | started | 18.00 | 85.08 | -156.00 | - | Upper Crown Tension Cracks (started, 22%) |
| 11.70 | warning-cue | Upper Crown Tension Cracks | progressing | 18.00 | 85.08 | -156.00 | - | Upper Crown Tension Cracks (progressing, 56%) |
| 12.30 | warning-cue | Minor Scarp Soil Slump | started | 38.00 | 65.20 | -118.00 | - | Minor Scarp Soil Slump (started, 22%) |
| 12.40 | warning-cue | Minor Scarp Soil Slump | progressing | 38.00 | 65.20 | -118.00 | - | Minor Scarp Soil Slump (progressing, 72%) |
| 12.70 | warning-cue | Tilting Scarp-Margin Tree (West) | started | -11.00 | 68.58 | -108.00 | - | Tilting Scarp-Margin Tree (West) (started, 22%) |
| 13.40 | warning-cue | Tilting Scarp-Margin Tree (West) | progressing | -11.00 | 68.58 | -108.00 | - | Tilting Scarp-Margin Tree (West) (progressing, 56%) |
| 15.00 | warning-cue | Tilting Scarp-Margin Tree (East) | started | 69.00 | 70.48 | -112.00 | - | Tilting Scarp-Margin Tree (East) (started, 22%) |
| 15.10 | warning-cue | Tilting Scarp-Margin Tree (East) | progressing | 69.00 | 70.48 | -112.00 | - | Tilting Scarp-Margin Tree (East) (progressing, 75%) |
| 16.70 | vegetation-failure | Failure-Zone Tree Tilting | started | 23.92 | 67.82 | -115.65 | (23.9, -115.7) -> (17.4, -48.9) | Root-zone creep tilting failure-corridor trees |
| 17.90 | road-damage | W3–W5 Road Pavement Cracking | started | 17.93 | 35.30 | -36.74 | - | Pavement cracking at 20% intensity |
| 18.80 | warning-cue | Localized Road Pavement Cracks | started | 4.00 | 36.67 | -36.50 | - | Localized Road Pavement Cracks (started, 22%) |
| 19.70 | warning-cue | Localized Road Pavement Cracks | progressing | 4.00 | 36.67 | -36.50 | - | Localized Road Pavement Cracks (progressing, 56%) |
| 19.70 | warning-cue | Storm Runoff Crossing Road Edge | started | 12.00 | 35.98 | -37.50 | - | Storm Runoff Crossing Road Edge (started, 22%) |
| 20.10 | warning-cue | Storm Runoff Crossing Road Edge | progressing | 12.00 | 35.98 | -37.50 | - | Storm Runoff Crossing Road Edge (progressing, 56%) |
| 20.60 | warning-cue | Roadside Mud & Silt Accumulation | started | -12.00 | 38.00 | -37.20 | - | Roadside Mud & Silt Accumulation (started, 22%) |
| 21.30 | warning-cue | Subtle Earth Cracking & Stone Tumble | started | 18.00 | 61.00 | -110.00 | - | Subtle Earth Cracking & Stone Tumble (started, 22%) |
| 21.40 | warning-cue | Subtle Earth Cracking & Stone Tumble | progressing | 18.00 | 61.00 | -110.00 | - | Subtle Earth Cracking & Stone Tumble (progressing, 100%) |
| 21.70 | warning-cue | Small Rock & Soil Debris on Shoulder | started | 34.00 | 34.02 | -35.80 | - | Small Rock & Soil Debris on Shoulder (started, 22%) |
| 22.80 | warning-cue | Roadside Mud & Silt Accumulation | progressing | -12.00 | 38.00 | -37.20 | - | Roadside Mud & Silt Accumulation (progressing, 56%) |
| 23.90 | warning-cue | Small Rock & Soil Debris on Shoulder | progressing | 34.00 | 34.02 | -35.80 | - | Small Rock & Soil Debris on Shoulder (progressing, 56%) |
| 27.10 | terrain-failure | Initial Slope Detachment | started | 32.57 | 74.35 | -138.09 | (35.5, -150.3) -> (22.1, -45.1) | Headscarp detached (0% separation) |
| 27.90 | terrain-failure | Crown Tension Fissures & Ground Cracks | opening | 35.83 | 82.24 | -151.60 | (36.2, -153.1) -> (31.6, -134.0) | Upper scarp cracks opening (sep 5%) |
| 29.20 | warning-cue | Culvert Flow Fluctuation | completed | 10.00 | 34.74 | -42.00 | - | Culvert Flow Fluctuation (completed, 100%) |
| 29.40 | terrain-failure | Main Slope Mass Movement | started | 28.44 | 67.08 | -111.10 | (28.4, -111.1) -> (22.1, -45.1) | Displaced slope core at u=0.34 (2%) |
| 30.00 | warning-cue | Subtle Earth Cracking & Stone Tumble | completed | 18.00 | 61.00 | -110.00 | - | Subtle Earth Cracking & Stone Tumble (completed, 100%) |
| 30.70 | terrain-failure | Crown Tension Fissures & Ground Cracks | widened | 34.27 | 78.72 | -145.19 | (36.2, -153.1) -> (31.6, -134.0) | Upper scarp cracks widened (sep 60%) |
| 31.00 | vegetation-failure | Tree Uprooting & Slope Transport | progressing | 23.37 | 67.19 | -111.96 | (23.9, -115.7) -> (17.4, -48.9) | Slope trees uprooting (16% slide displacement) |
| 31.10 | road-damage | W3–W5 Road Shoulder Collapse | active | 17.93 | 35.30 | -36.74 | - | Downslope shoulder slump 35% |
| 31.80 | terrain-failure | Main Slope Mass Movement | progressing | 28.28 | 66.78 | -109.96 | (28.4, -111.1) -> (22.1, -45.1) | Displaced slope core at u=0.36 (25%) |
| 31.90 | warning-cue | Muddy / Turbid Stream Water | completed | 10.00 | 32.74 | -31.00 | - | Muddy / Turbid Stream Water (completed, 100%) |
| 32.30 | debris-movement | Boulder & Soil Debris-Flow Propagation | started | 33.01 | 75.68 | -139.95 | (33.5, -141.9) -> (18.0, -36.7) | Debris front at u=0.15 (1%) |
| 33.00 | warning-cue | New Toe Seepage & Wet Patches | completed | 16.00 | 47.36 | -64.00 | - | New Toe Seepage & Wet Patches (completed, 100%) |
| 33.60 | terrain-failure | Main Slope Mass Movement | progressing | 25.19 | 48.49 | -79.19 | (28.4, -111.1) -> (22.1, -45.1) | Displaced slope core at u=0.49 (51%) |
| 33.80 | warning-cue | Localized Toe Ground Bulging | completed | 22.00 | 41.86 | -62.00 | - | Localized Toe Ground Bulging (completed, 100%) |
| 34.10 | warning-cue | Surface Runoff & Sheetwash Rill | completed | 14.00 | 45.67 | -68.00 | (24.0, -104.0) -> (14.0, -68.0) | Surface Runoff & Sheetwash Rill (completed, 100%) |
| 34.10 | road-damage | Mud Slurry on W3–W5 Carriageway | active | 17.93 | 35.30 | -36.74 | - | Mud coverage 30% across carriageway |
| 34.90 | vegetation-failure | Tree Uprooting & Slope Transport | completed | 20.44 | 53.95 | -80.55 | (23.9, -115.7) -> (17.4, -48.9) | Slope trees fallen (70% slide displacement) |
| 35.20 | warning-cue | Minor Scarp Soil Slump | completed | 38.00 | 65.20 | -118.00 | - | Minor Scarp Soil Slump (completed, 100%) |
| 35.30 | terrain-failure | Main Slope Mass Movement | progressing | 22.36 | 37.78 | -47.26 | (28.4, -111.1) -> (22.1, -45.1) | Displaced slope core at u=0.63 (76%) |
| 35.50 | warning-cue | Upper Crown Tension Cracks | completed | 18.00 | 85.08 | -156.00 | - | Upper Crown Tension Cracks (completed, 100%) |
| 35.50 | debris-movement | Boulder & Soil Debris-Flow Propagation | progressing | 27.28 | 67.26 | -110.80 | (33.5, -141.9) -> (18.0, -36.7) | Debris front at u=0.35 (26%) |
| 37.20 | warning-cue | Tilting Scarp-Margin Tree (West) | completed | -11.00 | 68.58 | -108.00 | - | Tilting Scarp-Margin Tree (West) (completed, 100%) |
| 37.30 | road-damage | Road Blocked by Landslide Debris | blocked | 17.93 | 35.30 | -36.74 | - | Carriageway impassable (223–265 m) |
| 37.50 | vegetation-failure | Fallen Trees Blocking W3–W5 Road | completed | 17.92 | 35.70 | -36.50 | - | Fallen roadside trees obstructing carriageway (46%) |
| 37.60 | debris-movement | Boulder & Soil Debris-Flow Propagation | progressing | 22.36 | 41.18 | -58.60 | (33.5, -141.9) -> (18.0, -36.7) | Debris front at u=0.56 (51%) |
| 37.70 | warning-cue | Tilting Scarp-Margin Tree (East) | completed | 69.00 | 70.48 | -112.00 | - | Tilting Scarp-Margin Tree (East) (completed, 100%) |
| 38.30 | culvert-discharge | Localized W4 Culvert Overflow Across Road | started | 11.50 | 36.17 | -36.80 | - | W4 culvert overflow 8% over deck |
| 39.60 | debris-movement | Boulder & Soil Debris-Flow Propagation | progressing | 20.34 | 36.16 | -41.09 | (33.5, -141.9) -> (18.0, -36.7) | Debris front at u=0.76 (75%) |
| 41.90 | warning-cue | Storm Runoff Crossing Road Edge | completed | 12.00 | 35.98 | -37.50 | - | Storm Runoff Crossing Road Edge (completed, 100%) |
| 41.90 | debris-movement | Debris-Flow Toe & Road Accumulation | completed | 18.19 | 35.63 | -36.90 | (33.5, -141.9) -> (18.0, -36.7) | Debris front at u=0.92 (95%) |
| 42.80 | culvert-discharge | Localized W4 Culvert Overflow Across Road | overflowing | 11.50 | 36.17 | -36.80 | - | W4 culvert overflow 66% over deck |
| 43.50 | warning-cue | Localized Road Pavement Cracks | completed | 4.00 | 36.67 | -36.50 | - | Localized Road Pavement Cracks (completed, 100%) |
| 44.40 | hydrology | Downstream Ravine Sediment & Stage Rise | progressing | -10.00 | 5.01 | 235.00 | (10.0, -37.0) -> (-10.0, 235.0) | Downstream stage +0.65m, sediment 98% |
| 44.60 | warning-cue | Roadside Mud & Silt Accumulation | completed | -12.00 | 38.00 | -37.20 | - | Roadside Mud & Silt Accumulation (completed, 100%) |
| 45.70 | warning-cue | Small Rock & Soil Debris on Shoulder | completed | 34.00 | 34.02 | -35.80 | - | Small Rock & Soil Debris on Shoulder (completed, 100%) |
| 52.00 | terrain-failure | Main Slope Mass Movement | completed | 22.10 | 36.19 | -45.14 | (28.4, -111.1) -> (22.1, -45.1) | Displaced slope core at u=0.70 (100%) |

---

# Seed 2077 (gradual-monsoon) Summary Verification
- **Slope Watch nearest event distance:** 6.6 m
- **Slope Watch disaster entries:** 67
- **Road Watch Assisted halt:** true at route 207.5 m (completed: false)

## Seed 2077 Slope Watch Log

- **Run ID:** `#1`
- **Simulation Seed:** `2077`
- **Active Mode:** `slope-watch`
- **Run Started (ISO):** `2026-12-02T18:00:30.813Z`
- **Exported (ISO):** `2026-12-02T18:00:31.710Z`
- **Movement Entries:** 17
- **Disaster Event Entries:** 67

## 1. User Movement Log

| Time (s) | Mode | State | Drive | Speed (km/h) | Dist (m) | Route (m) | Terrain | Nearest Cue (m) | Evac Target / Route | X | Y | Z | Details |
|---:|---|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| 0.10 | slope-watch | stationary | - | - | 0.0 | - | stable | 999.0 | area-a (monitoring-standby) | -40.00 | 40.63 | -26.00 | Slope Watch (stationary) · evac -> area-a (monitoring-standby) |
| 4.00 | slope-watch | walking | - | - | 0.5 | - | stable | 999.0 | area-a (monitoring-standby) | -39.47 | 40.59 | -26.14 | Slope Watch (walking) · evac -> area-a (monitoring-standby) |
| 7.60 | slope-watch | stationary | - | - | 18.0 | - | wet-muddy | 6.6 | area-a (monitoring-standby) | -22.57 | 38.96 | -30.47 | Slope Watch (stationary) · terrain wet-muddy (87% pace) · evac -> area-a (monitoring-standby) |
| 11.60 | slope-watch | stationary | - | - | 18.0 | - | wet-muddy | 6.6 | area-a (safe-corridor) | -22.57 | 38.95 | -30.47 | Slope Watch (stationary) · terrain wet-muddy (86% pace) · evac -> area-a (safe-corridor) |
| 15.60 | slope-watch | stationary | - | - | 18.0 | - | unstable | 6.6 | area-a (safe-corridor) | -22.57 | 38.95 | -30.47 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 19.60 | slope-watch | stationary | - | - | 18.0 | - | unstable | 6.6 | area-a (safe-corridor) | -22.57 | 38.95 | -30.47 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 23.60 | slope-watch | stationary | - | - | 18.0 | - | unstable | 6.6 | area-a (safe-corridor) | -22.57 | 38.95 | -30.47 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 27.60 | slope-watch | stationary | - | - | 18.0 | - | unstable | 6.6 | area-a (safe-corridor) | -22.57 | 38.95 | -30.47 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 31.60 | slope-watch | stationary | - | - | 18.0 | - | unstable | 6.6 | area-a (safe-corridor) | -22.57 | 38.95 | -30.47 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 35.60 | slope-watch | stationary | - | - | 18.0 | - | unstable | 6.6 | area-a (safe-corridor) | -22.57 | 38.95 | -30.47 | Slope Watch (stationary) · terrain unstable (79% pace) · rumble 39% · evac -> area-a (safe-corridor) |
| 39.60 | slope-watch | stationary | - | - | 18.0 | - | unstable | 6.6 | area-a (safe-corridor) | -22.57 | 38.95 | -30.47 | Slope Watch (stationary) · terrain unstable (78% pace) · rumble 46% · evac -> area-a (safe-corridor) |
| 43.60 | slope-watch | stationary | - | - | 18.0 | - | unstable | 6.6 | area-a (safe-corridor) | -22.57 | 38.95 | -30.47 | Slope Watch (stationary) · terrain unstable (78% pace) · rumble 47% · evac -> area-a (safe-corridor) |
| 44.00 | slope-watch | walking | - | - | 18.4 | - | unstable | 6.8 | area-a (safe-corridor) | -22.97 | 38.95 | -30.63 | Slope Watch (walking) · terrain unstable (78% pace) · rumble 46% · evac -> area-a (safe-corridor) |
| 48.00 | slope-watch | walking | - | - | 35.6 | - | unstable | 17.9 | area-a (safe-corridor) | -39.18 | 40.23 | -36.30 | Slope Watch (walking) · terrain unstable (82% pace) · rumble 28% · evac -> area-a (safe-corridor) |
| 52.00 | slope-watch | walking | - | - | 54.8 | - | wet-muddy | 25.5 | area-a (safe-corridor) | -57.39 | 40.96 | -42.35 | Slope Watch (walking) · terrain wet-muddy (76% pace) · evac -> area-a (safe-corridor) |
| 56.00 | slope-watch | stationary | - | - | 71.5 | - | unstable | 37.5 | area-a (safe-corridor) | -73.28 | 42.84 | -47.47 | Slope Watch (stationary) · terrain unstable (81% pace) · rumble 33% · evac -> area-a (safe-corridor) |
| 60.00 | slope-watch | stationary | - | - | 71.5 | - | unstable | 37.5 | area-a (safe-corridor) | -73.28 | 42.86 | -47.47 | Slope Watch (stationary) · terrain unstable (81% pace) · rumble 33% · evac -> area-a (safe-corridor) |

## 2. Disaster Event Log

| Time (s) | Category | Event | Status | Runtime X | Runtime Y | Runtime Z | Start -> End XZ | Details |
|---:|---|---|---|---|---:|---:|---:|---|---|
| 5.00 | warning-cue | New Toe Seepage & Wet Patches | started | -27.65 | 42.63 | -22.57 | - | New Toe Seepage & Wet Patches (started, 22%) |
| 5.60 | warning-cue | Muddy / Turbid Stream Water | started | -50.43 | 35.33 | -17.77 | - | Muddy / Turbid Stream Water (started, 22%) |
| 5.90 | hydrology | Muddy Sediment-Laden Gully Flow | started | 10.00 | 32.34 | -44.00 | (5.0, -175.0) -> (10.0, -37.0) | Main gully sediment 35%, stage +0.09m |
| 6.10 | warning-cue | Surface Runoff & Sheetwash Rill | started | 21.80 | 60.33 | -96.08 | (24.0, -104.0) -> (14.0, -68.0) | Surface Runoff & Sheetwash Rill (started, 22%) |
| 6.10 | warning-cue | Muddy / Turbid Stream Water | progressing | -50.43 | 35.33 | -17.77 | - | Muddy / Turbid Stream Water (progressing, 56%) |
| 6.20 | warning-cue | Surface Runoff & Sheetwash Rill | progressing | 17.74 | 53.58 | -81.48 | (24.0, -104.0) -> (14.0, -68.0) | Surface Runoff & Sheetwash Rill (progressing, 63%) |
| 6.40 | warning-cue | New Toe Seepage & Wet Patches | progressing | -27.65 | 42.63 | -22.57 | - | New Toe Seepage & Wet Patches (progressing, 56%) |
| 8.20 | hydrology | Downstream Ravine Sediment & Stage Rise | started | 9.00 | 29.79 | -26.60 | (10.0, -37.0) -> (-10.0, 235.0) | Downstream stage +0.14m, sediment 62% |
| 8.50 | warning-cue | Culvert Flow Fluctuation | started | -49.25 | 34.50 | -15.64 | - | Culvert Flow Fluctuation (started, 22%) |
| 8.50 | culvert-discharge | W4 Culvert Discharge Surge | active | 10.00 | 32.92 | -31.20 | - | Culvert W4 discharge at 1.59x baseline |
| 8.60 | warning-cue | Culvert Flow Fluctuation | progressing | -49.25 | 34.50 | -15.64 | - | Culvert Flow Fluctuation (progressing, 71%) |
| 9.60 | terrain-failure | Crown Tension Fissures & Ground Cracks | started | 25.73 | 81.20 | -147.56 | (25.9, -148.6) -> (22.4, -131.5) | Upper scarp cracks started (sep 0%) |
| 14.70 | warning-cue | Minor Scarp Soil Slump | started | -18.32 | 45.20 | -23.10 | - | Minor Scarp Soil Slump (started, 22%) |
| 14.80 | warning-cue | Minor Scarp Soil Slump | progressing | -18.32 | 45.20 | -23.10 | - | Minor Scarp Soil Slump (progressing, 81%) |
| 17.10 | warning-cue | Tilting Scarp-Margin Tree (East) | started | -18.32 | 45.20 | -23.10 | - | Tilting Scarp-Margin Tree (East) (started, 22%) |
| 17.10 | warning-cue | Upper Crown Tension Cracks | started | -17.61 | 45.08 | -23.56 | - | Upper Crown Tension Cracks (started, 22%) |
| 17.20 | warning-cue | Tilting Scarp-Margin Tree (East) | progressing | -18.32 | 45.20 | -23.10 | - | Tilting Scarp-Margin Tree (East) (progressing, 100%) |
| 17.20 | warning-cue | Upper Crown Tension Cracks | progressing | -17.61 | 45.08 | -23.56 | - | Upper Crown Tension Cracks (progressing, 100%) |
| 17.60 | warning-cue | Localized Toe Ground Bulging | started | -17.08 | 44.96 | -23.97 | - | Localized Toe Ground Bulging (started, 22%) |
| 17.70 | warning-cue | Localized Toe Ground Bulging | progressing | -17.08 | 44.96 | -23.97 | - | Localized Toe Ground Bulging (progressing, 100%) |
| 19.00 | vegetation-failure | Failure-Zone Tree Tilting | started | 16.35 | 61.58 | -114.42 | (16.4, -114.4) -> (12.8, -48.4) | Root-zone creep tilting failure-corridor trees |
| 20.20 | road-damage | W3–W5 Road Pavement Cracking | started | 15.12 | 35.55 | -36.85 | - | Pavement cracking at 20% intensity |
| 20.60 | warning-cue | Subtle Earth Cracking & Stone Tumble | started | -18.32 | 45.20 | -23.10 | - | Subtle Earth Cracking & Stone Tumble (started, 22%) |
| 20.70 | warning-cue | Subtle Earth Cracking & Stone Tumble | progressing | -18.32 | 45.20 | -23.10 | - | Subtle Earth Cracking & Stone Tumble (progressing, 85%) |
| 21.50 | warning-cue | Small Roadcut Rockfall Fragments | started | -14.00 | 38.49 | -42.05 | (-14.0, -43.5) -> (-14.0, -38.8) | Small Roadcut Rockfall Fragments (started, 22%) |
| 21.50 | warning-cue | Small Rock & Soil Debris on Shoulder | started | -10.78 | 37.90 | -36.69 | - | Small Rock & Soil Debris on Shoulder (started, 22%) |
| 21.60 | warning-cue | Small Roadcut Rockfall Fragments | progressing | -14.00 | 38.36 | -38.80 | (-14.0, -43.5) -> (-14.0, -38.8) | Small Roadcut Rockfall Fragments (progressing, 100%) |
| 22.40 | warning-cue | Localized Road Pavement Cracks | started | -10.78 | 37.90 | -36.69 | - | Localized Road Pavement Cracks (started, 22%) |
| 22.50 | warning-cue | Localized Road Pavement Cracks | progressing | -10.78 | 37.90 | -36.69 | - | Localized Road Pavement Cracks (progressing, 100%) |
| 23.50 | warning-cue | Small Rock & Soil Debris on Shoulder | progressing | -10.78 | 37.90 | -36.69 | - | Small Rock & Soil Debris on Shoulder (progressing, 56%) |
| 23.70 | warning-cue | Roadside Mud & Silt Accumulation | started | -12.00 | 38.00 | -37.20 | - | Roadside Mud & Silt Accumulation (started, 22%) |
| 23.80 | warning-cue | Roadside Mud & Silt Accumulation | progressing | -12.00 | 38.00 | -37.20 | - | Roadside Mud & Silt Accumulation (progressing, 78%) |
| 24.70 | warning-cue | Culvert Flow Fluctuation | completed | -49.25 | 34.50 | -15.64 | - | Culvert Flow Fluctuation (completed, 100%) |
| 28.90 | terrain-failure | Initial Slope Detachment | started | 23.11 | 73.48 | -135.19 | (25.4, -146.1) -> (16.9, -45.0) | Headscarp detached (0% separation) |
| 29.70 | warning-cue | Small Roadcut Rockfall Fragments | completed | -14.00 | 38.36 | -38.80 | (-14.0, -43.5) -> (-14.0, -38.8) | Small Roadcut Rockfall Fragments (completed, 100%) |
| 29.70 | terrain-failure | Crown Tension Fissures & Ground Cracks | opening | 25.66 | 81.00 | -147.21 | (25.9, -148.6) -> (22.4, -131.5) | Upper scarp cracks opening (sep 5%) |
| 31.20 | terrain-failure | Main Slope Mass Movement | started | 20.15 | 64.90 | -110.37 | (20.1, -110.4) -> (16.9, -45.0) | Displaced slope core at u=0.34 (2%) |
| 32.20 | warning-cue | Subtle Earth Cracking & Stone Tumble | completed | -18.32 | 45.20 | -23.10 | - | Subtle Earth Cracking & Stone Tumble (completed, 100%) |
| 32.50 | terrain-failure | Crown Tension Fissures & Ground Cracks | widened | 24.44 | 77.44 | -141.51 | (25.9, -148.6) -> (22.4, -131.5) | Upper scarp cracks widened (sep 60%) |
| 32.80 | vegetation-failure | Tree Uprooting & Slope Transport | progressing | 15.97 | 59.94 | -110.91 | (16.4, -114.4) -> (12.8, -48.4) | Slope trees uprooting (16% slide displacement) |
| 32.90 | road-damage | W3–W5 Road Shoulder Collapse | active | 15.12 | 35.55 | -36.85 | - | Downslope shoulder slump 35% |
| 33.60 | warning-cue | Surface Runoff & Sheetwash Rill | completed | 14.00 | 45.67 | -68.00 | (24.0, -104.0) -> (14.0, -68.0) | Surface Runoff & Sheetwash Rill (completed, 100%) |
| 33.60 | terrain-failure | Main Slope Mass Movement | progressing | 20.04 | 64.32 | -109.28 | (20.1, -110.4) -> (16.9, -45.0) | Displaced slope core at u=0.36 (25%) |
| 33.90 | warning-cue | Muddy / Turbid Stream Water | completed | -50.43 | 35.33 | -17.77 | - | Muddy / Turbid Stream Water (completed, 100%) |
| 34.10 | debris-movement | Boulder & Soil Debris-Flow Propagation | started | 23.46 | 74.68 | -136.85 | (23.8, -138.6) -> (15.1, -36.7) | Debris front at u=0.15 (1%) |
| 34.20 | warning-cue | New Toe Seepage & Wet Patches | completed | -27.65 | 42.63 | -22.57 | - | New Toe Seepage & Wet Patches (completed, 100%) |
| 35.40 | terrain-failure | Main Slope Mass Movement | progressing | 18.27 | 53.61 | -78.96 | (20.1, -110.4) -> (16.9, -45.0) | Displaced slope core at u=0.49 (51%) |
| 35.80 | warning-cue | Tilting Scarp-Margin Tree (East) | completed | -18.32 | 45.20 | -23.10 | - | Tilting Scarp-Margin Tree (East) (completed, 100%) |
| 36.70 | vegetation-failure | Tree Uprooting & Slope Transport | completed | 14.34 | 50.07 | -80.08 | (16.4, -114.4) -> (12.8, -48.4) | Slope trees fallen (70% slide displacement) |
| 36.90 | road-damage | Mud Slurry on W3–W5 Carriageway | active | 15.12 | 35.55 | -36.85 | - | Mud coverage 31% across carriageway |
| 37.00 | warning-cue | Minor Scarp Soil Slump | completed | -18.32 | 45.20 | -23.10 | - | Minor Scarp Soil Slump (completed, 100%) |
| 37.10 | terrain-failure | Main Slope Mass Movement | progressing | 16.97 | 35.45 | -47.13 | (20.1, -110.4) -> (16.9, -45.0) | Displaced slope core at u=0.63 (76%) |
| 37.20 | warning-cue | Upper Crown Tension Cracks | completed | -17.61 | 45.08 | -23.56 | - | Upper Crown Tension Cracks (completed, 100%) |
| 37.20 | warning-cue | Localized Toe Ground Bulging | completed | -17.08 | 44.96 | -23.97 | - | Localized Toe Ground Bulging (completed, 100%) |
| 37.30 | debris-movement | Boulder & Soil Debris-Flow Propagation | progressing | 19.21 | 63.41 | -110.02 | (23.8, -138.6) -> (15.1, -36.7) | Debris front at u=0.35 (26%) |
| 39.10 | road-damage | Road Blocked by Landslide Debris | blocked | 15.12 | 35.55 | -36.85 | - | Carriageway impassable (224–258 m) |
| 39.30 | vegetation-failure | Fallen Trees Blocking W3–W5 Road | completed | 15.11 | 35.95 | -36.50 | - | Fallen roadside trees obstructing carriageway (46%) |
| 39.40 | debris-movement | Boulder & Soil Debris-Flow Propagation | progressing | 16.55 | 39.64 | -58.36 | (23.8, -138.6) -> (15.1, -36.7) | Debris front at u=0.56 (51%) |
| 40.10 | culvert-discharge | Localized W4 Culvert Overflow Across Road | started | 11.50 | 36.17 | -36.80 | - | W4 culvert overflow 8% over deck |
| 41.00 | warning-cue | Localized Road Pavement Cracks | completed | -10.78 | 37.90 | -36.69 | - | Localized Road Pavement Cracks (completed, 100%) |
| 41.40 | debris-movement | Boulder & Soil Debris-Flow Propagation | progressing | 15.70 | 35.19 | -40.95 | (23.8, -138.6) -> (15.1, -36.7) | Debris front at u=0.76 (75%) |
| 43.70 | debris-movement | Debris-Flow Toe & Road Accumulation | completed | 15.17 | 35.90 | -36.89 | (23.8, -138.6) -> (15.1, -36.7) | Debris front at u=0.92 (95%) |
| 44.20 | warning-cue | Roadside Mud & Silt Accumulation | completed | -12.00 | 38.00 | -37.20 | - | Roadside Mud & Silt Accumulation (completed, 100%) |
| 44.60 | culvert-discharge | Localized W4 Culvert Overflow Across Road | overflowing | 11.50 | 36.17 | -36.80 | - | W4 culvert overflow 66% over deck |
| 45.30 | warning-cue | Small Rock & Soil Debris on Shoulder | completed | -10.78 | 37.90 | -36.69 | - | Small Rock & Soil Debris on Shoulder (completed, 100%) |
| 46.20 | hydrology | Downstream Ravine Sediment & Stage Rise | progressing | -10.00 | 5.01 | 235.00 | (10.0, -37.0) -> (-10.0, 235.0) | Downstream stage +0.65m, sediment 98% |
| 53.80 | terrain-failure | Main Slope Mass Movement | completed | 16.85 | 34.89 | -45.04 | (20.1, -110.4) -> (16.9, -45.0) | Displaced slope core at u=0.70 (100%) |

---

# Seed 4096 (intense-squall) Summary Verification
- **Slope Watch nearest event distance:** 8.5 m
- **Slope Watch disaster entries:** 70
- **Road Watch Assisted halt:** true at route 210.3 m (completed: false)

## Seed 4096 Slope Watch Log

- **Run ID:** `#1`
- **Simulation Seed:** `4096`
- **Active Mode:** `slope-watch`
- **Run Started (ISO):** `2026-12-02T18:00:31.711Z`
- **Exported (ISO):** `2026-12-02T18:00:32.578Z`
- **Movement Entries:** 17
- **Disaster Event Entries:** 70

## 1. User Movement Log

| Time (s) | Mode | State | Drive | Speed (km/h) | Dist (m) | Route (m) | Terrain | Nearest Cue (m) | Evac Target / Route | X | Y | Z | Details |
|---:|---|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---|
| 0.10 | slope-watch | stationary | - | - | 0.0 | - | stable | 999.0 | area-a (monitoring-standby) | -40.00 | 40.63 | -26.00 | Slope Watch (stationary) · evac -> area-a (monitoring-standby) |
| 4.00 | slope-watch | walking | - | - | 0.5 | - | wet-muddy | 8.5 | area-a (monitoring-standby) | -39.53 | 40.59 | -26.12 | Slope Watch (walking) · terrain wet-muddy (88% pace) · evac -> area-a (monitoring-standby) |
| 7.60 | slope-watch | stationary | - | - | 17.3 | - | wet-muddy | 10.5 | area-a (monitoring-standby) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain wet-muddy (86% pace) · evac -> area-a (monitoring-standby) |
| 11.60 | slope-watch | stationary | - | - | 17.3 | - | unstable | 8.5 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 15.60 | slope-watch | stationary | - | - | 17.3 | - | unstable | 8.5 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 19.60 | slope-watch | stationary | - | - | 17.3 | - | unstable | 8.5 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 23.60 | slope-watch | stationary | - | - | 17.3 | - | unstable | 8.5 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 27.60 | slope-watch | stationary | - | - | 17.3 | - | unstable | 8.5 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 31.60 | slope-watch | stationary | - | - | 17.3 | - | unstable | 8.5 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (80% pace) · rumble 36% · evac -> area-a (safe-corridor) |
| 35.60 | slope-watch | stationary | - | - | 17.3 | - | unstable | 8.5 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (79% pace) · rumble 38% · evac -> area-a (safe-corridor) |
| 39.60 | slope-watch | stationary | - | - | 17.3 | - | unstable | 8.5 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (79% pace) · rumble 40% · evac -> area-a (safe-corridor) |
| 43.60 | slope-watch | stationary | - | - | 17.3 | - | unstable | 8.5 | area-a (safe-corridor) | -23.29 | 38.98 | -30.28 | Slope Watch (stationary) · terrain unstable (79% pace) · rumble 40% · evac -> area-a (safe-corridor) |
| 44.00 | slope-watch | walking | - | - | 17.7 | - | unstable | 8.8 | area-a (safe-corridor) | -23.69 | 38.97 | -30.44 | Slope Watch (walking) · terrain unstable (79% pace) · rumble 40% · evac -> area-a (safe-corridor) |
| 48.00 | slope-watch | walking | - | - | 34.8 | - | stable | 16.3 | area-a (safe-corridor) | -39.91 | 40.29 | -36.04 | Slope Watch (walking) · evac -> area-a (safe-corridor) |
| 52.00 | slope-watch | walking | - | - | 54.0 | - | wet-muddy | 23.4 | area-a (safe-corridor) | -58.12 | 40.96 | -42.09 | Slope Watch (walking) · terrain wet-muddy (76% pace) · evac -> area-a (safe-corridor) |
| 56.00 | slope-watch | stationary | - | - | 70.8 | - | unstable | 35.7 | area-a (safe-corridor) | -74.05 | 43.20 | -47.23 | Slope Watch (stationary) · terrain unstable (81% pace) · rumble 33% · evac -> area-a (safe-corridor) |
| 60.00 | slope-watch | stationary | - | - | 70.8 | - | unstable | 35.7 | area-a (safe-corridor) | -74.05 | 43.22 | -47.23 | Slope Watch (stationary) · terrain unstable (81% pace) · rumble 33% · evac -> area-a (safe-corridor) |

## 2. Disaster Event Log

| Time (s) | Category | Event | Status | Runtime X | Runtime Y | Runtime Z | Start -> End XZ | Details |
|---:|---|---|---|---|---:|---:|---:|---|---|
| 3.50 | warning-cue | Muddy / Turbid Stream Water | started | -51.46 | 36.09 | -19.63 | - | Muddy / Turbid Stream Water (started, 22%) |
| 4.00 | warning-cue | Surface Runoff & Sheetwash Rill | started | 21.80 | 60.33 | -96.08 | (24.0, -104.0) -> (14.0, -68.0) | Surface Runoff & Sheetwash Rill (started, 22%) |
| 4.20 | hydrology | Muddy Sediment-Laden Gully Flow | started | 10.00 | 32.33 | -44.00 | (5.0, -175.0) -> (10.0, -37.0) | Main gully sediment 35%, stage +0.08m |
| 4.40 | warning-cue | New Toe Seepage & Wet Patches | started | -30.54 | 41.66 | -22.64 | - | New Toe Seepage & Wet Patches (started, 22%) |
| 4.40 | warning-cue | Muddy / Turbid Stream Water | progressing | -51.46 | 36.09 | -19.63 | - | Muddy / Turbid Stream Water (progressing, 56%) |
| 4.50 | warning-cue | New Toe Seepage & Wet Patches | progressing | -30.54 | 41.66 | -22.64 | - | New Toe Seepage & Wet Patches (progressing, 59%) |
| 5.00 | warning-cue | Surface Runoff & Sheetwash Rill | progressing | 18.37 | 54.28 | -83.72 | (24.0, -104.0) -> (14.0, -68.0) | Surface Runoff & Sheetwash Rill (progressing, 56%) |
| 6.50 | hydrology | Downstream Ravine Sediment & Stage Rise | started | 9.00 | 29.79 | -26.60 | (10.0, -37.0) -> (-10.0, 235.0) | Downstream stage +0.15m, sediment 62% |
| 7.60 | warning-cue | Culvert Flow Fluctuation | started | -49.34 | 34.57 | -15.81 | - | Culvert Flow Fluctuation (started, 22%) |
| 7.60 | culvert-discharge | W4 Culvert Discharge Surge | active | 10.00 | 32.93 | -31.20 | - | Culvert W4 discharge at 1.66x baseline |
| 9.10 | terrain-failure | Crown Tension Fissures & Ground Cracks | started | 36.18 | 82.55 | -152.35 | (36.5, -153.5) -> (31.7, -134.1) | Upper scarp cracks started (sep 0%) |
| 9.40 | warning-cue | Culvert Flow Fluctuation | progressing | -49.34 | 34.57 | -15.81 | - | Culvert Flow Fluctuation (progressing, 56%) |
| 10.70 | warning-cue | Upper Crown Tension Cracks | started | -18.94 | 45.12 | -22.98 | - | Upper Crown Tension Cracks (started, 22%) |
| 10.70 | warning-cue | Localized Toe Ground Bulging | started | -17.21 | 44.38 | -24.33 | - | Localized Toe Ground Bulging (started, 22%) |
| 11.00 | warning-cue | Upper Crown Tension Cracks | progressing | -18.94 | 45.12 | -22.98 | - | Upper Crown Tension Cracks (progressing, 56%) |
| 11.70 | warning-cue | Localized Toe Ground Bulging | progressing | -17.21 | 44.38 | -24.33 | - | Localized Toe Ground Bulging (progressing, 56%) |
| 12.70 | warning-cue | Tilting Scarp-Margin Tree (West) | started | -19.04 | 45.13 | -22.92 | - | Tilting Scarp-Margin Tree (West) (started, 22%) |
| 12.70 | warning-cue | Minor Scarp Soil Slump | started | -19.04 | 45.13 | -22.92 | - | Minor Scarp Soil Slump (started, 22%) |
| 12.80 | warning-cue | Tilting Scarp-Margin Tree (West) | progressing | -19.04 | 45.13 | -22.92 | - | Tilting Scarp-Margin Tree (West) (progressing, 69%) |
| 13.10 | warning-cue | Tilting Scarp-Margin Tree (East) | started | -19.04 | 45.13 | -22.92 | - | Tilting Scarp-Margin Tree (East) (started, 22%) |
| 13.20 | warning-cue | Tilting Scarp-Margin Tree (East) | progressing | -19.04 | 45.13 | -22.92 | - | Tilting Scarp-Margin Tree (East) (progressing, 72%) |
| 13.60 | warning-cue | Minor Scarp Soil Slump | progressing | -19.04 | 45.13 | -22.92 | - | Minor Scarp Soil Slump (progressing, 56%) |
| 17.00 | vegetation-failure | Failure-Zone Tree Tilting | started | 24.58 | 67.80 | -115.41 | (24.6, -115.4) -> (18.9, -47.6) | Root-zone creep tilting failure-corridor trees |
| 18.20 | warning-cue | Roadside Mud & Silt Accumulation | started | -12.00 | 38.00 | -37.20 | - | Roadside Mud & Silt Accumulation (started, 22%) |
| 18.30 | road-damage | W3–W5 Road Pavement Cracking | started | 18.45 | 35.26 | -36.72 | - | Pavement cracking at 20% intensity |
| 18.70 | warning-cue | Subtle Earth Cracking & Stone Tumble | started | -19.04 | 45.13 | -22.92 | - | Subtle Earth Cracking & Stone Tumble (started, 22%) |
| 18.80 | warning-cue | Roadside Mud & Silt Accumulation | progressing | -12.00 | 38.00 | -37.20 | - | Roadside Mud & Silt Accumulation (progressing, 56%) |
| 18.80 | warning-cue | Subtle Earth Cracking & Stone Tumble | progressing | -19.04 | 45.13 | -22.92 | - | Subtle Earth Cracking & Stone Tumble (progressing, 60%) |
| 20.90 | warning-cue | Localized Road Pavement Cracks | started | -11.53 | 37.97 | -36.64 | - | Localized Road Pavement Cracks (started, 22%) |
| 21.10 | warning-cue | Localized Road Pavement Cracks | progressing | -11.53 | 37.97 | -36.64 | - | Localized Road Pavement Cracks (progressing, 56%) |
| 21.10 | warning-cue | Small Rock & Soil Debris on Shoulder | started | -11.53 | 37.97 | -36.64 | - | Small Rock & Soil Debris on Shoulder (started, 22%) |
| 21.70 | warning-cue | Small Roadcut Rockfall Fragments | started | -14.00 | 38.49 | -42.05 | (-14.0, -43.5) -> (-14.0, -38.8) | Small Roadcut Rockfall Fragments (started, 22%) |
| 21.80 | warning-cue | Small Roadcut Rockfall Fragments | progressing | -14.00 | 38.36 | -38.80 | (-14.0, -43.5) -> (-14.0, -38.8) | Small Roadcut Rockfall Fragments (progressing, 100%) |
| 23.30 | warning-cue | Small Rock & Soil Debris on Shoulder | progressing | -11.53 | 37.97 | -36.64 | - | Small Rock & Soil Debris on Shoulder (progressing, 56%) |
| 27.60 | warning-cue | Culvert Flow Fluctuation | completed | -49.34 | 34.57 | -15.81 | - | Culvert Flow Fluctuation (completed, 100%) |
| 27.60 | terrain-failure | Initial Slope Detachment | started | 32.68 | 74.46 | -138.28 | (35.8, -150.6) -> (22.9, -44.0) | Headscarp detached (0% separation) |
| 28.40 | terrain-failure | Crown Tension Fissures & Ground Cracks | opening | 36.08 | 82.39 | -151.96 | (36.5, -153.5) -> (31.7, -134.1) | Upper scarp cracks opening (sep 5%) |
| 29.90 | terrain-failure | Main Slope Mass Movement | started | 28.30 | 67.05 | -110.96 | (28.3, -111.0) -> (22.9, -44.0) | Displaced slope core at u=0.34 (2%) |
| 30.10 | warning-cue | Small Roadcut Rockfall Fragments | completed | -14.00 | 38.36 | -38.80 | (-14.0, -43.5) -> (-14.0, -38.8) | Small Roadcut Rockfall Fragments (completed, 100%) |
| 31.20 | terrain-failure | Crown Tension Fissures & Ground Cracks | widened | 34.46 | 78.87 | -145.46 | (36.5, -153.5) -> (31.7, -134.1) | Upper scarp cracks widened (sep 60%) |
| 31.30 | warning-cue | Subtle Earth Cracking & Stone Tumble | completed | -19.04 | 45.13 | -22.92 | - | Subtle Earth Cracking & Stone Tumble (completed, 100%) |
| 31.50 | vegetation-failure | Tree Uprooting & Slope Transport | progressing | 24.04 | 67.16 | -111.67 | (24.6, -115.4) -> (18.9, -47.6) | Slope trees uprooting (16% slide displacement) |
| 31.60 | road-damage | W3–W5 Road Shoulder Collapse | active | 18.45 | 35.26 | -36.72 | - | Downslope shoulder slump 35% |
| 32.10 | warning-cue | New Toe Seepage & Wet Patches | completed | -30.54 | 41.66 | -22.64 | - | New Toe Seepage & Wet Patches (completed, 100%) |
| 32.20 | warning-cue | Muddy / Turbid Stream Water | completed | -51.46 | 36.09 | -19.63 | - | Muddy / Turbid Stream Water (completed, 100%) |
| 32.30 | terrain-failure | Main Slope Mass Movement | progressing | 28.16 | 66.73 | -109.81 | (28.3, -111.0) -> (22.9, -44.0) | Displaced slope core at u=0.36 (25%) |
| 32.80 | warning-cue | Surface Runoff & Sheetwash Rill | completed | 14.00 | 45.67 | -68.00 | (24.0, -104.0) -> (14.0, -68.0) | Surface Runoff & Sheetwash Rill (completed, 100%) |
| 32.80 | debris-movement | Boulder & Soil Debris-Flow Propagation | started | 33.14 | 75.81 | -140.16 | (33.6, -142.1) -> (18.5, -36.6) | Debris front at u=0.15 (1%) |
| 34.10 | terrain-failure | Main Slope Mass Movement | progressing | 25.48 | 47.85 | -78.46 | (28.3, -111.0) -> (22.9, -44.0) | Displaced slope core at u=0.49 (51%) |
| 34.50 | road-damage | Mud Slurry on W3–W5 Carriageway | active | 18.45 | 35.26 | -36.72 | - | Mud coverage 30% across carriageway |
| 34.80 | warning-cue | Upper Crown Tension Cracks | completed | -18.94 | 45.12 | -22.98 | - | Upper Crown Tension Cracks (completed, 100%) |
| 35.40 | vegetation-failure | Tree Uprooting & Slope Transport | completed | 21.47 | 53.09 | -79.71 | (24.6, -115.4) -> (18.9, -47.6) | Slope trees fallen (70% slide displacement) |
| 35.50 | warning-cue | Localized Toe Ground Bulging | completed | -17.21 | 44.38 | -24.33 | - | Localized Toe Ground Bulging (completed, 100%) |
| 35.80 | warning-cue | Tilting Scarp-Margin Tree (West) | completed | -19.04 | 45.13 | -22.92 | - | Tilting Scarp-Margin Tree (West) (completed, 100%) |
| 35.80 | terrain-failure | Main Slope Mass Movement | progressing | 23.12 | 37.23 | -46.07 | (28.3, -111.0) -> (22.9, -44.0) | Displaced slope core at u=0.63 (76%) |
| 36.00 | warning-cue | Tilting Scarp-Margin Tree (East) | completed | -19.04 | 45.13 | -22.92 | - | Tilting Scarp-Margin Tree (East) (completed, 100%) |
| 36.00 | debris-movement | Boulder & Soil Debris-Flow Propagation | progressing | 27.32 | 67.21 | -110.62 | (33.6, -142.1) -> (18.5, -36.6) | Debris front at u=0.35 (26%) |
| 37.40 | warning-cue | Minor Scarp Soil Slump | completed | -19.04 | 45.13 | -22.92 | - | Minor Scarp Soil Slump (completed, 100%) |
| 37.80 | road-damage | Road Blocked by Landslide Debris | blocked | 18.45 | 35.26 | -36.72 | - | Carriageway impassable (227–262 m) |
| 38.00 | vegetation-failure | Fallen Trees Blocking W3–W5 Road | completed | 18.44 | 35.66 | -36.50 | - | Fallen roadside trees obstructing carriageway (46%) |
| 38.10 | debris-movement | Boulder & Soil Debris-Flow Propagation | progressing | 23.15 | 40.76 | -57.49 | (33.6, -142.1) -> (18.5, -36.6) | Debris front at u=0.56 (51%) |
| 38.80 | culvert-discharge | Localized W4 Culvert Overflow Across Road | started | 11.50 | 36.17 | -36.80 | - | W4 culvert overflow 8% over deck |
| 40.10 | debris-movement | Boulder & Soil Debris-Flow Propagation | progressing | 21.27 | 35.37 | -39.97 | (33.6, -142.1) -> (18.5, -36.6) | Debris front at u=0.76 (75%) |
| 40.60 | warning-cue | Roadside Mud & Silt Accumulation | completed | -12.00 | 38.00 | -37.20 | - | Roadside Mud & Silt Accumulation (completed, 100%) |
| 42.40 | debris-movement | Debris-Flow Toe & Road Accumulation | completed | 18.76 | 35.58 | -36.77 | (33.6, -142.1) -> (18.5, -36.6) | Debris front at u=0.92 (95%) |
| 42.90 | warning-cue | Localized Road Pavement Cracks | completed | -11.53 | 37.97 | -36.64 | - | Localized Road Pavement Cracks (completed, 100%) |
| 43.30 | culvert-discharge | Localized W4 Culvert Overflow Across Road | overflowing | 11.50 | 36.17 | -36.80 | - | W4 culvert overflow 66% over deck |
| 44.90 | hydrology | Downstream Ravine Sediment & Stage Rise | progressing | -10.00 | 5.01 | 235.00 | (10.0, -37.0) -> (-10.0, 235.0) | Downstream stage +0.65m, sediment 98% |
| 45.10 | warning-cue | Small Rock & Soil Debris on Shoulder | completed | -11.53 | 37.97 | -36.64 | - | Small Rock & Soil Debris on Shoulder (completed, 100%) |
| 52.50 | terrain-failure | Main Slope Mass Movement | completed | 22.87 | 35.30 | -43.95 | (28.3, -111.0) -> (22.9, -44.0) | Displaced slope core at u=0.70 (100%) |
