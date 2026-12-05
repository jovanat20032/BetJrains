export type BiomeId = 'forest' | 'desert' | 'mountains' | 'city';

export const BIOME_ORDER: readonly BiomeId[] = ['forest', 'desert', 'mountains', 'city'];

export const BIOME_SEGMENT_LENGTH = 500;
export const BIOME_TOTAL_LENGTH = 2000;
export const BIOME_TRANSITION_HALF_M = 80;

export type BiomePropKind =
  | 'forest-tree-1'
  | 'forest-tree-2'
  | 'forest-tree-3'
  | 'forest-tree-4'
  | 'forest-rock'
  | 'desert-cactus'
  | 'desert-pyramid'
  | 'desert-rock'
  | 'desert-mesa'
  | 'mountain-peak'
  | 'mountain-rock'
  | 'city-building-1'
  | 'city-building-2'
  | 'city-skyscraper-1'
  | 'city-skyscraper-2'
  | 'sky-cloud';

export interface BiomePalette {
  id: BiomeId;
  name: string;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  /** Always kept identical to skyHorizon so distant terrain melts into the sky seamlessly. */
  fogColor: string;
  groundPrimary: string;
  groundAccent: string;
  hemiSky: string;
  hemiGround: string;
  sunColor: string;
  sunElevation: number;
  sunAzimuth: number;
  railColor: string;
  railOpacity: number;
}

export interface BiomeWeights {
  forest: number;
  desert: number;
  mountains: number;
  city: number;
}

export interface BiomePropPlacement {
  z: number;
  x: number;
  biome: BiomeId;
  kind: BiomePropKind;
  scale: number;
  rotY: number;
  /** Accent tint variation [0..1] for buildings/foliage. */
  seed: number;
  /** If defined, places the prop floating at this world Y instead of snapping to terrain (used for sky clouds). */
  floatingY?: number;
}

export const BIOME_PALETTES: Record<BiomeId, BiomePalette> = {
  forest: {
    id: 'forest',
    name: 'Šuma',
    skyTop: '#1652b8',
    skyMid: '#4ca6eb',
    skyHorizon: '#bce4fc',
    fogColor: '#bce4fc',
    groundPrimary: '#2f7a38',
    groundAccent: '#4fa34d',
    hemiSky: '#d8f1ff',
    hemiGround: '#274d2c',
    sunColor: '#fff9e6',
    sunElevation: 0.68,
    sunAzimuth: 0.35,
    railColor: '#0f172a',
    railOpacity: 0.22,
  },
  desert: {
    id: 'desert',
    name: 'Pustinja',
    skyTop: '#c48a2c',
    skyMid: '#ecc165',
    skyHorizon: '#fbe2a1',
    fogColor: '#fbe2a1',
    groundPrimary: '#d59a47',
    groundAccent: '#eac177',
    hemiSky: '#fff3c4',
    hemiGround: '#7a5123',
    sunColor: '#ffe8a8',
    sunElevation: 0.78,
    sunAzimuth: 0.1,
    railColor: '#3b240b',
    railOpacity: 0.22,
  },
  mountains: {
    id: 'mountains',
    name: 'Planine',
    skyTop: '#36133d',
    skyMid: '#b53142',
    skyHorizon: '#f8783a',
    fogColor: '#f8783a',
    groundPrimary: '#474654',
    groundAccent: '#776c74',
    hemiSky: '#ffb085',
    hemiGround: '#2f2136',
    sunColor: '#ff7e47',
    sunElevation: 0.22,
    sunAzimuth: -0.18,
    railColor: '#fff1e6',
    railOpacity: 0.22,
  },
  city: {
    id: 'city',
    name: 'Grad',
    skyTop: '#03050c',
    skyMid: '#090e20',
    skyHorizon: '#141b33',
    fogColor: '#141b33',
    groundPrimary: '#111622',
    groundAccent: '#1c2436',
    hemiSky: '#7ea2ff',
    hemiGround: '#0d101b',
    sunColor: '#a8c4ff',
    sunElevation: 0.42,
    sunAzimuth: -0.32,
    railColor: '#ffffff',
    railOpacity: 0.2,
  },
};

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) {
    return x < edge0 ? 0 : 1;
  }
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Maps any track's simulation Z (e.g. 1600, 2000, 2300) onto the canonical 0..2000 m biome range.
 * On the canonical 2000 m track this is an exact 1:1 identity mapping.
 */
export function mapTrackZToBiomeZ(z: number, trackLengthZ: number): number {
  if (trackLengthZ <= 0) {
    return Math.max(0, Math.min(BIOME_TOTAL_LENGTH, z));
  }
  const normalized = (z / trackLengthZ) * BIOME_TOTAL_LENGTH;
  return Math.max(0, Math.min(BIOME_TOTAL_LENGTH, normalized));
}

/**
 * Returns smoothstep-blended biome weights for any position `z` along the 0..2000 m map.
 * Transition zones are ±80 m around each 500 m phase boundary:
 *   - 420–580 m: forest -> desert
 *   - 920–1080 m: desert -> mountains
 *   - 1420–1580 m: mountains -> city
 */
export function getBiomeBlend(z: number): BiomeWeights {
  const half = BIOME_TRANSITION_HALF_M;
  const b1 = BIOME_SEGMENT_LENGTH; // 500
  const b2 = BIOME_SEGMENT_LENGTH * 2; // 1000
  const b3 = BIOME_SEGMENT_LENGTH * 3; // 1500

  const t01 = smoothstep(b1 - half, b1 + half, z);
  const t12 = smoothstep(b2 - half, b2 + half, z);
  const t23 = smoothstep(b3 - half, b3 + half, z);

  const forest = 1 - t01;
  const desert = t01 * (1 - t12);
  const mountains = t12 * (1 - t23);
  const city = t23;

  return { forest, desert, mountains, city };
}

export function getDominantBiome(z: number): BiomeId {
  const w = getBiomeBlend(z);
  let best: BiomeId = 'forest';
  let bestWeight = w.forest;
  for (const id of BIOME_ORDER) {
    if (w[id] > bestWeight) {
      bestWeight = w[id];
      best = id;
    }
  }
  return best;
}

/**
 * Continuous procedural terrain elevation at world lateral `x` and canonical `biomeZ` (0..2000 m).
 * Always stays comfortably below the 3×3 flight corridor (bottom plane level is y = -3, outer frame -4.5)
 * inside |x| < 6.5 so terrain never clips gameplay objects.
 */
export function sampleTerrainHeight(x: number, biomeZ: number, weights: BiomeWeights): number {
  const absX = Math.abs(x);
  const baseFloor = -7.2;

  // Smooth lateral envelope: 0 inside the flight corridor, ramps up smoothly outside |x| > 6.5
  const corridorMask = smoothstep(6.5, 18.0, absX);
  const outerSlope = smoothstep(14.0, 92.0, absX);

  // 1. Forest: gentle rolling green hills and soft valley sides
  const forestNoise =
    Math.sin(x * 0.085 + biomeZ * 0.035) * 2.1 +
    Math.cos(x * 0.16 - biomeZ * 0.022) * 1.15;
  const forestH = corridorMask * (1.8 + outerSlope * 9.5 + forestNoise * 0.85);

  // 2. Desert: flowing diagonal sand dunes
  const duneWave =
    Math.sin(x * 0.075 + biomeZ * 0.048) * 2.6 +
    Math.sin(x * 0.04 - biomeZ * 0.032 + 1.4) * 1.9;
  const desertH = corridorMask * (1.4 + outerSlope * 7.2 + duneWave);

  // 3. Mountains: dramatic rocky canyon walls & jagged alpine ridges on both sides
  const ridgePrimary = Math.abs(Math.sin(x * 0.052 + biomeZ * 0.028));
  const ridgeSecondary = Math.abs(Math.cos(x * 0.115 - biomeZ * 0.044));
  const mountainWall = outerSlope * 26.0 + (ridgePrimary * 9.5 + ridgeSecondary * 4.5) * corridorMask;
  const mountainsH = corridorMask * 2.4 + mountainWall;

  // 4. City: flat metropolitan avenue/plaza with subtle sidewalk curb outside the corridor
  const cityCurb = smoothstep(7.5, 11.5, absX) * 0.85;
  const cityH = cityCurb;

  const blendedElevation =
    forestH * weights.forest +
    desertH * weights.desert +
    mountainsH * weights.mountains +
    cityH * weights.city;

  return baseFloor + blendedElevation;
}

/** Deterministic PRNG (Mulberry32) so scenery layout is identical every run and testable. */
function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeightedBiome(weights: BiomeWeights, r: number): BiomeId {
  let acc = weights.forest;
  if (r < acc) return 'forest';
  acc += weights.desert;
  if (r < acc) return 'desert';
  acc += weights.mountains;
  if (r < acc) return 'mountains';
  return 'city';
}

function pickPropForBiome(
  biome: BiomeId,
  r: number,
  side: -1 | 1,
  laneRoll: number,
  weight: number,
): { kind: BiomePropKind; x: number; scale: number } {
  // Edge taper softens incoming/outgoing props at the outer fringe of a blend zone
  const edgeTaper = 0.72 + 0.28 * Math.min(1, weight * 1.4);

  if (biome === 'forest') {
    const kind: BiomePropKind =
      r < 0.26
        ? 'forest-tree-1'
        : r < 0.52
          ? 'forest-tree-2'
          : r < 0.72
            ? 'forest-tree-3'
            : r < 0.88
              ? 'forest-tree-4'
              : 'forest-rock';
    const dist = 9.5 + laneRoll * 46;
    const scale = (kind === 'forest-rock' ? 0.8 + r * 0.85 : 0.85 + (1 - r) * 0.75) * edgeTaper;
    return { kind, x: side * dist, scale };
  }

  if (biome === 'desert') {
    const kind: BiomePropKind =
      r < 0.42
        ? 'desert-cactus'
        : r < 0.62
          ? 'desert-rock'
          : r < 0.84
            ? 'desert-mesa'
            : 'desert-pyramid';
    const dist =
      kind === 'desert-pyramid'
        ? 30 + laneRoll * 34
        : kind === 'desert-mesa'
          ? 22 + laneRoll * 36
          : 10.5 + laneRoll * 40;
    const scale =
      (kind === 'desert-pyramid' || kind === 'desert-mesa'
        ? 0.85 + r * 0.65
        : 0.8 + r * 0.65) * edgeTaper;
    return { kind, x: side * dist, scale };
  }

  if (biome === 'mountains') {
    const kind: BiomePropKind = r < 0.56 ? 'mountain-peak' : 'mountain-rock';
    // Quaternius Mountains ridge is wider than tall (~1.85:1), so keep peaks at |x| >= 35 to frame the canyon cleanly
    const dist = kind === 'mountain-peak' ? 35 + laneRoll * 30 : 12 + laneRoll * 24;
    const scale = (kind === 'mountain-peak' ? 0.9 + r * 0.5 : 0.85 + r * 0.75) * edgeTaper;
    return { kind, x: side * dist, scale };
  }

  // City: organized urban skyline rows (mid-rise front row + tall skyscrapers behind)
  const row = laneRoll < 0.48 ? 0 : laneRoll < 0.82 ? 1 : 2;
  const kind: BiomePropKind =
    row === 0
      ? r < 0.5
        ? 'city-building-1'
        : 'city-building-2'
      : r < 0.52
        ? 'city-skyscraper-1'
        : 'city-skyscraper-2';
  const dist = 12.5 + row * 13.5 + (laneRoll * 10 - Math.floor(laneRoll * 10)) * 3.0;
  const scale = (0.82 + r * 0.48) * edgeTaper;
  return { kind, x: side * dist, scale };
}

function pickForestTreeKind(r: number): BiomePropKind {
  if (r < 0.3) return 'forest-tree-1';
  if (r < 0.6) return 'forest-tree-2';
  if (r < 0.82) return 'forest-tree-3';
  return 'forest-tree-4';
}

/**
 * Generates deterministic sorted scenery prop placements across `0..trackLengthZ`
 * with probabilistic biome cross-fading in the 420–580 m, 920–1080 m, and 1420–1580 m zones,
 * plus dense woodland trees in Forest and floating Quaternius clouds in the upper sky (0–1500 m).
 */
export function generateBiomeProps(trackLengthZ: number): BiomePropPlacement[] {
  const rng = createSeededRng(20261205);
  const placements: BiomePropPlacement[] = [];
  const maxZ = Math.max(200, trackLengthZ + 120);

  for (let z = 12; z <= maxZ; z += 11) {
    // 2 props per row (left & right), plus occasional deeper background prop
    const sides: Array<-1 | 1> = [-1, 1];
    if (rng() < 0.65) {
      sides.push(rng() < 0.5 ? -1 : 1);
    }

    for (const side of sides) {
      const zJitter = z + (rng() - 0.5) * 7.5;
      const clampedBiomeZ = mapTrackZToBiomeZ(zJitter, trackLengthZ);
      const localWeights = getBiomeBlend(clampedBiomeZ);
      const biome = pickWeightedBiome(localWeights, rng());
      const prop = pickPropForBiome(biome, rng(), side, rng(), localWeights[biome]);

      placements.push({
        z: zJitter,
        x: prop.x,
        biome,
        kind: prop.kind,
        scale: prop.scale,
        rotY:
          biome === 'city'
            ? side < 0
              ? Math.PI / 2
              : -Math.PI / 2
            : biome === 'mountains' && prop.kind === 'mountain-peak'
              ? side < 0
                ? Math.PI / 2 + (rng() - 0.5) * 0.4
                : -Math.PI / 2 + (rng() - 0.5) * 0.4
              : rng() * Math.PI * 2,
        seed: rng(),
      });
    }

    // Extra woodland density in the Forest phase (0–580 m), smoothly fading out with forest weight
    const rowBiomeZ = mapTrackZToBiomeZ(z, trackLengthZ);
    const rowWeights = getBiomeBlend(rowBiomeZ);
    if (rowWeights.forest > 0.04) {
      const extraSlots: ReadonlyArray<{ side: -1 | 1; minDist: number; span: number }> = [
        { side: -1, minDist: 9.2, span: 16 },
        { side: 1, minDist: 9.2, span: 16 },
        { side: -1, minDist: 21, span: 33 },
        { side: 1, minDist: 21, span: 33 },
      ];
      for (const slot of extraSlots) {
        const zTree = z + (rng() - 0.5) * 10.5;
        const treeWeights = getBiomeBlend(mapTrackZToBiomeZ(zTree, trackLengthZ));
        if (rng() >= treeWeights.forest) {
          continue;
        }
        const edgeTaper = 0.72 + 0.28 * Math.min(1, treeWeights.forest * 1.4);
        const rKind = rng();
        const kind = pickForestTreeKind(rKind);
        placements.push({
          z: zTree,
          x: slot.side * (slot.minDist + rng() * slot.span),
          biome: 'forest',
          kind,
          scale: (0.82 + rng() * 0.72) * edgeTaper,
          rotY: rng() * Math.PI * 2,
          seed: rng(),
        });
      }
    }

    // Floating sky clouds across Forest, Desert, and Mountains (fading out before starry City night)
    if (z % 33 === 12) {
      const cloudBiomeZ = mapTrackZToBiomeZ(z, trackLengthZ);
      const cloudWeights = getBiomeBlend(cloudBiomeZ);
      const daylightWeight = 1 - cloudWeights.city;
      if (daylightWeight > 0.15 && rng() < daylightWeight * 0.9) {
        const side: -1 | 1 = rng() < 0.5 ? -1 : 1;
        const dominant = getDominantBiome(cloudBiomeZ);
        placements.push({
          z: z + (rng() - 0.5) * 14,
          x: side * (16 + rng() * 44),
          biome: dominant,
          kind: 'sky-cloud',
          scale: (0.85 + rng() * 0.9) * (0.65 + 0.35 * daylightWeight),
          rotY: (rng() - 0.5) * 0.7,
          seed: rng(),
          floatingY: 16 + rng() * 14,
        });
      }
    }
  }

  placements.sort((a, b) => a.z - b.z);
  return placements;
}
