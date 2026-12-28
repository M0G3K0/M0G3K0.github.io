import { describe, expect, it } from 'vitest';
import { parseBackTrial, parseTourEndTrial, parseUiStateTrial, parseZoomHint } from './ui-state-trial';

describe('ui state trial', () => {
  it('defaults to clear and allows the original HUD only in debug', () => {
    expect(parseUiStateTrial(false, 'clear')).toBe('clear');
    expect(parseUiStateTrial(false, 'current')).toBe('clear');
    expect(parseUiStateTrial(true, 'current')).toBe('current');
    expect(parseUiStateTrial(true, null)).toBe('clear');
    expect(parseUiStateTrial(true, 'clear')).toBe('clear');
    expect(parseUiStateTrial(true, 'nope')).toBe('clear');
  });

  it('compares BACK pull and tone, and tour last versus one loop, only inside clear', () => {
    expect(parseBackTrial(false, 'clear', 'tone')).toBe('pull');
    expect(parseBackTrial(true, 'current', 'tone')).toBe('pull');
    expect(parseBackTrial(true, 'clear', null)).toBe('pull');
    expect(parseBackTrial(true, 'clear', 'tone')).toBe('tone');
    expect(parseTourEndTrial(true, 'clear', 'loop')).toBe('loop');
    expect(parseTourEndTrial(true, 'clear', null)).toBe('last');
    expect(parseTourEndTrial(false, 'clear', 'loop')).toBe('last');
    expect(parseZoomHint(true, 'clear', '1')).toBe(true);
    expect(parseZoomHint(true, 'current', '1')).toBe(false);
    expect(parseZoomHint(false, 'clear', '1')).toBe(false);
  });
});
