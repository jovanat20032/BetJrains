import { createKeyboardInput, createTouchControls } from '../../controls';
import { createHud } from '../../hud';
import type { RaceState } from '../../../shared/types';

function createSlider(label: string, min: number, max: number, value: number, step: number): { wrapper: HTMLLabelElement; input: HTMLInputElement } {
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

export function createControlsDemo(container: HTMLElement): () => void {
  container.className = 'controls-demo';

  const heading = document.createElement('h1');
  heading.textContent = 'Probni prikaz kontrola';

  const instructions = document.createElement('p');
  instructions.textContent = 'Dodirni džojstik i gas istovremeno ili probaj strelice uz Shift/razmak.';

  const stage = document.createElement('section');
  stage.className = 'controls-demo__stage';
  stage.setAttribute('aria-label', 'Oblast za probu touch kontrola');

  const output = document.createElement('output');
  output.className = 'controls-demo__output';
  output.setAttribute('aria-live', 'polite');

  const mockStatePanel = document.createElement('fieldset');
  mockStatePanel.className = 'controls-demo__mock-state';
  const mockStateLegend = document.createElement('legend');
  mockStateLegend.textContent = 'Lažno RaceState stanje';

  const phaseLabel = document.createElement('label');
  phaseLabel.className = 'controls-demo__field';
  phaseLabel.append(document.createTextNode('Faza'));
  const phaseInput = document.createElement('select');
  for (const [value, label] of [['countdown', 'Odbrojavanje'], ['racing', 'Trka'], ['finished', 'Završeno']]) {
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

  container.replaceChildren(heading, instructions, stage, output, mockStatePanel);

  const touchInput = createTouchControls(stage);
  const keyboardInput = createKeyboardInput();
  const hud = createHud(stage);
  const mockState: RaceState = {
    timeMs: time.input.valueAsNumber,
    coins: coins.input.valueAsNumber,
    throttle: throttle.input.valueAsNumber,
    ghostDeltaMs: ghostDelta.input.valueAsNumber,
    phase: 'racing',
    countdown: countdown.input.valueAsNumber,
  };

  const renderInput = () => {
    const touch = touchInput.read();
    const keyboard = keyboardInput.read();
    output.textContent = `Touch: dx ${touch.dx}, dy ${touch.dy}, throttle ${touch.throttle.toFixed(2)} | Tastatura: dx ${keyboard.dx}, dy ${keyboard.dy}, throttle ${keyboard.throttle.toFixed(2)}`;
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

  const mockInputs = [phaseInput, time.input, coins.input, throttle.input, countdown.input, ghostDelta.input, noGhost];
  for (const input of mockInputs) {
    input.addEventListener('input', updateMockState);
  }

  hud.update(mockState);
  const intervalId = window.setInterval(renderInput, 50);
  renderInput();

  return () => {
    window.clearInterval(intervalId);
    for (const input of mockInputs) {
      input.removeEventListener('input', updateMockState);
    }
    touchInput.destroy();
    keyboardInput.destroy();
    hud.destroy();
  };
}