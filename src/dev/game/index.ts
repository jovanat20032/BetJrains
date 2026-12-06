import mockGhostRaw from '../../../shared/mocks/ghost.json';
import { countCoins, validatePath } from '../../../shared/scoring';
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
import { AGENTS, DEFAULT_PLANE_ID } from '../../assets/index';
import { unlockAudio } from '../../audio/index';
import { createGamepadInput, createKeyboardInput, createTouchControls } from '../../controls/index';
import {
  BIOME_PALETTES,
  getBiomeBlend,
  getDominantBiome,
  mapTrackZToBiomeZ,
} from '../../game/biomes';
import { startRace } from '../../game/index';
import { createHud } from '../../hud/index';
import '../../styles.css';
import { AVAILABLE_THEMES } from '../../themes/index';
import { buildV2PreviewTrack } from './v2PreviewTrack';

const v2PreviewTrack = buildV2PreviewTrack();
const realTrack = realTrackRaw as TrackData;
const testTrack = testTrackRaw as TrackData;
const mockGhost = mockGhostRaw as Ghost;

const TRACKS: Record<'v2' | 'real' | 'test', { label: string; data: TrackData }> = {
  v2: { label: `v2 Preview (${v2PreviewTrack.length_z}m)`, data: v2PreviewTrack },
  real: { label: `Track v${realTrack.track_version} (${realTrack.length_z}u)`, data: realTrack },
  test: { label: `Test Track (${testTrack.length_z}u)`, data: testTrack },
};

function combineInputs(...sources: InputSource[]): InputSource {
  return {
    read(): RaceInput {
      let dx: RaceInput['dx'] = 0;
      let dy: RaceInput['dy'] = 0;
      let throttle = 0;
      for (const source of sources) {
        const input = source.read();
        if (dx === 0) dx = input.dx;
        if (dy === 0) dy = input.dy;
        throttle = Math.max(throttle, input.throttle);
      }
      return {
        dx,
        dy,
        throttle,
      };
    },
    destroy(): void {
      sources.forEach((source) => source.destroy());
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

  // Live v2 status strip (Score visible from start + HP + Active Powerup)
  const v2Banner = document.createElement('div');
  v2Banner.style.position = 'absolute';
  v2Banner.style.top = '70px';
  v2Banner.style.left = '10px';
  v2Banner.style.zIndex = '4';
  v2Banner.style.display = 'flex';
  v2Banner.style.flexDirection = 'column';
  v2Banner.style.gap = '4px';
  v2Banner.style.pointerEvents = 'none';
  stage.appendChild(v2Banner);

  const scorePill = document.createElement('div');
  scorePill.style.padding = '5px 9px';
  scorePill.style.borderRadius = '6px';
  scorePill.style.background = 'rgba(15, 23, 42, 0.82)';
  scorePill.style.border = '1px solid rgba(250, 204, 21, 0.5)';
  scorePill.style.color = '#fef08a';
  scorePill.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  scorePill.style.fontWeight = '800';
  scorePill.style.fontSize = '15px';
  scorePill.textContent = 'SCORE 0  |  HP ♥♥';
  v2Banner.appendChild(scorePill);

  const powerupPill = document.createElement('div');
  powerupPill.style.padding = '3px 8px';
  powerupPill.style.borderRadius = '6px';
  powerupPill.style.background = 'rgba(168, 85, 247, 0.85)';
  powerupPill.style.color = '#ffffff';
  powerupPill.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  powerupPill.style.fontWeight = '700';
  powerupPill.style.fontSize = '12px';
  powerupPill.style.display = 'none';
  v2Banner.appendChild(powerupPill);

  // Plain-text debug telemetry overlay
  const statePre = document.createElement('pre');
  statePre.style.margin = '0';
  statePre.style.padding = '6px 8px';
  statePre.style.background = 'rgba(0, 0, 0, 0.58)';
  statePre.style.color = '#e2e8f0';
  statePre.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  statePre.style.fontSize = '11px';
  statePre.style.lineHeight = '1.35';
  statePre.style.borderRadius = '6px';
  v2Banner.appendChild(statePre);

  // Controls + selectors bar in top-right corner (below HUD stats bar)
  const toolbar = document.createElement('div');
  toolbar.style.position = 'absolute';
  toolbar.style.top = '70px';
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
  trackSelect.value = 'v2';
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
    ['gamepad', 'Input: Gamepad + Keys'],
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
  const ghostCheckbox = makeToggle('Ghost', false);

  // Bottom hint (hidden when touch controls are visible)
  const hint = document.createElement('div');
  hint.textContent = 'Strelice: smer • Shift / Space: gas • Gamepad: levi štapić + RT/A • R: restart';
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

  // Result overlay shown when race finishes or crashes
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
  let lastSimZ = 0;

  const renderBanner = (s: RaceState): void => {
    const hp = s.hp ?? 2;
    const hpText = hp >= 2 ? '♥♥' : hp === 1 ? '♥ 💨' : '💥 CRASH';
    scorePill.textContent = `SCORE ${(s.score ?? 0).toLocaleString()}  |  HP ${hpText}`;
    scorePill.style.borderColor =
      hp === 0 ? '#ef4444' : hp === 1 ? '#f97316' : 'rgba(250, 204, 21, 0.5)';

    if (s.activePowerup && (s.activePowerupMs ?? 0) > 0) {
      const sec = ((s.activePowerupMs ?? 0) / 1000).toFixed(1);
      powerupPill.textContent =
        s.activePowerup === 'double-score' ? `⚡ 2× SCORE (${sec}s)` : `🧲 MAGNET (${sec}s)`;
      powerupPill.style.background =
        s.activePowerup === 'double-score' ? 'rgba(217, 119, 6, 0.9)' : 'rgba(168, 85, 247, 0.88)';
      powerupPill.style.display = 'block';
    } else {
      powerupPill.style.display = 'none';
    }
  };

  const formatState = (s: RaceState, track: TrackData): string => {
    const delta =
      s.ghostDeltaMs === null
        ? 'n/a'
        : `${s.ghostDeltaMs > 0 ? '+' : ''}${(s.ghostDeltaMs / 1000).toFixed(2)}s`;
    const biomeZ = mapTrackZToBiomeZ(lastSimZ, track.length_z);
    const dominant = getDominantBiome(biomeZ);
    const weights = getBiomeBlend(biomeZ);
    const activeParts = (Object.keys(weights) as Array<keyof typeof weights>)
      .filter((k) => weights[k] > 0.02)
      .map((k) => `${BIOME_PALETTES[k].name} ${Math.round(weights[k] * 100)}%`)
      .join(' → ');
    return [
      `track:  v${track.track_version} (${track.length_z}m)`,
      `biome:  ${activeParts || BIOME_PALETTES[dominant].name}`,
      `timeMs: ${s.timeMs} ms`,
      `coins:  ${s.coins} (+${s.coins * 100}+)`,
      `gas:    ${s.throttle.toFixed(2)} | Δ ${delta}`,
      `pos:    ${lastPosText}`,
    ].join('\n');
  };

  const showResult = (res: RaceResult, agent: AgentId, track: TrackData): void => {
    const pathBytes = new TextEncoder().encode(JSON.stringify(res.path)).length;
    const pathKb = (pathBytes / 1024).toFixed(2);
    const crashed = Boolean(res.crashed);
    const serverCoins = countCoins(res.path, track, agent);
    const validation = crashed ? null : validatePath(res.path, track, res.timeMs, agent);

    resultBox.style.borderColor = crashed
      ? '#f97316'
      : validation?.ok && serverCoins === res.coinsClient
        ? '#21d789'
        : '#ff3b5c';

    resultBox.textContent = [
      crashed ? '=== 💥 CRASHED (SCORE SAVED) ===' : '=== 🏁 RACE FINISHED ===',
      `track:       v${track.track_version} (${track.length_z}m)`,
      `agent:       ${AGENTS[agent].name} (${agent})`,
      `SCORE:       ${(res.scoreClient ?? 0).toLocaleString()} pts`,
      `distance:    ${Math.round(res.distanceZ ?? track.length_z)} / ${track.length_z} m`,
      `timeMs:      ${res.timeMs} ms (${(res.timeMs / 1000).toFixed(2)} s)`,
      `coins:       ${res.coinsClient} (v1 server fn: ${serverCoins})`,
      `validate:    ${
        crashed
          ? 'crashed run (Osoba 4 v2 validate pending)'
          : validation?.ok
            ? 'OK'
            : `FAIL (${validation?.reason})`
      }`,
      `path:        ${res.path.length / 4} samples (${pathKb} KB)`,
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
    lastSimZ = 0;

    const trackKey = (trackSelect.value as 'v2' | 'real' | 'test') || 'v2';
    const track = TRACKS[trackKey].data;
    const agent = agentSelect.value as AgentId;
    const theme = themeSelect.value as ThemeId;
    const useTouch = inputSelect.value === 'touch';
    const useGamepad = inputSelect.value === 'gamepad';
    const useHud = hudCheckbox.checked;

    const topOffset = useHud ? '70px' : '10px';
    v2Banner.style.top = topOffset;
    toolbar.style.top = topOffset;
    hint.style.display = useTouch ? 'none' : 'block';

    if (useHud) {
      activeHud = createHud(hudLayer);
    }

    const kbInput = createKeyboardInput();
    const input = useTouch
      ? combineInputs(createTouchControls(touchLayer), kbInput, createGamepadInput())
      : useGamepad
        ? combineInputs(kbInput, createGamepadInput())
        : kbInput;
    activeInput = input;

    const ghost: Ghost | null = ghostCheckbox.checked ? mockGhost : null;

    const race = startRace(
      gameContainer,
      {
        track,
        ghost,
        agent,
        planeId: DEFAULT_PLANE_ID,
        theme,
        input,
      },
      {
        onState(state) {
          renderBanner(state);
          statePre.textContent = formatState(state, track);
          activeHud?.update(state);
        },
        onPosition(pos) {
          lastSimZ = pos.z;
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

  const onFirstGesture = () => unlockAudio();
  window.addEventListener('pointerdown', onFirstGesture, { once: true });
  window.addEventListener('keydown', onFirstGesture, { once: true });

  restartBtn.addEventListener('click', () => {
    unlockAudio();
    launch();
  });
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
      unlockAudio();
      launch();
    }
  });

  launch();
}
