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

describe('lead comparison contexts', () => {
  it('offers once at a quiet entrance and replaces that context after exploration starts', () => {
    const entry = new GuideCue();
    entry.arm(0, 'entry');
    expect(entry.ready(6.9, 6.9)).toBe(false);
    expect(entry.ready(7, 7)).toBe(true);
    entry.explore(2);
    expect(entry.ready(8, 6)).toBe(false);
    [0.24, -0.24, 0.24, -0.24].forEach(delta => entry.observe(9, delta, true));
    expect(entry.ready(9, 0.5)).toBe(false);
    expect(entry.ready(10, 1.2)).toBe(true);
  });

  it('allows a short continuation for a cue that started outside the view', () => {
    const cue = new GuideCue();
    cue.begin(3, 8, 1.2, true);
    cue.cancel();
    expect(cue.continuation(12)).toBe(3);
    expect(cue.available(3, 12)).toBe(false);
    cue.begin(3, 12, 2.18);
    expect(cue.continuation(13)).toBeUndefined();
    cue.finishIfDue(13.6);
    expect(cue.active?.work).toBe(3);
    cue.finishIfDue(14.3);
    expect(cue.active).toBeUndefined();
  });
});
