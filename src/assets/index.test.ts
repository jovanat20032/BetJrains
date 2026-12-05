import { describe, expect, it } from 'vitest';
import { AGENTS, loadModel } from './index';

describe('asset fallbacks and agent metadata', () => {
  it('falls back to primitive geometry when a model is unavailable', async () => {
    await expect(loadModel('plane')).resolves.toBeNull();
  });

  it('provides metadata for all supported agents', () => {
    expect(Object.keys(AGENTS)).toEqual(['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie']);
    expect(AGENTS.copilot.boostDescription).toContain('tokene');
  });
});