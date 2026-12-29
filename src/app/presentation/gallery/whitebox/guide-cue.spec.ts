import { describe, expect, it } from 'vitest';
import { GuideCue } from './guide-cue';

describe('guide cue in free exploration', () => {
  it('requires a lost view and repeated scan directions after being armed', () => {
    const cue = new GuideCue();
    cue.arm(1);
    expect(cue.ready(10, 8)).toBe(false);
    [0.3, -0.3, 0.3].forEach(delta => cue.observe(10, delta, true));
    expect(cue.ready(11, 1)).toBe(false);
    cue.observe(12, 0.3, false);
    cue.observe(12, -0.2, false);
    expect(cue.ready(12.6, 0.6)).toBe(false);
    cue.observe(13, 0.2, false);
    expect(cue.ready(13.2, 0.2)).toBe(false);
    expect(cue.ready(13.6, 0.6)).toBe(true);
    expect(cue.ready(26, 0.8)).toBe(false);
  });

  it('cancels and does not loop, with separate cooldowns for different works', () => {
    const cue = new GuideCue();
    cue.request(3);
    expect(cue.ready(3.1, 0)).toBe(true);
    cue.begin(4, 3.1);
    cue.finishIfDue(4.6);
    expect(cue.active).toBeUndefined();
    expect(cue.ready(5, 2)).toBe(false);
    expect(cue.available(4, 10)).toBe(false);
    expect(cue.available(5, 10)).toBe(true);
    expect(cue.available(4, 49)).toBe(true);
    cue.begin(5, 10);
    cue.cancel();
    expect(cue.active).toBeUndefined();
    cue.arm(11);
    cue.leaveExploration();
    [0.3, -0.3, 0.3].forEach(delta => cue.observe(12, delta, false));
    expect(cue.ready(13, 0.8)).toBe(false);
  });
});
