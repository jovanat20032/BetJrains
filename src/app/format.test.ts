import { describe, expect, it } from 'vitest';
import { defaultPlaneForAgent, formatDelta, formatSeconds, validateNicknameInput } from './format.ts';

describe('format helpers', () => {
  it('formats milliseconds into 2-decimal seconds', () => {
    expect(formatSeconds(0)).toBe('0.00 s');
    expect(formatSeconds(31420)).toBe('31.42 s');
    expect(formatSeconds(950)).toBe('0.95 s');
  });

  it('formats ghost deltas with sign', () => {
    expect(formatDelta(null)).toBe('--');
    expect(formatDelta(-850)).toBe('-0.85 s');
    expect(formatDelta(1200)).toBe('+1.20 s');
    expect(formatDelta(0)).toBe('-0.00 s');
  });

  it('validates nicknames including Serbian diacritics and trimming', () => {
    expect(validateNicknameInput('  Jovana  ')).toEqual({ ok: true, nickname: 'Jovana' });
    expect(validateNicknameInput('A')).toEqual({ ok: false, reason: 'too_short' });
    expect(validateNicknameInput('12345678901234567')).toEqual({ ok: false, reason: 'too_long' });
    expect(validateNicknameInput('šupak')).toEqual({ ok: false, reason: 'profanity' });
    expect(validateNicknameInput('supak')).toEqual({ ok: false, reason: 'profanity' });
    expect(validateNicknameInput('Pička123')).toEqual({ ok: false, reason: 'profanity' });
    expect(validateNicknameInput('Miloš Đ.')).toEqual({ ok: true, nickname: 'Miloš Đ.' });
  });

  it('derives the aircraft from the selected agent', () => {
    expect(defaultPlaneForAgent('claude-code')).toBe('claude-plane');
    expect(defaultPlaneForAgent('chatgpt')).toBe('chatgpt-spitfire');
    expect(defaultPlaneForAgent('copilot')).toBe('copilot-concord');
    expect(defaultPlaneForAgent('gemini')).toBe('gemini-plane');
    expect(defaultPlaneForAgent('junie')).toBe('junie-ufo');
  });
});
