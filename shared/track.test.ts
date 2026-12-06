import { describe, expect, it } from 'vitest';
import trackJson from './track.json';
import testTrackJson from './track.test.json';
import type { TrackData } from './types';
import { SPEED_MAX, TIMETRAVEL_MAX_MS } from './constants';

const track = trackJson as unknown as TrackData;

describe('shared track data', () => {
  it('matches the agreed 2000m v2/v3 track envelope and starts without obstacles', () => {
    // Must differ from track.test.json: the server rejects a client on the other track only by version.
    expect(track.track_version).not.toBe(testTrackJson.track_version);
    expect(track.length_z).toBe(2000);
    expect(track.min_possible_time_ms).toBeGreaterThanOrEqual(25000);
    expect(track.min_possible_time_ms).toBeLessThan((track.length_z / SPEED_MAX) * 1000);
    expect(track.objects.filter((object) => object.type === 'obstacle' && object.z <= 100)).toHaveLength(0);
  });

  it('has unique IDs, valid cells, no duplicate cells per row, and objects sorted by z', () => {
    const ids = track.objects.map((object) => object.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(track.objects.map((object) => object.z)).toEqual([...track.objects.map((object) => object.z)].sort((a, b) => a - b));

    const seenByRow = new Map<number, Set<string>>();
    for (const object of track.objects) {
      expect([0, 1, 2]).toContain(object.col);
      expect([0, 1, 2]).toContain(object.level);
      expect(object.z).toBeGreaterThan(0);
      expect(object.z).toBeLessThan(track.length_z);

      const cellKey = `${object.col}:${object.level}`;
      const rowSet = seenByRow.get(object.z) ?? new Set<string>();
      expect(rowSet.has(cellKey)).toBe(false);
      rowSet.add(cellKey);
      seenByRow.set(object.z, rowSet);
    }
  });

  it('keeps object rows far enough apart and enforces escalating 500m waves (2/9 -> 3/9 -> 4/9 -> 5/9)', () => {
    const rows = new Map<number, typeof track.objects>();
    for (const object of track.objects) {
      rows.set(object.z, [...(rows.get(object.z) ?? []), object]);
    }

    const zRows = [...rows.keys()].sort((a, b) => a - b);
    for (let index = 1; index < zRows.length; index += 1) {
      expect(zRows[index] - zRows[index - 1]).toBeGreaterThan(SPEED_MAX * TIMETRAVEL_MAX_MS / 1000);
    }

    const waveZs: number[] = [];
    const variants = new Set<string>();
    for (const [z, row] of rows.entries()) {
      const obstacles = row.filter((object) => object.type === 'obstacle');
      if (obstacles.length === 0) continue;

      waveZs.push(z);
      const expectedCount = z < 500 ? 2 : z < 1000 ? 3 : z < 1500 ? 4 : 5;
      expect(obstacles.length).toBe(expectedCount);
      for (const obs of obstacles) {
        expect(obs.variant).toBeDefined();
        variants.add(obs.variant!);
      }
    }

    // Frequent waves (~1-2s apart, >= 5 waves per 500m segment)
    waveZs.sort((a, b) => a - b);
    expect(waveZs.length).toBeGreaterThanOrEqual(20);
    for (let i = 1; i < waveZs.length; i += 1) {
      expect(waveZs[i] - waveZs[i - 1]).toBeLessThanOrEqual(110);
      expect(waveZs[i] - waveZs[i - 1]).toBeGreaterThanOrEqual(60);
    }
    expect(variants).toEqual(new Set(['merge-conflict', 'syntax-error', 'indexing', 'segfault']));
  });

  it('includes coins and all 3 canonical powerups (magnet, double-score, repair-kit) with zero legacy boosts', () => {
    expect(track.objects.filter((object) => object.type === 'coin').length).toBeGreaterThanOrEqual(20);
    expect(track.objects.filter((object) => object.type === 'boost')).toHaveLength(0);
    expect(track.objects.filter((object) => object.type === 'double-score').length).toBeGreaterThanOrEqual(2);
    expect(track.objects.filter((object) => object.type === 'magnet').length).toBeGreaterThanOrEqual(2);
    expect(track.objects.filter((object) => object.type === 'repair-kit').length).toBeGreaterThanOrEqual(2);
  });
});