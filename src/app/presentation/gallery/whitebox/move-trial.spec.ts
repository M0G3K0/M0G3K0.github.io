import { describe, expect, it } from 'vitest';
import {
  WALK_TRIAL,
  parseMoveTrial,
  planWalk,
  usesWalkMove,
  walkDistanceAt,
  walkTurnDuration,
} from './move-trial';

describe('move trial', () => {
  it('keeps the fixed product move unless debug selects a comparison', () => {
    expect(parseMoveTrial(false, 'tour')).toBe('fixed');
    expect(parseMoveTrial(false, 'all')).toBe('fixed');
    expect(parseMoveTrial(true, null)).toBe('fixed');
    expect(parseMoveTrial(true, 'fixed')).toBe('fixed');
    expect(parseMoveTrial(true, 'tour')).toBe('tour');
    expect(parseMoveTrial(true, 'all')).toBe('all');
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
});
