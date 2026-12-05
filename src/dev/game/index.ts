import mockGhostRaw from '../../../shared/mocks/ghost.json';
import { countCoins, scoreMs, validatePath } from '../../../shared/scoring';
import realTrackRaw from '../../../shared/track.json';
import testTrackRaw from '../../../shared/track.test.json';
import type {
  AgentId,
  Ghost,
  InputSource,
  RaceHandle,
  RaceInput,
  RaceResult,
  RaceState,
  ThemeId,
  TrackData,
} from '../../../shared/types';
import { AGENTS } from '../../assets/index';
import { createKeyboardInput, createTouchControls } from '../../controls/index';
import { startRace } from '../../game/index';
import { createHud } from '../../hud/index';
import '../../styles.css';
import { AVAILABLE_THEMES } from '../../themes/index';

const realTrack = realTrackRaw as TrackData;
const testTrack = testTrackRaw as TrackData;
const mockGhost = mockGhostRaw as Ghost;

const TRACKS: Record<'real' | 'test', { label: string; data: TrackData }> = {
  real: { label: `Track v${realTrack.track_version} (${realTrack.length_z}u)`, data: realTrack },
  test: { label: `Test Track (${testTrack.length_z}u)`, data: testTrack },
};

function combineInputs(primary: InputSource, secondary: InputSource): InputSource {
  return {
    read(): RaceInput {
      const a = primary.read();
      const b = secondary.read();
      return {
        dx: a.dx !== 0 ? a.dx : b.dx,
        dy: a.dy !== 0 ? a.dy : b.dy,
        throttle: Math.max(a.throttle, b.throttle),
      };
    },
    destroy(): void {
      primary.destroy();
      secondary.destroy();
    },
  };
}

function styleControl(el: HTMLElement): void {
  el.style.padding = '4px 6px';
  el.style.borderRadius = '4px';
  el.style.background = 'rgba(0,0,0,0.74)';
  el.style.color = '#f8fafc';
  el.style.border = '1px solid rgba(255,255,255,0.22)';
  el.style.fontSize = '12px';
}

export function mountDevGame(container: HTMLElement): void {
  container.innerHTML = '';
  container.style.position = 'relative';
  container.style.width = '100%';
  container.style.height = '100%';
  container.style.padding = '0';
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
  stage.style.textAlign = 'left';
  container.appendChild(stage);

  const gameContainer = document.createElement('div');
  gameContainer.style.position = 'absolute';
  gameContainer.style.inset = '0';
  gameContainer.style.zIndex = '0';
  stage.appendChild(gameContainer);

  const hudLayer = document.createElement('div');
  hudLayer.style.position = 'absolute';
  hudLayer.style.inset = '0';
  hudLayer.style.zIndex = '2';
  hudLayer.style.pointerEvents = 'none';
  stage.appendChild(hudLayer);

  const touchLayer = document.createElement('div');
  touchLayer.style.position = 'absolute';
  touchLayer.style.inset = '0';
  touchLayer.style.zIndex = '3';
  touchLayer.style.pointerEvents = 'none';
  stage.appendChild(touchLayer);

  // Plain-text debug telemetry overlay
  const statePre = document.createElement('pre');
  statePre.style.position = 'absolute';
  statePre.style.top = '72px';
  statePre.style.left = '10px';
  statePre.style.zIndex = '4';
  statePre.style.margin = '0';
  statePre.style.padding = '6px 8px';
  statePre.style.background = 'rgba(0, 0, 0, 0.58)';
  statePre.style.color = '#e2e8f0';
  statePre.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  statePre.style.fontSize = '11px';
  statePre.style.lineHeight = '1.35';
  statePre.style.borderRadius = '6px';
  statePre.style.pointerEvents = 'none';
  stage.appendChild(statePre);

  // Controls + selectors bar in top-right corner (below HUD stats bar)
  const toolbar = document.createElement('div');
  toolbar.style.position = 'absolute';
  toolbar.style.top = '72px';
  toolbar.style.right = '10px';
  toolbar.style.zIndex = '5';
  toolbar.style.display = 'flex';
  toolbar.style.flexDirection = 'column';
  toolbar.style.gap = '5px';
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
  restartBtn.style.fontSize = '12px';
  restartBtn.style.cursor = 'pointer';
  toolbar.appendChild(restartBtn);

  const trackSelect = document.createElement('select');
  styleControl(trackSelect);
  for (const [key, entry] of Object.entries(TRACKS)) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = entry.label;
    trackSelect.appendChild(opt);
  }
  trackSelect.value = 'real';
  toolbar.appendChild(trackSelect);

  const themeSelect = document.createElement('select');
  styleControl(themeSelect);
  for (const theme of AVAILABLE_THEMES) {
    const opt = document.createElement('option');
    opt.value = theme.id;
    opt.textContent = theme.name;
    themeSelect.appendChild(opt);
  }
  toolbar.appendChild(themeSelect);

  const agentSelect = document.createElement('select');
  styleControl(agentSelect);
  for (const info of Object.values(AGENTS)) {
    const opt = document.createElement('option');
    opt.value = info.id;
    opt.textContent = info.name;
    agentSelect.appendChild(opt);
  }
  toolbar.appendChild(agentSelect);

  const inputSelect = document.createElement('select');
  styleControl(inputSelect);
  const isCoarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  for (const [value, label] of [
    ['keyboard', 'Input: Keyboard'],
    ['touch', 'Input: Touch + Keys'],
  ] as const) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = label;
    inputSelect.appendChild(opt);
  }
  inputSelect.value = isCoarsePointer ? 'touch' : 'keyboard';
  toolbar.appendChild(inputSelect);

  const makeToggle = (labelText: string, checked: boolean): HTMLInputElement => {
    const label = document.createElement('label');
    styleControl(label);
    label.style.display = 'flex';
    label.style.alignItems = 'center';
    label.style.gap = '6px';
    label.style.cursor = 'pointer';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = checked;
    label.appendChild(cb);
    label.appendChild(document.createTextNode(labelText));
    toolbar.appendChild(label);
    return cb;
  };

  const hudCheckbox = makeToggle('HUD', true);
  const ghostCheckbox = makeToggle('Ghost', true);

  // Bottom hint (hidden when touch controls are visible)
  const hint = document.createElement('div');
  hint.textContent = 'Strelice: smer (8 smerova) • Shift / Space: gas • R: restart';
  hint.style.position = 'absolute';
  hint.style.bottom = '10px';
  hint.style.left = '10px';
  hint.style.right = '10px';
  hint.style.zIndex = '4';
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
  resultBox.style.zIndex = '10';
  resultBox.style.padding = '14px';
  resultBox.style.background = 'rgba(7, 13, 24, 0.94)';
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
  let activeHud: { update(state: RaceState): void; destroy(): void } | null = null;
  let lastPosText = 'z=0.0 x=0.0 y=0.0';

  const formatState = (s: RaceState, track: TrackData): string => {
    const delta =
      s.ghostDeltaMs === null
        ? 'n/a'
        : `${s.ghostDeltaMs > 0 ? '+' : ''}${(s.ghostDeltaMs / 1000).toFixed(2)}s`;
    return [
      `track:     v${track.track_version} (${track.length_z}u)`,
      `phase:     ${s.phase}`,
      `timeMs:    ${s.timeMs} ms`,
      `coins:     ${s.coins}`,
      `throttle:  ${s.throttle.toFixed(2)}`,
      `ghostΔ:    ${delta}`,
      `pos:       ${lastPosText}`,
    ].join('\n');
  };

  const showResult = (res: RaceResult, agent: AgentId, track: TrackData): void => {
    const pathBytes = new TextEncoder().encode(JSON.stringify(res.path)).length;
    const pathKb = (pathBytes / 1024).toFixed(2);
    const serverCoins = countCoins(res.path, track, agent);
    const validation = validatePath(res.path, track, res.timeMs, agent);
    const adjustedMs = scoreMs(res.timeMs, serverCoins);

    resultBox.style.borderColor = validation.ok && serverCoins === res.coinsClient ? '#21d789' : '#ff3b5c';
    resultBox.textContent = [
      '=== RACE FINISHED ===',
      `track:       v${track.track_version} (${track.length_z}u)`,
      `agent:       ${AGENTS[agent].name} (${agent})`,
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
    activeHud?.destroy();
    activeHud = null;
    resultBox.style.display = 'none';
    lastPosText = 'z=0.0 x=0.0 y=0.0';

    const trackKey = (trackSelect.value as 'real' | 'test') || 'real';
    const track = TRACKS[trackKey].data;
    const agent = agentSelect.value as AgentId;
    const theme = themeSelect.value as ThemeId;
    const useTouch = inputSelect.value === 'touch';
    const useHud = hudCheckbox.checked;

    const topOffset = useHud ? '72px' : '10px';
    statePre.style.top = topOffset;
    toolbar.style.top = topOffset;
    hint.style.display = useTouch ? 'none' : 'block';

    if (useHud) {
      activeHud = createHud(hudLayer);
    }

    const kbInput = createKeyboardInput();
    const input = useTouch ? combineInputs(createTouchControls(touchLayer), kbInput) : kbInput;
    activeInput = input;

    const ghost: Ghost | null = ghostCheckbox.checked ? mockGhost : null;

    const race = startRace(
      gameContainer,
      {
        track,
        ghost,
        agent,
        theme,
        input,
      },
      {
        onState(state) {
          statePre.textContent = formatState(state, track);
          activeHud?.update(state);
        },
        onPosition(pos) {
          lastPosText = `z=${pos.z.toFixed(1)} x=${pos.x.toFixed(2)} y=${pos.y.toFixed(2)}`;
        },
      },
    );
    activeRace = race;

    void race.result.then((res) => {
      if (activeRace === race) {
        showResult(res, agent, track);
      }
    });
  };

  restartBtn.addEventListener('click', launch);
  trackSelect.addEventListener('change', launch);
  themeSelect.addEventListener('change', launch);
  agentSelect.addEventListener('change', launch);
  inputSelect.addEventListener('change', launch);
  hudCheckbox.addEventListener('change', launch);
  ghostCheckbox.addEventListener('change', launch);

  window.addEventListener('keydown', (e) => {
    if (
      e.code === 'KeyR' &&
      !(e.target instanceof Element && e.target.closest('input, textarea, select'))
    ) {
      launch();
    }
  });

  launch();
}
