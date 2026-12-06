import type { Dir, InputSource, RaceInput } from '../../shared/types';

export type MotionPermissionResult = 'granted' | 'denied' | 'unsupported';
export type ScreenAngle = 0 | 90 | 180 | 270;

export interface TiltControlOptions {
  /** Minimum tilt angle (degrees from neutral) to trigger left/right or up/down. */
  deadZoneDeg?: number;
  /** Hysteresis margin (degrees) before returning to neutral to prevent flicker. */
  hysteresisDeg?: number;
  /** Exponential smoothing factor for orientation angles in (0, 1]. Higher = snappier. */
  smoothingAlpha?: number;
  /** Override screen orientation angle (mainly for tests and desktop simulation). */
  screenAngle?: ScreenAngle | (() => ScreenAngle);
}

interface PermissionAwareSensorCtor {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

const DEFAULT_DEAD_ZONE_DEG = 11;
const DEFAULT_HYSTERESIS_DEG = 3;
const DEFAULT_SMOOTHING_ALPHA = 0.35;
const MAX_VISUAL_TILT_DEG = 32;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeAngleDelta(current: number, baseline: number): number {
  let diff = current - baseline;
  while (diff > 180) diff -= 360;
  while (diff < -180) diff += 360;
  return diff;
}

function updateAxisDir(current: Dir, delta: number, deadZone: number, releaseZone: number): Dir {
  if (current === 1) {
    if (delta <= -deadZone) return -1;
    return delta <= releaseZone ? 0 : 1;
  }
  if (current === -1) {
    if (delta >= deadZone) return 1;
    return delta >= -releaseZone ? 0 : -1;
  }
  if (delta >= deadZone) return 1;
  if (delta <= -deadZone) return -1;
  return 0;
}

function normalizeScreenAngle(raw: number): ScreenAngle {
  const normalized = ((Math.round(raw / 90) * 90) % 360 + 360) % 360;
  if (normalized === 90 || normalized === 180 || normalized === 270) {
    return normalized;
  }
  return 0;
}

export function getScreenOrientationAngle(): ScreenAngle {
  if (typeof window === 'undefined') return 0;
  const modernAngle = window.screen?.orientation?.angle;
  if (typeof modernAngle === 'number' && Number.isFinite(modernAngle)) {
    return normalizeScreenAngle(modernAngle);
  }
  const legacyAngle = (window as unknown as { orientation?: number }).orientation;
  if (typeof legacyAngle === 'number' && Number.isFinite(legacyAngle)) {
    return normalizeScreenAngle(legacyAngle);
  }
  return 0;
}

function isCssRotatedLandscape(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (!document.body.classList.contains('tilt-landscape-mode')) return false;
  if (typeof window.matchMedia === 'function') {
    if (window.matchMedia('(orientation: portrait) and (pointer: coarse)').matches) {
      return true;
    }
  }
  return window.innerHeight > window.innerWidth;
}

/**
 * Converts W3C DeviceOrientation `(beta, gamma)` into gimbal-lock-free screen-relative
 * `rollDeg` (tilt right = +, tilt left = -) and `pitchDeg` (tilt top up toward user = +, down = -)
 * for any screen orientation (portrait 0°/180° or landscape 90°/270°).
 */
export function computeScreenTiltAngles(
  betaDeg: number,
  gammaDeg: number,
  screenAngle: ScreenAngle,
): { rollDeg: number; pitchDeg: number } {
  // In portrait, use direct unattenuated gamma (left/right) and beta (up/down)
  if (screenAngle === 0) {
    return { rollDeg: gammaDeg, pitchDeg: betaDeg };
  }
  if (screenAngle === 180) {
    return { rollDeg: -gammaDeg, pitchDeg: -betaDeg };
  }

  // In landscape (90° / 270°), project world-UP into screen coordinates so both steering-wheel roll
  // and nose up/down pitch stay unattenuated and free of ±90° gimbal-flip jumps.
  const b = betaDeg * DEG_TO_RAD;
  const g = gammaDeg * DEG_TO_RAD;

  const ux = -Math.sin(g) * Math.cos(b);
  const uy = Math.sin(b);
  const uz = Math.cos(g) * Math.cos(b);

  // Landscape 90° (CCW, earpiece left): screen right = -Y, screen up = -X
  // Landscape 270° (CW, earpiece right): screen right = +Y, screen up = +X
  const sx = screenAngle === 90 ? -uy : uy;
  const sy = screenAngle === 90 ? -ux : ux;
  const sz = uz;

  const rollDeg = Math.atan2(-sx, Math.hypot(sy, sz)) * RAD_TO_DEG;
  const pitchDeg = Math.atan2(sy, sz) * RAD_TO_DEG;
  return { rollDeg, pitchDeg };
}

export function isMotionControlSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'DeviceOrientationEvent' in window;
}

/**
 * Requests iOS 13+ orientation sensor permission when required.
 * Must be called directly inside a user tap/click handler.
 */
export async function requestMotionPermissions(): Promise<MotionPermissionResult> {
  if (!isMotionControlSupported()) {
    return 'unsupported';
  }

  const orientCtor = (window as unknown as { DeviceOrientationEvent?: PermissionAwareSensorCtor })
    .DeviceOrientationEvent;

  try {
    if (typeof orientCtor?.requestPermission === 'function') {
      const state = await orientCtor.requestPermission();
      if (state !== 'granted') return 'denied';
    }
    return 'granted';
  } catch {
    return 'denied';
  }
}

export function createTiltControls(
  container: HTMLElement,
  options: TiltControlOptions = {},
): InputSource {
  const deadZoneDeg = options.deadZoneDeg ?? DEFAULT_DEAD_ZONE_DEG;
  const hysteresisDeg = Math.min(options.hysteresisDeg ?? DEFAULT_HYSTERESIS_DEG, deadZoneDeg * 0.6);
  const releaseZoneDeg = Math.max(0, deadZoneDeg - hysteresisDeg);
  const smoothingAlpha = clamp(options.smoothingAlpha ?? DEFAULT_SMOOTHING_ALPHA, 0.05, 1);
  const readScreenAngle = (): ScreenAngle => {
    if (typeof options.screenAngle === 'function') return options.screenAngle();
    if (options.screenAngle !== undefined) return options.screenAngle;
    const nativeAngle = getScreenOrientationAngle();
    // When OS portrait lock is ON, CSS rotates the UI 90° CW so the player holds the phone 90° CCW (earpiece left).
    if (nativeAngle === 0 && isCssRotatedLandscape()) {
      return 90;
    }
    return nativeAngle;
  };

  const previousPosition = container.style.position;
  if (window.getComputedStyle(container).position === 'static') {
    container.style.position = 'relative';
  }

  // Translucent tilt HUD (left: horizon indicator + Centriraj, right: classic hold GAS button)
  const controls = document.createElement('div');
  controls.className = 'betjrains-controls betjrains-tilt-controls';

  const leftCluster = document.createElement('div');
  leftCluster.className = 'betjrains-tilt-left';

  const horizon = document.createElement('div');
  horizon.className = 'betjrains-tilt-horizon';
  horizon.setAttribute('aria-hidden', 'true');

  const deadZoneRing = document.createElement('div');
  deadZoneRing.className = 'betjrains-tilt-horizon__deadzone';

  const dot = document.createElement('div');
  dot.className = 'betjrains-tilt-horizon__dot';

  horizon.append(deadZoneRing, dot);

  const recenterBtn = document.createElement('button');
  recenterBtn.type = 'button';
  recenterBtn.className = 'betjrains-tilt-recenter';
  recenterBtn.textContent = 'Centriraj';
  recenterBtn.setAttribute('aria-label', 'Centriraj ugao telefona');

  leftCluster.append(horizon, recenterBtn);

  const throttleButton = document.createElement('button');
  throttleButton.className = 'betjrains-throttle betjrains-tilt-throttle';
  throttleButton.type = 'button';
  throttleButton.textContent = 'GAS';
  throttleButton.setAttribute('aria-label', 'Drži za gas');
  throttleButton.setAttribute('aria-pressed', 'false');

  controls.append(leftCluster, throttleButton);
  container.append(controls);

  let dx: Dir = 0;
  let dy: Dir = 0;
  let throttle = 0;

  let baselineRoll: number | null = null;
  let baselinePitch: number | null = null;
  let lastRoll: number | null = null;
  let lastPitch: number | null = null;
  let smoothRollDelta = 0;
  let smoothPitchDelta = 0;
  let lastAngle: ScreenAngle = readScreenAngle();

  let throttlePointerId: number | null = null;
  let destroyed = false;

  const updateHorizonUi = (rollDelta: number, pitchDelta: number) => {
    const nx = clamp(rollDelta / MAX_VISUAL_TILT_DEG, -1, 1);
    const ny = clamp(pitchDelta / MAX_VISUAL_TILT_DEG, -1, 1);
    dot.style.left = `${50 + nx * 36}%`;
    dot.style.top = `${50 - ny * 36}%`;
    horizon.classList.toggle('betjrains-tilt-horizon--active', dx !== 0 || dy !== 0);
  };

  const resetCalibration = (useCurrentPose: boolean) => {
    baselineRoll = useCurrentPose ? lastRoll : null;
    baselinePitch = useCurrentPose ? lastPitch : null;
    smoothRollDelta = 0;
    smoothPitchDelta = 0;
    dx = 0;
    dy = 0;
    updateHorizonUi(0, 0);
  };

  const onDeviceOrientation = (event: DeviceOrientationEvent) => {
    if (destroyed) return;
    const { gamma, beta } = event;
    if (typeof gamma !== 'number' || !Number.isFinite(gamma)) return;
    if (typeof beta !== 'number' || !Number.isFinite(beta)) return;

    const currentAngle = readScreenAngle();
    if (currentAngle !== lastAngle) {
      lastAngle = currentAngle;
      baselineRoll = null;
      baselinePitch = null;
    }

    const { rollDeg, pitchDeg } = computeScreenTiltAngles(beta, gamma, currentAngle);
    lastRoll = rollDeg;
    lastPitch = pitchDeg;

    if (baselineRoll === null || baselinePitch === null) {
      baselineRoll = rollDeg;
      baselinePitch = pitchDeg;
      smoothRollDelta = 0;
      smoothPitchDelta = 0;
      dx = 0;
      dy = 0;
      updateHorizonUi(0, 0);
      return;
    }

    const rawRollDelta = normalizeAngleDelta(rollDeg, baselineRoll);
    const rawPitchDelta = normalizeAngleDelta(pitchDeg, baselinePitch);

    smoothRollDelta += (rawRollDelta - smoothRollDelta) * smoothingAlpha;
    smoothPitchDelta += (rawPitchDelta - smoothPitchDelta) * smoothingAlpha;

    dx = updateAxisDir(dx, smoothRollDelta, deadZoneDeg, releaseZoneDeg);
    dy = updateAxisDir(dy, smoothPitchDelta, deadZoneDeg, releaseZoneDeg);

    updateHorizonUi(smoothRollDelta, smoothPitchDelta);
  };

  const onOrientationChange = () => {
    if (destroyed) return;
    lastAngle = readScreenAngle();
    resetCalibration(false);
  };

  const onThrottleDown = (event: PointerEvent) => {
    if (throttlePointerId !== null || event.button !== 0) return;
    event.preventDefault();
    throttlePointerId = event.pointerId;
    throttle = 1;
    throttleButton.setAttribute('aria-pressed', 'true');
    if (typeof throttleButton.setPointerCapture === 'function') {
      throttleButton.setPointerCapture(event.pointerId);
    }
  };

  const resetThrottle = (pointerId: number) => {
    if (pointerId !== throttlePointerId) return;
    throttlePointerId = null;
    throttle = 0;
    throttleButton.setAttribute('aria-pressed', 'false');
  };

  const onThrottleUp = (event: PointerEvent) => resetThrottle(event.pointerId);

  const onRecenterClick = (event: MouseEvent) => {
    event.preventDefault();
    resetCalibration(true);
  };

  window.addEventListener('deviceorientation', onDeviceOrientation);
  window.addEventListener('orientationchange', onOrientationChange);
  window.screen?.orientation?.addEventListener?.('change', onOrientationChange);
  recenterBtn.addEventListener('click', onRecenterClick);
  throttleButton.addEventListener('pointerdown', onThrottleDown);
  throttleButton.addEventListener('pointerup', onThrottleUp);
  throttleButton.addEventListener('pointercancel', onThrottleUp);
  throttleButton.addEventListener('lostpointercapture', onThrottleUp);

  updateHorizonUi(0, 0);

  return {
    read: (): RaceInput => ({ dx, dy, throttle }),
    destroy: () => {
      if (destroyed) return;
      destroyed = true;

      if (throttlePointerId !== null && typeof throttleButton.releasePointerCapture === 'function') {
        try {
          throttleButton.releasePointerCapture(throttlePointerId);
        } catch {
          /* pointer already gone */
        }
      }

      window.removeEventListener('deviceorientation', onDeviceOrientation);
      window.removeEventListener('orientationchange', onOrientationChange);
      window.screen?.orientation?.removeEventListener?.('change', onOrientationChange);
      recenterBtn.removeEventListener('click', onRecenterClick);
      throttleButton.removeEventListener('pointerdown', onThrottleDown);
      throttleButton.removeEventListener('pointerup', onThrottleUp);
      throttleButton.removeEventListener('pointercancel', onThrottleUp);
      throttleButton.removeEventListener('lostpointercapture', onThrottleUp);

      controls.remove();
      container.style.position = previousPosition;
      throttlePointerId = null;
      dx = 0;
      dy = 0;
      throttle = 0;
    },
  };
}
