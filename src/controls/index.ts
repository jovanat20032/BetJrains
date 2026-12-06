import type { InputSource, RaceInput } from '../../shared/types';

const JOYSTICK_ACTIVATION_DEAD_ZONE = 0.3;
const JOYSTICK_RELEASE_DEAD_ZONE = 0.22;
const DIRECTIONS: RaceInput[] = [
  { dx: 1, dy: 0, throttle: 0 },
  { dx: 1, dy: 1, throttle: 0 },
  { dx: 0, dy: 1, throttle: 0 },
  { dx: -1, dy: 1, throttle: 0 },
  { dx: -1, dy: 0, throttle: 0 },
  { dx: -1, dy: -1, throttle: 0 },
  { dx: 0, dy: -1, throttle: 0 },
  { dx: 1, dy: -1, throttle: 0 },
];
const NEUTRAL_INPUT: RaceInput = { dx: 0, dy: 0, throttle: 0 };

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function isJoystickActive(magnitude: number, wasActive: boolean): boolean {
  return wasActive ? magnitude >= JOYSTICK_RELEASE_DEAD_ZONE : magnitude > JOYSTICK_ACTIVATION_DEAD_ZONE;
}

function getBrowserGamepads(): ArrayLike<Gamepad | null> {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return [];
  return navigator.getGamepads();
}

export interface GamepadStatus {
  supported: boolean;
  connected: boolean;
  accessError: boolean;
  controllerName: string | null;
}

export function getGamepadStatus(): GamepadStatus {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return { supported: false, connected: false, accessError: false, controllerName: null };
  }

  try {
    const gamepads = navigator.getGamepads();
    for (let i = 0; i < gamepads.length; i++) {
      const gamepad = gamepads[i];
      if (gamepad?.connected) {
        return { supported: true, connected: true, accessError: false, controllerName: gamepad.id || null };
      }
    }
    return { supported: true, connected: false, accessError: false, controllerName: null };
  } catch {
    return { supported: true, connected: false, accessError: true, controllerName: null };
  }
}

export function createTouchControls(container: HTMLElement): InputSource {
  const previousPosition = container.style.position;
  if (window.getComputedStyle(container).position === 'static') {
    container.style.position = 'relative';
  }

  const controls = document.createElement('div');
  controls.className = 'betjrains-controls';

  const joystick = document.createElement('div');
  joystick.className = 'betjrains-joystick';
  joystick.setAttribute('role', 'group');
  joystick.setAttribute('aria-label', 'Smer kretanja');

  const stick = document.createElement('div');
  stick.className = 'betjrains-joystick__stick';
  joystick.append(stick);

  const throttleButton = document.createElement('button');
  throttleButton.className = 'betjrains-throttle';
  throttleButton.type = 'button';
  throttleButton.textContent = 'GAS';
  throttleButton.setAttribute('aria-label', 'Drži za gas');
  throttleButton.setAttribute('aria-pressed', 'false');

  controls.append(joystick, throttleButton);
  container.append(controls);

  let dx: RaceInput['dx'] = 0;
  let dy: RaceInput['dy'] = 0;
  let throttle = 0;
  let joystickActive = false;
  let joystickPointerId: number | null = null;
  let throttlePointerId: number | null = null;

  const positionStick = (x: number, y: number) => {
    stick.style.left = `${50 + x * 35}%`;
    stick.style.top = `${50 - y * 35}%`;
  };

  const updateJoystick = (event: PointerEvent) => {
    const bounds = joystick.getBoundingClientRect();
    const radius = Math.min(bounds.width, bounds.height) / 2;
    if (radius === 0) {
      joystickActive = false;
      dx = 0;
      dy = 0;
      positionStick(0, 0);
      return;
    }

    const rawX = (event.clientX - (bounds.left + bounds.width / 2)) / radius;
    const rawY = ((bounds.top + bounds.height / 2) - event.clientY) / radius;
    const length = Math.hypot(rawX, rawY);
    const scale = length > 1 ? 1 / length : 1;
    positionStick(rawX * scale, rawY * scale);

    joystickActive = isJoystickActive(length, joystickActive);
    if (!joystickActive) {
      dx = 0;
      dy = 0;
      return;
    }

    const angle = Math.atan2(rawY, rawX);
    const sector = (Math.round(angle / (Math.PI / 4)) + DIRECTIONS.length) % DIRECTIONS.length;
    dx = DIRECTIONS[sector].dx;
    dy = DIRECTIONS[sector].dy;
  };

  const onJoystickDown = (event: PointerEvent) => {
    if (joystickPointerId !== null || event.button !== 0) {
      return;
    }

    event.preventDefault();
    joystickPointerId = event.pointerId;
    if (typeof joystick.setPointerCapture === 'function') {
      joystick.setPointerCapture(event.pointerId);
    }
    updateJoystick(event);
  };

  const onJoystickMove = (event: PointerEvent) => {
    if (event.pointerId !== joystickPointerId) {
      return;
    }

    event.preventDefault();
    updateJoystick(event);
  };

  const resetJoystick = (pointerId: number) => {
    if (pointerId !== joystickPointerId) {
      return;
    }

    joystickPointerId = null;
    joystickActive = false;
    dx = 0;
    dy = 0;
    positionStick(0, 0);
  };

  const onJoystickUp = (event: PointerEvent) => resetJoystick(event.pointerId);

  const onThrottleDown = (event: PointerEvent) => {
    if (throttlePointerId !== null || event.button !== 0) {
      return;
    }

    event.preventDefault();
    throttlePointerId = event.pointerId;
    throttle = 1;
    throttleButton.setAttribute('aria-pressed', 'true');
    if (typeof throttleButton.setPointerCapture === 'function') {
      throttleButton.setPointerCapture(event.pointerId);
    }
  };

  const resetThrottle = (pointerId: number) => {
    if (pointerId !== throttlePointerId) {
      return;
    }

    throttlePointerId = null;
    throttle = 0;
    throttleButton.setAttribute('aria-pressed', 'false');
  };

  const onThrottleUp = (event: PointerEvent) => resetThrottle(event.pointerId);

  joystick.addEventListener('pointerdown', onJoystickDown);
  joystick.addEventListener('pointermove', onJoystickMove);
  joystick.addEventListener('pointerup', onJoystickUp);
  joystick.addEventListener('pointercancel', onJoystickUp);
  joystick.addEventListener('lostpointercapture', onJoystickUp);
  throttleButton.addEventListener('pointerdown', onThrottleDown);
  throttleButton.addEventListener('pointerup', onThrottleUp);
  throttleButton.addEventListener('pointercancel', onThrottleUp);
  throttleButton.addEventListener('lostpointercapture', onThrottleUp);

  return {
    read: () => ({ dx, dy, throttle }),
    destroy: () => {
      // releasePointerCapture throws NotFoundError if the pointer is no longer active. destroy() runs at the
      // finish line, so a throw here would abort the results flow and the run would never be submitted.
      const release = (el: HTMLElement, id: number | null) => {
        if (id === null || typeof el.releasePointerCapture !== 'function') return;
        try {
          el.releasePointerCapture(id);
        } catch {
          /* pointer already gone */
        }
      };
      release(joystick, joystickPointerId);
      release(throttleButton, throttlePointerId);

      joystick.removeEventListener('pointerdown', onJoystickDown);
      joystick.removeEventListener('pointermove', onJoystickMove);
      joystick.removeEventListener('pointerup', onJoystickUp);
      joystick.removeEventListener('pointercancel', onJoystickUp);
      joystick.removeEventListener('lostpointercapture', onJoystickUp);
      throttleButton.removeEventListener('pointerdown', onThrottleDown);
      throttleButton.removeEventListener('pointerup', onThrottleUp);
      throttleButton.removeEventListener('pointercancel', onThrottleUp);
      throttleButton.removeEventListener('lostpointercapture', onThrottleUp);
      controls.remove();
      container.style.position = previousPosition;
      joystickPointerId = null;
      throttlePointerId = null;
      joystickActive = false;
      dx = 0;
      dy = 0;
      throttle = 0;
    },
  };
}

export function createKeyboardInput(): InputSource {
  const pressedKeys = new Set<string>();
  const controls = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight']);

  const onKeyDown = (event: KeyboardEvent) => {
    if (!controls.has(event.code) || event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) {
      return;
    }

    event.preventDefault();
    pressedKeys.add(event.code);
  };

  const onKeyUp = (event: KeyboardEvent) => pressedKeys.delete(event.code);
  const reset = () => pressedKeys.clear();

  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', reset);
  document.addEventListener('visibilitychange', reset);

  return {
    read: () => {
      const left = pressedKeys.has('ArrowLeft');
      const right = pressedKeys.has('ArrowRight');
      const up = pressedKeys.has('ArrowUp');
      const down = pressedKeys.has('ArrowDown');

      return {
        dx: left === right ? 0 : right ? 1 : -1,
        dy: up === down ? 0 : up ? 1 : -1,
        throttle: pressedKeys.has('Space') || pressedKeys.has('ShiftLeft') || pressedKeys.has('ShiftRight') ? 1 : 0,
      };
    },
    destroy: () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', reset);
      document.removeEventListener('visibilitychange', reset);
      reset();
    },
  };
}

export {
  computeScreenTiltAngles,
  createTiltControls,
  getScreenOrientationAngle,
  isMotionControlSupported,
  requestMotionPermissions,
  type MotionPermissionResult,
  type ScreenAngle,
  type TiltControlOptions,
} from './tilt';

export function createGamepadInput(
  getGamepads: () => ArrayLike<Gamepad | null> = getBrowserGamepads,
): InputSource {
  let focused = true;
  let joystickActive = false;
  const onBlur = () => {
    focused = false;
    joystickActive = false;
  };
  const onFocus = () => {
    focused = !document.hidden;
  };
  const onVisibilityChange = () => {
    focused = !document.hidden;
    if (!focused) joystickActive = false;
  };

  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisibilityChange);

  return {
    read: () => {
      if (!focused) {
        joystickActive = false;
        return NEUTRAL_INPUT;
      }

      let gamepad: Gamepad | undefined;
      try {
        const available = getGamepads();
        for (let i = 0; i < available.length; i++) {
          const candidate = available[i];
          if (candidate?.connected) {
            gamepad = candidate;
            break;
          }
        }
      } catch {
        joystickActive = false;
        return NEUTRAL_INPUT;
      }
      if (!gamepad) {
        joystickActive = false;
        return NEUTRAL_INPUT;
      }

      const axisX = Number.isFinite(gamepad.axes[0]) ? clamp(gamepad.axes[0], -1, 1) : 0;
      const axisY = Number.isFinite(gamepad.axes[1]) ? clamp(-gamepad.axes[1], -1, 1) : 0;
      const magnitude = Math.hypot(axisX, axisY);
      joystickActive = isJoystickActive(magnitude, joystickActive);
      let dx: RaceInput['dx'] = 0;
      let dy: RaceInput['dy'] = 0;
      if (joystickActive) {
        const angle = Math.atan2(axisY, axisX);
        const sector = (Math.round(angle / (Math.PI / 4)) + DIRECTIONS.length) % DIRECTIONS.length;
        dx = DIRECTIONS[sector].dx;
        dy = DIRECTIONS[sector].dy;
      }

      const trigger = gamepad.buttons[7];
      const triggerValue = Number.isFinite(trigger?.value) ? clamp(trigger.value, 0, 1) : 0;
      const triggerThrottle = triggerValue > 0 ? triggerValue : trigger?.pressed ? 1 : 0;
      const aButton = gamepad.buttons[0];

      return {
        dx,
        dy,
        throttle: Math.max(triggerThrottle, aButton?.pressed ? 1 : 0),
      };
    },
    destroy: () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      focused = false;
      joystickActive = false;
    },
  };
}
