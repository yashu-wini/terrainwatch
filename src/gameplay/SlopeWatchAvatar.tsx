import { useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clamp, lerp } from '../terrain/mathHelpers';
import { SLOPE_WATCH_EYE_HEIGHT } from './slopeWatchPhysics';
import type { SlopeWatchState } from './types';

export interface SlopeWatchAvatarProps {
  readonly stateRef: MutableRefObject<SlopeWatchState>;
  readonly visible: boolean;
  readonly paused: boolean;
}

/**
 * Articulated 3D humanoid climber avatar for Slope Watch.
 * Animates uphill climbing lean, alternating leg/knee/arm gait, jumping mid-air tuck,
 * and low kneeling/squatting posture directly from live SlopeWatchState without React re-renders.
 */
export function SlopeWatchAvatar({ stateRef, visible, paused }: SlopeWatchAvatarProps) {
  const rootRef = useRef<THREE.Group>(null);
  const pelvisRef = useRef<THREE.Group>(null);
  const torsoRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftHipRef = useRef<THREE.Group>(null);
  const leftKneeRef = useRef<THREE.Group>(null);
  const rightHipRef = useRef<THREE.Group>(null);
  const rightKneeRef = useRef<THREE.Group>(null);
  const leftShoulderRef = useRef<THREE.Group>(null);
  const leftElbowRef = useRef<THREE.Group>(null);
  const rightShoulderRef = useRef<THREE.Group>(null);
  const rightElbowRef = useRef<THREE.Group>(null);

  const smoothBodyYawRef = useRef(0);
  const smoothCrouchRef = useRef(0);
  const smoothClimbRef = useRef(0);
  const smoothJumpRef = useRef(0);
  const smoothMoveRef = useRef(0);
  const smoothSlideArmsRef = useRef(0);
  const panicClockRef = useRef(0);

  useFrame((_, delta) => {
    const root = rootRef.current;
    if (!root) return;
    const s = stateRef.current;
    const dt = Math.min(delta, 0.05);
    const blend = paused ? 0 : 1 - Math.exp(-14 * dt);

    const feetY =
      (s.groundY ?? s.y - SLOPE_WATCH_EYE_HEIGHT) + (s.verticalOffset ?? 0);
    root.position.set(s.x, feetY, s.z);

    // Smoothly align root yaw with observer heading
    let yawDiff = s.yaw - smoothBodyYawRef.current;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    smoothBodyYawRef.current = smoothBodyYawRef.current + yawDiff * (paused ? 1 : clamp(dt * 14, 0, 1));
    root.rotation.set(0, smoothBodyYawRef.current, 0);

    const isMoving = (s.stridePhase ?? 0) !== 0 && !paused && s.hazardStatus !== 'caught';
    const crouchTarget = s.isCrouching ? 1 : 0;
    const climbTarget = s.isClimbing ? 1 : 0;
    const jumpTarget = s.isJumping ? 1 : 0;
    const slidePanicTarget =
      s.hazardStatus === 'sliding' ||
      s.hazardStatus === 'caught' ||
      s.terrainFootState === 'moving-debris'
        ? 1
        : 0;
    const stride = s.stridePhase ?? 0;

    if (!paused) {
      smoothCrouchRef.current = lerp(smoothCrouchRef.current, crouchTarget, blend);
      smoothClimbRef.current = lerp(smoothClimbRef.current, climbTarget, blend);
      smoothJumpRef.current = lerp(smoothJumpRef.current, jumpTarget, blend);
      smoothMoveRef.current = lerp(smoothMoveRef.current, isMoving ? 1 : 0, blend);
      smoothSlideArmsRef.current = lerp(smoothSlideArmsRef.current, slidePanicTarget, blend);
      if (slidePanicTarget > 0) panicClockRef.current += dt;
    }

    const crouch = smoothCrouchRef.current;
    const climb = smoothClimbRef.current;
    const jump = smoothJumpRef.current;
    const slidePanic = smoothSlideArmsRef.current;

    const swing = Math.sin(stride);
    const cosStride = Math.cos(stride);
    const gaitAmp = clamp(
      (0.55 + climb * 0.25) * (1 - jump * 0.7) * (1 - crouch * 0.35),
      0.1,
      0.9,
    );

    // Pelvis height drops sharply when squatting or sinking in landslide debris
    const strideBob = Math.abs(cosStride) * 0.045 * (1 - jump) * (1 - crouch * 0.5);
    const slideSink = s.hazardStatus === 'caught' ? 0.24 : slidePanic * 0.1;
    const pelvisY = 0.88 - crouch * 0.36 + strideBob - climb * 0.05 - slideSink;
    if (pelvisRef.current) {
      pelvisRef.current.position.set(0, pelvisY, crouch * 0.06);
      pelvisRef.current.rotation.set(slidePanic * 0.18, 0, swing * 0.04 * (1 - crouch));
    }

    // Upper torso leans forward when climbing/squatting, tilts back slightly when sliding down
    if (torsoRef.current) {
      const torsoPitch = -(climb * 0.32 + crouch * 0.48 + jump * 0.14) + slidePanic * 0.22;
      torsoRef.current.rotation.set(torsoPitch, 0, 0);
    }

    // Head counters torso pitch slightly to keep gaze forward
    if (headRef.current) {
      headRef.current.rotation.set(
        clamp(s.pitch * 0.55 + crouch * 0.3 + climb * 0.22, -0.7, 0.7),
        0,
        0,
      );
    }

    // Hip & knee kinematics (note: negative X rotation lifts leg forward along -Z)
    const walkHipL = swing * gaitAmp;
    const walkHipR = -swing * gaitAmp;
    const squatHip = -crouch * 1.12;
    const jumpHip = -jump * 0.55;

    const leftHipX = lerp(walkHipL, squatHip + swing * 0.18 * crouch, crouch) + jumpHip;
    const rightHipX = lerp(walkHipR, squatHip - swing * 0.18 * crouch, crouch) + jumpHip;

    const walkKneeL = Math.max(0, -swing) * (0.75 + climb * 0.5) + climb * 0.28;
    const walkKneeR = Math.max(0, swing) * (0.75 + climb * 0.5) + climb * 0.28;
    const squatKnee = crouch * 1.92;
    const jumpKnee = jump * 0.95;

    if (leftHipRef.current) leftHipRef.current.rotation.x = leftHipX;
    if (rightHipRef.current) rightHipRef.current.rotation.x = rightHipX;
    if (leftKneeRef.current) leftKneeRef.current.rotation.x = Math.max(walkKneeL, squatKnee) + jumpKnee;
    if (rightKneeRef.current) rightKneeRef.current.rotation.x = Math.max(walkKneeR, squatKnee) + jumpKnee;

    // Shoulder & elbow articulation (arms raise high overhead when going down in a landslide)
    const armSwing = swing * (0.58 + climb * 0.35) * (1 - crouch * 0.65) * (1 - slidePanic * 0.8);
    const climbReach = -climb * 0.48 * (1 - slidePanic);
    const jumpRaise = -jump * 0.95 * (1 - slidePanic);
    const squatBrace = -crouch * 0.68 * (1 - slidePanic);
    const flail = Math.sin(panicClockRef.current * 13) * 0.24 * slidePanic;
    const landslideArmsUp = -slidePanic * 2.72;

    if (leftShoulderRef.current) {
      leftShoulderRef.current.rotation.x =
        -armSwing + climbReach + jumpRaise + squatBrace + landslideArmsUp + flail;
      leftShoulderRef.current.rotation.z = 0.08 + jump * 0.32 + slidePanic * 0.34;
    }
    if (rightShoulderRef.current) {
      rightShoulderRef.current.rotation.x =
        armSwing + climbReach + jumpRaise + squatBrace + landslideArmsUp - flail;
      rightShoulderRef.current.rotation.z = -0.08 - jump * 0.32 - slidePanic * 0.34;
    }
    if (leftElbowRef.current) {
      leftElbowRef.current.rotation.x = lerp(
        -(0.35 + climb * 0.65 + crouch * 0.45 + jump * 0.4),
        -0.2,
        slidePanic,
      );
    }
    if (rightElbowRef.current) {
      rightElbowRef.current.rotation.x = lerp(
        -(0.35 + climb * 0.65 + crouch * 0.45 + jump * 0.4),
        -0.2,
        slidePanic,
      );
    }
  });

  return (
    <group ref={rootRef} name="slope-watch-climber-avatar" visible={visible}>
      <group ref={pelvisRef} position={[0, 0.88, 0]}>
        {/* Hips / Waistband */}
        <mesh castShadow receiveShadow>
          <boxGeometry args={[0.38, 0.16, 0.24]} />
          <meshStandardMaterial color="#2f3947" roughness={0.85} />
        </mesh>

        {/* Torso, Backpack & Head */}
        <group ref={torsoRef} position={[0, 0.08, 0]}>
          {/* High-visibility mountain field jacket */}
          <mesh position={[0, 0.27, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.42, 0.52, 0.26]} />
            <meshStandardMaterial color="#c95c2d" roughness={0.82} />
          </mesh>
          {/* Field backpack on +Z (back) */}
          <mesh position={[0, 0.28, 0.19]} castShadow>
            <boxGeometry args={[0.32, 0.42, 0.16]} />
            <meshStandardMaterial color="#36433a" roughness={0.9} />
          </mesh>

          {/* Neck & Head + Sunhat */}
          <group ref={headRef} position={[0, 0.58, 0]}>
            <mesh position={[0, 0.05, 0]} castShadow>
              <cylinderGeometry args={[0.06, 0.065, 0.1, 8]} />
              <meshStandardMaterial color="#dfb28c" roughness={0.78} />
            </mesh>
            <mesh position={[0, 0.18, 0]} castShadow>
              <sphereGeometry args={[0.13, 12, 12]} />
              <meshStandardMaterial color="#dfb28c" roughness={0.75} />
            </mesh>
            {/* Hat brim + crown */}
            <mesh position={[0, 0.27, -0.01]} castShadow>
              <cylinderGeometry args={[0.21, 0.22, 0.03, 12]} />
              <meshStandardMaterial color="#584b38" roughness={0.92} />
            </mesh>
            <mesh position={[0, 0.32, -0.01]} castShadow>
              <cylinderGeometry args={[0.12, 0.135, 0.1, 12]} />
              <meshStandardMaterial color="#675843" roughness={0.92} />
            </mesh>
          </group>

          {/* Left Arm */}
          <group ref={leftShoulderRef} position={[-0.26, 0.48, 0]}>
            <mesh position={[0, -0.14, 0]} castShadow>
              <boxGeometry args={[0.11, 0.28, 0.11]} />
              <meshStandardMaterial color="#ba5226" roughness={0.82} />
            </mesh>
            <group ref={leftElbowRef} position={[0, -0.28, 0]}>
              <mesh position={[0, -0.13, 0]} castShadow>
                <boxGeometry args={[0.095, 0.26, 0.095]} />
                <meshStandardMaterial color="#dfb28c" roughness={0.78} />
              </mesh>
            </group>
          </group>

          {/* Right Arm */}
          <group ref={rightShoulderRef} position={[0.26, 0.48, 0]}>
            <mesh position={[0, -0.14, 0]} castShadow>
              <boxGeometry args={[0.11, 0.28, 0.11]} />
              <meshStandardMaterial color="#ba5226" roughness={0.82} />
            </mesh>
            <group ref={rightElbowRef} position={[0, -0.28, 0]}>
              <mesh position={[0, -0.13, 0]} castShadow>
                <boxGeometry args={[0.095, 0.26, 0.095]} />
                <meshStandardMaterial color="#dfb28c" roughness={0.78} />
              </mesh>
            </group>
          </group>
        </group>

        {/* Left Leg */}
        <group ref={leftHipRef} position={[-0.11, -0.04, 0]}>
          <mesh position={[0, -0.2, 0]} castShadow>
            <boxGeometry args={[0.14, 0.4, 0.14]} />
            <meshStandardMaterial color="#3a4659" roughness={0.88} />
          </mesh>
          <group ref={leftKneeRef} position={[0, -0.4, 0]}>
            <mesh position={[0, -0.19, 0]} castShadow>
              <boxGeometry args={[0.12, 0.38, 0.12]} />
              <meshStandardMaterial color="#323d4e" roughness={0.88} />
            </mesh>
            {/* Hiking boot */}
            <mesh position={[0, -0.4, -0.035]} castShadow>
              <boxGeometry args={[0.13, 0.09, 0.22]} />
              <meshStandardMaterial color="#2b2119" roughness={0.95} />
            </mesh>
          </group>
        </group>

        {/* Right Leg */}
        <group ref={rightHipRef} position={[0.11, -0.04, 0]}>
          <mesh position={[0, -0.2, 0]} castShadow>
            <boxGeometry args={[0.14, 0.4, 0.14]} />
            <meshStandardMaterial color="#3a4659" roughness={0.88} />
          </mesh>
          <group ref={rightKneeRef} position={[0, -0.4, 0]}>
            <mesh position={[0, -0.19, 0]} castShadow>
              <boxGeometry args={[0.12, 0.38, 0.12]} />
              <meshStandardMaterial color="#323d4e" roughness={0.88} />
            </mesh>
            {/* Hiking boot */}
            <mesh position={[0, -0.4, -0.035]} castShadow>
              <boxGeometry args={[0.13, 0.09, 0.22]} />
              <meshStandardMaterial color="#2b2119" roughness={0.95} />
            </mesh>
          </group>
        </group>
      </group>
    </group>
  );
}
