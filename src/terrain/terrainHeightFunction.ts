import {
  DEFAULT_WORLD_LAYOUT,
  type WorldCoordinate,
  type WorldLayoutConfig,
} from '../config/worldLayout';
import {
  buildWindingStreamPolyline,
  clamp,
  gaussian2D,
  lerp,
  plateauMask,
  projectOntoPolyline,
  sampleCentripetalCatmullRom,
  smootherstep,
  smoothstep,
} from './mathHelpers';

export interface PrecomputedTerrainContext {
  readonly layout: WorldLayoutConfig;
  readonly roadSpline: readonly WorldCoordinate[];
  readonly mainGullyPolyline: readonly WorldCoordinate[];
  readonly eastGullyPolyline: readonly WorldCoordinate[];
}

/**
 * Creates reusable precomputed spline and winding gully data for fast heightfield evaluation.
 */
export function createTerrainContext(
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): PrecomputedTerrainContext {
  return {
    layout,
    roadSpline: sampleCentripetalCatmullRom(layout.road.waypoints, 24),
    mainGullyPolyline: buildWindingStreamPolyline(layout.streams.mainSlopeGully, 4, 3.8, 1.5),
    eastGullyPolyline: buildWindingStreamPolyline(layout.streams.eastSlopeGully, 4, 3.2, 1.5),
  };
}

/**
 * Deterministic multi-octave trigonometric micro-relief (strictly bounded, zero random state).
 */
function deterministicMicroRelief(x: number, z: number): number {
  const macro =
    0.55 * Math.sin(x * 0.041 + z * 0.029) +
    0.45 * Math.cos(x * 0.023 - z * 0.037);
  const meso =
    0.3 * Math.sin(x * 0.089 - z * 0.071 + 0.8) +
    0.2 * Math.cos(x * 0.113 + z * 0.097 - 0.4);
  return macro + meso;
}

/**
 * Layer 1: Smooth macro Western Ghats ridge-and-valley elevation field.
 */
function computeMacroValleyHeight(x: number, z: number): number {
  // Base north-to-south mountain slope from escarpment crest (Z=-256) down to south valley (Z=+256)
  const northProgress = clamp((-z + 256) / 512, 0, 1);
  let h = 8.5 + 92 * Math.pow(northProgress, 1.38);

  // Subtle eastward descent in mid-upper valley matching W3(39) -> W4(36) -> W5(32)
  const midSlopeBand = gaussian2D(x, z, 30, -80, 120, 95);
  h -= midSlopeBand * clamp((x - 10) / 90, -0.5, 0.8) * 3.5;

  // Western headwater draw separating Monitoring Ridge (X~-135) from Vulnerable Slope (X~+20)
  const westDrawWeight =
    Math.exp(-0.5 * Math.pow((x + 63) / 26, 2)) *
    smoothstep(-250, -140, z) *
    (1 - smoothstep(-50, 40, z));
  h -= westDrawWeight * 22;

  // Northwest Monitoring Ridge spur rising around (-135, -120) and continuing NW
  const monitorSpur = gaussian2D(x, z, -145, -135, 58, 70);
  h += monitorSpur * 26;

  // Western ridge spine connecting Monitoring Spur toward Candidate Area A (-160, +35)
  const westSpine = gaussian2D(x, z, -162, 22, 46, 52);
  h += westSpine * 36;

  // Gentle western flank drop near W0 (-220, +10) so W0 sits cleanly at ~56m
  const westFlank = gaussian2D(x, z, -225, 10, 42, 65);
  h += westFlank * 20;

  // Northeast high ridge behind the scarp flank (+150, -175)
  const neRidge = gaussian2D(x, z, 155, -175, 78, 72);
  h += neRidge * 14;

  // Eastern hillside framing W6 (+125, -5) -> W7 (+150, +55) -> W8 (+80, +85)
  const eastDrop = gaussian2D(x, z, 145, 35, 58, 70);
  h -= eastDrop * 7;

  // Broad lower valley basin around confluence (-15, +45), tapering south so floodplain banks stay above stream bed
  const lowerBasin =
    Math.exp(-0.5 * Math.pow((x + 8) / 68, 2)) *
    smoothstep(-10, 85, z) *
    (1 - 0.72 * smoothstep(105, 235, z));
  h -= lowerBasin * 10.5;

  // Lower settlement alluvial terrace (+10..+105, +105..+195) gently rising east
  const settlementZone = gaussian2D(x, z, 58, 150, 56, 54);
  h = lerp(h, 11.5 + clamp((x - 15) * 0.04, -1.5, 3.0), settlementZone * 0.72);

  // Candidate Area B southeastern plantation knoll (+135, 34, +145)
  const areaBKnoll = gaussian2D(x, z, 138, 145, 44, 42);
  h += areaBKnoll * 24;

  // Southwest & southeast outer valley margins
  const swMargin = gaussian2D(x, z, -195, 200, 68, 65);
  const seMargin = gaussian2D(x, z, 215, 215, 65, 65);
  h += swMargin * 10 + seMargin * 12;

  return h;
}

/**
 * Layer 2: Shapes Region 1 scarp profile, stepped laterite benches, and rock outcrops.
 */
function applyScarpAndOutcrops(
  baseH: number,
  x: number,
  z: number,
  layout: WorldLayoutConfig,
): number {
  let h = baseH;
  const { escarpmentCrest, scarpCrown, scarpMidFace, scarpToe, westOutcrop, eastOutcrop } =
    layout.landmarks;

  // Piecewise target elevation along Region 1 Z-profile (Z=-230->106, -175->90, -115->68, -45->44)
  let profileY: number;
  if (z <= escarpmentCrest.z) {
    profileY = lerp(110, escarpmentCrest.y, clamp((z + 256) / (escarpmentCrest.z + 256), 0, 1));
  } else if (z <= scarpCrown.z) {
    profileY = lerp(
      escarpmentCrest.y,
      scarpCrown.y,
      (z - escarpmentCrest.z) / (scarpCrown.z - escarpmentCrest.z),
    );
  } else if (z <= scarpMidFace.z) {
    profileY = lerp(
      scarpCrown.y,
      scarpMidFace.y,
      (z - scarpCrown.z) / (scarpMidFace.z - scarpCrown.z),
    );
  } else {
    profileY = lerp(
      scarpMidFace.y,
      scarpToe.y,
      clamp((z - scarpMidFace.z) / (scarpToe.z - scarpMidFace.z), 0, 1),
    );
  }

  // Slight eastward slope across Region 1 so toe aligns cleanly above W3..W5
  profileY -= clamp((x - 10) * 0.06, -2.5, 4.5);

  const scarpEnvelopeX = smoothstep(-45, -12, x) * (1 - smoothstep(75, 115, x));
  const scarpEnvelopeZ = smoothstep(-250, -210, z) * (1 - smoothstep(-47, -38, z));
  const scarpWeight = scarpEnvelopeX * scarpEnvelopeZ;

  h = lerp(h, profileY, scarpWeight * 0.88);

  // Stepped lateritic scarp benches inside exposed scarp face (creates local 28-38 deg faces)
  const exposedFaceMask =
    smoothstep(-16, -2, x) *
    (1 - smoothstep(66, 80, x)) *
    smoothstep(-175, -155, z) *
    (1 - smoothstep(-65, -48, z));
  const benchWave = Math.sin((z + 115) * 0.14 + x * 0.025);
  h += exposedFaceMask * benchWave * 1.9;

  // Flanking basalt/granite rock outcrop shoulders
  h += gaussian2D(x, z, westOutcrop.x, westOutcrop.z, 13, 18) * 5.2;
  h += gaussian2D(x, z, eastOutcrop.x, eastOutcrop.z, 16, 20) * 5.8;

  return h;
}

/**
 * Layer 3: Smoothly grades Monitoring Plateau, Settlement Terrace, and Candidate Areas A & B.
 */
function applyGradedPlateaus(
  baseH: number,
  x: number,
  z: number,
  layout: WorldLayoutConfig,
): { height: number; plateauFlatness: number } {
  let h = baseH;
  let flatness = 0;

  // Region 2 Monitoring Plateau (~28m x 24m centered at (-135, 84, -120))
  const mon = layout.landmarks.monitoringPlateau;
  const monMask = plateauMask(
    x,
    z,
    mon.center.x,
    mon.center.z,
    mon.halfWidthX,
    mon.halfDepthZ,
    18,
  );
  h = lerp(h, mon.center.y, monMask);
  flatness = Math.max(flatness, monMask);

  // Candidate Area A plateau (-160, 62, +35), keeping clear of road bend W0-W1
  const areaA = layout.candidateAreas[0];
  const areaAMask = plateauMask(x, z, areaA.center.x, areaA.center.z, 18, 18, 22);
  h = lerp(h, areaA.center.y, areaAMask * 0.92);
  flatness = Math.max(flatness, areaAMask * 0.9);

  // Candidate Area B knoll clearing (+135, 34, +145)
  const areaB = layout.candidateAreas[1];
  const areaBMask = plateauMask(x, z, areaB.center.x, areaB.center.z, 18, 18, 24);
  h = lerp(h, areaB.center.y, areaBMask * 0.9);
  flatness = Math.max(flatness, areaBMask * 0.88);

  // Lower settlement gentle terrace around (55, 12, 145)
  const sett = layout.landmarks.settlementAnchor;
  const settMask = plateauMask(x, z, sett.x, sett.z, 32, 28, 28);
  const settTarget = sett.y + (x - sett.x) * 0.03 + (z - sett.z) * -0.015;
  h = lerp(h, settTarget, settMask * 0.85);
  flatness = Math.max(flatness, settMask * 0.75);

  return { height: h, plateauFlatness: flatness };
}

interface StreamCarveSpec {
  readonly points: readonly WorldCoordinate[];
  readonly bedHalfWidth: number;
  readonly bankOuterWidth: number;
  readonly minSurroundingOverburden: number;
}

/**
 * Layer 4: Carves gullies, western tributary, rocky ravine, and lower valley stream.
 * Channels carve downward toward their monotonically descending target bed elevations.
 */
function applyStreamCarving(
  baseH: number,
  x: number,
  z: number,
  context: PrecomputedTerrainContext,
): { height: number; channelMask: number } {
  const { layout, mainGullyPolyline, eastGullyPolyline } = context;
  const specs: readonly StreamCarveSpec[] = [
    {
      points: mainGullyPolyline,
      bedHalfWidth: 3.6,
      bankOuterWidth: 12.5,
      minSurroundingOverburden: 2.5,
    },
    {
      points: eastGullyPolyline,
      bedHalfWidth: 3.2,
      bankOuterWidth: 11.5,
      minSurroundingOverburden: 2.0,
    },
    {
      points: layout.streams.westernTributary,
      bedHalfWidth: 4.5,
      bankOuterWidth: 15,
      minSurroundingOverburden: 2.0,
    },
    {
      points: layout.streams.downstreamRavineAndValley,
      bedHalfWidth: z < 45 ? 5.0 : 7.5,
      bankOuterWidth: z < 45 ? 16 : 22,
      minSurroundingOverburden: z < 45 ? 3.0 : 2.0,
    },
  ];

  let h = baseH;
  let maxChannelWeight = 0;

  for (const spec of specs) {
    const proj = projectOntoPolyline(x, z, spec.points);
    if (proj.distance > spec.bankOuterWidth) continue;

    // Smooth U/V channel cross-section weight: 1 at bed center, 0 beyond bankOuterWidth
    const outerW = 1 - smootherstep(spec.bedHalfWidth, spec.bankOuterWidth, proj.distance);
    const bedW = 1 - smootherstep(0, spec.bedHalfWidth, proj.distance);

    // Gently ensure banks do not sit below the stream bed, while carving bed down to proj.elevation
    const shoulderLift = (outerW - bedW) * spec.minSurroundingOverburden;
    const raisedBank = Math.max(h, proj.elevation + shoulderLift);
    const carved = lerp(raisedBank, Math.min(raisedBank, proj.elevation), outerW);

    h = lerp(h, carved, outerW);
    maxChannelWeight = Math.max(maxChannelWeight, bedW);
  }

  return { height: h, channelMask: maxChannelWeight };
}

/**
 * Layer 5: Carves the continuous ghat road corridor along the Catmull-Rom spline,
 * preserving culvert embankment crossings at W4 and W2b and subtle roadcut ditches along W3-W5.
 */
function applyRoadCorridor(
  baseH: number,
  x: number,
  z: number,
  context: PrecomputedTerrainContext,
): number {
  const { layout, roadSpline } = context;
  const proj = projectOntoPolyline(x, z, roadSpline);
  const { carriagewayHalfWidth, shoulderHalfWidth, blendOuterHalfWidth } = layout.road;

  if (proj.distance > blendOuterHalfWidth + 1.5) {
    return baseH;
  }

  // Check proximity to road-over-stream crossings (culverts and bridges from layout)
  // so road shoulder fill does not obstruct incised stream channels right up to the roadbed
  let culvertMask = 0;
  for (const culvert of layout.culverts) {
    const dCulvert = Math.hypot(x - culvert.x, z - culvert.z);
    if (dCulvert < 16) {
      culvertMask = Math.max(culvertMask, 1 - smoothstep(6, 16, dCulvert));
    }
  }
  let bridgeMask = 0;
  for (const bridge of layout.bridges) {
    const dBridge = Math.hypot(x - bridge.x, z - bridge.z);
    if (dBridge < 30) {
      bridgeMask = Math.max(bridgeMask, 1 - smoothstep(10, 30, dBridge));
    }
  }
  const crossingMask = Math.max(culvertMask, bridgeMask);

  // Keep terrain bench flat across carriageway + shoulder margin (5.1 m) outside crossings
  // so 2 m grid triangles under the 3.45 m road ribbon never ramp above the asphalt edges
  const effectiveBenchHalf = lerp(5.1, carriagewayHalfWidth + 0.15, crossingMask);
  if (proj.distance <= effectiveBenchHalf) {
    return proj.elevation;
  }

  // Subtle uphill drainage ditch on north/left side of W3-W5 (X in [-28, +55])
  let ditchOffset = 0;
  if (x >= -28 && x <= 55 && proj.signedSide > 0 && crossingMask < 0.4) {
    const ditchCenterDist = effectiveBenchHalf + 0.8;
    const dDitch = Math.abs(proj.distance - ditchCenterDist);
    if (dDitch < 0.9) {
      ditchOffset = -0.45 * (1 - smoothstep(0, 0.9, dDitch));
    }
  }

  // Shoulder transition (tighter at bridge span so embankment does not spill into skewed channel)
  const effectiveShoulder = lerp(shoulderHalfWidth + 1.2, carriagewayHalfWidth + 0.6, bridgeMask);
  if (proj.distance <= effectiveShoulder) {
    const shoulderT = smoothstep(effectiveBenchHalf, effectiveShoulder, proj.distance);
    const shoulderY = lerp(proj.elevation, baseH, shoulderT * (0.12 + 0.58 * crossingMask));
    return shoulderY + ditchOffset;
  }

  // Outer cut-and-fill blend (tighter in gentle lower valley and near stream crossings)
  const baseOuter = z > 100 ? 9.5 : blendOuterHalfWidth + 1.5;
  const culvertOuter = lerp(baseOuter, shoulderHalfWidth + 1.5, culvertMask);
  const effectiveOuter = lerp(culvertOuter, carriagewayHalfWidth + 1.5, bridgeMask);
  if (proj.distance >= effectiveOuter) {
    return baseH;
  }

  const outerT = smootherstep(effectiveShoulder, effectiveOuter, proj.distance);
  return lerp(proj.elevation + ditchOffset, baseH, outerT);
}

/**
 * Evaluates the deterministic analytical terrain elevation at arbitrary world coordinates (x, z).
 */
export function sampleAnalyticalTerrainHeight(
  x: number,
  z: number,
  context: PrecomputedTerrainContext = createTerrainContext(),
): number {
  const { layout } = context;
  const cx = clamp(x, layout.bounds.minX, layout.bounds.maxX);
  const cz = clamp(z, layout.bounds.minZ, layout.bounds.maxZ);

  const macroH = computeMacroValleyHeight(cx, cz);
  const scarpH = applyScarpAndOutcrops(macroH, cx, cz, layout);
  const { height: plateauH, plateauFlatness } = applyGradedPlateaus(scarpH, cx, cz, layout);

  // Attenuate micro-relief on graded plateaus and along stream channels
  const { height: streamH, channelMask } = applyStreamCarving(plateauH, cx, cz, context);
  const reliefMask = (1 - plateauFlatness) * (1 - channelMask);
  const withRelief = streamH + deterministicMicroRelief(cx, cz) * reliefMask;

  const finalH = applyRoadCorridor(withRelief, cx, cz, context);
  return clamp(finalH, layout.bounds.minElevation, layout.bounds.maxElevation);
}
