import { describe, expect, it } from 'vitest';
import trackJson from './track.json';
import testTrackJson from './track.test.json';
import type { TrackData } from './types';
import { SPEED_MAX, TIMETRAVEL_MAX_MS } from './constants';

const track = trackJson as unknown as TrackData;

describe('shared track data', () => {
  it('matches the agreed track envelope and starts without obstacles', () => {
    // Must differ from track.test.json: the server rejects a client on the other track only by version.
    expect(track.track_version).not.toBe(testTrackJson.track_version);
    expect(track.length_z).toBeGreaterThanOrEqual(2200);
    expect(track.length_z).toBeLessThanOrEqual(2400);
    expect(track.min_possible_time_ms).toBeGreaterThan(30000);
    expect(track.min_possible_time_ms).toBeLessThan((track.length_z / SPEED_MAX) * 1000);
    expect(track.objects.filter((object) => object.type === 'obstacle' && object.z <= 100)).toHaveLength(0);
  });

  it('has unique IDs, valid cells, and objects sorted by z', () => {
    const ids = track.objects.map((object) => object.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(track.objects.map((object) => object.z)).toEqual([...track.objects.map((object) => object.z)].sort((a, b) => a - b));

    for (const object of track.objects) {
      expect([0, 1, 2]).toContain(object.col);
      expect([0, 1, 2]).toContain(object.level);
      expect(object.z).toBeGreaterThan(0);
      expect(object.z).toBeLessThan(track.length_z);
    }
  });

  it('keeps object rows far enough apart and leaves a safe cell in each row', () => {
    const rows = new Map<number, typeof track.objects>();
    for (const object of track.objects) {
      rows.set(object.z, [...(rows.get(object.z) ?? []), object]);
    }

    const zRows = [...rows.keys()].sort((a, b) => a - b);
    for (let index = 1; index < zRows.length; index += 1) {
      expect(zRows[index] - zRows[index - 1]).toBeGreaterThan(SPEED_MAX * TIMETRAVEL_MAX_MS / 1000);
    }
    for (const row of rows.values()) {
      const obstacles = new Set(row.filter((object) => object.type === 'obstacle').map((object) => `${object.col}:${object.level}`));
      expect(obstacles.size).toBeLessThan(9);
    }
  });

  it('keeps coins in groups of three to five and boost count rare', () => {
    const coins = track.objects.filter((object) => object.type === 'coin');
    const sequences: number[][] = [];
    for (const coin of coins) {
      const current = sequences.at(-1);
      if (!current || coin.z - current[current.length - 1] > 70) {
        sequences.push([coin.z]);
      } else {
        current.push(coin.z);
      }
    }

    expect(sequences.length).toBeGreaterThanOrEqual(2);
    for (const sequence of sequences) {
      expect(sequence.length).toBeGreaterThanOrEqual(3);
      expect(sequence.length).toBeLessThanOrEqual(5);
    }
    expect(track.objects.filter((object) => object.type === 'boost')).toHaveLength(0);
    expect(track.objects.filter((object) => object.type === 'double-score').length).toBeGreaterThanOrEqual(1);
    expect(track.objects.filter((object) => object.type === 'magnet').length).toBeGreaterThanOrEqual(1);
    expect(track.objects.filter((object) => object.type === 'repair-kit').length).toBeGreaterThanOrEqual(1);
  });
});