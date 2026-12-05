import type { RaceConfig, RaceHandle, RaceHooks, RaceResult } from '../../shared/types';
import { RaceScene } from './scene';
import { FIXED_DT_SEC, interpolateSnapshot, RaceSimulation } from './simulation';

const MAX_FRAME_DT_SEC = 0.1;
const HOOK_EMIT_INTERVAL_STEPS = 6; // 60 Hz / 6 = 10 Hz

export function startRace(
  container: HTMLElement,
  config: RaceConfig,
  hooks: RaceHooks,
): RaceHandle {
  const sim = new RaceSimulation(config.track, config.agent);
  const scene = new RaceScene(container, config.track, config.theme);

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

  const emitState = (): void => {
    if (!destroyed) {
      hooks.onState(sim.getRaceState(null));
    }
  };

  const emitPosition = (): void => {
    if (!destroyed) {
      hooks.onPosition(sim.getPlanePosition());
    }
  };

  // Emit initial countdown state immediately
  emitState();
  lastCountdown = sim.getRaceState(null).countdown;
  scene.render(sim.getCurrSnapshot());

  const onVisibilityChange = (): void => {
    if (document.hidden) {
      lastFrameMs = null;
      accumulatorSec = 0;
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

      if (events.collectedCoinIds.length > 0) {
        scene.markCoinsCollected(events.collectedCoinIds);
      }

      stepsSinceHookEmit += 1;
      const state = sim.getRaceState(null);
      const phaseChanged = state.phase !== lastPhase;
      const countdownChanged = state.countdown !== lastCountdown;

      if (phaseChanged || countdownChanged || stepsSinceHookEmit >= HOOK_EMIT_INTERVAL_STEPS) {
        stepsSinceHookEmit = 0;
        lastPhase = state.phase;
        lastCountdown = state.countdown;
        hooks.onState(state);

        if (state.phase === 'racing') {
          emitPosition();
        }
      }

      if (events.finished) {
        emitState();
        emitPosition();
        const raceResult = sim.getResult();
        if (raceResult && !resolved) {
          resolved = true;
          resolveResult(raceResult);
        }
        break;
      }
    }

    const alpha = sim.getPhase() === 'finished' ? 1 : accumulatorSec / FIXED_DT_SEC;
    const renderSnap = interpolateSnapshot(sim.getPrevSnapshot(), sim.getCurrSnapshot(), alpha);
    scene.render(renderSnap);

    if (sim.getPhase() !== 'finished' && !destroyed) {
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
      document.removeEventListener('visibilitychange', onVisibilityChange);
      scene.dispose();
    },
  };
}
