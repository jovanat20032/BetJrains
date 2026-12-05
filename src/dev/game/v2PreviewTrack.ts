import type { GridCol, GridLevel, ObstacleVariant, TrackData, TrackObject } from '../../../shared/types';

const VARIANTS: ObstacleVariant[] = ['merge-conflict', 'syntax-error', 'indexing', 'segfault'];

type Rect = { col: GridCol; level: GridLevel; w: 1 | 2; h: 1 | 2 };

// Deterministic wave patterns per difficulty segment (2/9, 3/9, 4/9, 5/9 blocked cells)
const WAVES_2: Rect[][] = [
  [{ col: 0, level: 1, w: 2, h: 1 }], // 2x1
  [{ col: 1, level: 0, w: 1, h: 2 }], // 1x2
  [{ col: 1, level: 1, w: 2, h: 1 }], // 2x1
  [
    { col: 0, level: 0, w: 1, h: 1 },
    { col: 2, level: 2, w: 1, h: 1 },
  ],
];

const WAVES_3: Rect[][] = [
  [
    { col: 0, level: 1, w: 2, h: 1 },
    { col: 2, level: 0, w: 1, h: 1 },
  ],
  [
    { col: 1, level: 1, w: 1, h: 2 },
    { col: 0, level: 0, w: 1, h: 1 },
  ],
  [
    { col: 1, level: 0, w: 2, h: 1 },
    { col: 0, level: 2, w: 1, h: 1 },
  ],
  [
    { col: 2, level: 0, w: 1, h: 2 },
    { col: 0, level: 1, w: 1, h: 1 },
  ],
];

const WAVES_4: Rect[][] = [
  [{ col: 0, level: 0, w: 2, h: 2 }], // 2x2
  [{ col: 1, level: 1, w: 2, h: 2 }], // 2x2
  [
    { col: 0, level: 2, w: 2, h: 1 },
    { col: 2, level: 0, w: 1, h: 2 },
  ],
  [{ col: 0, level: 1, w: 2, h: 2 }], // 2x2
  [{ col: 1, level: 0, w: 2, h: 2 }], // 2x2
];

const WAVES_5: Rect[][] = [
  [
    { col: 0, level: 0, w: 2, h: 2 },
    { col: 2, level: 2, w: 1, h: 1 },
  ],
  [
    { col: 1, level: 1, w: 2, h: 2 },
    { col: 0, level: 0, w: 1, h: 1 },
  ],
  [
    { col: 0, level: 1, w: 2, h: 2 },
    { col: 2, level: 0, w: 1, h: 1 },
  ],
  [
    { col: 1, level: 0, w: 2, h: 2 },
    { col: 0, level: 2, w: 1, h: 1 },
  ],
  [
    { col: 0, level: 0, w: 2, h: 1 },
    { col: 2, level: 0, w: 1, h: 2 },
    { col: 1, level: 2, w: 1, h: 1 },
  ],
];

/**
 * Local dev preview track matching the v2 spec (2000m, 4 escalating 500m segments,
 * 1x1/2x1/1x2/2x2 dev-labeled roadblocks every ~1.5s, coins, and 3s powerups)
 * for immediate playtesting on /dev/game while Osoba 2 prepares shared/track.json v2.
 */
export function buildV2PreviewTrack(): TrackData {
  const objects: TrackObject[] = [];
  let seq = 1;
  let variantIdx = 0;

  // Waves every 90m (~1.5s at SPEED_MAX = 60) from z=120 to z=1920
  let waveIndex = 0;
  for (let z = 120; z <= 1920; z += 90) {
    const segment = z < 500 ? 0 : z < 1000 ? 1 : z < 1500 ? 2 : 3;
    const bank =
      segment === 0 ? WAVES_2 : segment === 1 ? WAVES_3 : segment === 2 ? WAVES_4 : WAVES_5;
    const rects = bank[waveIndex % bank.length];

    const blocked = new Set<string>();
    rects.forEach((rect, rIdx) => {
      const variant = VARIANTS[(variantIdx++) % VARIANTS.length];
      const groupId = `w${waveIndex}-b${rIdx}`;
      for (let dc = 0; dc < rect.w; dc++) {
        for (let dl = 0; dl < rect.h; dl++) {
          const col = (rect.col + dc) as GridCol;
          const level = (rect.level + dl) as GridLevel;
          blocked.add(`${col},${level}`);
          objects.push({
            id: `obs-${seq++}`,
            type: 'obstacle',
            z,
            col,
            level,
            variant,
            groupId,
          });
        }
      }
    });

    // Place a coin cluster or powerup between waves (at z - 45)
    const midZ = z - 45;
    const coinCol = ((waveIndex * 2) % 3) as GridCol;
    const coinLevel = ((waveIndex + 1) % 3) as GridLevel;
    objects.push({
      id: `coin-${seq++}`,
      type: 'coin',
      z: midZ,
      col: coinCol,
      level: coinLevel,
    });

    // Extra risk coin in an open cell right next to the wave
    for (let c = 0 as GridCol; c <= 2; c = (c + 1) as GridCol) {
      let placed = false;
      for (let l = 2 as GridLevel; l >= 0; l = (l - 1) as GridLevel) {
        if (!blocked.has(`${c},${l}`) && (c + l + waveIndex) % 3 === 0) {
          objects.push({
            id: `coin-${seq++}`,
            type: 'coin',
            z: z - 12,
            col: c,
            level: l,
          });
          placed = true;
          break;
        }
      }
      if (placed) break;
    }

    // Place powerups & speed boosts across segments
    if (waveIndex === 2 || waveIndex === 12) {
      objects.push({ id: `mag-${seq++}`, type: 'magnet', z: midZ + 12, col: 1, level: 2 });
    } else if (waveIndex === 5 || waveIndex === 15) {
      objects.push({ id: `dbl-${seq++}`, type: 'double-score', z: midZ + 12, col: 2, level: 1 });
    } else if (waveIndex === 8 || waveIndex === 16) {
      objects.push({ id: `rep-${seq++}`, type: 'repair-kit', z: midZ + 12, col: 0, level: 1 });
    } else if (waveIndex === 10 || waveIndex === 18) {
      objects.push({ id: `bst-${seq++}`, type: 'boost', z: midZ + 12, col: 1, level: 0 });
    }

    waveIndex += 1;
  }

  objects.sort((a, b) => a.z - b.z);

  return {
    track_version: 2,
    length_z: 2000,
    min_possible_time_ms: 28000,
    objects,
  };
}
