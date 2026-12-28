import { describe, expect, it } from 'vitest';
import {
  WALK_TRIAL,
  parseMoveTrial,
  planCompact,
  planMove,
  planWalk,
  usesWalkMove,
  walkDistanceAt,
  walkTurnDuration,
} from './move-trial';

describe('move trial', () => {
  it('defaults to far for tours and only accepts overrides in debug', () => {
    expect(parseMoveTrial(false, 'tour')).toBe('far');
    expect(parseMoveTrial(false, 'all')).toBe('far');
    expect(parseMoveTrial(true, null)).toBe('far');
    expect(parseMoveTrial(true, 'fixed')).toBe('fixed');
    expect(parseMoveTrial(true, 'tour')).toBe('tour');
    expect(parseMoveTrial(true, 'all')).toBe('all');
    expect(parseMoveTrial(true, 'compact')).toBe('compact');
    expect(parseMoveTrial(true, 'far')).toBe('far');
    expect(parseMoveTrial(false, 'compact')).toBe('far');
    expect(usesWalkMove('far', false)).toBe(false);
    expect(usesWalkMove('far', true)).toBe(true);
    expect(usesWalkMove('fixed', true)).toBe(false);
    expect(usesWalkMove('tour', false)).toBe(false);
    expect(usesWalkMove('tour', true)).toBe(true);
    expect(usesWalkMove('all', false)).toBe(true);
  });

  it('takes longer for a far hop than a near hop and keeps peak speed within 4 m/s', () => {
    const near = planWalk(7);
    const far = planWalk(38.6);
    expect(near.travelDuration).toBeGreaterThan(1.8);
    expect(far.travelDuration).toBeGreaterThan(near.travelDuration);
    expect(near.peakSpeed).toBeLessThanOrEqual(WALK_TRIAL.cruise + 1e-6);
    expect(far.speed).toBeGreaterThan(WALK_TRIAL.cruise);
    expect(far.speed).toBeLessThanOrEqual(WALK_TRIAL.maxSpeed);
    expect(far.peakSpeed).toBeLessThanOrEqual(WALK_TRIAL.maxSpeed + 1e-6);
    expect(far.travelDuration).toBeGreaterThan(WALK_TRIAL.softDuration);
  });

  it('starts and stops gently and covers the planned distance', () => {
    const plan = planWalk(13);
    const early = walkDistanceAt(0.2, plan);
    const mid = walkDistanceAt(plan.travelDuration / 2, plan);
    const late = plan.distance - walkDistanceAt(plan.travelDuration - 0.2, plan);
    expect(early).toBeLessThan(0.08);
    expect(late).toBeLessThan(0.08);
    expect(mid).toBeGreaterThan(plan.distance * 0.35);
    expect(mid).toBeLessThan(plan.distance * 0.65);
    expect(walkDistanceAt(plan.travelDuration, plan)).toBeCloseTo(plan.distance, 6);
    expect(walkTurnDuration(0)).toBe(0);
    expect(walkTurnDuration(Math.PI / 2)).toBeGreaterThanOrEqual(WALK_TRIAL.minTurn);
    expect(walkTurnDuration(Math.PI)).toBeLessThanOrEqual(WALK_TRIAL.maxTurn);
  });

  it('blends only past the eight-second walking limit and reaches compact at 30 m', () => {
    const limit = WALK_TRIAL.maxSpeed * (8 - WALK_TRIAL.maxSpeed / WALK_TRIAL.accel);
    const before = planMove('far', true, limit - 0.001)!;
    const after = planMove('far', true, limit + 0.001)!;
    expect(before).toEqual(planWalk(limit - 0.001));
    expect(after.travelDuration).toBeCloseTo(before.travelDuration, 5);
    expect(Math.abs(after.peakSpeed - before.peakSpeed)).toBeLessThan(0.001);
    const mixed = planMove('far', true, 26.053)!;
    expect(mixed.travelDuration).toBeGreaterThan(planCompact(26.053).travelDuration);
    expect(mixed.travelDuration).toBeLessThan(8);
    expect(walkDistanceAt(mixed.travelDuration / 2, mixed)).toBeCloseTo(mixed.distance / 2, 6);
    expect(planMove('far', true, 30)).toEqual(planCompact(30));
    expect(planMove('far', false, 38.6)).toBeUndefined();
  });

  it('keeps compact hops between about 3 and 6 seconds and reports the faster peak', () => {
    const near = planCompact(7);
    const far = planCompact(38.6);
    expect(near.travelDuration).toBeGreaterThan(2.7);
    expect(near.travelDuration).toBeLessThan(3.3);
    expect(far.travelDuration).toBeGreaterThan(5.6);
    expect(far.travelDuration).toBeLessThan(6.4);
    expect(far.peakSpeed).toBeGreaterThan(WALK_TRIAL.maxSpeed);
    expect(planMove('far', true, 7)?.travelDuration).toBeCloseTo(planWalk(7).travelDuration, 5);
    expect(planMove('far', true, 13)?.travelDuration).toBeCloseTo(planWalk(13).travelDuration, 5);
    expect(planMove('far', true, 38.6)?.travelDuration).toBeCloseTo(far.travelDuration, 5);
    expect(planMove('compact', false, 38.6)).toBeUndefined();
  });
});
