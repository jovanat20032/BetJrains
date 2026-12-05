import { afterEach, describe, expect, it, vi } from 'vitest';
import { createKeyboardInput, createTouchControls } from './index';

function pointer(target: Element, type: string, pointerId: number, clientX = 0, clientY = 0): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { pointerId, clientX, clientY, button: 0 });
  target.dispatchEvent(event);
}

function setupTouchInput(): { input: ReturnType<typeof createTouchControls>; joystick: HTMLElement; throttle: HTMLButtonElement } {
  const container = document.createElement('div');
  document.body.append(container);
  const input = createTouchControls(container);
  const joystick = container.querySelector<HTMLElement>('.betjrains-joystick');
  const throttle = container.querySelector<HTMLButtonElement>('.betjrains-throttle');
  if (!joystick || !throttle) {
    throw new Error('Touch kontrole nisu kreirane.');
  }

  vi.spyOn(joystick, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    right: 200,
    bottom: 200,
    width: 200,
    height: 200,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);

  return { input, joystick, throttle };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('createTouchControls', () => {
  it.each([
    ['right', 200, 100, 1, 0],
    ['up-right', 171, 29, 1, 1],
    ['up', 100, 0, 0, 1],
    ['up-left', 29, 29, -1, 1],
    ['left', 0, 100, -1, 0],
    ['down-left', 29, 171, -1, -1],
    ['down', 100, 200, 0, -1],
    ['down-right', 171, 171, 1, -1],
  ])('maps the %s sector', (_name, clientX, clientY, dx, dy) => {
    const { input, joystick } = setupTouchInput();
    pointer(joystick, 'pointerdown', 1, Number(clientX), Number(clientY));
    expect(input.read()).toEqual({ dx, dy, throttle: 0 });
  });

  it('keeps the direction neutral inside the dead zone', () => {
    const { input, joystick } = setupTouchInput();
    pointer(joystick, 'pointerdown', 1, 120, 100);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
  });

  it('tracks a joystick and throttle pointer independently', () => {
    const { input, joystick, throttle } = setupTouchInput();
    pointer(joystick, 'pointerdown', 11, 200, 100);
    pointer(throttle, 'pointerdown', 22);
    expect(input.read()).toEqual({ dx: 1, dy: 0, throttle: 1 });

    pointer(joystick, 'pointerup', 11);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 1 });
    pointer(throttle, 'pointerup', 22);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
  });

  it('ignores extra pointers on an already-owned control', () => {
    const { input, joystick, throttle } = setupTouchInput();
    pointer(joystick, 'pointerdown', 1, 200, 100);
    pointer(joystick, 'pointerdown', 2, 0, 100);
    pointer(throttle, 'pointerdown', 3);
    pointer(throttle, 'pointerdown', 4);
    expect(input.read()).toEqual({ dx: 1, dy: 0, throttle: 1 });
  });

  it('resets values and removes its DOM when destroyed', () => {
    const { input, joystick, throttle } = setupTouchInput();
    const container = joystick.parentElement?.parentElement;
    pointer(joystick, 'pointerdown', 1, 200, 100);
    pointer(throttle, 'pointerdown', 2);

    input.destroy();

    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
    expect(container?.querySelector('.betjrains-controls')).toBeNull();
    pointer(joystick, 'pointerdown', 3, 0, 100);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
  });

  it('destroy does not throw when a held pointer is no longer active (finish line must not abort results)', () => {
    const { input, joystick, throttle } = setupTouchInput();
    pointer(joystick, 'pointerdown', 1, 200, 100);
    pointer(throttle, 'pointerdown', 2);
    const gone = () => {
      throw new DOMException('No active pointer with the given id is found.', 'NotFoundError');
    };
    Object.assign(joystick, { releasePointerCapture: gone });
    Object.assign(throttle, { releasePointerCapture: gone });

    expect(() => input.destroy()).not.toThrow();
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
  });
});

describe('createKeyboardInput', () => {
  it('supports diagonal arrows and hold-to-throttle keys', () => {
    const input = createKeyboardInput();
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft' }));
    expect(input.read()).toEqual({ dx: 1, dy: 1, throttle: 1 });

    document.dispatchEvent(new KeyboardEvent('keyup', { code: 'ShiftLeft' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
    expect(input.read()).toEqual({ dx: 1, dy: 1, throttle: 1 });

    document.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowUp' }));
    document.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight' }));
    document.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
    input.destroy();
  });

  it('clamps opposing directions and clears held keys when destroyed', () => {
    const input = createKeyboardInput();
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftRight' }));
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 1 });

    input.destroy();
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
  });
});