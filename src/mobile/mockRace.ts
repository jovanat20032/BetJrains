import type {
  Dir,
  GhostPath,
  GridCol,
  GridLevel,
  PlanePosition,
  RaceConfig,
  RaceHandle,
  RaceHooks,
  RaceResult,
  RaceState,
} from '../../shared/types.ts';
import {
  AGENT_BOOSTS,
  BOOST_DURATION_MS,
  BOOST_SPEED_MULT,
  CELL_SIZE,
  COIN_VALUE_MS,
  GHOST_SAMPLE_MS,
  HIT_RADIUS,
  OBSTACLE_PENALTY_MS,
  OBSTACLE_SPEED_MULT,
  POS_SCALE,
  SIM_HZ,
  SPEED_MAX,
  SPEED_MIN,
  THROTTLE_RESPONSE,
  TIMETRAVEL_MAX_MS,
  TIMETRAVEL_MIN_MS,
} from '../../shared/constants.ts';
import { coinsAt, positionAt, timeAtZ } from '../../shared/scoring/index.ts';

interface ActiveTransition {
  fx: number;
  fy: number;
  tx: number;
  ty: number;
  targetCol: GridCol;
  targetLevel: GridLevel;
  t0: number;
  durMs: number;
}

function clampGrid(v: number): GridCol {
  if (v <= 0) return 0;
  if (v >= 2) return 2;
  return 1;
}

/**
 * Temporary mock race matching the exact `startRace` signature from `docs/00-interfejsi.md` §4.
 * Runs a 60 Hz fixed-step simulation so both live play and clicking "Završi odmah"
 * produce a physically valid GhostPath that passes server/mock anti-cheat (`validatePath`).
 */
export function startMockRace(
  container: HTMLElement,
  config: RaceConfig,
  hooks: RaceHooks,
): RaceHandle {
  const { track, ghost, agent, input } = config;
  const objects = [...track.objects].sort((a, b) => a.z - b.z);
  const boostCfg = AGENT_BOOSTS[agent];
  const dtMs = 1000 / SIM_HZ;
  const dt = 1 / SIM_HZ;

  let destroyed = false;
  let finished = false;
  let rafId = 0;

  let resolveResult!: (res: RaceResult) => void;
  const result = new Promise<RaceResult>((resolve) => {
    resolveResult = resolve;
  });

  // Simulation state
  let phase: RaceState['phase'] = 'countdown';
  let countdownMs = 2400; // brisk 3-2-1 countdown (~2.4s)
  let t = 0;
  let z = 0;
  let v = SPEED_MIN;
  let col: GridCol = 1;
  let level: GridLevel = 1;
  let x = 0;
  let y = 0;
  let tr: ActiveTransition | null = null;
  let queuedMove: { dx: Dir; dy: Dir } | null = null;
  let lastThrottle = 0.7;

  let boostUntil = -1;
  let penaltyUntil = -1;
  let shield = boostCfg.type === 'shield' ? boostCfg.count : 0;
  let objIdx = 0;
  let coins = 0;
  let nextSampleMs = GHOST_SAMPLE_MS;
  let lastPosEmitMs = -1000;
  let lastStateEmitMs = -1000;

  const path: GhostPath = [];
  const recordSample = (tt: number) => {
    const sample = [
      Math.round(tt),
      Math.round(z * POS_SCALE),
      Math.round(x * POS_SCALE),
      Math.round(y * POS_SCALE),
    ];
    const n = path.length;
    if (n >= 4 && path[n - 4] === sample[0]) {
      path.splice(n - 4, 4, ...sample);
    } else {
      path.push(...sample);
    }
  };
  recordSample(0);

  // Build simple interactive preview UI inside container
  container.innerHTML = '';
  const stage = document.createElement('div');
  stage.className = 'mock-race-stage';

  const badge = document.createElement('div');
  badge.className = 'mock-badge';
  badge.textContent = 'Probna trka (mockRace · 60 Hz)';

  const countdownEl = document.createElement('div');
  countdownEl.className = 'mock-countdown';
  countdownEl.textContent = '3';

  const gridEl = document.createElement('div');
  gridEl.className = 'mock-grid';
  const cellEls: HTMLDivElement[] = [];
  // Row 0 = top (level 2), Row 2 = bottom (level 0)
  for (let row = 0; row < 3; row++) {
    for (let c = 0; c < 3; c++) {
      const cell = document.createElement('div');
      cell.className = 'mock-cell';
      gridEl.appendChild(cell);
      cellEls.push(cell);
    }
  }

  const progressWrap = document.createElement('div');
  progressWrap.className = 'mock-progress-wrap';
  const progressMeta = document.createElement('div');
  progressMeta.style.display = 'flex';
  progressMeta.style.justifyContent = 'space-between';
  progressMeta.style.fontSize = '12px';
  progressMeta.style.color = '#a5b0cc';
  const progressBar = document.createElement('div');
  progressBar.className = 'mock-progress-bar';
  const progressFill = document.createElement('div');
  progressFill.className = 'mock-progress-fill';
  progressFill.style.width = '0%';
  progressBar.appendChild(progressFill);
  progressWrap.append(progressMeta, progressBar);

  const finishBtn = document.createElement('button');
  finishBtn.type = 'button';
  finishBtn.className = 'mock-finish-btn';
  finishBtn.textContent = 'Završi odmah (simuliraj cilj)';

  stage.append(badge, countdownEl, gridEl, progressWrap, finishBtn);
  container.appendChild(stage);

  function tryStartTransition(dx: Dir, dy: Dir, throttle: number): boolean {
    if (dx === 0 && dy === 0) return false;
    const nextCol = clampGrid(col + dx);
    const nextLevel = clampGrid(level + dy) as GridLevel;
    if (nextCol === col && nextLevel === level) return false;

    const baseDur = TIMETRAVEL_MIN_MS + (TIMETRAVEL_MAX_MS - TIMETRAVEL_MIN_MS) * throttle;
    const mult =
      boostCfg.type === 'fast-travel' && t <= boostCfg.durationMs ? boostCfg.timetravelMult : 1;
    recordSample(t);
    tr = {
      fx: x,
      fy: y,
      tx: (nextCol - 1) * CELL_SIZE,
      ty: (nextLevel - 1) * CELL_SIZE,
      targetCol: nextCol,
      targetLevel: nextLevel,
      t0: t,
      durMs: baseDur * mult,
    };
    return true;
  }

  function computeGhostDeltaMs(): number | null {
    if (!ghost) return null;
    const gt = timeAtZ(ghost.path, z);
    if (gt === null) return null;
    const gCoins = coinsAt(ghost.path, track, ghost.agent, gt);
    return t - coins * COIN_VALUE_MS - (gt - gCoins * COIN_VALUE_MS);
  }

  function stepSim(overrideThrottle?: number): boolean {
    const rawInput = input.read();
    const throttle = Math.min(
      1,
      Math.max(0, overrideThrottle !== undefined ? overrideThrottle : rawInput.throttle),
    );
    lastThrottle = throttle;

    if (overrideThrottle === undefined) {
      if (!tr) {
        if (queuedMove) {
          const q = queuedMove;
          queuedMove = null;
          tryStartTransition(q.dx, q.dy, throttle);
        } else {
          tryStartTransition(rawInput.dx, rawInput.dy, throttle);
        }
      } else if (rawInput.dx !== 0 || rawInput.dy !== 0) {
        queuedMove = { dx: rawInput.dx, dy: rawInput.dy };
      }
    }

    const targetSpeed = SPEED_MIN + (SPEED_MAX - SPEED_MIN) * throttle;
    v += (targetSpeed - v) * THROTTLE_RESPONSE * dt;

    let mult = 1;
    if (boostCfg.type === 'start-speed' && t < boostCfg.durationMs) mult *= boostCfg.speedMult;
    if (t < boostUntil) mult *= BOOST_SPEED_MULT;
    if (t < penaltyUntil) mult *= OBSTACLE_SPEED_MULT;

    const zPrev = z;
    const tPrev = t;
    const xPrev = x;
    const yPrev = y;

    z += v * mult * dt;
    t += dtMs;

    let keyframe = false;
    if (tr) {
      const f = Math.min(1, (t - tr.t0) / tr.durMs);
      x = tr.fx + (tr.tx - tr.fx) * f;
      y = tr.fy + (tr.ty - tr.fy) * f;
      if (f >= 1) {
        col = tr.targetCol;
        level = tr.targetLevel;
        x = tr.tx;
        y = tr.ty;
        tr = null;
        keyframe = true;
      }
    }

    // Object hits along [zPrev, z]
    while (objIdx < objects.length && objects[objIdx].z <= z) {
      const o = objects[objIdx++];
      if (o.z < zPrev) continue;
      const f = z > zPrev ? (o.z - zPrev) / (z - zPrev) : 0;
      const hx = xPrev + (x - xPrev) * f;
      const hy = yPrev + (y - yPrev) * f;
      const ht = tPrev + (t - tPrev) * f;
      const cx = (o.col - 1) * CELL_SIZE;
      const cy = (o.level - 1) * CELL_SIZE;
      const dist = Math.hypot(hx - cx, hy - cy);
      const radius =
        o.type === 'coin' && boostCfg.type === 'coin-magnet' && ht <= boostCfg.durationMs
          ? boostCfg.radius
          : HIT_RADIUS;
      if (dist <= radius) {
        if (o.type === 'coin') {
          coins++;
        } else if (o.type === 'boost') {
          boostUntil = Math.max(boostUntil, ht + BOOST_DURATION_MS);
        } else if (o.type === 'obstacle') {
          if (shield > 0) shield--;
          else penaltyUntil = Math.max(penaltyUntil, ht + OBSTACLE_PENALTY_MS);
        }
      }
    }

    // Check finish
    if (z >= track.length_z) {
      const f = z > zPrev ? (track.length_z - zPrev) / (z - zPrev) : 0;
      const tf = tPrev + (t - tPrev) * f;
      x = xPrev + (x - xPrev) * f;
      y = yPrev + (y - yPrev) * f;
      z = track.length_z;
      t = tf;
      recordSample(tf);
      return true;
    }

    if (keyframe || t >= nextSampleMs) {
      recordSample(t);
      if (t >= nextSampleMs) nextSampleMs += GHOST_SAMPLE_MS;
    }
    return false;
  }

  function completeRace(): void {
    if (finished || destroyed) return;
    finished = true;
    phase = 'finished';
    cancelAnimationFrame(rafId);

    const finalTimeMs = Math.round(t);
    hooks.onState({
      timeMs: finalTimeMs,
      coins,
      throttle: lastThrottle,
      ghostDeltaMs: computeGhostDeltaMs(),
      phase: 'finished',
      countdown: 0,
    });
    hooks.onPosition({ t: finalTimeMs, z: track.length_z, x, y });
    resolveResult({
      timeMs: finalTimeMs,
      coinsClient: coins,
      path,
    });
  }

  function fastForwardToFinish(): void {
    if (finished || destroyed) return;
    phase = 'racing';
    countdownMs = 0;
    // Complete remaining track with physically valid full-throttle flight
    let guard = 0;
    while (guard++ < 10 * 60 * SIM_HZ) {
      if (stepSim(0.85)) break;
    }
    completeRace();
  }

  finishBtn.addEventListener('click', fastForwardToFinish);

  function renderPreview(): void {
    if (phase === 'countdown') {
      const num = Math.max(1, Math.ceil(countdownMs / 800));
      countdownEl.style.display = 'block';
      countdownEl.textContent = String(num);
      gridEl.style.opacity = '0.35';
    } else {
      countdownEl.style.display = 'none';
      gridEl.style.opacity = '1';
    }

    let ghostPos: PlanePosition | null = null;
    if (ghost && phase === 'racing') {
      ghostPos = positionAt(ghost.path, t);
    }

    const gCol = ghostPos ? clampGrid(Math.round(ghostPos.x / CELL_SIZE) + 1) : -1;
    const gLevel = ghostPos ? clampGrid(Math.round(ghostPos.y / CELL_SIZE) + 1) : -1;

    for (let row = 0; row < 3; row++) {
      const lvl = 2 - row;
      for (let c = 0; c < 3; c++) {
        const idx = row * 3 + c;
        const cell = cellEls[idx];
        const isPlane = c === col && lvl === level;
        const isGhost = c === gCol && lvl === gLevel;
        cell.className = `mock-cell${isPlane ? ' plane' : ''}${isGhost ? ' ghost' : ''}`;
        cell.textContent = isPlane ? '✈️' : isGhost ? '👻' : '';
      }
    }

    const pct = Math.min(100, Math.max(0, (z / track.length_z) * 100));
    progressFill.style.width = `${pct.toFixed(1)}%`;
    progressMeta.textContent = `${Math.round(z)} / ${track.length_z} m · ${coins} tokena${ghost ? ` · Duh: ${ghost.nickname}` : ''}`;
  }

  let prevFrameTs = performance.now();
  let accumulatorMs = 0;

  function tick(now: number): void {
    if (destroyed || finished) return;
    const frameDelta = Math.min(100, Math.max(0, now - prevFrameTs));
    prevFrameTs = now;

    if (phase === 'countdown') {
      countdownMs -= frameDelta;
      const num = Math.max(0, Math.ceil(countdownMs / 800));
      if (countdownMs <= 0) {
        phase = 'racing';
      }
      if (now - lastStateEmitMs >= 100) {
        lastStateEmitMs = now;
        hooks.onState({
          timeMs: 0,
          coins: 0,
          throttle: 0,
          ghostDeltaMs: null,
          phase,
          countdown: num,
        });
      }
    } else if (phase === 'racing') {
      accumulatorMs += frameDelta;
      while (accumulatorMs >= dtMs) {
        accumulatorMs -= dtMs;
        if (stepSim()) {
          renderPreview();
          completeRace();
          return;
        }
      }
      if (now - lastStateEmitMs >= 60) {
        lastStateEmitMs = now;
        hooks.onState({
          timeMs: Math.round(t),
          coins,
          throttle: lastThrottle,
          ghostDeltaMs: computeGhostDeltaMs(),
          phase: 'racing',
          countdown: 0,
        });
      }
      if (now - lastPosEmitMs >= 120) {
        lastPosEmitMs = now;
        hooks.onPosition({ t: Math.round(t), z, x, y });
      }
    }

    renderPreview();
    rafId = requestAnimationFrame(tick);
  }

  renderPreview();
  rafId = requestAnimationFrame(tick);

  return {
    result,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelAnimationFrame(rafId);
      finishBtn.removeEventListener('click', fastForwardToFinish);
      container.innerHTML = '';
    },
  };
}
