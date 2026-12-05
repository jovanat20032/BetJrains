import { describe, expect, it } from 'vitest';
import {
  BIOME_ORDER,
  BIOME_PALETTES,
  BIOME_TOTAL_LENGTH,
  generateBiomeProps,
  getBiomeBlend,
  getDominantBiome,
  mapTrackZToBiomeZ,
  sampleTerrainHeight,
} from './biomes';

describe('4-phase biome system (0-500 Forest, 500-1000 Desert, 1000-1500 Mountains, 1500-2000 City)', () => {
  it('assigns pure 100% weights well inside each 500 m phase', () => {
    expect(getBiomeBlend(0)).toEqual({ forest: 1, desert: 0, mountains: 0, city: 0 });
    expect(getBiomeBlend(420)).toEqual({ forest: 1, desert: 0, mountains: 0, city: 0 });
    expect(getBiomeBlend(580)).toEqual({ forest: 0, desert: 1, mountains: 0, city: 0 });
    expect(getBiomeBlend(920)).toEqual({ forest: 0, desert: 1, mountains: 0, city: 0 });
    expect(getBiomeBlend(1080)).toEqual({ forest: 0, desert: 0, mountains: 1, city: 0 });
    expect(getBiomeBlend(1420)).toEqual({ forest: 0, desert: 0, mountains: 1, city: 0 });
    expect(getBiomeBlend(1580)).toEqual({ forest: 0, desert: 0, mountains: 0, city: 1 });
    expect(getBiomeBlend(2000)).toEqual({ forest: 0, desert: 0, mountains: 0, city: 1 });
  });

  it('smoothly blends 50/50 at exact phase boundaries (500 m, 1000 m, 1500 m) with ±80 m transition zones', () => {
    const b1 = getBiomeBlend(500);
    expect(b1.forest).toBeCloseTo(0.5, 6);
    expect(b1.desert).toBeCloseTo(0.5, 6);
    expect(b1.mountains).toBe(0);
    expect(b1.city).toBe(0);

    const b2 = getBiomeBlend(1000);
    expect(b2.desert).toBeCloseTo(0.5, 6);
    expect(b2.mountains).toBeCloseTo(0.5, 6);

    const b3 = getBiomeBlend(1500);
    expect(b3.mountains).toBeCloseTo(0.5, 6);
    expect(b3.city).toBeCloseTo(0.5, 6);

    // Weights always sum to 1 across the entire 0..2000 m map
    for (let z = -50; z <= 2100; z += 17) {
      const w = getBiomeBlend(z);
      const sum = w.forest + w.desert + w.mountains + w.city;
      expect(sum).toBeCloseTo(1, 6);
      for (const id of BIOME_ORDER) {
        expect(w[id]).toBeGreaterThanOrEqual(0);
        expect(w[id]).toBeLessThanOrEqual(1);
      }
    }
  });

  it('keeps fogColor identical to skyHorizon in every biome palette (invisible-horizon invariant)', () => {
    for (const id of BIOME_ORDER) {
      expect(BIOME_PALETTES[id].fogColor).toBe(BIOME_PALETTES[id].skyHorizon);
    }
  });

  it('maps 2000 m tracks 1:1 and scales non-2000 m tracks proportionally across 0..2000', () => {
    expect(mapTrackZToBiomeZ(750, 2000)).toBe(750);
    expect(mapTrackZToBiomeZ(1150, 2300)).toBeCloseTo(1000, 6);
    expect(getDominantBiome(200)).toBe('forest');
    expect(getDominantBiome(750)).toBe('desert');
    expect(getDominantBiome(1250)).toBe('mountains');
    expect(getDominantBiome(1800)).toBe('city');
  });

  it('keeps continuous terrain strictly below the 3x3 flight corridor (y <= -6.5 inside |x| <= 5)', () => {
    for (let z = 0; z <= BIOME_TOTAL_LENGTH; z += 25) {
      const weights = getBiomeBlend(z);
      for (let x = -5; x <= 5; x += 1) {
        const y = sampleTerrainHeight(x, z, weights);
        expect(y).toBeLessThanOrEqual(-6.5);
      }
    }
  });

  it('generates sorted props outside the 3x3 corridor that cross-fade across all 4 biomes', () => {
    const props = generateBiomeProps(2000);
    expect(props.length).toBeGreaterThan(250);

    let prevZ = -Infinity;
    const counts = { forest: 0, desert: 0, mountains: 0, city: 0 };
    const blendZone1Counts = { forest: 0, desert: 0 };

    for (const p of props) {
      expect(p.z).toBeGreaterThanOrEqual(prevZ);
      prevZ = p.z;
      // Never obstruct the 3x3 flight corridor (outer corridor edge is |x| = 4.5)
      expect(Math.abs(p.x)).toBeGreaterThanOrEqual(9);
      counts[p.biome] += 1;

      if (p.z >= 420 && p.z <= 580) {
        if (p.biome === 'forest') blendZone1Counts.forest += 1;
        if (p.biome === 'desert') blendZone1Counts.desert += 1;
      }
    }

    expect(counts.forest).toBeGreaterThan(40);
    expect(counts.desert).toBeGreaterThan(40);
    expect(counts.mountains).toBeGreaterThan(40);
    expect(counts.city).toBeGreaterThan(40);

    // Transition zone 420–580 m must contain a genuine mix of forest and desert props
    expect(blendZone1Counts.forest).toBeGreaterThan(5);
    expect(blendZone1Counts.desert).toBeGreaterThan(5);
  });
});
