import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_LAYOUT } from '../config/worldLayout';
import { generateEnvironmentPlacements } from '../environment/placementRules';
import {
  ENTERABLE_HOUSE_ID,
  KACHHA_TRACKS,
  MONITORING_STATION,
  SETTLEMENT_HOUSES,
  computeHouseFoundation,
} from '../environment/settlementLayout';
import { projectOntoPolyline } from '../terrain/mathHelpers';
import { createTerrainHeightfield, sampleTerrainHeight } from '../terrain/terrainGrid';
import {
  ROAD_WATCH_CORRIDOR_HALF_WIDTH,
  ROAD_WATCH_MAX_FORWARD_SPEED,
  ROAD_WATCH_MAX_REVERSE_SPEED,
  SLOPE_WATCH_CROUCH_EYE_HEIGHT,
  SLOPE_WATCH_EYE_HEIGHT,
  buildSlopeWatchEnvironment,
  createInitialRoadWatchState,
  createInitialSlopeWatchState,
  createRoadWatchContext,
  findClosestRouteDistance,
  stepRoadWatchAssisted,
  stepRoadWatchVehicle,
  stepSlopeWatchPlayer,
  type SlopeWatchState,
} from './index';

describe('TerrainWatch Playable Experiences & Enterable House (Task 2)', () => {
  const layout = DEFAULT_WORLD_LAYOUT;
  const heightfield = createTerrainHeightfield(layout);
  const placements = generateEnvironmentPlacements(heightfield, layout);
  const slopeEnv = buildSlopeWatchEnvironment(placements, heightfield);
  const roadContext = createRoadWatchContext(layout);

  describe('Slope Watch (First-Person Exploration)', () => {
    it('spawns at the W2b–W3 roadside overlook facing Northeast toward the scarp and W4 cues', () => {
      const state = createInitialSlopeWatchState(heightfield, layout);
      const groundY = sampleTerrainHeight(heightfield, state.x, state.z);

      expect(state.x).toBe(layout.spawns.slopeWatch.x);
      expect(state.z).toBe(layout.spawns.slopeWatch.z);
      expect(state.y).toBeCloseTo(groundY + SLOPE_WATCH_EYE_HEIGHT, 2);
      expect(state.insideHouse).toBe(false);
      // Looking Northeast (fwdX = -sin(yaw) > 0, fwdZ = -cos(yaw) < 0) toward W4 culvert & Region 1 scarp
      expect(-Math.sin(state.yaw)).toBeGreaterThan(0.7);
      expect(-Math.cos(state.yaw)).toBeLessThan(-0.5);
    });

    it('moves with WASD and follows terrain elevation across slopes', () => {
      let state = createInitialSlopeWatchState(heightfield, layout);
      const startX = state.x;

      for (let i = 0; i < 30; i++) {
        state = stepSlopeWatchPlayer(
          state,
          { forward: 1, strafe: 0, sprint: false },
          1 / 30,
          heightfield,
          slopeEnv,
          layout,
        );
      }

      expect(state.x).toBeGreaterThan(startX + 4);
      const groundY = sampleTerrainHeight(heightfield, state.x, state.z);
      expect(Math.abs(state.y - (groundY + SLOPE_WATCH_EYE_HEIGHT))).toBeLessThan(0.2);

      const midZ = state.z;
      for (let i = 0; i < 20; i++) {
        state = stepSlopeWatchPlayer(
          state,
          { forward: 0, strafe: 1, sprint: false },
          1 / 30,
          heightfield,
          slopeEnv,
          layout,
        );
      }
      expect(state.z).toBeGreaterThan(midZ + 2);
    });

    it('walks smoothly along kachha escape tracks in Slope Watch without floating or obstruction', () => {
      for (const track of KACHHA_TRACKS) {
        const start = track.points[0];
        let player = {
          x: start.x,
          y: sampleTerrainHeight(heightfield, start.x, start.z) + SLOPE_WATCH_EYE_HEIGHT,
          z: start.z,
          yaw: 0,
          pitch: 0,
          insideHouse: false,
        };

        let waypointsReached = 0;
        for (let wpIdx = 1; wpIdx < track.points.length; wpIdx++) {
          const target = track.points[wpIdx];
          for (let step = 0; step < 240; step++) {
            const dx = target.x - player.x;
            const dz = target.z - player.z;
            if (Math.hypot(dx, dz) < 2.2) {
              waypointsReached++;
              break;
            }
            const targetYaw = Math.atan2(-dx, -dz);
            player = stepSlopeWatchPlayer(
              { ...player, yaw: targetYaw },
              { forward: 1, strafe: 0, sprint: true },
              1 / 30,
              heightfield,
              slopeEnv,
              layout,
            );
            const groundY = sampleTerrainHeight(heightfield, player.x, player.z);
            expect(Math.abs(player.y - (groundY + SLOPE_WATCH_EYE_HEIGHT))).toBeLessThan(0.35);
          }
        }
        expect(waypointsReached).toBe(track.points.length - 1);
      }
    });

    it('supports jumping, squatting/crouching, and uphill climbing posture states', () => {
      let s = createInitialSlopeWatchState(heightfield, layout);
      const baseGround = sampleTerrainHeight(heightfield, s.x, s.z);

      // 1. Jump launches vertically off ground and returns smoothly
      s = stepSlopeWatchPlayer(
        s,
        { forward: 0, strafe: 0, sprint: false, jump: true, crouch: false },
        1 / 30,
        heightfield,
        slopeEnv,
        layout,
      );
      expect(s.isJumping).toBe(true);
      expect(s.verticalOffset).toBeGreaterThan(0.1);
      expect(s.y).toBeGreaterThan(baseGround + SLOPE_WATCH_EYE_HEIGHT + 0.1);

      for (let i = 0; i < 35; i++) {
        s = stepSlopeWatchPlayer(
          s,
          { forward: 0, strafe: 0, sprint: false, jump: false, crouch: false },
          1 / 30,
          heightfield,
          slopeEnv,
          layout,
        );
      }
      expect(s.isGrounded).toBe(true);
      expect(s.verticalOffset).toBe(0);

      // 2. Squat/crouch lowers eye height toward SLOPE_WATCH_CROUCH_EYE_HEIGHT
      for (let i = 0; i < 20; i++) {
        s = stepSlopeWatchPlayer(
          s,
          { forward: 1, strafe: 0, sprint: false, jump: false, crouch: true },
          1 / 30,
          heightfield,
          slopeEnv,
          layout,
        );
      }
      expect(s.isCrouching).toBe(true);
      const crouchGround = sampleTerrainHeight(heightfield, s.x, s.z);
      expect(s.y).toBeLessThan(crouchGround + SLOPE_WATCH_CROUCH_EYE_HEIGHT + 0.18);

      // 3. Climbing uphill engages isClimbing and advances stridePhase
      let climbState = {
        ...createInitialSlopeWatchState(heightfield, layout),
        x: -74,
        y: sampleTerrainHeight(heightfield, -74, 46) + SLOPE_WATCH_EYE_HEIGHT,
        z: 46,
        yaw: 0, // facing North uphill (-Z)
      };
      climbState = stepSlopeWatchPlayer(
        climbState,
        { forward: 1, strafe: 0, sprint: false, jump: false, crouch: false },
        1 / 30,
        heightfield,
        slopeEnv,
        layout,
      );
      expect(climbState.isClimbing).toBe(true);
      expect(climbState.stridePhase).toBeGreaterThan(0);

      // 4. Trapped ('caught') player cannot move or jump out of landslide debris
      let caughtState: SlopeWatchState = {
        ...createInitialSlopeWatchState(heightfield, layout),
        hazardStatus: 'caught',
      };
      const caughtX = caughtState.x;
      const caughtZ = caughtState.z;
      for (let i = 0; i < 20; i++) {
        caughtState = stepSlopeWatchPlayer(
          caughtState,
          { forward: 1, strafe: 1, sprint: true, jump: true, crouch: false },
          1 / 30,
          heightfield,
          slopeEnv,
          layout,
        );
      }
      expect(caughtState.x).toBe(caughtX);
      expect(caughtState.z).toBe(caughtZ);
      expect(caughtState.isJumping).toBe(false);

      // 5. Deep mud sludge blocks walking straight through while allowing backing out
      const mudEvent = {
        id: 'evt-mud-test',
        cueId: 'cue-mud-test',
        type: 'mud-accumulation' as const,
        category: 'hydrological' as const,
        title: 'Mud Sludge Pool',
        location: { x: -40, y: 40, z: -20 },
        scheduledTimeSec: 5,
        durationSec: 20,
        minWetnessThreshold: 0.1,
        status: 'active' as const,
        progress: 1.0,
        intensity: 0.9,
      };
      let mudApproacher = {
        ...createInitialSlopeWatchState(heightfield, layout),
        x: -40,
        z: -24.5, // 4.5 m north of mud pool (-40, -20), radius ~3.2 m
        yaw: Math.PI, // facing South (+Z) toward mud pool
      };
      for (let i = 0; i < 45; i++) {
        mudApproacher = stepSlopeWatchPlayer(
          mudApproacher,
          { forward: 1, strafe: 0, sprint: false },
          1 / 30,
          heightfield,
          slopeEnv,
          layout,
          undefined,
          undefined,
          [mudEvent],
        );
      }
      const distFromMudCenter = Math.hypot(mudApproacher.x - -40, mudApproacher.z - -20);
      expect(distFromMudCenter).toBeGreaterThanOrEqual(3.15);
      expect(mudApproacher.z).toBeLessThan(-20);
    });

    it('blocks walking through the monitoring hut, exterior houses, and world boundaries', () => {
      let state = {
        x: -136,
        y: sampleTerrainHeight(heightfield, -136, -122) + SLOPE_WATCH_EYE_HEIGHT,
        z: -122,
        yaw: Math.PI * 0.5,
        pitch: 0,
        insideHouse: false,
      };
      for (let i = 0; i < 45; i++) {
        state = stepSlopeWatchPlayer(
          state,
          { forward: 1, strafe: 0, sprint: false },
          1 / 30,
          heightfield,
          slopeEnv,
          layout,
        );
      }
      const distToHut = Math.hypot(
        state.x - MONITORING_STATION.hut.x,
        state.z - MONITORING_STATION.hut.z,
      );
      expect(distToHut).toBeGreaterThanOrEqual(2.5);

      let edgeState = {
        x: -248,
        y: sampleTerrainHeight(heightfield, -248, 0) + SLOPE_WATCH_EYE_HEIGHT,
        z: 0,
        yaw: Math.PI * 0.5,
        pitch: 0,
        insideHouse: false,
      };
      for (let i = 0; i < 45; i++) {
        edgeState = stepSlopeWatchPlayer(
          edgeState,
          { forward: 1, strafe: 0, sprint: true },
          1 / 30,
          heightfield,
          slopeEnv,
          layout,
        );
      }
      expect(edgeState.x).toBeGreaterThanOrEqual(layout.bounds.minX + 6);
    });

    it('prevents climbing excessively steep terrain such as the W4 north roadcut wall', () => {
      let state = {
        x: 10,
        y: sampleTerrainHeight(heightfield, 10, -37) + SLOPE_WATCH_EYE_HEIGHT,
        z: -37,
        yaw: 0,
        pitch: 0,
        insideHouse: false,
      };
      for (let i = 0; i < 60; i++) {
        state = stepSlopeWatchPlayer(
          state,
          { forward: 1, strafe: 0, sprint: true },
          1 / 30,
          heightfield,
          slopeEnv,
          layout,
        );
      }
      expect(state.z).toBeGreaterThan(-43.5);
    });

    it('allows entering and exiting the selected settlement house while blocking walls and furniture', () => {
      const house = SETTLEMENT_HOUSES.find((h) => h.id === ENTERABLE_HOUSE_ID)!;
      const { plinthTopY } = computeHouseFoundation(house, heightfield);

      // Stand outside south doorway aligned along house's rotated local Z axis, facing inward (-local Z)
      const cos = Math.cos(house.yaw);
      const sin = Math.sin(house.yaw);
      const localToWorld = (lx: number, lz: number) => ({
        x: house.x + lx * cos + lz * sin,
        z: house.z - lx * sin + lz * cos,
      });

      const startPos = localToWorld(0, 4.2);
      // Forward at yaw = house.yaw is (-sin(yaw), -cos(yaw)) = local -Z!
      let player = {
        x: startPos.x,
        y: sampleTerrainHeight(heightfield, startPos.x, startPos.z) + SLOPE_WATCH_EYE_HEIGHT,
        z: startPos.z,
        yaw: house.yaw,
        pitch: 0,
        insideHouse: false,
      };

      // Walk through the 1.6 m doorway into the center of the room (0, 0)
      for (let i = 0; i < 30; i++) {
        player = stepSlopeWatchPlayer(
          player,
          { forward: 1, strafe: 0, sprint: false },
          1 / 30,
          heightfield,
          slopeEnv,
          layout,
        );
      }
      expect(player.insideHouse).toBe(true);
      expect(player.y).toBeCloseTo(plinthTopY + SLOPE_WATCH_EYE_HEIGHT, 1);

      // Continue walking straight north toward the north interior wall — must stop before passing through wall
      for (let i = 0; i < 45; i++) {
        player = stepSlopeWatchPlayer(
          player,
          { forward: 1, strafe: 0, sprint: false },
          1 / 30,
          heightfield,
          slopeEnv,
          layout,
        );
      }
      expect(player.insideHouse).toBe(true);

      // Strafe left (-local X) toward the table/chairs furniture collider — must stay clear of furniture box
      for (let i = 0; i < 35; i++) {
        player = stepSlopeWatchPlayer(
          player,
          { forward: 0, strafe: -1, sprint: false },
          1 / 30,
          heightfield,
          slopeEnv,
          layout,
        );
      }
      expect(player.insideHouse).toBe(true);

      // Walk back to center doorway axis and exit southward out of the doorway
      const centerSpot = localToWorld(0, 0.2);
      player = {
        ...player,
        x: centerSpot.x,
        z: centerSpot.z,
      };
      for (let i = 0; i < 36; i++) {
        player = stepSlopeWatchPlayer(
          player,
          { forward: -1, strafe: 0, sprint: false },
          1 / 30,
          heightfield,
          slopeEnv,
          layout,
        );
      }
      expect(player.insideHouse).toBe(false);
    });
  });

  describe('Road Watch (Manual & Assisted Driving)', () => {
    it('spawns at the Road Watch start aligned along W0 -> W1', () => {
      const vehicle = createInitialRoadWatchState(heightfield, layout, roadContext);
      expect(vehicle.x).toBe(layout.spawns.roadWatch.x);
      expect(vehicle.z).toBe(layout.spawns.roadWatch.z);
      expect(vehicle.speed).toBe(0);
      expect(vehicle.y).toBeGreaterThanOrEqual(sampleTerrainHeight(heightfield, vehicle.x, vehicle.z));

      const proj = projectOntoPolyline(vehicle.x, vehicle.z, roadContext.roadSpline);
      expect(proj.distance).toBeLessThan(0.25);
    });

    it('accelerates, brakes, reverses, handbrakes, and steers cleanly in Manual mode', () => {
      let v = createInitialRoadWatchState(heightfield, layout, roadContext);

      for (let i = 0; i < 60; i++) {
        v = stepRoadWatchVehicle(
          v,
          { throttle: true, brakeReverse: false, steerLeft: false, steerRight: false, handbrake: false },
          1 / 30,
          heightfield,
          roadContext,
        );
      }
      expect(v.speed).toBeGreaterThan(12);
      expect(v.speed).toBeLessThanOrEqual(ROAD_WATCH_MAX_FORWARD_SPEED);

      const yawBeforeSteer = v.yaw;
      for (let i = 0; i < 15; i++) {
        v = stepRoadWatchVehicle(
          v,
          { throttle: false, brakeReverse: false, steerLeft: true, steerRight: false, handbrake: false },
          1 / 30,
          heightfield,
          roadContext,
        );
      }
      expect(v.yaw).not.toBe(yawBeforeSteer);

      for (let i = 0; i < 30; i++) {
        v = stepRoadWatchVehicle(
          v,
          { throttle: false, brakeReverse: false, steerLeft: false, steerRight: false, handbrake: true },
          1 / 30,
          heightfield,
          roadContext,
        );
      }
      expect(v.speed).toBe(0);

      for (let i = 0; i < 45; i++) {
        v = stepRoadWatchVehicle(
          v,
          { throttle: false, brakeReverse: true, steerLeft: false, steerRight: false, handbrake: false },
          1 / 30,
          heightfield,
          roadContext,
        );
      }
      expect(v.speed).toBeLessThan(-2);
      expect(v.speed).toBeGreaterThanOrEqual(ROAD_WATCH_MAX_REVERSE_SPEED);
    });

    it('keeps the vehicle within the W0-W10 road corridor during Manual driving', () => {
      let v = createInitialRoadWatchState(heightfield, layout, roadContext);

      for (let i = 0; i < 360; i++) {
        v = stepRoadWatchVehicle(
          v,
          {
            throttle: true,
            brakeReverse: false,
            steerLeft: i % 90 < 30,
            steerRight: i % 90 >= 45 && i % 90 < 75,
            handbrake: false,
          },
          1 / 30,
          heightfield,
          roadContext,
        );

        const proj = projectOntoPolyline(v.x, v.z, roadContext.roadSpline);
        expect(proj.distance).toBeLessThanOrEqual(ROAD_WATCH_CORRIDOR_HALF_WIDTH + 0.05);
        expect(v.y).toBeGreaterThan(sampleTerrainHeight(heightfield, v.x, v.z));
      }

      expect(v.x).toBeGreaterThan(layout.spawns.roadWatch.x + 80);
    });

    it('completes the full W0 to W10 route smoothly in Assisted Driving mode without stopping early', () => {
      let v = createInitialRoadWatchState(heightfield, layout, roadContext);
      const minDistancesToWaypoints = layout.road.waypoints.map(() => Infinity);

      // Simulate up to 90 seconds at 40 km/h (~11.1 m/s over ~695 m takes ~65 s)
      for (let i = 0; i < 90 * 30; i++) {
        v = stepRoadWatchAssisted(v, 40, 1 / 30, heightfield, roadContext);

        for (let w = 0; w < layout.road.waypoints.length; w++) {
          const wp = layout.road.waypoints[w];
          const d = Math.hypot(v.x - wp.x, v.z - wp.z);
          if (d < minDistancesToWaypoints[w]) minDistancesToWaypoints[w] = d;
        }

        const proj = projectOntoPolyline(v.x, v.z, roadContext.roadSpline);
        expect(proj.distance).toBeLessThan(0.5);
        expect(v.y).toBeGreaterThan(sampleTerrainHeight(heightfield, v.x, v.z));

        if (v.routeCompleted) break;
      }

      expect(v.routeCompleted).toBe(true);
      const w10 = layout.road.waypoints[layout.road.waypoints.length - 1];
      expect(Math.hypot(v.x - w10.x, v.z - w10.z)).toBeLessThan(1.0);

      // Verify vehicle passed every waypoint from W1 through W10 cleanly
      for (let w = 1; w < minDistancesToWaypoints.length; w++) {
        expect(minDistancesToWaypoints[w]).toBeLessThan(1.5);
      }
    });

    it('supports switching smoothly between Assisted and Manual modes mid-route', () => {
      let v = createInitialRoadWatchState(heightfield, layout, roadContext);

      // Drive 5 seconds in Assisted mode
      for (let i = 0; i < 150; i++) {
        v = stepRoadWatchAssisted(v, 55, 1 / 30, heightfield, roadContext);
      }
      const distAfterAssisted = v.routeDistance;
      expect(distAfterAssisted).toBeGreaterThan(40);

      // Switch to Manual and brake/accelerate
      for (let i = 0; i < 60; i++) {
        v = stepRoadWatchVehicle(
          v,
          { throttle: true, brakeReverse: false, steerLeft: false, steerRight: false, handbrake: false },
          1 / 30,
          heightfield,
          roadContext,
        );
      }
      expect(v.routeDistance).toBeGreaterThan(distAfterAssisted + 15);

      // Sync distance when switching back to Assisted
      const synced = {
        ...v,
        routeDistance: findClosestRouteDistance(v.x, v.z, roadContext),
      };
      const resumed = stepRoadWatchAssisted(synced, 25, 1 / 30, heightfield, roadContext);
      expect(resumed.routeDistance).toBeGreaterThan(synced.routeDistance);
    });

    it('drives smoothly past W10 onto the southwest road extension when extension is enabled', () => {
      const extContext = createRoadWatchContext(layout, true, heightfield);
      const baseLength = roadContext.totalLength;
      expect(extContext.totalLength).toBeGreaterThan(baseLength + 240);

      let v = createInitialRoadWatchState(heightfield, layout, extContext);
      for (let i = 0; i < 120 * 30; i++) {
        v = stepRoadWatchAssisted(v, 55, 1 / 30, heightfield, extContext);
        const groundY = sampleTerrainHeight(heightfield, v.x, v.z);
        expect(v.y).toBeGreaterThanOrEqual(groundY + 0.05);
        if (v.routeCompleted) break;
      }

      expect(v.routeCompleted).toBe(true);
      const endPt = layout.roadExtension!.waypoints[layout.roadExtension!.waypoints.length - 1];
      expect(Math.hypot(v.x - endPt.x, v.z - endPt.z)).toBeLessThan(1.5);
    });
  });

  it('shares identical deterministic world terrain and placements across experiences', () => {
    const secondHeightfield = createTerrainHeightfield(layout);
    const secondPlacements = generateEnvironmentPlacements(secondHeightfield, layout);
    expect(secondPlacements.tallTrees.length).toBe(placements.tallTrees.length);
    expect(secondPlacements.tallTrees[0]).toEqual(placements.tallTrees[0]);
  });
});
