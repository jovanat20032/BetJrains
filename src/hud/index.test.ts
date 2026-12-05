import { afterEach, describe, expect, it } from 'vitest';
import type { RaceState } from '../../shared/types';
import { createHud } from './index';

const baseState: RaceState = {
  timeMs: 36400,
  coins: 12,
  throttle: 0.75,
  ghostDeltaMs: -800,
  phase: 'racing',
  countdown: 0,
};

function setupHud(): { container: HTMLDivElement; hud: ReturnType<typeof createHud> } {
  const container = document.createElement('div');
  document.body.append(container);
  return { container, hud: createHud(container) };
}

afterEach(() => document.body.replaceChildren());

describe('createHud', () => {
  it('shows the live score, the +gain on a token pickup and the double-score badge', () => {
    const { container, hud } = setupHud();
    const value = () => container.querySelector('.betjrains-hud__score-value')?.textContent;
    hud.update({ ...baseState, coins: 0, score: 0 });
    expect(value()).toBe('0');
    hud.update({ ...baseState, coins: 1, score: 12345, activePowerup: 'double-score' });
    expect(value()).toBe('12 345');
    expect(container.querySelector('.betjrains-hud__score-pop')?.textContent).toBe('+12 345');
    expect((container.querySelector('.betjrains-hud__score-badge') as HTMLElement).hidden).toBe(false);
    hud.update({ ...baseState, coins: 1, score: 12400, activePowerup: null });
    expect((container.querySelector('.betjrains-hud__score-badge') as HTMLElement).hidden).toBe(true);
  });

  it('renders formatted time, tokens, throttle, and a negative ghost delta', () => {
    const { container, hud } = setupHud();
    hud.update(baseState);

    expect(container.querySelector('.betjrains-hud__time .betjrains-hud__value')?.textContent).toBe('00:36.4');
    expect(container.querySelector('.betjrains-hud__coins .betjrains-hud__value')?.textContent).toBe('12');
    expect(container.querySelector('.betjrains-hud__throttle')?.getAttribute('aria-valuenow')).toBe('75');
    expect(container.querySelector('.betjrains-hud__throttle-fill')?.getAttribute('style')).toContain('75%');
    expect(container.querySelector('.betjrains-hud__ghost .betjrains-hud__value')?.textContent).toBe('−0,8 s');
    expect(container.querySelector('.betjrains-hud__ghost')?.classList.contains('betjrains-hud__ghost--ahead')).toBe(true);
  });

  it('shows positive ghost deltas and a no-ghost fallback', () => {
    const { container, hud } = setupHud();
    hud.update({ ...baseState, ghostDeltaMs: 1200 });
    expect(container.querySelector('.betjrains-hud__ghost .betjrains-hud__value')?.textContent).toBe('+1,2 s');
    expect(container.querySelector('.betjrains-hud__ghost')?.classList.contains('betjrains-hud__ghost--behind')).toBe(true);

    hud.update({ ...baseState, ghostDeltaMs: null });
    expect(container.querySelector('.betjrains-hud__ghost .betjrains-hud__value')?.textContent).toBe('Bez duha');
    expect(container.querySelector('.betjrains-hud__ghost')?.classList.contains('betjrains-hud__ghost--behind')).toBe(false);
  });

  it('shows countdown states and hides the full-screen overlay during the race and after finish', () => {
    const { container, hud } = setupHud();
    const overlay = container.querySelector<HTMLElement>('.betjrains-hud__overlay');
    if (!overlay) {
      throw new Error('HUD odbrojavanje nije kreirano.');
    }

    hud.update({ ...baseState, phase: 'countdown', countdown: 3 });
    expect(overlay.hidden).toBe(false);
    expect(overlay.textContent).toBe('3');

    hud.update({ ...baseState, phase: 'countdown', countdown: 0 });
    expect(overlay.textContent).toBe('START!');

    hud.update({ ...baseState, phase: 'racing' });
    expect(overlay.hidden).toBe(true);
    expect(container.querySelector('.betjrains-hud__phase .betjrains-hud__value')?.textContent).toBe('Trka');

    hud.update({ ...baseState, phase: 'finished' });
    expect(overlay.hidden).toBe(true);
    expect(container.querySelector('.betjrains-hud__phase .betjrains-hud__value')?.textContent).toBe('Završeno');
  });

  it('clamps throttle to the meter range and removes its overlay on destroy', () => {
    const { container, hud } = setupHud();
    hud.update({ ...baseState, throttle: 1.5 });
    expect(container.querySelector('.betjrains-hud__throttle')?.getAttribute('aria-valuenow')).toBe('100');

    hud.destroy();
    expect(container.querySelector('.betjrains-hud')).toBeNull();
    hud.update({ ...baseState, throttle: -1 });
  });
});