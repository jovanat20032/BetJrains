import {
  createGamepadInput,
  createKeyboardInput,
  createTiltControls,
  createTouchControls,
  getGamepadStatus,
  requestMotionPermissions,
  type ScreenAngle,
} from '../../controls';
import { createHud } from '../../hud';
import type { InputSource, RaceState } from '../../../shared/types';

function createSlider(
  label: string,
  min: number,
  max: number,
  value: number,
  step: number,
): { wrapper: HTMLLabelElement; input: HTMLInputElement } {
  const wrapper = document.createElement('label');
  wrapper.className = 'controls-demo__field';
  wrapper.append(document.createTextNode(label));

  const input = document.createElement('input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  wrapper.append(input);

  return { wrapper, input };
}

function dispatchOrientation(gamma: number, beta: number): void {
  const event = new Event('deviceorientation');
  Object.assign(event, { alpha: 0, beta, gamma });
  window.dispatchEvent(event);
}

export function createControlsDemo(container: HTMLElement): () => void {
  container.className = 'controls-demo';

  const heading = document.createElement('h1');
  heading.textContent = 'Probni prikaz kontrola';

  const instructions = document.createElement('p');
  instructions.textContent =
    'Dodirni džojstik i gas istovremeno, isprobaj vodoravni pokret (levo-desno, gore-dole + GAS dugme), strelice uz Shift/razmak ili gamepad (levi štapić za smer, RT/A za gas). Na iPhone-u upari kontroler u Podešavanjima > Bluetooth, pa pritisni bilo koje dugme; za pouzdan pristup koristi HTTPS.';

  const modeBar = document.createElement('div');
  modeBar.className = 'controls-demo__mode-bar';

  const touchModeBtn = document.createElement('button');
  touchModeBtn.type = 'button';
  touchModeBtn.className = 'controls-demo__mode-btn';
  touchModeBtn.textContent = '👆 Dodir (Uspravno)';
  touchModeBtn.setAttribute('aria-pressed', 'true');

  const tiltModeBtn = document.createElement('button');
  tiltModeBtn.type = 'button';
  tiltModeBtn.className = 'controls-demo__mode-btn';
  tiltModeBtn.textContent = '📱 Pokret (Vodoravno)';
  tiltModeBtn.setAttribute('aria-pressed', 'false');

  modeBar.append(touchModeBtn, tiltModeBtn);

  const stage = document.createElement('section');
  stage.className = 'controls-demo__stage';
  stage.setAttribute('aria-label', 'Oblast za probu kontrola');

  const output = document.createElement('output');
  output.className = 'controls-demo__output';
  output.setAttribute('aria-live', 'polite');

  // Desktop simulator for tilt controls (Roll, Pitch, Screen orientation)
  const simPanel = document.createElement('fieldset');
  simPanel.className = 'controls-demo__mock-state';
  simPanel.hidden = true;
  const simLegend = document.createElement('legend');
  simLegend.textContent = 'Simulator nagiba telefona (za desktop test)';

  const orientLabel = document.createElement('label');
  orientLabel.className = 'controls-demo__field';
  orientLabel.append(document.createTextNode('Orijentacija'));
  const orientSelect = document.createElement('select');
  for (const [value, label] of [
    ['90', 'Vodoravno (90°)'],
    ['270', 'Vodoravno (270°)'],
    ['0', 'Uspravno (0°)'],
  ]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    orientSelect.append(option);
  }
  orientSelect.value = '90';
  orientLabel.append(orientSelect);

  const steerSlider = createSlider('Levo / Desno nagib (°)', -45, 45, 0, 1);
  const pitchSlider = createSlider('Gore / Dole nagib (°)', 10, 100, 55, 1);

  const simActions = document.createElement('div');
  simActions.className = 'controls-demo__actions';

  const neutralBtn = document.createElement('button');
  neutralBtn.type = 'button';
  neutralBtn.className = 'controls-demo__action-btn';
  neutralBtn.textContent = '◎ Reset nagiba (0°, 55°)';

  const permBtn = document.createElement('button');
  permBtn.type = 'button';
  permBtn.className = 'controls-demo__action-btn';
  permBtn.textContent = '🔓 Dozvoli senzore (iOS)';

  simActions.append(neutralBtn, permBtn);
  simPanel.append(simLegend, orientLabel, steerSlider.wrapper, pitchSlider.wrapper, simActions);

  const mockStatePanel = document.createElement('fieldset');
  mockStatePanel.className = 'controls-demo__mock-state';
  const mockStateLegend = document.createElement('legend');
  mockStateLegend.textContent = 'Lažno RaceState stanje';

  const phaseLabel = document.createElement('label');
  phaseLabel.className = 'controls-demo__field';
  phaseLabel.append(document.createTextNode('Faza'));
  const phaseInput = document.createElement('select');
  for (const [value, label] of [
    ['countdown', 'Odbrojavanje'],
    ['racing', 'Trka'],
    ['finished', 'Završeno'],
  ]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    phaseInput.append(option);
  }
  phaseInput.value = 'racing';
  phaseLabel.append(phaseInput);

  const time = createSlider('Vreme (ms)', 0, 60000, 12300, 100);
  const coins = createSlider('Tokeni', 0, 30, 5, 1);
  const throttle = createSlider('Gas', 0, 1, 0.65, 0.01);
  const countdown = createSlider('Odbrojavanje', 0, 3, 0, 1);
  const ghostDelta = createSlider('Razlika duha (ms)', -5000, 5000, -800, 100);

  const noGhostLabel = document.createElement('label');
  noGhostLabel.className = 'controls-demo__field controls-demo__checkbox';
  const noGhost = document.createElement('input');
  noGhost.type = 'checkbox';
  noGhostLabel.append(noGhost, document.createTextNode('Bez duha'));

  mockStatePanel.append(
    mockStateLegend,
    phaseLabel,
    time.wrapper,
    coins.wrapper,
    throttle.wrapper,
    countdown.wrapper,
    ghostDelta.wrapper,
    noGhostLabel,
  );

  container.replaceChildren(heading, instructions, modeBar, stage, output, simPanel, mockStatePanel);

  let mode: 'touch' | 'tilt' = 'touch';
  let activeInput: InputSource = createTouchControls(stage);
  const keyboardInput = createKeyboardInput();
  const gamepadInput = createGamepadInput();
  const hud = createHud(stage);
  const mockState: RaceState = {
    timeMs: time.input.valueAsNumber,
    coins: coins.input.valueAsNumber,
    throttle: throttle.input.valueAsNumber,
    ghostDeltaMs: ghostDelta.input.valueAsNumber,
    phase: 'racing',
    countdown: countdown.input.valueAsNumber,
  };

  const getSimAngle = (): ScreenAngle => Number(orientSelect.value) as ScreenAngle;

  const emitSimPose = () => {
    const steer = steerSlider.input.valueAsNumber;
    const pitch = pitchSlider.input.valueAsNumber;
    const angle = getSimAngle();
    if (angle === 90) {
      // Landscape 90°: beta drives left/right steering, gamma drives up/down pitch
      dispatchOrientation(pitch, steer);
    } else if (angle === 270) {
      dispatchOrientation(-pitch, -steer);
    } else {
      dispatchOrientation(steer, pitch);
    }
  };

  const switchMode = (nextMode: 'touch' | 'tilt') => {
    if (mode === nextMode) return;
    mode = nextMode;
    activeInput.destroy();
    activeInput =
      mode === 'tilt'
        ? createTiltControls(stage, { smoothingAlpha: 1, screenAngle: getSimAngle })
        : createTouchControls(stage);
    touchModeBtn.setAttribute('aria-pressed', String(mode === 'touch'));
    tiltModeBtn.setAttribute('aria-pressed', String(mode === 'tilt'));
    stage.classList.toggle('controls-demo__stage--landscape', mode === 'tilt');
    simPanel.hidden = mode !== 'tilt';
    if (mode === 'tilt') {
      steerSlider.input.value = '0';
      pitchSlider.input.value = '55';
      emitSimPose();
    }
  };

  const onTouchMode = () => switchMode('touch');
  const onTiltMode = () => {
    void requestMotionPermissions();
    switchMode('tilt');
  };

  const onOrientChange = () => {
    steerSlider.input.value = '0';
    pitchSlider.input.value = '55';
    emitSimPose();
  };
  const onNeutral = () => {
    steerSlider.input.value = '0';
    pitchSlider.input.value = '55';
    emitSimPose();
  };
  const onRequestPerm = async () => {
    const res = await requestMotionPermissions();
    permBtn.textContent = res === 'granted' ? '✅ Senzori dozvoljeni' : `⚠️ Status: ${res}`;
  };

  touchModeBtn.addEventListener('click', onTouchMode);
  tiltModeBtn.addEventListener('click', onTiltMode);
  orientSelect.addEventListener('change', onOrientChange);
  steerSlider.input.addEventListener('input', emitSimPose);
  pitchSlider.input.addEventListener('input', emitSimPose);
  neutralBtn.addEventListener('click', onNeutral);
  permBtn.addEventListener('click', onRequestPerm);

  const renderInput = () => {
    const primary = activeInput.read();
    const keyboard = keyboardInput.read();
    const gamepad = gamepadInput.read();
    const status = getGamepadStatus();
    let connection: string;
    if (!status.supported) {
      connection = 'Gamepad API nije dostupan u ovom pregledaču.';
    } else if (status.accessError) {
      connection = 'Pregledač je blokirao pristup kontroleru.';
    } else if (status.connected) {
      connection = `Povezan kontroler: ${status.controllerName ?? 'gamepad'}.`;
    } else {
      connection = 'Nema kontrolera; upari ga i pritisni bilo koje dugme.';
    }
    const secureContextHint = window.isSecureContext === false ? ' Ova stranica nije HTTPS.' : '';
    const label = mode === 'tilt' ? 'Pokret' : 'Touch';
    output.textContent =
      `${label}: dx ${primary.dx}, dy ${primary.dy}, throttle ${primary.throttle.toFixed(2)} | ` +
      `Tastatura: dx ${keyboard.dx}, dy ${keyboard.dy}, throttle ${keyboard.throttle.toFixed(2)} | ` +
      `Gamepad: dx ${gamepad.dx}, dy ${gamepad.dy}, throttle ${gamepad.throttle.toFixed(2)} | ` +
      `${connection}${secureContextHint}`;
  };

  const updateMockState = () => {
    mockState.timeMs = time.input.valueAsNumber;
    mockState.coins = coins.input.valueAsNumber;
    mockState.throttle = throttle.input.valueAsNumber;
    mockState.countdown = countdown.input.valueAsNumber;
    mockState.ghostDeltaMs = noGhost.checked ? null : ghostDelta.input.valueAsNumber;
    mockState.phase = phaseInput.value as RaceState['phase'];
    hud.update(mockState);
  };

  const mockInputs = [
    phaseInput,
    time.input,
    coins.input,
    throttle.input,
    countdown.input,
    ghostDelta.input,
    noGhost,
  ];
  for (const input of mockInputs) {
    input.addEventListener('input', updateMockState);
  }

  hud.update(mockState);
  const intervalId = window.setInterval(renderInput, 50);
  renderInput();

  return () => {
    window.clearInterval(intervalId);
    touchModeBtn.removeEventListener('click', onTouchMode);
    tiltModeBtn.removeEventListener('click', onTiltMode);
    orientSelect.removeEventListener('change', onOrientChange);
    steerSlider.input.removeEventListener('input', emitSimPose);
    pitchSlider.input.removeEventListener('input', emitSimPose);
    neutralBtn.removeEventListener('click', onNeutral);
    permBtn.removeEventListener('click', onRequestPerm);
    for (const input of mockInputs) {
      input.removeEventListener('input', updateMockState);
    }
    activeInput.destroy();
    keyboardInput.destroy();
    gamepadInput.destroy();
    hud.destroy();
  };
}