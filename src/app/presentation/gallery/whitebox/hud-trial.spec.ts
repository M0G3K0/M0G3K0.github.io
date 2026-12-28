import { describe, expect, it } from 'vitest';
import { hudIdleOpacity, hudTrialClass, parseHudTrial } from './hud-trial';

describe('hud trial', () => {
  it('uses bracket HUD on the product preview and keeps comparison trials in debug', () => {
    expect(parseHudTrial(false, 'frame')).toBe('bracket');
    expect(parseHudTrial(false, 'current')).toBe('bracket');
    expect(parseHudTrial(true, null)).toBe('bracket');
    expect(parseHudTrial(true, 'current')).toBe('current');
    expect(parseHudTrial(true, 'frame')).toBe('frame');
    expect(parseHudTrial(true, 'bracket')).toBe('bracket');
    expect(parseHudTrial(true, 'nope')).toBe('bracket');
  });

  it('does not fade trial HUDs to the unreadable 20% idle state', () => {
    expect(hudIdleOpacity('current')).toBe(0.2);
    expect(hudIdleOpacity('frame')).toBeGreaterThanOrEqual(0.85);
    expect(hudIdleOpacity('bracket')).toBeGreaterThanOrEqual(0.85);
  });

  it('maps trial names to independent HUD classes', () => {
    expect(hudTrialClass('current')).toBe('');
    expect(hudTrialClass('frame')).toBe('hud-trial-frame');
    expect(hudTrialClass('bracket')).toBe('hud-trial-bracket');
  });
});
