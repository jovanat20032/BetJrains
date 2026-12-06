import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Theme } from '../../shared/types';
import { FlightMatrix, nearestCellIndex } from './flightMatrix';
import type { SimSnapshot } from './simulation';

const SAMPLE_THEME: Theme = {
  id: 'intellij',
  name: 'IntelliJ IDEA',
  gradient: ['#FF318C', '#6B57FF'],
  background: '#191A1C',
  accent: '#6B57FF',
};

function makeSnapshot(overrides: Partial<SimSnapshot> = {}): SimSnapshot {
  return {
    timeMs: 1200,
    z: 120,
    x: 0,
    y: 0,
    col: 1,
    level: 1,
    throttle: 0.8,
    speed: 52,
    rollRad: 0,
    pitchRad: 0,
    obstaclePenaltyMs: 0,
    boostTimerMs: 0,
    startBoostActive: false,
    magnetActive: false,
    magnetPullRadius: 0,
    doubleScoreActive: false,
    fastTravelActive: false,
    shieldCharges: 0,
    hp: 2,
    maxHp: 2,
    smoking: false,
    crashed: false,
    score: 1200,
    phase: 'racing',
    countdown: 0,
    ...overrides,
  };
}

describe('FlightMatrix', () => {
  it('maps continuous world coordinates to the nearest discrete 3x3 cell index', () => {
    expect(nearestCellIndex(-3)).toBe(0);
    expect(nearestCellIndex(-1.6)).toBe(0);
    expect(nearestCellIndex(-1.4)).toBe(1);
    expect(nearestCellIndex(0)).toBe(1);
    expect(nearestCellIndex(1.4)).toBe(1);
    expect(nearestCellIndex(1.6)).toBe(2);
    expect(nearestCellIndex(3)).toBe(2);
    // Clamps outside corridor bounds
    expect(nearestCellIndex(-10)).toBe(0);
    expect(nearestCellIndex(10)).toBe(2);
  });

  it('mounts 4 lightweight layers, responds to biome/cell/visibility updates, and disposes cleanly', () => {
    const scene = new THREE.Scene();
    const matrix = new FlightMatrix(scene, 2000, SAMPLE_THEME);

    expect(scene.children.length).toBe(4);

    matrix.setBiomeStyle(new THREE.Color('#0f172a'), 0.22, 0);
    matrix.update(makeSnapshot({ x: 0, y: 0, z: 100 }), -100, 1 / 60, true);
    expect(scene.children.filter((obj) => obj.visible).length).toBe(1);

    // Move to top-right cell (col 2, level 2 -> x = +3, y = +3)
    matrix.update(makeSnapshot({ x: 3, y: 3, col: 2, level: 2, z: 140 }), -140, 1 / 60, true);
    expect(scene.children.filter((obj) => obj.visible).length).toBe(1);

    // Hide cleanly during post-finish runway landing
    matrix.update(makeSnapshot({ z: 2010, phase: 'finished' }), -2010, 1 / 60, false);
    expect(scene.children.every((obj) => !obj.visible)).toBe(true);

    // Crash hides the active trajectory cleanly
    matrix.update(makeSnapshot({ z: 500, crashed: true, hp: 0 }), -500, 1 / 60, true);
    expect(scene.children.every((obj) => !obj.visible)).toBe(true);

    // Clean disposal removes all objects and is idempotent
    matrix.dispose();
    matrix.dispose();
    expect(scene.children.length).toBe(0);
  });
});
