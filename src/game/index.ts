import type { RaceConfig, RaceHandle, RaceHooks, RaceResult } from '../../shared/types';

/**
 * Starts a 3D airplane race inside `container`.
 * Stub created in Milestone 0 — full implementation in Phase 1 (Osoba 1).
 */
export function startRace(
  _container: HTMLElement,
  _config: RaceConfig,
  _hooks: RaceHooks,
): RaceHandle {
  let resolveResult!: (value: RaceResult) => void;
  const result = new Promise<RaceResult>((resolve) => {
    resolveResult = resolve;
  });

  const timer = window.setTimeout(() => {
    resolveResult({
      timeMs: 0,
      coinsClient: 0,
      path: [0, 0, 0, 0],
    });
  }, 0);

  return {
    result,
    destroy() {
      window.clearTimeout(timer);
    },
  };
}
