import { describe, expect, it } from 'vitest';
import {
  CURRENT_WATER,
  DEPTH_WATER,
  RIPPLE_WATER,
  mirrorOpacity,
  parseWaterTrial,
  reflectionMix,
} from './water-trial';

describe('water trial', () => {
  it('keeps the product default when debug is off', () => {
    expect(parseWaterTrial(false, 'ripple')).toBe('current');
    expect(parseWaterTrial(false, 'depth')).toBe('current');
    expect(parseWaterTrial(true, null)).toBe('current');
    expect(parseWaterTrial(true, 'ripple')).toBe('ripple');
    expect(parseWaterTrial(true, 'depth')).toBe('depth');
  });

  it('makes the ripple trial finer and smaller without changing depth values', () => {
    expect(RIPPLE_WATER.highFreqA).toBeGreaterThan(CURRENT_WATER.highFreqA);
    expect(RIPPLE_WATER.highAmpY).toBeLessThan(CURRENT_WATER.highAmpA);
    expect(RIPPLE_WATER.highAmpA).toBeLessThan(CURRENT_WATER.highAmpA);
    expect(RIPPLE_WATER.mirrorAmpA).toBeLessThan(CURRENT_WATER.mirrorAmpA);
    expect(RIPPLE_WATER.mirrorFreqA).toBeGreaterThan(CURRENT_WATER.mirrorFreqA);
    expect(RIPPLE_WATER.glintFreq).toBeGreaterThan(CURRENT_WATER.glintFreq);
    expect(reflectionMix('ripple', 0)).toBe(CURRENT_WATER.highMix);
    expect(mirrorOpacity('ripple', 12)).toBe(CURRENT_WATER.mirrorOpacity);
  });

  it('fades depth-trial reflection and mirror with distance and leaves current mix flat', () => {
    expect(reflectionMix('current', 0)).toBe(CURRENT_WATER.highMix);
    expect(reflectionMix('current', 24)).toBe(CURRENT_WATER.highMix);
    expect(reflectionMix('depth', 0)).toBe(DEPTH_WATER.highMixNear);
    expect(reflectionMix('depth', DEPTH_WATER.fadeDistance)).toBeCloseTo(DEPTH_WATER.highMixFar);
    expect(reflectionMix('depth', 12)).toBeLessThan(reflectionMix('depth', 2));
    expect(mirrorOpacity('depth', 20)).toBeLessThan(mirrorOpacity('depth', 2));
    expect(DEPTH_WATER.shadowOpacity).toBeLessThan(CURRENT_WATER.shadowOpacity);
    expect(DEPTH_WATER.shadowScaleY).toBeGreaterThan(CURRENT_WATER.shadowScaleY);
  });
});
