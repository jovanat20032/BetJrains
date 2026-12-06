import { coinsAt, scoreMs, timeAtZ } from '../../shared/scoring';
import type { GridCol, GridLevel, Ghost, OpponentResult, RaceConfig, RaceHandle, RaceHooks, RaceResult, TrackData } from '../../shared/types';
import { createRaceSound } from '../audio';
import { AgentBot } from './agentBot';
import { LANDING_TOTAL_MS, RaceScene } from './scene';
import { FIXED_DT_SEC, interpolateSnapshot, RaceSimulation, type SimSnapshot } from './simulation';

const MAX_FRAME_DT_SEC = 0.1;
const HOOK_EMIT_INTERVAL_STEPS = 6; // 60 Hz / 6 = 10 Hz
const CRASH_ANIM_MS = 850; // Brief explosion animation before resolving crashed RaceResult

/**
 * Computes adjusted-time delta between player and ghost at the player's current forward z:
 * (timeMs - coins * COIN_VALUE_MS) - (ghostTimeAtZ - ghostCoinsAtZ * COIN_VALUE_MS).
 * Negative means the player is ahead of the ghost; null if no ghost or ghost never reached z.
 */
export function computeGhostDeltaMs(
  ghost: Ghost | null,
  track: TrackData,
  z: number,
  timeMs: number,
  coins: number,
): number | null {
  if (!ghost || ghost.path.length < 4) {
    return null;
  }
  const ghostTimeAtZ = timeAtZ(ghost.path, z);
  if (ghostTimeAtZ === null) {
    return null;
  }
  const ghostCoinsAtZ = coinsAt(ghost.path, track, ghost.agent, ghostTimeAtZ);
  return Math.round(scoreMs(timeMs, coins) - scoreMs(ghostTimeAtZ, ghostCoinsAtZ));
}

export function startRace(
  container: HTMLElement,
  config: RaceConfig,
  hooks: RaceHooks,
): RaceHandle {
  const sim = new RaceSimulation(config.track, config.agent);
  const opponent = config.opponent ?? null;
  const scene = new RaceScene(container, config.track, config.theme, config.ghost, config.planeId, opponent);
  const sound = createRaceSound();

  // Vs-agent mode: a second plane with its own simulation, driven by a local bot. It starts in the
  // left lane; neither plane may enter a cell the other one holds (DEC-012). The opponent never
  // affects the player's coins or result, so server validation of the player's run is unchanged.
  const oppSim = opponent
    ? new RaceSimulation(config.track, opponent.agent, { startCol: 0 })
    : null;
  const bot = opponent ? new AgentBot(config.track, { seed: (Date.now() & 0x7fffffff) || 1 }) : null;
  if (oppSim) {
    sim.setCellBlocker((col, level) => oppSim.blocksCellAt(col, level, sim.getCurrSnapshot().z));
    oppSim.setCellBlocker((col, level) => sim.blocksCellAt(col, level, oppSim.getCurrSnapshot().z));
  }
  const oppBlocked = (col: GridCol, level: GridLevel): boolean =>
    oppSim !== null && sim.blocksCellAt(col, level, oppSim.getCurrSnapshot().z);
  const opponentResult = (): OpponentResult | null => {
    const r = oppSim?.getResult();
    return r ? { points: r.scoreClient ?? 0, crashed: r.crashed === true, timeMs: r.timeMs } : null;
  };
  let oppStepsSinceLabel = 0;
  const stepOpponent = (): void => {
    if (!oppSim || !bot || oppSim.getPhase() === 'finished') return;
    const events = oppSim.step(bot.decide(oppSim, oppBlocked));
    const snap = oppSim.getCurrSnapshot();
    if (events.crashed) {
      scene.triggerOpponentCrashEffect(snap.x, snap.y, snap.z);
    } else if (
      events.collectedCoinIds.length > 0 ||
      events.collectedMagnetIds.length > 0 ||
      events.collectedDoubleScoreIds.length > 0 ||
      events.collectedRepairIds.length > 0
    ) {
      scene.triggerOpponentPickupEffect(snap.x, snap.y, snap.z);
    }
    oppStepsSinceLabel += 1;
    if (oppStepsSinceLabel >= HOOK_EMIT_INTERVAL_STEPS || events.finished) {
      oppStepsSinceLabel = 0;
      scene.setOpponentScore(oppSim.getScore());
    }
    if (events.finished) {
      const result = opponentResult();
      if (result && !destroyed) hooks.onOpponentEnd?.(result);
    }
  };
  /**
   * When the player's race ends, the agent's race is finished instantly in the background (the bot is
   * deterministic and needs no rendering), so the result screen can compare both scores.
   */
  const finishOpponent = (): OpponentResult | null => {
    if (!oppSim || !bot) return null;
    for (let i = 0; i < 60 * 180 && oppSim.getPhase() !== 'finished'; i++) {
      oppSim.step(bot.decide(oppSim, oppBlocked));
    }
    return opponentResult();
  };
  let finalOpponent: OpponentResult | null = null;
  const withOpponent = (r: RaceResult): RaceResult =>
    finalOpponent ? { ...r, opponent: finalOpponent } : r;
  const renderOpponent = (alpha: number): void => {
    if (oppSim) {
      scene.setOpponentSnapshot(
        interpolateSnapshot(oppSim.getPrevSnapshot(), oppSim.getCurrSnapshot(), alpha),
      );
    }
  };

  let resolveResult!: (value: RaceResult) => void;
  const result = new Promise<RaceResult>((resolve) => {
    resolveResult = resolve;
  });

  let destroyed = false;
  let resolved = false;
  let rafId = 0;
  let lastFrameMs: number | null = null;
  let accumulatorSec = 0;
  let stepsSinceHookEmit = 0;
  let lastCountdown = -1;
  let lastPhase = sim.getPhase();
  let crashAnimStartMs: number | null = null;
  let pendingCrashResult: RaceResult | null = null;

  // Landing animation after the finish: the result is final at the finish line, but it is handed
  // to the caller only after the plane has landed (fallback timer covers a backgrounded tab).
  let finishSnap: SimSnapshot | null = null;
  let landingStartMs: number | null = null;
  let landingFallbackTimer: ReturnType<typeof setTimeout> | null = null;

  const resolveOnce = (): void => {
    if (landingFallbackTimer !== null) {
      clearTimeout(landingFallbackTimer);
      landingFallbackTimer = null;
    }
    const raceResult = sim.getResult();
    if (raceResult && !resolved) {
      resolved = true;
      resolveResult(withOpponent(raceResult));
    }
  };

  const currentGhostDelta = (): number | null => {
    if (sim.getPhase() === 'countdown' || !config.ghost) {
      return null;
    }
    const snap = sim.getCurrSnapshot();
    return computeGhostDeltaMs(config.ghost, config.track, snap.z, snap.timeMs, sim.getCoins());
  };

  const emitState = (): void => {
    if (!destroyed) {
      hooks.onState(sim.getRaceState(currentGhostDelta()));
    }
  };

  const emitPosition = (): void => {
    if (!destroyed) {
      hooks.onPosition(sim.getPlanePosition());
    }
  };

  // Emit initial countdown state immediately (score = 0 visible from start)
  emitState();
  lastCountdown = sim.getRaceState(null).countdown;
  if (lastCountdown > 0) {
    sound.playCountdown(lastCountdown);
  }
  renderOpponent(1);
  scene.render(sim.getCurrSnapshot());

  const onVisibilityChange = (): void => {
    if (document.hidden) {
      lastFrameMs = null;
      accumulatorSec = 0;
      sound.suspendEngine();
    } else {
      lastFrameMs = null;
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  const tick = (nowMs: number): void => {
    if (destroyed) {
      return;
    }

    if (document.hidden) {
      lastFrameMs = null;
      rafId = window.requestAnimationFrame(tick);
      return;
    }

    // Keep rendering crash explosion particles & shake for CRASH_ANIM_MS before resolving result
    if (pendingCrashResult !== null) {
      if (crashAnimStartMs === null) {
        crashAnimStartMs = nowMs;
      }
      scene.render(sim.getCurrSnapshot());
      if (nowMs - crashAnimStartMs >= CRASH_ANIM_MS) {
        if (!resolved) {
          resolved = true;
          resolveResult(withOpponent(pendingCrashResult));
        }
        return;
      }
      rafId = window.requestAnimationFrame(tick);
      return;
    }

    if (lastFrameMs === null) {
      lastFrameMs = nowMs;
    }

    const rawDtSec = Math.max(0, (nowMs - lastFrameMs) / 1000);
    lastFrameMs = nowMs;
    accumulatorSec += Math.min(rawDtSec, MAX_FRAME_DT_SEC);

    while (accumulatorSec >= FIXED_DT_SEC && sim.getPhase() !== 'finished') {
      accumulatorSec -= FIXED_DT_SEC;

      const input = config.input.read();
      const events = sim.step(input);
      // Player steps first, so on a same-tick claim of one cell the player wins it.
      stepOpponent();

      const hasAnyEvent =
        events.collectedCoinIds.length > 0 ||
        events.collectedMagnetIds.length > 0 ||
        events.collectedDoubleScoreIds.length > 0 ||
        events.collectedRepairIds.length > 0 ||
        events.hitObstacleIds.length > 0 ||
        events.shieldAbsorbedObstacleIds.length > 0 ||
        events.hitBoostIds.length > 0 ||
        events.blocked ||
        events.crashed;

      if (hasAnyEvent) {
        const snap = sim.getCurrSnapshot();
        if (events.collectedCoinIds.length > 0) {
          scene.markObjectsCollected(events.collectedCoinIds);
          scene.triggerCoinEffect(snap.x, snap.y, snap.z);
          sound.playCoin();
        }
        if (events.collectedMagnetIds.length > 0) {
          scene.markObjectsCollected(events.collectedMagnetIds);
          scene.triggerMagnetEffect(snap.x, snap.y, snap.z);
          sound.playMagnet();
        }
        if (events.collectedDoubleScoreIds.length > 0) {
          scene.markObjectsCollected(events.collectedDoubleScoreIds);
          scene.triggerDoubleScoreEffect(snap.x, snap.y, snap.z);
          sound.playDoubleScore();
        }
        if (events.collectedRepairIds.length > 0) {
          scene.markObjectsCollected(events.collectedRepairIds);
          scene.triggerRepairEffect(snap.x, snap.y, snap.z);
          sound.playRepair();
        }
        if (events.crashed) {
          scene.triggerCrashEffect(snap.x, snap.y, snap.z);
          sound.playCrash();
        } else if (events.hitObstacleIds.length > 0) {
          scene.triggerObstacleEffect(snap.x, snap.y, snap.z);
          sound.playHit();
        }
        if (events.shieldAbsorbedObstacleIds.length > 0) {
          scene.triggerShieldEffect(snap.x, snap.y, snap.z);
          sound.playShield();
        }
        if (events.hitBoostIds.length > 0) {
          scene.triggerBoostEffect(snap.x, snap.y, snap.z);
          sound.playBoost();
        }
        if (events.blocked) {
          scene.triggerBlockedEffect(snap.x, snap.y, snap.z);
          sound.playBlocked();
        }
      }

      stepsSinceHookEmit += 1;
      const phase = sim.getPhase();
      const countdown = sim.getCurrSnapshot().countdown;
      const phaseChanged = phase !== lastPhase;
      const countdownChanged = countdown !== lastCountdown;

      if (countdownChanged && countdown > 0) {
        sound.playCountdown(countdown);
      }
      if (phaseChanged && phase === 'racing') {
        sound.playGo();
      }
      sound.updateEngine(input.throttle, phase === 'racing');

      if (
        phaseChanged ||
        countdownChanged ||
        hasAnyEvent ||
        stepsSinceHookEmit >= HOOK_EMIT_INTERVAL_STEPS
      ) {
        stepsSinceHookEmit = 0;
        lastPhase = phase;
        lastCountdown = countdown;
        emitState();

        if (phase === 'racing') {
          emitPosition();
        }
      }

      if (events.finished) {
        finalOpponent = finishOpponent();
        renderOpponent(1); // finished: the agent is hidden instead of frozen during crash/landing
        emitState();
        emitPosition();
        const raceResult = sim.getResult();
        if (raceResult && !resolved) {
          if (events.crashed) {
            pendingCrashResult = raceResult;
            crashAnimStartMs = nowMs;
          } else {
            // Crossed the finish line: play the landing before handing over the result
            sound.playFinish();
            finishSnap = { ...sim.getCurrSnapshot() };
            landingFallbackTimer = setTimeout(resolveOnce, LANDING_TOTAL_MS + 1500);
          }
        }
        break;
      }
    }

    if (finishSnap) {
      if (landingStartMs === null) {
        landingStartMs = nowMs;
      }
      const landingMs = nowMs - landingStartMs;
      scene.renderLanding(finishSnap, landingMs / 1000);
      if (landingMs >= LANDING_TOTAL_MS) {
        resolveOnce();
        return;
      }
    } else {
      const alpha = sim.getPhase() === 'finished' ? 1 : accumulatorSec / FIXED_DT_SEC;
      renderOpponent(alpha);
      const renderSnap = interpolateSnapshot(sim.getPrevSnapshot(), sim.getCurrSnapshot(), alpha);
      scene.render(renderSnap);
    }

    if (!destroyed) {
      rafId = window.requestAnimationFrame(tick);
    }
  };

  rafId = window.requestAnimationFrame(tick);

  return {
    result,
    destroy(): void {
      if (destroyed) {
        return;
      }
      destroyed = true;
      window.cancelAnimationFrame(rafId);
      if (landingFallbackTimer !== null) {
        clearTimeout(landingFallbackTimer);
        landingFallbackTimer = null;
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      sound.destroy();
      scene.dispose();
    },
  };
}
