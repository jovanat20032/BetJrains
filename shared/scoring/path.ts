// Low-level helpers over the flat GhostPath array [t, z, x, y, ...].
// Raw path values: t in ms, z/x/y in world units * POS_SCALE (integers).
import type { GhostPath, PlanePosition } from '../types.ts';
import { POS_SCALE } from '../constants.ts';

export const STRIDE = 4;

export function sampleCount(path: GhostPath): number {
  return Math.floor(path.length / STRIDE);
}

export function tAt(path: GhostPath, i: number): number {
  return path[i * STRIDE];
}
export function zAt(path: GhostPath, i: number): number {
  return path[i * STRIDE + 1];
}
export function xAt(path: GhostPath, i: number): number {
  return path[i * STRIDE + 2];
}
export function yAt(path: GhostPath, i: number): number {
  return path[i * STRIDE + 3];
}

function lerp(a: number, b: number, f: number): number {
  return a + (b - a) * f;
}

/**
 * Like positionAt, but for a path that is still arriving over the network (1v1 duel): past the last
 * sample it keeps moving forward at the last observed z speed for up to `maxAheadMs`, instead of
 * freezing until the next packet. x/y hold (lane changes are short and must not overshoot the grid).
 */
export function livePositionAt(path: GhostPath, tMs: number, maxAheadMs = 500): PlanePosition {
  const n = sampleCount(path);
  if (n < 2 || tMs <= tAt(path, n - 1)) return positionAt(path, tMs);
  const last = n - 1;
  let prev = last - 1;
  while (prev > 0 && tAt(path, last) - tAt(path, prev) < 50) prev--;
  const dt = tAt(path, last) - tAt(path, prev);
  const vz = dt > 0 ? (zAt(path, last) - zAt(path, prev)) / dt : 0;
  const ahead = Math.min(tMs - tAt(path, last), maxAheadMs);
  return {
    t: tMs,
    z: (zAt(path, last) + Math.max(0, vz) * ahead) / POS_SCALE,
    x: xAt(path, last) / POS_SCALE,
    y: yAt(path, last) / POS_SCALE,
  };
}

/** Linear interpolation by race time. Returns WORLD units. Clamps outside the recorded range. */
export function positionAt(path: GhostPath, tMs: number): PlanePosition {
  const n = sampleCount(path);
  if (n === 0) return { t: tMs, z: 0, x: 0, y: 0 };
  const toWorld = (i: number): PlanePosition => ({
    t: tMs,
    z: zAt(path, i) / POS_SCALE,
    x: xAt(path, i) / POS_SCALE,
    y: yAt(path, i) / POS_SCALE,
  });
  if (tMs <= tAt(path, 0)) return toWorld(0);
  if (tMs >= tAt(path, n - 1)) return toWorld(n - 1);

  // Binary search for the last sample with t <= tMs.
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (tAt(path, mid) <= tMs) lo = mid;
    else hi = mid;
  }
  const t0 = tAt(path, lo);
  const t1 = tAt(path, hi);
  const f = t1 === t0 ? 1 : (tMs - t0) / (t1 - t0);
  return {
    t: tMs,
    z: lerp(zAt(path, lo), zAt(path, hi), f) / POS_SCALE,
    x: lerp(xAt(path, lo), xAt(path, hi), f) / POS_SCALE,
    y: lerp(yAt(path, lo), yAt(path, hi), f) / POS_SCALE,
  };
}

export interface Crossing {
  t: number; // ms
  x: number; // world units
  y: number; // world units
}

/**
 * Where/when the plane first reached forward distance `zWorld` (world units).
 * Interpolates t, x, y between the two samples that straddle z. null if never reached.
 */
export function crossingAtZ(path: GhostPath, zWorld: number): Crossing | null {
  const n = sampleCount(path);
  if (n === 0) return null;
  const zRaw = zWorld * POS_SCALE;
  if (zAt(path, 0) >= zRaw) {
    return { t: tAt(path, 0), x: xAt(path, 0) / POS_SCALE, y: yAt(path, 0) / POS_SCALE };
  }
  for (let i = 0; i < n - 1; i++) {
    const z0 = zAt(path, i);
    const z1 = zAt(path, i + 1);
    if (z0 < zRaw && z1 >= zRaw) {
      const f = (zRaw - z0) / (z1 - z0);
      return {
        t: lerp(tAt(path, i), tAt(path, i + 1), f),
        x: lerp(xAt(path, i), xAt(path, i + 1), f) / POS_SCALE,
        y: lerp(yAt(path, i), yAt(path, i + 1), f) / POS_SCALE,
      };
    }
  }
  return null;
}

/** Race time (ms) at which the plane reached `z` (world units); null if it never did. */
export function timeAtZ(path: GhostPath, z: number): number | null {
  const c = crossingAtZ(path, z);
  return c ? c.t : null;
}
