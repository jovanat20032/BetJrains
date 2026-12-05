import { describe, expect, it } from 'vitest';
import { AVAILABLE_THEMES, THEMES } from './index';

describe('MVP IDE themes', () => {
  it('makes the four agreed themes available with valid palettes', () => {
    expect(AVAILABLE_THEMES.map((theme) => theme.id)).toEqual(['pycharm', 'intellij', 'webstorm', 'goland']);
    for (const theme of AVAILABLE_THEMES) {
      expect(theme.gradient.length).toBeGreaterThanOrEqual(2);
      expect(theme.gradient.length).toBeLessThanOrEqual(3);
      expect([...theme.gradient, theme.background, theme.accent].every((color) => /^#[0-9A-F]{6}$/i.test(color))).toBe(true);
    }
    expect(THEMES.intellij?.name).toBe('IntelliJ IDEA');
  });
});