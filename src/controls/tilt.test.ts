import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeScreenTiltAngles,
  createTiltControls,
  requestMotionPermissions,
  type ScreenAngle,
  type TiltControlOptions,
} from './tilt';

function emitOrientation(gamma: number | null, beta: number | null): void {
  const event = new Event('deviceorientation');
  Object.assign(event, { alpha: 0, beta, gamma });
  window.dispatchEvent(event);
}

function pointer(target: Element, type: string, pointerId: number): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { pointerId, clientX: 20, clientY: 20, button: 0 });
  target.dispatchEvent(event);
}

function setupTilt(options: TiltControlOptions = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  const input = createTiltControls(container, {
    smoothingAlpha: 1,
    screenAngle: 90,
    ...options,
  });
  const recenterBtn = container.querySelector<HTMLButtonElement>('.betjrains-tilt-recenter');
  const throttleBtn = container.querySelector<HTMLButtonElement>('.betjrains-tilt-throttle');
  if (!recenterBtn || !throttleBtn) {
    throw new Error('Tilt kontrole nisu kreirane.');
  }
  return { container, input, recenterBtn, throttleBtn };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('computeScreenTiltAngles', () => {
  it('avoids gimbal-flip jump when tilting past vertical in landscape 90°', () => {
    const beforeVertical = computeScreenTiltAngles(0, 85, 90);
    const pastVertical = computeScreenTiltAngles(180, -85, 90);

    expect(beforeVertical.pitchDeg).toBeCloseTo(85, 1);
    expect(pastVertical.pitchDeg).toBeCloseTo(95, 1);
    expect(Math.abs(beforeVertical.rollDeg)).toBeLessThan(0.5);
    expect(Math.abs(pastVertical.rollDeg)).toBeLessThan(0.5);
  });
});

describe('createTiltControls', () => {
  it('auto-calibrates neutral on first orientation event and respects dead zone', () => {
    const { input } = setupTilt({ screenAngle: 90 });
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });

    // Landscape 90° comfortable holding angle: beta=0 (level), gamma=55 (tilted toward user)
    emitOrientation(55, 0);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });

    // Small wobble inside ±11° dead zone stays neutral
    emitOrientation(61, 6);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });

    input.destroy();
  });

  it('maps left/right and up/down tilt in landscape 90° (including diagonals)', () => {
    const { input } = setupTilt({ screenAngle: 90 });
    emitOrientation(55, 0); // neutral

    // Tilt right (beta +20) + nose up (gamma 73)
    emitOrientation(73, 20);
    expect(input.read()).toEqual({ dx: 1, dy: 1, throttle: 0 });

    // Tilt left (beta -20) + nose down (gamma 35)
    emitOrientation(35, -20);
    expect(input.read()).toEqual({ dx: -1, dy: -1, throttle: 0 });

    // Return to neutral
    emitOrientation(55, 0);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });

    input.destroy();
  });

  it('maps left/right and up/down tilt symmetrically in landscape 270°', () => {
    const { input } = setupTilt({ screenAngle: 270 });
    emitOrientation(-55, 0); // neutral

    // In 270° (earpiece on right): tilt right = beta -20, nose up = gamma -73
    emitOrientation(-73, -20);
    expect(input.read()).toEqual({ dx: 1, dy: 1, throttle: 0 });

    // Tilt left = beta +20, nose down = gamma -35
    emitOrientation(-35, 20);
    expect(input.read()).toEqual({ dx: -1, dy: -1, throttle: 0 });

    input.destroy();
  });

  it('also works cleanly in portrait 0° orientation', () => {
    const { input } = setupTilt({ screenAngle: 0 });
    emitOrientation(0, 55); // neutral

    emitOrientation(25, 72);
    expect(input.read()).toEqual({ dx: 1, dy: 1, throttle: 0 });

    emitOrientation(-25, 38);
    expect(input.read()).toEqual({ dx: -1, dy: -1, throttle: 0 });

    input.destroy();
  });

  it('applies hysteresis to prevent jitter near the dead-zone edge', () => {
    const { input } = setupTilt({ screenAngle: 90, deadZoneDeg: 12, hysteresisDeg: 4 });
    emitOrientation(50, 0); // calibrate

    // Enter right at +15°
    emitOrientation(50, 15);
    expect(input.read().dx).toBe(1);

    // Wobble back to +10° (still above release zone 8°) -> holds +1
    emitOrientation(50, 10);
    expect(input.read().dx).toBe(1);

    // Drop to +6° (below 8°) -> returns to 0
    emitOrientation(50, 6);
    expect(input.read().dx).toBe(0);

    input.destroy();
  });

  it('uses hold-to-accelerate GAS button independently of tilt steering', () => {
    const { input, throttleBtn } = setupTilt({ screenAngle: 90 });
    emitOrientation(55, 0);
    emitOrientation(55, 20); // tilting right

    pointer(throttleBtn, 'pointerdown', 11);
    expect(input.read()).toEqual({ dx: 1, dy: 0, throttle: 1 });
    expect(throttleBtn.getAttribute('aria-pressed')).toBe('true');

    // Extra pointer while already held is ignored
    pointer(throttleBtn, 'pointerdown', 12);
    pointer(throttleBtn, 'pointerup', 12);
    expect(input.read().throttle).toBe(1);

    // Releasing original pointer drops throttle to 0 while keeping tilt steering
    pointer(throttleBtn, 'pointerup', 11);
    expect(input.read()).toEqual({ dx: 1, dy: 0, throttle: 0 });
    expect(throttleBtn.getAttribute('aria-pressed')).toBe('false');

    input.destroy();
  });

  it('recenter button zeroes neutral to the current holding angle', () => {
    const { input, recenterBtn } = setupTilt({ screenAngle: 90 });
    emitOrientation(50, 0);

    emitOrientation(70, 20);
    expect(input.read()).toEqual({ dx: 1, dy: 1, throttle: 0 });

    recenterBtn.click();
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });

    emitOrientation(70, 20);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });

    emitOrientation(50, 0);
    expect(input.read()).toEqual({ dx: -1, dy: -1, throttle: 0 });

    input.destroy();
  });

  it('recalibrates automatically when the device orientation angle changes', () => {
    let angle: ScreenAngle = 0;
    const { input } = setupTilt({ screenAngle: () => angle });

    emitOrientation(0, 55);
    emitOrientation(25, 55);
    expect(input.read().dx).toBe(1);

    // User rotates phone to landscape 90°
    angle = 90;
    window.dispatchEvent(new Event('orientationchange'));
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });

    // First reading in landscape becomes the new neutral
    emitOrientation(55, 0);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });

    emitOrientation(55, -22);
    expect(input.read().dx).toBe(-1);

    input.destroy();
  });

  it('uses landscape 90° axes automatically when OS portrait lock keeps angle at 0 in tilt-landscape-mode', () => {
    document.body.classList.add('tilt-landscape-mode');
    const origWidth = window.innerWidth;
    const origHeight = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });

    const container = document.createElement('div');
    document.body.append(container);
    const input = createTiltControls(container, { smoothingAlpha: 1 });

    try {
      // Holding phone horizontally (earpiece left) while OS portrait lock keeps angle === 0
      emitOrientation(55, 0);
      emitOrientation(73, 20);
      expect(input.read()).toEqual({ dx: 1, dy: 1, throttle: 0 });
    } finally {
      input.destroy();
      document.body.classList.remove('tilt-landscape-mode');
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origWidth });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origHeight });
    }
  });

  it('cleans up DOM, detaches listeners, resets values, and never throws on destroy', () => {
    const { container, input, throttleBtn } = setupTilt({ screenAngle: 90 });
    emitOrientation(55, 0);
    emitOrientation(75, 22);
    pointer(throttleBtn, 'pointerdown', 7);

    Object.assign(throttleBtn, {
      releasePointerCapture: () => {
        throw new DOMException('No active pointer', 'NotFoundError');
      },
    });

    expect(() => input.destroy()).not.toThrow();
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
    expect(container.querySelector('.betjrains-tilt-controls')).toBeNull();

    // Events after destroy must be ignored
    emitOrientation(80, 30);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
  });
});

describe('requestMotionPermissions', () => {
  it('requests iOS DeviceOrientationEvent permission when present', async () => {
    const origOrient = (window as unknown as Record<string, unknown>).DeviceOrientationEvent;
    const reqOrient = vi.fn().mockResolvedValue('granted');

    Object.defineProperty(window, 'DeviceOrientationEvent', {
      configurable: true,
      value: { requestPermission: reqOrient },
    });

    try {
      expect(await requestMotionPermissions()).toBe('granted');
      expect(reqOrient).toHaveBeenCalledOnce();

      reqOrient.mockResolvedValueOnce('denied');
      expect(await requestMotionPermissions()).toBe('denied');
    } finally {
      Object.defineProperty(window, 'DeviceOrientationEvent', {
        configurable: true,
        value: origOrient,
      });
    }
  });
});
