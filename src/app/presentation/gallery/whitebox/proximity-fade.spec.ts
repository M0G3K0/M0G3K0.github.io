import { describe, expect, it } from 'vitest';
import { hitsThrough, proximityOpacity, PROXIMITY_FADE } from './proximity-fade';

describe('proximity fade', () => {
  it('keeps focused boards opaque and fades nearby boards toward 15%', () => {
    expect(proximityOpacity(0.4, true)).toBe(1);
    expect(proximityOpacity(2.2, false)).toBe(1);
    expect(proximityOpacity(PROXIMITY_FADE.start, false)).toBe(1);
    expect(proximityOpacity(1.1, false)).toBeLessThan(1);
    expect(proximityOpacity(1.1, false)).toBeGreaterThan(PROXIMITY_FADE.minOpacity);
    expect(proximityOpacity(0.4, false)).toBeCloseTo(PROXIMITY_FADE.minOpacity, 5);
  });
  it('lets taps pass through a faded board', () => {
    expect(hitsThrough(1)).toBe(false);
    expect(hitsThrough(proximityOpacity(0.8, false))).toBe(true);
  });
});
