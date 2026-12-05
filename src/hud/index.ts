import type { RaceState } from '../../shared/types';

function formatTime(timeMs: number): string {
  const safeTimeMs = Number.isFinite(timeMs) ? Math.max(0, timeMs) : 0;
  const totalSeconds = Math.floor(safeTimeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const tenths = Math.floor((safeTimeMs % 1000) / 100);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

function formatGhostDelta(deltaMs: number): string {
  const sign = deltaMs < 0 ? '−' : deltaMs > 0 ? '+' : '';
  const seconds = (Math.abs(deltaMs) / 1000).toFixed(1).replace('.', ',');
  return `${sign}${seconds} s`;
}

/** 27429 -> "27 429" (narrow no-break space). */
function formatScore(points: number): string {
  const safe = Number.isFinite(points) ? Math.max(0, Math.round(points)) : 0;
  return String(safe).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function createStat(label: string, className: string): { element: HTMLDivElement; value: HTMLElement } {
  const element = document.createElement('div');
  element.className = `betjrains-hud__stat ${className}`;

  const labelElement = document.createElement('span');
  labelElement.className = 'betjrains-hud__label';
  labelElement.textContent = label;

  const value = document.createElement('strong');
  value.className = 'betjrains-hud__value';
  element.append(labelElement, value);

  return { element, value };
}

export function createHud(container: HTMLElement): {
  update(state: RaceState): void;
  destroy(): void;
} {
  const previousPosition = container.style.position;
  if (window.getComputedStyle(container).position === 'static') {
    container.style.position = 'relative';
  }

  const hud = document.createElement('section');
  hud.className = 'betjrains-hud';
  hud.setAttribute('aria-label', 'Informacije o trci');

  const stats = document.createElement('div');
  stats.className = 'betjrains-hud__stats';

  const time = createStat('Vreme', 'betjrains-hud__time');
  const coins = createStat('Tokeni', 'betjrains-hud__coins');
  const ghost = createStat('Duh', 'betjrains-hud__ghost');
  const phase = createStat('Faza', 'betjrains-hud__phase');

  const throttle = document.createElement('div');
  throttle.className = 'betjrains-hud__throttle';
  throttle.setAttribute('role', 'meter');
  throttle.setAttribute('aria-label', 'Nivo gasa');
  throttle.setAttribute('aria-valuemin', '0');
  throttle.setAttribute('aria-valuemax', '100');

  const throttleLabel = document.createElement('span');
  throttleLabel.className = 'betjrains-hud__label';
  throttleLabel.textContent = 'Gas';
  const throttleTrack = document.createElement('span');
  throttleTrack.className = 'betjrains-hud__throttle-track';
  const throttleFill = document.createElement('span');
  throttleFill.className = 'betjrains-hud__throttle-fill';
  throttleTrack.append(throttleFill);
  const throttleValue = document.createElement('strong');
  throttleValue.className = 'betjrains-hud__value';
  throttle.append(throttleLabel, throttleTrack, throttleValue);

  stats.append(time.element, coins.element, ghost.element, phase.element, throttle);

  // Live v2 score (DEC-011), visible from t = 0
  const score = document.createElement('div');
  score.className = 'betjrains-hud__score';
  score.setAttribute('aria-label', 'Poeni');
  const scoreValue = document.createElement('strong');
  scoreValue.className = 'betjrains-hud__score-value';
  scoreValue.textContent = '0';
  const scoreLabel = document.createElement('span');
  scoreLabel.className = 'betjrains-hud__score-label';
  scoreLabel.textContent = 'poena';
  const scoreBadge = document.createElement('span');
  scoreBadge.className = 'betjrains-hud__score-badge';
  scoreBadge.textContent = '×2';
  scoreBadge.hidden = true;
  const scorePop = document.createElement('span');
  scorePop.className = 'betjrains-hud__score-pop';
  score.append(scoreValue, scoreLabel, scoreBadge, scorePop);

  const overlay = document.createElement('div');
  overlay.className = 'betjrains-hud__overlay';
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'assertive');
  overlay.hidden = true;

  hud.append(stats, score, overlay);
  container.append(hud);

  let destroyed = false;
  let lastCoins = 0;
  let lastScore = 0;

  return {
    update: (state) => {
      if (destroyed) {
        return;
      }

      time.value.textContent = formatTime(state.timeMs);

      const points = state.score ?? 0;
      scoreValue.textContent = formatScore(points);
      score.classList.toggle('betjrains-hud__score--crashed', state.crashed === true);
      scoreBadge.hidden = state.activePowerup !== 'double-score';
      if (state.coins > lastCoins && state.phase === 'racing') {
        // Token picked up: show the jump ("+100" / "+200") and pulse the counter.
        const gained = Math.max(0, Math.round(points - lastScore));
        scorePop.textContent = `+${formatScore(gained)}`;
        score.classList.remove('betjrains-hud__score--pop');
        void score.offsetWidth; // restart the animation
        score.classList.add('betjrains-hud__score--pop');
      }
      lastCoins = state.coins;
      lastScore = points;
      coins.value.textContent = String(Math.max(0, Math.floor(state.coins)));
      phase.value.textContent = state.phase === 'countdown'
        ? 'Odbrojavanje'
        : state.phase === 'racing'
          ? 'Trka'
          : 'Završeno';

      const safeThrottle = Number.isFinite(state.throttle) ? Math.min(1, Math.max(0, state.throttle)) : 0;
      const throttlePercent = Math.round(safeThrottle * 100);
      throttle.setAttribute('aria-valuenow', String(throttlePercent));
      throttleValue.textContent = `${throttlePercent}%`;
      throttleFill.style.width = `${throttlePercent}%`;

      const ghostDelta = state.ghostDeltaMs;
      if (ghostDelta === null || !Number.isFinite(ghostDelta)) {
        ghost.value.textContent = 'Bez duha';
        ghost.element.classList.remove('betjrains-hud__ghost--ahead', 'betjrains-hud__ghost--behind');
      } else {
        ghost.value.textContent = formatGhostDelta(ghostDelta);
        ghost.element.classList.toggle('betjrains-hud__ghost--ahead', ghostDelta < 0);
        ghost.element.classList.toggle('betjrains-hud__ghost--behind', ghostDelta > 0);
      }

      if (state.phase === 'countdown') {
        overlay.textContent = state.countdown > 0 ? String(Math.floor(state.countdown)) : 'START!';
        overlay.hidden = false;
      } else {
        overlay.textContent = '';
        overlay.hidden = true;
      }
    },
    destroy: () => {
      if (destroyed) {
        return;
      }

      destroyed = true;
      hud.remove();
      container.style.position = previousPosition;
    },
  };
}