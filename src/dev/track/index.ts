import trackData from '../../../shared/track.json';
import type { TrackData, TrackObject } from '../../../shared/types';

const track = trackData as unknown as TrackData;
const levels = [2, 1, 0] as const;
const columnNames = ['L', 'C', 'D'];

function createTrackSummary(data: TrackData): HTMLElement {
  const counts = data.objects.reduce<Record<TrackObject['type'], number>>(
    (result, object) => {
      result[object.type] += 1;
      return result;
    },
    { coin: 0, obstacle: 0, boost: 0, magnet: 0, 'double-score': 0, 'repair-kit': 0 },
  );

  const summary = document.createElement('dl');
  summary.className = 'track-demo__summary';
  const entries = [
    ['Verzija', String(data.track_version)],
    ['Dužina', `${data.length_z} z`],
    ['Min. vreme', `${(data.min_possible_time_ms / 1000).toFixed(1)} s`],
    ['Tokeni', String(counts.coin)],
    ['Prepreke', String(counts.obstacle)],
    ['Boostovi', String(counts.boost)],
  ];

  for (const [label, value] of entries) {
    const item = document.createElement('div');
    item.className = 'track-demo__summary-item';
    const term = document.createElement('dt');
    term.textContent = label;
    const description = document.createElement('dd');
    description.textContent = value;
    item.append(term, description);
    summary.append(item);
  }

  return summary;
}

function createLegend(): HTMLElement {
  const legend = document.createElement('ul');
  legend.className = 'track-demo__legend';
  const entries = [
    ['coin', 'Token'],
    ['obstacle', 'Prepreka'],
    ['boost', 'Boost'],
  ] as const;

  for (const [type, label] of entries) {
    const item = document.createElement('li');
    const marker = document.createElement('span');
    marker.className = `track-preview__marker track-preview__marker--${type}`;
    marker.setAttribute('aria-hidden', 'true');
    item.append(marker, document.createTextNode(label));
    legend.append(item);
  }

  return legend;
}

function createTrackPlot(data: TrackData): HTMLElement {
  const preview = document.createElement('div');
  preview.className = 'track-preview';
  preview.setAttribute('aria-label', 'Staza odozgo prikazana kroz devet traka');

  const levelLabels = document.createElement('div');
  levelLabels.className = 'track-preview__levels';
  for (const level of levels) {
    const label = document.createElement('span');
    label.textContent = `Nivo ${level}`;
    levelLabels.append(label);
  }

  const laneLabels = document.createElement('div');
  laneLabels.className = 'track-preview__lane-labels';

  const plot = document.createElement('div');
  plot.className = 'track-preview__plot';
  plot.style.height = `${Math.max(720, Math.round(data.length_z * 0.42))}px`;

  for (const level of levels) {
    for (let col = 0; col < 3; col += 1) {
      const laneLabel = document.createElement('span');
      laneLabel.textContent = `N${level} · ${columnNames[col]}`;
      laneLabels.append(laneLabel);

      const lane = document.createElement('div');
      lane.className = 'track-preview__lane';
      lane.setAttribute('aria-label', `Nivo ${level}, kolona ${col}`);

      for (const object of data.objects) {
        if (object.level !== level || object.col !== col) {
          continue;
        }

        const marker = document.createElement('span');
        marker.className = `track-preview__marker track-preview__marker--${object.type}`;
        marker.style.top = `${100 - (object.z / data.length_z) * 100}%`;
        marker.title = `${object.id}: ${object.type}, z=${object.z}, kolona=${object.col}, nivo=${object.level}`;
        marker.setAttribute('aria-label', marker.title);
        lane.append(marker);
      }

      plot.append(lane);
    }
  }

  const start = document.createElement('span');
  start.className = 'track-preview__endpoint track-preview__endpoint--start';
  start.textContent = 'START';
  const finish = document.createElement('span');
  finish.className = 'track-preview__endpoint track-preview__endpoint--finish';
  finish.textContent = 'CILJ';
  plot.append(start, finish);

  preview.append(levelLabels, laneLabels, plot);
  return preview;
}

export function createTrackPreview(container: HTMLElement, data: TrackData = track): void {
  container.className = 'track-demo';

  const heading = document.createElement('h1');
  heading.textContent = 'Pregled staze';

  const description = document.createElement('p');
  description.textContent = 'Dev traka čita isti TrackData JSON koji koriste igra i server. z raste odozdo nagore.';

  const routeNote = document.createElement('p');
  routeNote.className = 'track-demo__route-note';
  routeNote.textContent = 'Tokeni su raspoređeni u sporedne linije koje traže promene polja; prepreke ostavljaju slobodan prolaz, a boostovi su retki.';

  container.replaceChildren(heading, description, createTrackSummary(data), createLegend(), routeNote, createTrackPlot(data));
}