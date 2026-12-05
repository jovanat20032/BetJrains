import { afterEach, describe, expect, it } from 'vitest';
import trackJson from '../../../shared/track.json';
import { createTrackPreview } from './index';

afterEach(() => document.body.replaceChildren());

describe('dev track preview', () => {
  it('renders nine lanes and every track object in its cell', () => {
    const container = document.createElement('main');
    document.body.append(container);
    createTrackPreview(container);

    expect(container.querySelectorAll('.track-preview__lane')).toHaveLength(9);
    expect(container.querySelectorAll('.track-preview__marker[title]')).toHaveLength(trackJson.objects.length);
    expect(container.querySelectorAll('.track-preview__marker--coin').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.track-preview__marker--obstacle').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.track-preview__plot .track-preview__marker--boost')).toHaveLength(0);
    expect(container.querySelectorAll('.track-preview__plot .track-preview__marker--double-score').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.track-preview__plot .track-preview__marker--magnet').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.track-preview__plot .track-preview__marker--repair-kit').length).toBeGreaterThan(0);
  });
});