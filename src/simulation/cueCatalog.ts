import { DEFAULT_WORLD_LAYOUT, type WorldLayoutConfig } from '../config/worldLayout';
import { sampleTerrainHeight } from '../terrain/terrainGrid';
import type { TerrainHeightfield } from '../terrain/terrainTypes';
import type { CueDefinition } from './simulationTypes';

export const TILTING_TREE_ANCHORS: readonly { readonly id: string; readonly x: number; readonly z: number }[] = [
  { id: 'tilting-tree-west', x: -11, z: -108 },
  { id: 'tilting-tree-east', x: 69, z: -112 },
];

/**
 * Builds the catalog of scientifically grounded GSI / NIDM / Western Ghats landslide
 * warning cues anchored directly onto TerrainWatch's existing heightfield coordinates.
 */
export function buildCueCatalog(
  heightfield: TerrainHeightfield,
  layout: WorldLayoutConfig = DEFAULT_WORLD_LAYOUT,
): readonly CueDefinition[] {
  const at = (x: number, z: number, offsetY = 0) => ({
    x,
    y: sampleTerrainHeight(heightfield, x, z) + offsetY,
    z,
  });

  const mainCulvert = layout.culverts[0];

  return [
    // A. Hydrological indicators
    {
      id: 'cue-seepage-toe',
      type: 'slope-seepage',
      category: 'hydrological',
      label: 'New Toe Seepage & Wet Patches',
      scientificBasis: 'Subsurface monsoon infiltration emerging at slope-toe cut face',
      location: at(16, -64),
      secondaryLocation: at(4, -52),
    },
    {
      id: 'cue-runoff-rill',
      type: 'surface-runoff-rill',
      category: 'hydrological',
      label: 'Surface Runoff & Sheetwash Rill',
      scientificBasis: 'Overland monsoon flow eroding shallow rills into exposed laterite',
      location: at(24, -104),
      secondaryLocation: at(14, -68),
    },
    {
      id: 'cue-stream-turbidity',
      type: 'stream-turbidity',
      category: 'hydrological',
      label: 'Muddy / Turbid Stream Water',
      scientificBasis: 'Suspended soil sediment washed from upper gullies into valley drainage',
      location: at(mainCulvert.x, mainCulvert.z + 6),
    },
    {
      id: 'cue-stream-anomaly',
      type: 'stream-flow-anomaly',
      category: 'hydrological',
      label: 'Culvert Flow Fluctuation',
      scientificBasis: 'Sudden change in stream discharge from partial upstream gully blockage',
      location: at(mainCulvert.x, mainCulvert.z - 5),
    },

    // B. Ground deformation indicators
    {
      id: 'cue-tension-crack-upper',
      type: 'tension-crack',
      category: 'ground-deformation',
      label: 'Upper Crown Tension Cracks',
      scientificBasis: 'Extensional surface cracking near steep upper laterite crown',
      location: at(18, -156),
      secondaryLocation: at(34, -148),
    },
    {
      id: 'cue-ground-bulge-toe',
      type: 'ground-bulge',
      category: 'ground-deformation',
      label: 'Localized Toe Ground Bulging',
      scientificBasis: 'Compressional soil heave along the lower slope bench above W4',
      location: at(22, -62),
    },
    {
      id: 'cue-minor-scarp-slump',
      type: 'minor-scarp-slump',
      category: 'ground-deformation',
      label: 'Minor Scarp Soil Slump',
      scientificBasis: 'Shallow localized slumping on steep mid-slope lateritic bench',
      location: at(38, -118),
    },

    // C. Vegetation & rock indicators
    {
      id: 'cue-tilting-tree-west',
      type: 'tilting-tree',
      category: 'vegetation-rock',
      label: 'Tilting Scarp-Margin Tree (West)',
      scientificBasis: 'Shallow root-zone soil creep tilting flank vegetation downslope',
      location: at(TILTING_TREE_ANCHORS[0].x, TILTING_TREE_ANCHORS[0].z),
    },
    {
      id: 'cue-tilting-tree-east',
      type: 'tilting-tree',
      category: 'vegetation-rock',
      label: 'Tilting Scarp-Margin Tree (East)',
      scientificBasis: 'Shallow root-zone soil creep tilting east scarp margin tree',
      location: at(TILTING_TREE_ANCHORS[1].x, TILTING_TREE_ANCHORS[1].z),
    },
    {
      id: 'cue-small-rockfall',
      type: 'small-rockfall',
      category: 'vegetation-rock',
      label: 'Small Roadcut Rockfall Fragments',
      scientificBasis: 'Loose weathered rock clasts detaching from saturated roadcut ledges',
      location: at(-14, -43),
      secondaryLocation: at(24, -42),
    },
    {
      id: 'cue-acoustic-cracking',
      type: 'acoustic-cracking',
      category: 'vegetation-rock',
      label: 'Subtle Earth Cracking & Stone Tumble',
      scientificBasis: 'Supplementary low-volume acoustic indication of localized movement',
      location: at(18, -110),
    },

    // D. Road-related indicators (W3-W5 corridor)
    {
      id: 'cue-pavement-crack-w4',
      type: 'pavement-crack',
      category: 'road-hazard',
      label: 'Localized Road Pavement Cracks',
      scientificBasis: 'Subgrade saturation and minor shoulder settlement on W3-W5 ghat curve',
      location: at(4, -36.5, 0.17),
      secondaryLocation: at(19, -36.2, 0.17),
    },
    {
      id: 'cue-mud-shoulder-w3',
      type: 'mud-accumulation',
      category: 'road-hazard',
      label: 'Roadside Mud & Silt Accumulation',
      scientificBasis: 'Hillside washout depositing mud along uphill shoulder of W3-W4',
      location: at(-12, -37.2, 0.16),
    },
    {
      id: 'cue-road-water-w4',
      type: 'road-water-crossing',
      category: 'road-hazard',
      label: 'Storm Runoff Crossing Road Edge',
      scientificBasis: 'Roadside ditch overflow spilling shallow water near W4 culvert',
      location: at(mainCulvert.x + 2, mainCulvert.z - 0.5, 0.18),
    },
    {
      id: 'cue-roadside-debris-w5',
      type: 'roadside-debris',
      category: 'road-hazard',
      label: 'Small Rock & Soil Debris on Shoulder',
      scientificBasis: 'Localized roadcut sloughing resting on north shoulder near W4-W5',
      location: at(34, -38.8, 0.16),
    },
  ];
}
