import mockGhostRaw from '../../../shared/mocks/ghost.json';
import { countCoins, scoreMs, validatePath } from '../../../shared/scoring';
import testTrackRaw from '../../../shared/track.test.json';
import type {
  AgentId,
  Dir,
  Ghost,
  InputSource,
  RaceHandle,
  RaceInput,
  RaceResult,
  RaceState,
  ThemeId,
  TrackData,
} from '../../../shared/types';
import { startRace } from '../../game/index';

const testTrack = testTrackRaw as TrackData;
const mockGhost = mockGhostRaw as Ghost;

/**
 * Temporary local keyboard InputSource for /dev/game until Osoba 2 delivers src/controls/index.ts.
 * Arrows / WASD = 8 directions, Shift / Space = throttle.
 */
function createDevKeyboardInput(): InputSource {
  const pressed = new Set<string>();

  const onKeyDown = (e: KeyboardEvent): void => {
    if (
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'Space'
    ) {
      e.preventDefault();
    }
    pressed.add(e.code);
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    pressed.delete(e.code);
  };

  const onBlur = (): void => {
    pressed.clear();
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  return {
    read(): RaceInput {
      const left = pressed.has('ArrowLeft') || pressed.has('KeyA');
      const right = pressed.has('ArrowRight') || pressed.has('KeyD');
      const up = pressed.has('ArrowUp') || pressed.has('KeyW');
      const down = pressed.has('ArrowDown') || pressed.has('KeyS');
      const gas =
        pressed.has('ShiftLeft') || pressed.has('ShiftRight') || pressed.has('Space');

      const dx: Dir = left && !right ? -1 : right && !left ? 1 : 0;
      const dy: Dir = down && !up ? -1 : up && !down ? 1 : 0;

      return { dx, dy, throttle: gas ? 1 : 0 };
    },
    destroy(): void {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    },
  };
}

export function mountDevGame(container: HTMLElement): void {
  container.innerHTML = '';
  container.style.position = 'relative';
  container.style.width = '100%';
  container.style.height = '100%';
  container.style.background = '#090d14';
  container.style.display = 'flex';
  container.style.justifyContent = 'center';
  container.style.alignItems = 'center';

  // Portrait-aspect wrapper on desktop, full viewport on mobile
  const stage = document.createElement('div');
  stage.style.position = 'relative';
  stage.style.width = 'min(100vw, 480px)';
  stage.style.height = '100%';
  stage.style.maxHeight = '100dvh';
  stage.style.overflow = 'hidden';
  stage.style.boxShadow = '0 0 40px rgba(0,0,0,0.6)';
  container.appendChild(stage);

  const gameContainer = document.createElement('div');
  gameContainer.style.position = 'absolute';
  gameContainer.style.inset = '0';
  stage.appendChild(gameContainer);

  // Plain-text RaceState overlay (instead of Osoba 2's HUD)
  const statePre = document.createElement('pre');
  statePre.style.position = 'absolute';
  statePre.style.top = '10px';
  statePre.style.left = '10px';
  statePre.style.margin = '0';
  statePre.style.padding = '8px 10px';
  statePre.style.background = 'rgba(0, 0, 0, 0.62)';
  statePre.style.color = '#e2e8f0';
  statePre.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  statePre.style.fontSize = '12px';
  statePre.style.lineHeight = '1.4';
  statePre.style.borderRadius = '6px';
  statePre.style.pointerEvents = 'none';
  stage.appendChild(statePre);

  // Controls + selectors bar in top-right corner
  const toolbar = document.createElement('div');
  toolbar.style.position = 'absolute';
  toolbar.style.top = '10px';
  toolbar.style.right = '10px';
  toolbar.style.display = 'flex';
  toolbar.style.flexDirection = 'column';
  toolbar.style.gap = '6px';
  toolbar.style.alignItems = 'flex-end';
  stage.appendChild(toolbar);

  const restartBtn = document.createElement('button');
  restartBtn.textContent = 'Restart (R)';
  restartBtn.style.padding = '6px 12px';
  restartBtn.style.border = 'none';
  restartBtn.style.borderRadius = '6px';
  restartBtn.style.background = '#21d789';
  restartBtn.style.color = '#07130d';
  restartBtn.style.fontWeight = '700';
  restartBtn.style.cursor = 'pointer';
  toolbar.appendChild(restartBtn);

  const themeSelect = document.createElement('select');
  themeSelect.style.padding = '4px 6px';
  themeSelect.style.borderRadius = '4px';
  themeSelect.style.background = 'rgba(0,0,0,0.7)';
  themeSelect.style.color = '#f8fafc';
  themeSelect.style.border = '1px solid rgba(255,255,255,0.2)';
  for (const id of ['pycharm', 'intellij', 'webstorm', 'goland'] as ThemeId[]) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = id;
    themeSelect.appendChild(opt);
  }
  toolbar.appendChild(themeSelect);

  const agentSelect = document.createElement('select');
  agentSelect.style.padding = '4px 6px';
  agentSelect.style.borderRadius = '4px';
  agentSelect.style.background = 'rgba(0,0,0,0.7)';
  agentSelect.style.color = '#f8fafc';
  agentSelect.style.border = '1px solid rgba(255,255,255,0.2)';
  for (const id of ['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie'] as AgentId[]) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = id;
    agentSelect.appendChild(opt);
  }
  toolbar.appendChild(agentSelect);

  const ghostLabel = document.createElement('label');
  ghostLabel.style.display = 'flex';
  ghostLabel.style.alignItems = 'center';
  ghostLabel.style.gap = '6px';
  ghostLabel.style.padding = '4px 6px';
  ghostLabel.style.borderRadius = '4px';
  ghostLabel.style.background = 'rgba(0,0,0,0.7)';
  ghostLabel.style.fontSize = '12px';
  ghostLabel.style.cursor = 'pointer';
  const ghostCheckbox = document.createElement('input');
  ghostCheckbox.type = 'checkbox';
  ghostCheckbox.checked = true;
  ghostLabel.appendChild(ghostCheckbox);
  ghostLabel.appendChild(document.createTextNode('Ghost'));
  toolbar.appendChild(ghostLabel);

  // Bottom hint
  const hint = document.createElement('div');
  hint.textContent = 'Strelice / WASD: smer (8 smerova) • Shift / Space: gas • R: restart';
  hint.style.position = 'absolute';
  hint.style.bottom = '10px';
  hint.style.left = '10px';
  hint.style.right = '10px';
  hint.style.textAlign = 'center';
  hint.style.padding = '6px 8px';
  hint.style.background = 'rgba(0,0,0,0.55)';
  hint.style.color = '#cbd5e1';
  hint.style.fontSize = '12px';
  hint.style.borderRadius = '6px';
  hint.style.pointerEvents = 'none';
  stage.appendChild(hint);

  // Result overlay shown when race finishes
  const resultBox = document.createElement('pre');
  resultBox.style.position = 'absolute';
  resultBox.style.left = '16px';
  resultBox.style.right = '16px';
  resultBox.style.top = '50%';
  resultBox.style.transform = 'translateY(-50%)';
  resultBox.style.padding = '14px';
  resultBox.style.background = 'rgba(7, 13, 24, 0.92)';
  resultBox.style.border = '1px solid #21d789';
  resultBox.style.borderRadius = '10px';
  resultBox.style.color = '#f8fafc';
  resultBox.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  resultBox.style.fontSize = '13px';
  resultBox.style.lineHeight = '1.5';
  resultBox.style.whiteSpace = 'pre-wrap';
  resultBox.style.display = 'none';
  stage.appendChild(resultBox);

  let activeRace: RaceHandle | null = null;
  let activeInput: InputSource | null = null;
  let lastPosText = 'z=0.0 x=0.0 y=0.0';

  const formatState = (s: RaceState): string => {
    const delta =
      s.ghostDeltaMs === null
        ? 'n/a'
        : `${s.ghostDeltaMs > 0 ? '+' : ''}${(s.ghostDeltaMs / 1000).toFixed(2)}s`;
    return [
      `phase:     ${s.phase}`,
      `countdown: ${s.countdown}`,
      `timeMs:    ${s.timeMs} ms`,
      `coins:     ${s.coins}`,
      `throttle:  ${s.throttle.toFixed(2)}`,
      `ghostΔ:    ${delta}`,
      `pos:       ${lastPosText}`,
    ].join('\n');
  };

  const showResult = (res: RaceResult, agent: AgentId): void => {
    const pathBytes = new TextEncoder().encode(JSON.stringify(res.path)).length;
    const pathKb = (pathBytes / 1024).toFixed(2);
    const serverCoins = countCoins(res.path, testTrack, agent);
    const validation = validatePath(res.path, testTrack, res.timeMs, agent);
    const adjustedMs = scoreMs(res.timeMs, serverCoins);

    resultBox.style.borderColor = validation.ok && serverCoins === res.coinsClient ? '#21d789' : '#ff3b5c';
    resultBox.textContent = [
      '=== RACE FINISHED ===',
      `agent:       ${agent}`,
      `timeMs:      ${res.timeMs} ms (${(res.timeMs / 1000).toFixed(2)} s)`,
      `coinsClient: ${res.coinsClient} | server: ${serverCoins}`,
      `scoreMs:     ${adjustedMs} ms (${(adjustedMs / 1000).toFixed(2)} s)`,
      `validate:    ${validation.ok ? 'OK' : `FAIL (${validation.reason})`}`,
      `samples:     ${res.path.length / 4}`,
      `path size:   ${pathKb} KB`,
      '',
      'Klikni Restart ili pritisni R za novu trku.',
    ].join('\n');
    resultBox.style.display = 'block';
  };

  const launch = (): void => {
    activeRace?.destroy();
    activeInput?.destroy();
    resultBox.style.display = 'none';
    lastPosText = 'z=0.0 x=0.0 y=0.0';

    const input = createDevKeyboardInput();
    activeInput = input;
    const agent = agentSelect.value as AgentId;

    const race = startRace(
      gameContainer,
      {
        track: testTrack,
        ghost: ghostCheckbox.checked ? mockGhost : null,
        agent,
        theme: themeSelect.value as ThemeId,
        input,
      },
      {
        onState(state) {
          statePre.textContent = formatState(state);
        },
        onPosition(pos) {
          lastPosText = `z=${pos.z.toFixed(1)} x=${pos.x.toFixed(2)} y=${pos.y.toFixed(2)}`;
        },
      },
    );
    activeRace = race;

    void race.result.then((res) => {
      if (activeRace === race) {
        showResult(res, agent);
      }
    });
  };

  restartBtn.addEventListener('click', launch);
  themeSelect.addEventListener('change', launch);
  agentSelect.addEventListener('change', launch);
  ghostCheckbox.addEventListener('change', launch);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyR') {
      launch();
    }
  });

  launch();
}
