import { describe, expect, it } from 'vitest';
import { isPlaneId } from '../../shared/constants';
import {
  AGENTS,
  DEFAULT_PLANE_ID,
  IDE_TOKENS,
  createDoubleTokenModel,
  PLANES,
  createIdeTokenGeometry,
  createIdeTokenPalette,
  getDefaultPlaneId,
  getIdeTokenForCoin,
  getPlaneAssetUrl,
  getPlanePreviewUrl,
  loadModel,
} from './index';

describe('asset fallbacks and agent metadata', () => {
  it('maps every selectable plane to a model asset and an agent default', () => {
    expect(PLANES.map((plane) => plane.id)).toEqual([
      'claude-plane',
      'chatgpt-spitfire',
      'copilot-concord',
      'gemini-plane',
      'junie-ufo',
    ]);
    for (const plane of PLANES) {
      expect(getPlaneAssetUrl(plane.id)).toContain(plane.file);
      expect(getPlanePreviewUrl(plane.id)).toContain(plane.previewFile);
      expect(getDefaultPlaneId(plane.agent)).toBe(plane.id);
      expect(isPlaneId(plane.id)).toBe(true);
    }
    expect(DEFAULT_PLANE_ID).toBe('claude-plane');
    expect(isPlaneId('missing-plane')).toBe(false);
  });

  it('falls back when a non-plane model is unavailable', async () => {
    await expect(loadModel('obstacle')).resolves.toBeNull();
  });

  it('provides a 3D JetBrains IDE token mesh for loadModel("coin")', async () => {
    const mesh = await loadModel('coin', 'pc');
    expect(mesh).not.toBeNull();
    expect(mesh?.name).toBe('ide-token-pc');
  });

  it('provides the 3D 2X double-tokens power-up for loadModel("double-token") and "double-score"', async () => {
    const group = await loadModel('double-token');
    expect(group).not.toBeNull();
    expect(group?.name).toBe('powerup-token-2x');
    expect(group?.children.length).toBeGreaterThanOrEqual(2);

    const doubleScore = await loadModel('double-score');
    expect(doubleScore).not.toBeNull();
    expect(doubleScore?.name).toBe('powerup-token-2x');
  });

  it('safely handles GLB pickup loaders (magnet & repair-kit) in non-HTTP test environments', async () => {
    await expect(loadModel('magnet')).resolves.toBeNull();
    await expect(loadModel('repair-kit')).resolves.toBeNull();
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

  it('builds a valid beveled 3D token geometry, shared palette, and 2X power-up model', () => {
    const geom = createIdeTokenGeometry();
    expect(geom.groups.length).toBeGreaterThanOrEqual(2);
    expect(geom.getAttribute('position').count).toBeGreaterThan(0);
    geom.dispose();

    const palette = createIdeTokenPalette(64);
    expect(palette.sets).toHaveLength(13);
    expect(palette.getMaterialsForCoin('coin-02')).toBe(palette.byId.pc.materials);
    palette.dispose();

    const doubleToken = createDoubleTokenModel({ textureSize: 64 });
    expect(doubleToken.group.name).toBe('powerup-token-2x');
    expect(doubleToken.ring.children).toHaveLength(5); // 1 orbital torus + 4 diamond sparkles
    doubleToken.dispose();
  });
});