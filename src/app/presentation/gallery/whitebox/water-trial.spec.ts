import { describe, expect, it } from 'vitest';
import {
  CURRENT_WALK_RIPPLE,
  CURRENT_WATER,
  DEPTH_WATER,
  FLOOR_WALK_RIPPLE,
  FLOOR_WATER,
  RIPPLE_WATER,
  fadeAmount,
  floorTint,
  FLOOR_RIPPLE_BAND,
  mirrorOpacity,
  DUST_MODEST,
  FLOOR_DRIFT,
  FLOOR_MELT,
  FLOOR_WASH,
  MODEST_WALK_RIPPLE,
  floorDriftAttenuation,
  floorDriftPhase,
  floorWalkRipple,
  parseDustTrial,
  parseWalkRippleTrial,
  parseWaterLook,
  parseWaterMotion,
  parseWaterTrial,
  usesMeltLook,
  usesSingleSampleLook,
  usesWashLook,
  reflectionMix,
  shouldSpawnFloorRipple,
  walkRippleBandRadius,
  walkRippleLead,
  walkRippleRadius,
} from './water-trial';

describe('water trial', () => {
  it('uses floor water on the product preview and keeps comparison trials in debug', () => {
    expect(parseWaterTrial(false, 'ripple')).toBe('floor');
    expect(parseWaterTrial(false, 'depth')).toBe('floor');
    expect(parseWaterTrial(false, 'current')).toBe('floor');
    expect(parseWaterTrial(true, null)).toBe('floor');
    expect(parseWaterTrial(true, 'current')).toBe('current');
    expect(parseWaterTrial(true, 'ripple')).toBe('ripple');
    expect(parseWaterTrial(true, 'depth')).toBe('depth');
    expect(parseWaterTrial(true, 'floor')).toBe('floor');
    expect(parseWaterMotion(false, 'drift')).toBe('still');
    expect(parseWaterMotion(true, null)).toBe('still');
    expect(parseWaterMotion(true, 'drift')).toBe('drift');
    expect(parseWaterMotion(true, 'swell')).toBe('swell');
    expect(parseWaterMotion(false, 'swell')).toBe('still');
    expect(parseWaterMotion(true, 'swell-refined')).toBe('swell-refined');
    expect(parseWaterMotion(false, 'swell-refined')).toBe('still');
    expect(parseWaterMotion(true, 'swell-visible')).toBe('swell-visible');
    expect(parseWaterMotion(false, 'swell-visible')).toBe('still');
    expect(parseWaterMotion(true, 'swell-continuous')).toBe('swell-continuous');
    expect(parseWaterMotion(false, 'swell-continuous')).toBe('still');
    expect(parseWaterLook(false, 'ghost')).toBe('contact');
    expect(parseWaterLook(false, 'wash')).toBe('contact');
    expect(parseWaterLook(true, null)).toBe('contact');
    for (const look of ['ghost', 'melt', 'soft', 'wash', 'contact']) expect(parseWaterLook(true, look)).toBe(look);
    expect(parseDustTrial(false, 'current')).toBe('off');
    expect(parseDustTrial(true, null)).toBe('off');
    for (const dust of ['current', 'nearoff', 'off', 'modest']) expect(parseDustTrial(true, dust)).toBe(dust);
    expect(parseWalkRippleTrial(false, 'current')).toBe('modest');
    expect(parseWalkRippleTrial(true, null)).toBe('modest');
    expect(parseWalkRippleTrial(true, 'current')).toBe('current');
    expect(parseWalkRippleTrial(true, 'modest')).toBe('modest');
  });

  it('uses a single wash sample for contact and only delays the start of the fade', () => {
    expect(usesWashLook('contact')).toBe(true);
    expect(usesSingleSampleLook('contact')).toBe(true);
    expect(FLOOR_WASH.contactFadeStart).toBeGreaterThan(FLOOR_WASH.fadeStart);
    expect(FLOOR_WASH.contactFadeStart).toBeLessThan(FLOOR_WASH.reachPad + 2 * FLOOR_WASH.reachScale);
    expect(MODEST_WALK_RIPPLE).toMatchObject({ rings: 2, life: 1.15, expand: 2.8, alpha: 0.11 });
  });

  it('keeps melt and soft comparison taps far below the ghost offsets', () => {
    expect(usesMeltLook('ghost')).toBe(false);
    expect(usesMeltLook('melt')).toBe(true);
    expect(usesMeltLook('soft')).toBe(true);
    expect(usesMeltLook('wash')).toBe(true);
    expect(usesWashLook('melt')).toBe(false);
    expect(usesWashLook('wash')).toBe(true);
    expect(usesSingleSampleLook('melt')).toBe(true);
    expect(usesSingleSampleLook('wash')).toBe(true);
    expect(usesSingleSampleLook('soft')).toBe(false);
    expect(FLOOR_WASH.ampX).toBeGreaterThan(FLOOR_WATER.highAmpA);
    expect(FLOOR_WASH.ampX).toBeLessThan(0.007);
    expect(FLOOR_WASH.ampY).toBeLessThan(FLOOR_WATER.highAmpY * 1.8);
    expect(FLOOR_WASH.keepAway).toBeLessThan(0.12);
    expect(FLOOR_WASH.keepContact).toBeLessThan(0.96);
    expect(FLOOR_WASH.keepContact).toBeGreaterThan(FLOOR_WASH.keepAway);
    expect(FLOOR_WASH.keepFar).toBeLessThan(0.25);
    expect(FLOOR_WASH.farEnd).toBeGreaterThan(FLOOR_WASH.farStart);
    expect(FLOOR_WASH.reachScale).toBeGreaterThan(0.55);
    expect(FLOOR_WASH.reachScale).toBeLessThan(0.9);
    expect(FLOOR_WASH.mirrorKeepFar).toBeLessThan(FLOOR_MELT.mirrorKeepFar);
    expect(MODEST_WALK_RIPPLE.alpha).toBeLessThan(FLOOR_WALK_RIPPLE.alpha);
    expect(MODEST_WALK_RIPPLE.life).toBeLessThan(FLOOR_WALK_RIPPLE.life);
    expect(MODEST_WALK_RIPPLE.expand).toBeLessThan(FLOOR_WALK_RIPPLE.expand);
    expect(MODEST_WALK_RIPPLE.rings).toBeLessThan(FLOOR_WALK_RIPPLE.rings);
    expect(MODEST_WALK_RIPPLE.band[3] - MODEST_WALK_RIPPLE.band[0]).toBeLessThan(FLOOR_WALK_RIPPLE.band[3] - FLOOR_WALK_RIPPLE.band[0]);
    expect(floorWalkRipple('current')).toBe(FLOOR_WALK_RIPPLE);
    expect(floorWalkRipple('modest')).toBe(MODEST_WALK_RIPPLE);
    expect(FLOOR_MELT.highSoft * 2.2).toBeLessThan(FLOOR_WATER.highBlur);
    expect(FLOOR_MELT.highSoft * 2.2).toBeLessThan(FLOOR_WATER.highBlurV);
    expect(FLOOR_MELT.mirrorSoft * 1.4).toBeLessThan(FLOOR_WATER.mirrorBlur);
    expect(FLOOR_MELT.keepNear).toBeLessThan(0.3);
    expect(FLOOR_MELT.mirrorKeepFar).toBeLessThan(0.2);
    expect(FLOOR_MELT.fadeEnd).toBeGreaterThan(FLOOR_MELT.fadeStart);
    expect(DUST_MODEST.opacity).toBeLessThan(0.28);
    expect(DUST_MODEST.size).toBeLessThan(0.035);
  });

  it('keeps drift periods between 10 and 20 seconds and advances phase over time', () => {
    expect(FLOOR_DRIFT.periodX).toBeGreaterThanOrEqual(10);
    expect(FLOOR_DRIFT.periodX).toBeLessThanOrEqual(20);
    expect(FLOOR_DRIFT.periodZ).toBeGreaterThanOrEqual(10);
    expect(FLOOR_DRIFT.periodZ).toBeLessThanOrEqual(20);
    expect(FLOOR_DRIFT.periodD).toBeGreaterThanOrEqual(10);
    expect(FLOOR_DRIFT.periodD).toBeLessThanOrEqual(20);
    expect(FLOOR_DRIFT.periodBreath).toBeGreaterThanOrEqual(10);
    expect(FLOOR_DRIFT.periodBreath).toBeLessThanOrEqual(20);
    expect(new Set([FLOOR_DRIFT.periodX, FLOOR_DRIFT.periodZ, FLOOR_DRIFT.periodD, FLOOR_DRIFT.periodBreath]).size).toBe(4);
    expect(FLOOR_DRIFT.lattice).toBeLessThan(1);
    expect(FLOOR_DRIFT.ampX).toBeGreaterThan(FLOOR_WATER.highAmpA);
    expect(FLOOR_DRIFT.ampX).toBeLessThan(0.008);
    expect(FLOOR_DRIFT.ampY).toBeGreaterThan(FLOOR_WATER.highAmpY);
    expect(FLOOR_DRIFT.ampY).toBeLessThan(0.006);
    expect(FLOOR_DRIFT.sheen).toBeGreaterThan(FLOOR_WATER.glintStrength);
    expect(FLOOR_DRIFT.sheen).toBeLessThan(0.045);
    expect(FLOOR_DRIFT.floorBreath).toBeGreaterThan(0.01);
    expect(FLOOR_DRIFT.floorBreath).toBeLessThan(0.03);
    const start = floorDriftPhase(0);
    const later = floorDriftPhase(8);
    expect(later.x).toBeGreaterThan(start.x);
    expect(later.z).toBeGreaterThan(start.z);
    expect(later.d).toBeGreaterThan(start.d);
    expect(later.x).not.toBeCloseTo(later.z);
    expect(floorDriftAttenuation(0)).toBe(FLOOR_DRIFT.nearAtten);
    expect(floorDriftAttenuation(40)).toBeCloseTo(FLOOR_DRIFT.farAtten);
    expect(floorDriftAttenuation(20)).toBeLessThan(floorDriftAttenuation(4));
    expect(FLOOR_WALK_RIPPLE.rings).toBe(4);
    expect(FLOOR_WALK_RIPPLE.spawnDistance).toBe(0.9);
    expect(FLOOR_WALK_RIPPLE.life).toBe(1.7);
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

  it('matches depth-trial shader fade starts instead of a 0-to-1 smoothstep', () => {
    expect(fadeAmount(0, DEPTH_WATER.fadeDistance, DEPTH_WATER.fadeStartHigh)).toBe(0);
    expect(fadeAmount(DEPTH_WATER.fadeDistance * DEPTH_WATER.fadeStartHigh, DEPTH_WATER.fadeDistance, DEPTH_WATER.fadeStartHigh)).toBe(0);
    expect(reflectionMix('current', 0)).toBe(CURRENT_WATER.highMix);
    expect(reflectionMix('current', 24)).toBe(CURRENT_WATER.highMix);
    expect(reflectionMix('depth', 0)).toBe(DEPTH_WATER.highMixNear);
    expect(reflectionMix('depth', DEPTH_WATER.fadeDistance * DEPTH_WATER.fadeStartHigh)).toBe(DEPTH_WATER.highMixNear);
    expect(reflectionMix('depth', DEPTH_WATER.fadeDistance)).toBeCloseTo(DEPTH_WATER.highMixFar);
    expect(reflectionMix('depth', 12)).toBeLessThan(reflectionMix('depth', 2));
    expect(mirrorOpacity('depth', DEPTH_WATER.fadeDistance * DEPTH_WATER.fadeStartMirror)).toBe(DEPTH_WATER.mirrorOpacityNear);
    expect(mirrorOpacity('depth', 20)).toBeLessThan(mirrorOpacity('depth', 2));
    expect(floorTint('depth', 0)[0]).toBe(DEPTH_WATER.floorNear[0]);
    expect(floorTint('depth', DEPTH_WATER.fadeDistance)[0]).toBeCloseTo(DEPTH_WATER.floorFar[0]);
    expect(DEPTH_WATER.shadowOpacity).toBeLessThan(CURRENT_WATER.shadowOpacity);
    expect(DEPTH_WATER.shadowScaleY).toBeGreaterThan(CURRENT_WATER.shadowScaleY);
  });

  it('builds the floor trial from fine waves, a clearer floor, and earlier reflection fade', () => {
    expect(FLOOR_WATER.highFreqA).toBeGreaterThan(CURRENT_WATER.highFreqA);
    expect(FLOOR_WATER.highAmpA).toBeLessThan(CURRENT_WATER.highAmpA);
    expect(FLOOR_WATER.highBlur).toBeGreaterThan(RIPPLE_WATER.highBlur);
    expect(FLOOR_WATER.highBlurV).toBeGreaterThan(FLOOR_WATER.highBlur);
    expect(FLOOR_WATER.highAmpY).toBeLessThan(0.002);
    expect(FLOOR_WATER.highMixNear).toBeGreaterThan(0.44);
    expect(FLOOR_WATER.highMixNear).toBeLessThan(0.52);
    expect(FLOOR_WATER.highAmpA).toBeGreaterThan(0.0005);
    expect(FLOOR_WATER.mirrorOpacityNear).toBeGreaterThan(0.32);
    expect(FLOOR_WATER.fadeDistance).toBeGreaterThan(DEPTH_WATER.fadeDistance);
    expect(FLOOR_WATER.reflectionChroma).toBeLessThan(1);
    expect(FLOOR_WATER.floorNear[0]).toBeLessThan(DEPTH_WATER.floorNear[0]);
    expect(FLOOR_WATER.mirrorOpacityNear).toBeGreaterThan(0.24);
    expect(reflectionMix('floor', 0)).toBe(FLOOR_WATER.highMixNear);
    expect(reflectionMix('floor', FLOOR_WATER.fadeDistance * FLOOR_WATER.fadeStartHigh)).toBe(FLOOR_WATER.highMixNear);
    expect(reflectionMix('floor', 10)).toBeLessThan(reflectionMix('floor', 2));
    expect(reflectionMix('floor', FLOOR_WATER.fadeDistance)).toBeCloseTo(FLOOR_WATER.highMixFar);
    expect(mirrorOpacity('floor', FLOOR_WATER.fadeDistance * FLOOR_WATER.fadeStartMirror)).toBe(FLOOR_WATER.mirrorOpacityNear);
    expect(mirrorOpacity('floor', 12)).toBeLessThan(mirrorOpacity('floor', 2));
    expect(floorTint('floor', 0)[0]).toBe(FLOOR_WATER.floorNear[0]);
    expect(floorTint('floor', FLOOR_WATER.fadeDistance * FLOOR_WATER.fadeStartFloor)).toEqual([...FLOOR_WATER.floorNear]);
    expect(floorTint('floor', 2)[2]).toBeLessThan(floorTint('depth', 2)[2]);
    expect(FLOOR_WATER.fadeStartFloor).toBeGreaterThan(FLOOR_WATER.fadeStartHigh);
    expect(floorTint('floor', FLOOR_WATER.fadeDistance)[0]).toBeCloseTo(FLOOR_WATER.floorFar[0]);
    expect(FLOOR_WATER.shadowOpacity).toBeLessThan(CURRENT_WATER.shadowOpacity);
  });

  it('lets the floor walk ripple reach the visible ground and keeps the product ripple short', () => {
    expect(CURRENT_WALK_RIPPLE.ahead).toBe(2);
    expect(walkRippleLead('current', CURRENT_WALK_RIPPLE.spawnDistance / 2.8)).toBeLessThan(2.8);
    expect(walkRippleLead('current', CURRENT_WALK_RIPPLE.life)).toBeLessThan(2.8);
    expect(FLOOR_WALK_RIPPLE.ahead).toBeGreaterThan(2);
    expect(FLOOR_WALK_RIPPLE.rings).toBeGreaterThan(1);
    expect(FLOOR_RIPPLE_BAND).toBeGreaterThan(0.6);
    expect(FLOOR_RIPPLE_BAND).toBeLessThan(0.76);
    expect(walkRippleBandRadius('floor', 0)).toBeLessThan(walkRippleRadius('floor', 0));
    expect(FLOOR_WALK_RIPPLE.expand * FLOOR_RIPPLE_BAND).toBeGreaterThan(2.8);
    expect(walkRippleLead('floor', 0)).toBeGreaterThan(3.5);
    expect(walkRippleLead('floor', 0.9)).toBeGreaterThan(2.8);
    expect(walkRippleLead('floor', 1.2)).toBeGreaterThan(walkRippleLead('floor', 0.9));
    expect(walkRippleLead('floor', FLOOR_WALK_RIPPLE.life, 0)).toBeGreaterThan(4);
    expect(walkRippleRadius('floor', FLOOR_WALK_RIPPLE.life)).toBeGreaterThan(walkRippleRadius('current', CURRENT_WALK_RIPPLE.life));
    expect(FLOOR_WALK_RIPPLE.alpha).toBeGreaterThan(CURRENT_WALK_RIPPLE.alpha);
    expect(FLOOR_WALK_RIPPLE.alpha).toBeLessThan(0.34);
    expect(FLOOR_WALK_RIPPLE.fadeIn).toBeGreaterThan(0);
  });

  it('spawns floor ripples for walking and tour travel, and skips focus transitions', () => {
    expect(shouldSpawnFloorRipple(false, false)).toBe(true);
    expect(shouldSpawnFloorRipple(false, true)).toBe(false);
    expect(shouldSpawnFloorRipple(true, true)).toBe(true);
    expect(shouldSpawnFloorRipple(true, false)).toBe(true);
  });
});
