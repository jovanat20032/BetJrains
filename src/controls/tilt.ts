import type { Dir, InputSource, RaceInput } from '../../shared/types';

export type MotionPermissionResult = 'granted' | 'denied' | 'unsupported';

export interface TiltControlOptions {
  /** Minimum tilt angle (degrees from neutral) to trigger left/right or up/down. */
  deadZoneDeg?: number;
  /** Hysteresis margin (degrees) before returning to neutral to prevent flicker. */
  hysteresisDeg?: number;
  /** Exponential smoothing factor for orientation angles in (0, 1]. Higher = snappier. */
  smoothingAlpha?: number;
  /** Linear Z-axis acceleration threshold (m/s^2) to trigger a push/pull speed step. */
  impulseThreshold?: number;
  /** Refractory cooldown (ms) after a push/pull impulse to ignore arm deceleration bounce. */
  impulseCooldownMs?: number;
  /** Throttle change per push/pull gesture. */
  throttleStep?: number;
  /** Starting throttle value in [0, 1] (0.5 = balanced cruise). */
  initialThrottle?: number;
  /** Override iOS acceleration sign inversion detection (mainly for tests). */
  invertZ?: boolean;
  /** Clock provider (mainly for deterministic tests). */
  now?: () => number;
}

interface PermissionAwareSensorCtor {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

const DEFAULT_DEAD_ZONE_DEG = 11;
const DEFAULT_HYSTERESIS_DEG = 3;
const DEFAULT_SMOOTHING_ALPHA = 0.35;
const DEFAULT_IMPULSE_THRESHOLD = 2.6;
const DEFAULT_IMPULSE_COOLDOWN_MS = 340;
const DEFAULT_THROTTLE_STEP = 0.5;
const DEFAULT_INITIAL_THROTTLE = 0.5;
const MAX_VISUAL_TILT_DEG = 32;
const GRAVITY_FILTER_ALPHA = 0.85;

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

function detectIosWebKit(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  // iPadOS 13+ desktop-class Safari reports MacIntel with touch points
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

export function isMotionControlSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'DeviceOrientationEvent' in window || 'DeviceMotionEvent' in window;
}

/**
 * Requests iOS 13+ sensor permissions when required. Must be called directly inside a user tap/click handler.
 * On Android/desktop browsers without `requestPermission`, resolves to `'granted'` if sensors exist.
 */
export async function requestMotionPermissions(): Promise<MotionPermissionResult> {
  if (!isMotionControlSupported()) {
    return 'unsupported';
  }

  const orientCtor = (window as unknown as { DeviceOrientationEvent?: PermissionAwareSensorCtor })
    .DeviceOrientationEvent;
  const motionCtor = (window as unknown as { DeviceMotionEvent?: PermissionAwareSensorCtor })
    .DeviceMotionEvent;

  try {
    if (typeof orientCtor?.requestPermission === 'function') {
      const state = await orientCtor.requestPermission();
      if (state !== 'granted') return 'denied';
    }
    if (typeof motionCtor?.requestPermission === 'function') {
      const state = await motionCtor.requestPermission();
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
  const impulseThreshold = options.impulseThreshold ?? DEFAULT_IMPULSE_THRESHOLD;
  const impulseCooldownMs = options.impulseCooldownMs ?? DEFAULT_IMPULSE_COOLDOWN_MS;
  const throttleStep = options.throttleStep ?? DEFAULT_THROTTLE_STEP;
  const zSign = (options.invertZ ?? detectIosWebKit()) ? -1 : 1;
  const now = options.now ?? (() => Date.now());

  const previousPosition = container.style.position;
  if (window.getComputedStyle(container).position === 'static') {
    container.style.position = 'relative';
  }

  // Build translucent flight-yoke overlay (horizon indicator + recenter + speed gauge/touch fallback)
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

  const speedWrap = document.createElement('div');
  speedWrap.className = 'betjrains-tilt-speed-wrap';

  const speedBar = document.createElement('div');
  speedBar.className = 'betjrains-tilt-speed';
  speedBar.setAttribute('role', 'slider');
  speedBar.setAttribute('aria-label', 'Brzina aviona (povuci ka sebi za ubrzanje, gurni od sebe za usporavanje)');
  speedBar.setAttribute('aria-valuemin', '0');
  speedBar.setAttribute('aria-valuemax', '100');

  const speedFill = document.createElement('div');
  speedFill.className = 'betjrains-tilt-speed__fill';

  const speedLabel = document.createElement('span');
  speedLabel.className = 'betjrains-tilt-speed__label';

  const speedHint = document.createElement('span');
  speedHint.className = 'betjrains-tilt-speed__hint';
  speedHint.textContent = '▲ Povuci · ▼ Gurni';

  speedBar.append(speedFill, speedLabel);
  speedWrap.append(speedBar, speedHint);

  controls.append(leftCluster, speedWrap);
  container.append(controls);

  let dx: Dir = 0;
  let dy: Dir = 0;
  let throttle = clamp(options.initialThrottle ?? DEFAULT_INITIAL_THROTTLE, 0, 1);

  let baselineGamma: number | null = null;
  let baselineBeta: number | null = null;
  let lastRawGamma: number | null = null;
  let lastRawBeta: number | null = null;
  let smoothGammaDelta = 0;
  let smoothBetaDelta = 0;

  let lastImpulseAt = -Infinity;
  let gravityZEstimate: number | null = null;
  let speedPointerId: number | null = null;
  let pulseTimeoutId: number | null = null;
  let destroyed = false;

  const updateHorizonUi = (gammaDelta: number, betaDelta: number) => {
    const nx = clamp(gammaDelta / MAX_VISUAL_TILT_DEG, -1, 1);
    const ny = clamp(betaDelta / MAX_VISUAL_TILT_DEG, -1, 1);
    dot.style.left = `${50 + nx * 36}%`;
    dot.style.top = `${50 - ny * 36}%`;
    horizon.classList.toggle('betjrains-tilt-horizon--active', dx !== 0 || dy !== 0);
  };

  const updateSpeedUi = () => {
    const pct = Math.round(throttle * 100);
    speedFill.style.height = `${pct}%`;
    speedBar.setAttribute('aria-valuenow', String(pct));
    if (throttle >= 0.75) {
      speedLabel.textContent = 'BRZO';
      speedBar.dataset.level = 'fast';
    } else if (throttle <= 0.25) {
      speedLabel.textContent = 'SPORO';
      speedBar.dataset.level = 'slow';
    } else {
      speedLabel.textContent = 'SRED';
      speedBar.dataset.level = 'cruise';
    }
  };

  const pulseSpeedUi = (direction: 'up' | 'down') => {
    speedBar.classList.remove('betjrains-tilt-speed--pulse-up', 'betjrains-tilt-speed--pulse-down');
    speedBar.classList.add(
      direction === 'up' ? 'betjrains-tilt-speed--pulse-up' : 'betjrains-tilt-speed--pulse-down',
    );
    if (pulseTimeoutId !== null) {
      window.clearTimeout(pulseTimeoutId);
    }
    pulseTimeoutId = window.setTimeout(() => {
      speedBar.classList.remove('betjrains-tilt-speed--pulse-up', 'betjrains-tilt-speed--pulse-down');
      pulseTimeoutId = null;
    }, 260);
  };

  const recenter = () => {
    baselineGamma = lastRawGamma;
    baselineBeta = lastRawBeta;
    smoothGammaDelta = 0;
    smoothBetaDelta = 0;
    dx = 0;
    dy = 0;
    updateHorizonUi(0, 0);
  };

  const onDeviceOrientation = (event: DeviceOrientationEvent) => {
    if (destroyed) return;
    const { gamma, beta } = event;
    if (typeof gamma !== 'number' || !Number.isFinite(gamma)) return;
    if (typeof beta !== 'number' || !Number.isFinite(beta)) return;

    lastRawGamma = gamma;
    lastRawBeta = beta;

    if (baselineGamma === null || baselineBeta === null) {
      baselineGamma = gamma;
      baselineBeta = beta;
      smoothGammaDelta = 0;
      smoothBetaDelta = 0;
      dx = 0;
      dy = 0;
      updateHorizonUi(0, 0);
      return;
    }

    const rawGammaDelta = normalizeAngleDelta(gamma, baselineGamma);
    const rawBetaDelta = normalizeAngleDelta(beta, baselineBeta);

    smoothGammaDelta += (rawGammaDelta - smoothGammaDelta) * smoothingAlpha;
    smoothBetaDelta += (rawBetaDelta - smoothBetaDelta) * smoothingAlpha;

    // Portrait orientation: tilt left = negative gamma -> dx = -1, tilt right = positive gamma -> dx = +1.
    // Tilt top up toward user = larger beta -> dy = +1, tilt top away/down = smaller beta -> dy = -1.
    dx = updateAxisDir(dx, smoothGammaDelta, deadZoneDeg, releaseZoneDeg);
    dy = updateAxisDir(dy, smoothBetaDelta, deadZoneDeg, releaseZoneDeg);

    updateHorizonUi(smoothGammaDelta, smoothBetaDelta);
  };

  const extractLinearZ = (event: DeviceMotionEvent): number | null => {
    const accelZ = event.acceleration?.z;
    if (typeof accelZ === 'number' && Number.isFinite(accelZ)) {
      return accelZ * zSign;
    }

    const inclZ = event.accelerationIncludingGravity?.z;
    if (typeof inclZ === 'number' && Number.isFinite(inclZ)) {
      if (gravityZEstimate === null) {
        gravityZEstimate = inclZ;
        return 0;
      }
      gravityZEstimate =
        GRAVITY_FILTER_ALPHA * gravityZEstimate + (1 - GRAVITY_FILTER_ALPHA) * inclZ;
      return (inclZ - gravityZEstimate) * zSign;
    }

    return null;
  };

  const onDeviceMotion = (event: DeviceMotionEvent) => {
    if (destroyed) return;
    const linearZ = extractLinearZ(event);
    if (linearZ === null) return;

    const currentTime = now();
    if (currentTime - lastImpulseAt < impulseCooldownMs) {
      return;
    }

    if (linearZ >= impulseThreshold) {
      // Pull toward user -> speed up
      lastImpulseAt = currentTime;
      throttle = clamp(Math.round((throttle + throttleStep) * 100) / 100, 0, 1);
      updateSpeedUi();
      pulseSpeedUi('up');
    } else if (linearZ <= -impulseThreshold) {
      // Push away from user -> slow down
      lastImpulseAt = currentTime;
      throttle = clamp(Math.round((throttle - throttleStep) * 100) / 100, 0, 1);
      updateSpeedUi();
      pulseSpeedUi('down');
    }
  };

  const updateSpeedFromPointer = (event: PointerEvent) => {
    const bounds = speedBar.getBoundingClientRect();
    if (bounds.height <= 0) return;
    const ratio = clamp((bounds.bottom - event.clientY) / bounds.height, 0, 1);
    throttle = Math.round(ratio * 20) / 20;
    updateSpeedUi();
  };

  const onSpeedPointerDown = (event: PointerEvent) => {
    if (speedPointerId !== null || event.button !== 0) return;
    event.preventDefault();
    speedPointerId = event.pointerId;
    if (typeof speedBar.setPointerCapture === 'function') {
      speedBar.setPointerCapture(event.pointerId);
    }
    updateSpeedFromPointer(event);
  };

  const onSpeedPointerMove = (event: PointerEvent) => {
    if (event.pointerId !== speedPointerId) return;
    event.preventDefault();
    updateSpeedFromPointer(event);
  };

  const onSpeedPointerUp = (event: PointerEvent) => {
    if (event.pointerId !== speedPointerId) return;
    speedPointerId = null;
  };

  const onRecenterClick = (event: MouseEvent) => {
    event.preventDefault();
    recenter();
  };

  window.addEventListener('deviceorientation', onDeviceOrientation);
  window.addEventListener('devicemotion', onDeviceMotion);
  recenterBtn.addEventListener('click', onRecenterClick);
  speedBar.addEventListener('pointerdown', onSpeedPointerDown);
  speedBar.addEventListener('pointermove', onSpeedPointerMove);
  speedBar.addEventListener('pointerup', onSpeedPointerUp);
  speedBar.addEventListener('pointercancel', onSpeedPointerUp);
  speedBar.addEventListener('lostpointercapture', onSpeedPointerUp);

  updateHorizonUi(0, 0);
  updateSpeedUi();

  return {
    read: (): RaceInput => ({ dx, dy, throttle }),
    destroy: () => {
      if (destroyed) return;
      destroyed = true;

      if (speedPointerId !== null && typeof speedBar.releasePointerCapture === 'function') {
        try {
          speedBar.releasePointerCapture(speedPointerId);
        } catch {
          /* pointer already gone */
        }
      }

      if (pulseTimeoutId !== null) {
        window.clearTimeout(pulseTimeoutId);
        pulseTimeoutId = null;
      }

      window.removeEventListener('deviceorientation', onDeviceOrientation);
      window.removeEventListener('devicemotion', onDeviceMotion);
      recenterBtn.removeEventListener('click', onRecenterClick);
      speedBar.removeEventListener('pointerdown', onSpeedPointerDown);
      speedBar.removeEventListener('pointermove', onSpeedPointerMove);
      speedBar.removeEventListener('pointerup', onSpeedPointerUp);
      speedBar.removeEventListener('pointercancel', onSpeedPointerUp);
      speedBar.removeEventListener('lostpointercapture', onSpeedPointerUp);

      controls.remove();
      container.style.position = previousPosition;
      speedPointerId = null;
      dx = 0;
      dy = 0;
      throttle = 0;
    },
  };
}
