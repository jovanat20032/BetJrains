import { describe, expect, it } from 'vitest';
import type { AgentId, GhostPath, TrackData, TrackObject } from '../types.ts';
import { coinsAt, countCoins, positionAt, scoreMs, timeAtZ, validatePath } from './index.ts';
import { generatePath } from '../../scripts/lib/pathgen.ts';
import testTrack from '../track.test.json';

const track = testTrack as TrackData;
const AGENTS: AgentId[] = ['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie'];

/** Hand-made path from world-unit points [t, z, x, y] (scaled by POS_SCALE here). */
function mk(points: Array<[number, number, number, number]>): GhostPath {
  return points.flatMap(([t, z, x, y]) => [t, Math.round(z * 100), Math.round(x * 100), Math.round(y * 100)]);
}

/** Same as mk, but linearly inserts a sample every 100 ms (like the game recorder does). */
function dense(points: Array<[number, number, number, number]>): GhostPath {
  const out: Array<[number, number, number, number]> = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    for (let t = Math.floor(a[0] / 100) * 100 + 100; t < b[0]; t += 100) {
      const f = (t - a[0]) / (b[0] - a[0]);
      out.push([t, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f]);
    }
    out.push(b);
  }
  return mk(out);
}

function tinyTrack(objects: Array<Omit<TrackObject, 'id'>>, length_z = 100): TrackData {
  return {
    track_version: 99,
    length_z,
    min_possible_time_ms: 0,
    objects: objects.map((o, i) => ({ ...o, id: `o${i}` })),
  };
}

describe('scoreMs', () => {
  it('subtracts 500 ms per coin', () => {
    expect(scoreMs(36400, 10)).toBe(31400);
    expect(scoreMs(30000, 0)).toBe(30000);
  });
});

describe('positionAt / timeAtZ', () => {
  const path = mk([
    [0, 0, 0, 0],
    [1000, 50, 3, 0],
    [2000, 100, 3, 3],
  ]);
  it('interpolates in world units', () => {
    expect(positionAt(path, 500)).toEqual({ t: 500, z: 25, x: 1.5, y: 0 });
    expect(positionAt(path, 1500)).toEqual({ t: 1500, z: 75, x: 3, y: 1.5 });
  });
  it('clamps outside the recorded range', () => {
    expect(positionAt(path, -10)).toMatchObject({ z: 0, x: 0, y: 0 });
    expect(positionAt(path, 9999)).toMatchObject({ z: 100, x: 3, y: 3 });
  });
  it('returns time at z, or null if never reached', () => {
    expect(timeAtZ(path, 25)).toBe(500);
    expect(timeAtZ(path, 100)).toBe(2000);
    expect(timeAtZ(path, 101)).toBeNull();
  });
});

describe('countCoins (hand-made paths)', () => {
  it('counts coins in the lane the plane flies through', () => {
    const t = tinyTrack([
      { type: 'coin', z: 20, col: 1, level: 1 }, // center: hit
      { type: 'coin', z: 40, col: 0, level: 1 }, // left: miss (3 > 1.2)
      { type: 'coin', z: 60, col: 1, level: 1 }, // center: hit
    ]);
    const p = mk([
      [0, 0, 0, 0],
      [10000, 100, 0, 0],
    ]);
    expect(countCoins(p, t, 'chatgpt')).toBe(2);
    expect(coinsAt(p, t, 'chatgpt', 3000)).toBe(1);
  });

  it('diagonal transition: hit only when the interpolated point is close enough', () => {
    // Plane flies diagonally from center (0,0) to top-right (3,3) between z=40 and z=60.
    const p = mk([
      [0, 0, 0, 0],
      [6000, 40, 0, 0],
      [6200, 60, 3, 3],
      [10000, 100, 3, 3],
    ]);
    const near = tinyTrack([{ type: 'coin', z: 56, col: 2, level: 2 }]); // at (2.4,2.4): d≈0.85
    const far = tinyTrack([{ type: 'coin', z: 50, col: 2, level: 2 }]); // at (1.5,1.5): d≈2.12
    expect(countCoins(p, near, 'chatgpt')).toBe(1);
    expect(countCoins(p, far, 'chatgpt')).toBe(0);
  });

  it('Copilot magnet: adjacent (and diagonal) cells count only in the first 5 s', () => {
    const t = tinyTrack([
      { type: 'coin', z: 10, col: 0, level: 1 }, // adjacent, t=1000
      { type: 'coin', z: 20, col: 2, level: 2 }, // diagonal (4.24), t=2000
      { type: 'coin', z: 60, col: 0, level: 1 }, // adjacent, t=6000: magnet over
    ]);
    const p = mk([
      [0, 0, 0, 0],
      [10000, 100, 0, 0],
    ]);
    expect(countCoins(p, t, 'copilot')).toBe(2);
    expect(countCoins(p, t, 'chatgpt')).toBe(0);
  });
});

describe('validatePath (hand-made)', () => {
  const t = tinyTrack([], 100);
  const base = (dtTransition: number): GhostPath =>
    dense([
      [0, 0, 0, 0],
      // gas 0 => SPEED_MIN (20 units/s = 0.02 units/ms)
      [1000, 20, 0, 0],
      [1000 + dtTransition, 20 + dtTransition * 0.02, 3, 0],
      [5000, 100, 3, 0],
    ]);

  it('accepts a 72 ms Gemini transition in the first 5 s', () => {
    expect(validatePath(base(72), t, 5000, 'gemini')).toEqual({ ok: true });
  });
  it('accepts a normal 120 ms transition at gas 0 for any agent', () => {
    expect(validatePath(base(120), t, 5000, 'chatgpt')).toEqual({ ok: true });
  });
  it('rejects a 72 ms transition for a non-Gemini agent', () => {
    expect(validatePath(base(72), t, 5000, 'chatgpt').reason).toMatch(/too_fast/);
  });
  it('rejects a mismatching finish time', () => {
    expect(validatePath(base(200), t, 4000, 'chatgpt').reason).toBe('finish_time_mismatch');
  });
  it('rejects a path that never reaches the finish', () => {
    const p = mk([
      [0, 0, 0, 0],
      [200, 5, 0, 0],
    ]);
    expect(validatePath(p, t, 200, 'chatgpt').reason).toBe('finish_not_reached');
  });
  it('rejects impossible speed', () => {
    const p = mk([
      [0, 0, 0, 0],
      [200, 100, 0, 0], // 500 units/s
    ]);
    expect(validatePath(p, t, 200, 'chatgpt').reason).toBe('speed_too_high');
  });
  it('rejects positions outside the 3x3 grid', () => {
    const p = mk([
      [0, 0, 0, 0],
      [200, 8, 6, 0],
    ]);
    expect(validatePath(p, tinyTrack([], 8), 200, 'chatgpt').reason).toBe('out_of_grid');
  });
  it('rejects runs faster than the track minimum', () => {
    expect(validatePath(base(200), { ...t, min_possible_time_ms: 6000 }, 5000, 'chatgpt').reason).toBe(
      'below_min_possible_time',
    );
  });
  it('rejects sparse paths (big sample gaps)', () => {
    const p = mk([
      [0, 0, 0, 0],
      [1000, 30, 0, 0],
      [3000, 100, 0, 0],
    ]);
    expect(validatePath(p, t, 3000, 'chatgpt').reason).toBe('sample_gap_too_large');
  });
  it('rejects flying just off the lane centers (dodging transition checks)', () => {
    // Zig-zag between x = -2.94 and +2.94 every 100 ms: never exactly on a center.
    const pts: Array<[number, number, number, number]> = [[0, 0, 0, 0]];
    for (let t = 100, k = 0; t <= 5000; t += 100, k++) pts.push([t, t * 0.02, k % 2 ? 2.94 : -2.94, 0]);
    expect(validatePath(mk(pts), t, 5000, 'chatgpt').ok).toBe(false);
  });
  it('rejects agents that are not own keys (prototype names)', () => {
    expect(validatePath(base(200), t, 5000, 'constructor' as AgentId).reason).toBe('unknown_agent');
    expect(validatePath(base(200), t, 5000, 'toString' as AgentId).reason).toBe('unknown_agent');
  });
  it('rejects flying through an obstacle at full speed (v2: the ChatGPT shield still slows the plane)', () => {
    const obst = tinyTrack([{ type: 'obstacle', z: 60, col: 1, level: 1 }], 120);
    const p = dense([
      [0, 0, 0, 0],
      [2000, 120, 0, 0], // 60 units/s, never slows down
    ]);
    expect(validatePath(p, obst, 2000, 'copilot').reason).toBe('obstacle_not_slowed');
    expect(validatePath(p, obst, 2000, 'chatgpt').reason).toBe('obstacle_not_slowed');
  });

  describe('v2 crash (2 HP)', () => {
    const two = tinyTrack(
      [
        { type: 'obstacle', z: 20, col: 1, level: 1 },
        { type: 'obstacle', z: 60, col: 1, level: 1 },
      ],
      100,
    );
    // gas 0 the whole way (20 u/s), which is also below the 60% cap after the first hit
    const toZ = (z: number) => dense([[0, 0, 0, 0], [z * 50, z, 0, 0]]);

    it('accepts a crash on the 2nd unshielded hit', () => {
      expect(validatePath(toZ(60), two, 3000, 'copilot', true)).toEqual({ ok: true });
    });
    it('rejects a crash that does not end on an obstacle', () => {
      expect(validatePath(toZ(50), two, 2500, 'copilot', true).reason).toBe('crash_not_at_obstacle');
    });
    it('rejects finishing through a 2nd unshielded hit (should have crashed)', () => {
      expect(validatePath(toZ(100), two, 5000, 'copilot').reason).toBe('should_have_crashed');
    });
    it('ChatGPT shield absorbs one HP loss, so it survives two hits', () => {
      expect(validatePath(toZ(100), two, 5000, 'chatgpt')).toEqual({ ok: true });
    });
    it('a repair kit between the hits restores HP', () => {
      const withKit = tinyTrack([...two.objects.map(({ id: _id, ...o }) => o), { type: 'repair-kit', z: 40, col: 1, level: 1 }], 100);
      withKit.objects.sort((a, b) => a.z - b.z);
      expect(validatePath(toZ(100), withKit, 5000, 'copilot')).toEqual({ ok: true });
    });
  });
  it('rejects garbage', () => {
    expect(validatePath([0, 0, 0] as GhostPath, t, 0, 'chatgpt').ok).toBe(false);
    expect(validatePath([0, 0, 0, 0, 100, 'x' as unknown as number, 0, 0], t, 100, 'chatgpt').ok).toBe(false);
  });
});

describe('generated runs (simulated game physics)', () => {
  const routes = [
    [],
    [
      { atZ: 100, col: 0 as const, level: 1 as const },
      { atZ: 240, col: 2 as const, level: 1 as const },
      { atZ: 290, col: 2 as const, level: 2 as const },
      { atZ: 470, col: 0 as const, level: 0 as const },
      { atZ: 550, col: 1 as const, level: 0 as const },
      { atZ: 990, col: 1 as const, level: 1 as const },
      { atZ: 1070, col: 0 as const, level: 2 as const },
      { atZ: 1230, col: 1 as const, level: 0 as const },
      { atZ: 1390, col: 0 as const, level: 1 as const },
      { atZ: 1450, col: 1 as const, level: 1 as const },
    ],
  ];
  const gases: Array<number | ((t: number) => number)> = [
    1,
    0,
    0.5,
    (t) => (Math.floor(t / 1500) % 2 ? 1 : 0), // sudden gas on/off: inertia must not cause false rejects
  ];

  for (const agent of AGENTS) {
    it(`${agent}: every generated run validates and server coins match the game`, () => {
      for (const moves of routes) {
        for (const gas of gases) {
          const r = generatePath({ track, agent, gas, moves });
          const v = validatePath(r.path, track, r.timeMs, agent, r.crashed);
          expect(v, `gas=${gas} moves=${moves.length} crashed=${r.crashed}`).toEqual({ ok: true });
          expect(countCoins(r.path, track, agent)).toBe(r.coins);
        }
      }
    });
  }

  it('Gemini fast transitions in the first 5 s validate', () => {
    const moves = [
      { atZ: 30, col: 0 as const, level: 1 as const },
      { atZ: 50, col: 2 as const, level: 2 as const },
      { atZ: 70, col: 1 as const, level: 0 as const },
    ];
    const r = generatePath({ track, agent: 'gemini', gas: 0, moves });
    expect(validatePath(r.path, track, r.timeMs, 'gemini')).toEqual({ ok: true });
    // Same path claimed by another agent is too fast.
    expect(validatePath(r.path, track, r.timeMs, 'chatgpt').ok).toBe(false);
  });

  it('a tampered run (coins teleported into, time shortened) is rejected', () => {
    const r = generatePath({ track, agent: 'chatgpt', gas: 1 });
    const fast = r.path.map((v, i) => (i % 4 === 0 ? Math.round(v * 0.6) : v));
    expect(validatePath(fast, track, Math.round(r.timeMs * 0.6), 'chatgpt').ok).toBe(false);
  });
});

describe('livePositionAt (1v1 live ghost)', () => {
  it('extrapolates z past the last sample at the last speed, capped, holding x/y', async () => {
    const { livePositionAt } = await import('./path.ts');
    // t, z, x, y (z/x/y * 100): 10 units/s along z, in the left lane
    const path = [0, 0, -300, 0, 100, 100, -300, 0, 200, 200, -300, 0];
    expect(livePositionAt(path, 150).z).toBeCloseTo(1.5);
    const p = livePositionAt(path, 400);
    expect(p.z).toBeCloseTo(4);
    expect(p.x).toBe(-3);
    expect(livePositionAt(path, 5000).z).toBeCloseTo(2 + 0.5 * 10 / 1); // capped at 500 ms ahead
  });
});
