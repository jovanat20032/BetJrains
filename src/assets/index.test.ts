import { describe, expect, it } from 'vitest';
import {
  AGENTS,
  IDE_TOKENS,
  createIdeTokenGeometry,
  createIdeTokenPalette,
  getIdeTokenForCoin,
  loadModel,
} from './index';

describe('asset fallbacks and agent metadata', () => {
  it('falls back to primitive geometry when a model is unavailable', async () => {
    await expect(loadModel('plane')).resolves.toBeNull();
  });

  it('provides a 3D JetBrains IDE token mesh for loadModel("coin")', async () => {
    const mesh = await loadModel('coin', 'pc');
    expect(mesh).not.toBeNull();
    expect(mesh?.name).toBe('ide-token-pc');
  });

  it('provides metadata for all supported agents', () => {
    expect(Object.keys(AGENTS)).toEqual(['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie']);
    expect(AGENTS.copilot.boostDescription).toContain('tokene');
  });

  it('defines all 13 JetBrains IDE tokens and maps track coins deterministically', () => {
    expect(IDE_TOKENS.map((t) => t.code)).toEqual([
      'IJ',
      'PC',
      'WS',
      'RD',
      'CL',
      'PS',
      'GO',
      'RM',
      'RR',
      'DG',
      'AS',
      'MPS',
      'DL',
    ]);
    expect(getIdeTokenForCoin('coin-01').code).toBe('IJ');
    expect(getIdeTokenForCoin('coin-13').code).toBe('DL');
    expect(getIdeTokenForCoin('coin-14').code).toBe('IJ');
  });

  it('builds a valid beveled 3D token geometry and shared palette', () => {
    const geom = createIdeTokenGeometry();
    expect(geom.groups.length).toBeGreaterThanOrEqual(2);
    expect(geom.getAttribute('position').count).toBeGreaterThan(0);
    geom.dispose();

    const palette = createIdeTokenPalette(64);
    expect(palette.sets).toHaveLength(13);
    expect(palette.getMaterialsForCoin('coin-02')).toBe(palette.byId.pc.materials);
    palette.dispose();
  });
});