// Which track is "current": shared/track.json (real, osoba 2) if it exists, else shared/track.test.json.
// import.meta.glob keeps this working before track.json is committed.
import type { TrackData } from '../../shared/types.ts';

const files = import.meta.glob<TrackData>('../../shared/track*.json', { eager: true, import: 'default' });
const real = files['../../shared/track.json'];
const test = files['../../shared/track.test.json'];

export function currentTrack(): TrackData {
  return real ?? test;
}

export function trackByVersion(v: number): TrackData | undefined {
  return Object.values(files).find((t) => t.track_version === v);
}
