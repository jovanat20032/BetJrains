import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createTiltControls,
  requestMotionPermissions,
  type TiltControlOptions,
} from './tilt';

function emitOrientation(gamma: number | null, beta: number | null): void {
  const event = new Event('deviceorientation');
  Object.assign(event, { alpha: 0, beta, gamma });
  window.dispatchEvent(event);
}

function emitMotion(
  z: number | null,
  inclZ: number | null = null,
): void {
  const event = new Event('devicemotion');
  Object.assign(event, {
    acceleration: { x: 0, y: 0, z },
    accelerationIncludingGravity: inclZ === null ? null : { x: 0, y: 0, z: inclZ },
  });
  window.dispatchEvent(event);
}

function pointer(target: Element, type: string, pointerId: number, clientY = 0): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { pointerId, clientX: 20, clientY, button: 0 });
  target.dispatchEvent(event);
}

function setupTilt(options: TiltControlOptions = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  const input = createTiltControls(container, {
    smoothingAlpha: 1,
    invertZ: false,
    ...options,
  });
  const recenterBtn = container.querySelector<HTMLButtonElement>('.betjrains-tilt-recenter');
  const speedBar = container.querySelector<HTMLElement>('.betjrains-tilt-speed');
  if (!recenterBtn || !speedBar) {
    throw new Error('Tilt kontrole nisu kreirane.');
  }
  return { container, input, recenterBtn, speedBar };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('createTiltControls', () => {
  it('auto-calibrates neutral on first orientation event and respects dead zone', () => {
    const { input } = setupTilt();
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0.5 });

    // Neutral holding pose: gamma=2, beta=55
    emitOrientation(2, 55);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0.5 });

    // Small wobble inside ±11° dead zone stays neutral
    emitOrientation(10, 62);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0.5 });

    input.destroy();
  });

  it('maps left/right roll (gamma) and up/down pitch (beta) including diagonals', () => {
    const { input } = setupTilt();
    emitOrientation(0, 55); // calibrate

    // Tilt right + nose up
    emitOrientation(18, 72);
    expect(input.read()).toEqual({ dx: 1, dy: 1, throttle: 0.5 });

    // Tilt left + nose down
    emitOrientation(-18, 38);
    expect(input.read()).toEqual({ dx: -1, dy: -1, throttle: 0.5 });

    // Return to neutral
    emitOrientation(0, 55);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0.5 });

    input.destroy();
  });

  it('applies hysteresis to prevent jitter near dead-zone edge', () => {
    const { input } = setupTilt({ deadZoneDeg: 12, hysteresisDeg: 4 });
    emitOrientation(0, 50); // calibrate

    // Enter right at +13°
    emitOrientation(13, 50);
    expect(input.read().dx).toBe(1);

    // Wobble down to +10° (still above release zone 8°) -> stays +1
    emitOrientation(10, 50);
    expect(input.read().dx).toBe(1);

    // Drop to +7° (below 8°) -> returns to 0
    emitOrientation(7, 50);
    expect(input.read().dx).toBe(0);

    input.destroy();
  });

  it('speeds up on pull (+Z) and slows down on push (-Z) with stop-bounce refractory guard', () => {
    let clock = 1000;
    const { input } = setupTilt({ now: () => clock, impulseCooldownMs: 340 });

    // Pull toward user -> 0.5 -> 1.0
    emitMotion(4.2);
    expect(input.read().throttle).toBe(1);

    // Opposite deceleration bounce 120 ms later must be ignored!
    clock += 120;
    emitMotion(-4.5);
    expect(input.read().throttle).toBe(1);

    // Intentional push after cooldown -> 1.0 -> 0.5
    clock += 300;
    emitMotion(-3.8);
    expect(input.read().throttle).toBe(0.5);

    // Second intentional push after cooldown -> 0.5 -> 0.0
    clock += 400;
    emitMotion(-3.8);
    expect(input.read().throttle).toBe(0);

    // Clamped at 0
    clock += 400;
    emitMotion(-3.8);
    expect(input.read().throttle).toBe(0);

    input.destroy();
  });

  it('inverts Z acceleration sign on iOS WebKit when invertZ is enabled', () => {
    let clock = 1000;
    const { input } = setupTilt({ invertZ: true, now: () => clock });

    // On iOS, pulling toward user reports negative Z -> should speed up!
    emitMotion(-4.0);
    expect(input.read().throttle).toBe(1);

    clock += 500;
    // On iOS, pushing away reports positive Z -> should slow down!
    emitMotion(4.0);
    expect(input.read().throttle).toBe(0.5);

    input.destroy();
  });

  it('falls back to high-pass filtered accelerationIncludingGravity when linear acceleration is null', () => {
    let clock = 1000;
    const { input } = setupTilt({ now: () => clock });

    // Seed baseline gravity estimate
    emitMotion(null, 5.0);
    expect(input.read().throttle).toBe(0.5);

    // Sharp pull spike above baseline gravity
    clock += 500;
    emitMotion(null, 9.5);
    expect(input.read().throttle).toBe(1);

    input.destroy();
  });

  it('recenter button zeroes neutral to the current holding angle', () => {
    const { input, recenterBtn } = setupTilt();
    emitOrientation(0, 50);

    emitOrientation(20, 70);
    expect(input.read()).toEqual({ dx: 1, dy: 1, throttle: 0.5 });

    // User taps Centriraj while holding phone at (20, 70)
    recenterBtn.click();
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0.5 });

    // Same angle stays neutral
    emitOrientation(20, 70);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0.5 });

    // Returning to (0, 50) now reads left + down relative to new neutral
    emitOrientation(0, 50);
    expect(input.read()).toEqual({ dx: -1, dy: -1, throttle: 0.5 });

    input.destroy();
  });

  it('supports touch fallback on the vertical speed bar', () => {
    const { input, speedBar } = setupTilt();
    vi.spyOn(speedBar, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 60,
      bottom: 200,
      width: 60,
      height: 200,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);

    // Tap near top -> ~1.0
    pointer(speedBar, 'pointerdown', 1, 0);
    expect(input.read().throttle).toBe(1);

    // Drag to bottom -> 0.0
    pointer(speedBar, 'pointermove', 1, 200);
    expect(input.read().throttle).toBe(0);

    pointer(speedBar, 'pointerup', 1, 200);
    expect(input.read().throttle).toBe(0);

    input.destroy();
  });

  it('cleans up DOM, detaches listeners, resets values, and never throws on destroy', () => {
    let clock = 1000;
    const { container, input, speedBar } = setupTilt({ now: () => clock });
    emitOrientation(0, 55);
    emitOrientation(20, 75);
    pointer(speedBar, 'pointerdown', 7, 10);

    Object.assign(speedBar, {
      releasePointerCapture: () => {
        throw new DOMException('No active pointer', 'NotFoundError');
      },
    });

    expect(() => input.destroy()).not.toThrow();
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
    expect(container.querySelector('.betjrains-tilt-controls')).toBeNull();

    // Events after destroy must be ignored
    clock += 1000;
    emitOrientation(30, 85);
    emitMotion(5);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
  });
});

describe('requestMotionPermissions', () => {
  it('requests iOS orientation + motion permissions when present', async () => {
    const origOrient = (window as unknown as Record<string, unknown>).DeviceOrientationEvent;
    const origMotion = (window as unknown as Record<string, unknown>).DeviceMotionEvent;
    const reqOrient = vi.fn().mockResolvedValue('granted');
    const reqMotion = vi.fn().mockResolvedValue('granted');

    Object.defineProperty(window, 'DeviceOrientationEvent', {
      configurable: true,
      value: { requestPermission: reqOrient },
    });
    Object.defineProperty(window, 'DeviceMotionEvent', {
      configurable: true,
      value: { requestPermission: reqMotion },
    });

    try {
      const result = await requestMotionPermissions();
      expect(result).toBe('granted');
      expect(reqOrient).toHaveBeenCalledOnce();
      expect(reqMotion).toHaveBeenCalledOnce();

      reqOrient.mockResolvedValueOnce('denied');
      expect(await requestMotionPermissions()).toBe('denied');
    } finally {
      Object.defineProperty(window, 'DeviceOrientationEvent', {
        configurable: true,
        value: origOrient,
      });
      Object.defineProperty(window, 'DeviceMotionEvent', {
        configurable: true,
        value: origMotion,
      });
    }
  });
});
