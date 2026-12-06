import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGamepadInput, createKeyboardInput, createTouchControls, getGamepadStatus } from './index';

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
    pointer(joystick, 'pointerdown', 1, 129, 100);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
  });

  it('keeps the direction neutral exactly at the dead zone boundary', () => {
    const { input, joystick } = setupTouchInput();
    pointer(joystick, 'pointerdown', 1, 130, 100);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
  });

  it('tracks direction outside the dead zone', () => {
    const { input, joystick } = setupTouchInput();
    pointer(joystick, 'pointerdown', 1, 131, 100);
    expect(input.read()).toEqual({ dx: 1, dy: 0, throttle: 0 });
  });

  it('uses hysteresis when entering and leaving the dead zone', () => {
    const { input, joystick } = setupTouchInput();
    pointer(joystick, 'pointerdown', 1, 130, 100);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });

    pointer(joystick, 'pointermove', 1, 131, 100);
    expect(input.read()).toEqual({ dx: 1, dy: 0, throttle: 0 });
    pointer(joystick, 'pointermove', 1, 122, 100);
    expect(input.read()).toEqual({ dx: 1, dy: 0, throttle: 0 });
    pointer(joystick, 'pointermove', 1, 121, 100);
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

describe('createGamepadInput', () => {
  const makeGamepad = (
    axes: number[],
    buttons: Array<{ pressed: boolean; value: number }>,
    connected = true,
  ): Gamepad => ({
    axes,
    buttons: buttons as GamepadButton[],
    connected,
    index: 0,
    id: 'test-gamepad',
    mapping: 'standard',
    timestamp: 0,
    vibrationActuator: undefined,
    hapticActuators: [],
  } as unknown as Gamepad);

  const mockBrowserGamepads = (getGamepads: (() => ArrayLike<Gamepad | null>) | undefined): (() => void) => {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: getGamepads });
    return () => {
      if (previous) Object.defineProperty(navigator, 'getGamepads', previous);
      else Reflect.deleteProperty(navigator, 'getGamepads');
    };
  };

  it('reports whether the browser can see a paired controller', () => {
    let gamepads: ArrayLike<Gamepad | null> = [];
    const restore = mockBrowserGamepads(() => gamepads);
    try {
      expect(getGamepadStatus()).toEqual({
        supported: true,
        connected: false,
        accessError: false,
        controllerName: null,
      });

      gamepads = [makeGamepad([], [])];
      expect(getGamepadStatus()).toEqual({
        supported: true,
        connected: true,
        accessError: false,
        controllerName: 'test-gamepad',
      });
    } finally {
      restore();
    }
  });

  it('reports unsupported and blocked Gamepad API access', () => {
    let restore = mockBrowserGamepads(undefined);
    try {
      expect(getGamepadStatus()).toEqual({
        supported: false,
        connected: false,
        accessError: false,
        controllerName: null,
      });
    } finally {
      restore();
    }

    restore = mockBrowserGamepads(() => {
      throw new DOMException('Blocked by permissions policy.', 'SecurityError');
    });
    try {
      expect(getGamepadStatus()).toEqual({
        supported: true,
        connected: false,
        accessError: true,
        controllerName: null,
      });
    } finally {
      restore();
    }
  });

  it('maps the left stick to 8-way steering and ignores its dead zone', () => {
    let gamepad = makeGamepad([0.8, -0.8], []);
    const input = createGamepadInput(() => [gamepad]);

    expect(input.read()).toEqual({ dx: 1, dy: 1, throttle: 0 });
    gamepad = makeGamepad([0.1, 0.1], []);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
    input.destroy();
  });

  it('uses hysteresis when entering and leaving the left-stick dead zone', () => {
    let gamepad = makeGamepad([0.3, 0], []);
    const input = createGamepadInput(() => [gamepad]);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });

    gamepad = makeGamepad([0.31, 0], []);
    expect(input.read()).toEqual({ dx: 1, dy: 0, throttle: 0 });
    gamepad = makeGamepad([0.22, 0], []);
    expect(input.read()).toEqual({ dx: 1, dy: 0, throttle: 0 });
    gamepad = makeGamepad([0.21, 0], []);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
    input.destroy();
  });

  it('uses the right trigger analog value or the A button for throttle', () => {
    const triggerGamepad = makeGamepad([], [
      { pressed: false, value: 0 },
      { pressed: false, value: 0 },
      { pressed: false, value: 0 },
      { pressed: false, value: 0 },
      { pressed: false, value: 0 },
      { pressed: false, value: 0 },
      { pressed: false, value: 0 },
      { pressed: false, value: 0.65 },
    ]);
    const input = createGamepadInput(() => [triggerGamepad]);
    expect(input.read().throttle).toBe(0.65);

    const aButtonGamepad = makeGamepad([], [{ pressed: true, value: 1 }]);
    const aButtonInput = createGamepadInput(() => [aButtonGamepad]);
    expect(aButtonInput.read().throttle).toBe(1);
    input.destroy();
    aButtonInput.destroy();
  });

  it('returns neutral input when disconnected or the window is blurred, and stops after destroy', () => {
    let gamepad = makeGamepad([1, 0], [{ pressed: true, value: 1 }]);
    const input = createGamepadInput(() => [gamepad]);

    window.dispatchEvent(new Event('blur'));
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
    window.dispatchEvent(new Event('focus'));
    expect(input.read()).toEqual({ dx: 1, dy: 0, throttle: 1 });
    gamepad = makeGamepad([1, 0], [{ pressed: true, value: 1 }], false);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
    input.destroy();
    gamepad = makeGamepad([1, 0], [{ pressed: true, value: 1 }]);
    expect(input.read()).toEqual({ dx: 0, dy: 0, throttle: 0 });
  });
});