export type MoveTrial = 'fixed' | 'tour' | 'all';

/**
 * 比較用の徒歩移動。採用値ではない。
 * 巡航は手動歩行と同じ 2.8 m/s。8 秒を超える距離だけ速度を上げ、上限は 4.0 m/s。
 * 4.0 m/s でも 8 秒を超える距離は、速度上限を優先して所要時間を延ばす。
 */
export const WALK_TRIAL = {
  cruise: 2.8,
  maxSpeed: 4,
  accel: 1.8,
  softDuration: 8,
  turnRate: 1.8,
  minTurn: 0.35,
  maxTurn: 0.9,
  alignTime: 0.4,
} as const;

export type WalkPlan = {
  distance: number;
  speed: number;
  peakSpeed: number;
  travelDuration: number;
  triangular: boolean;
};

export function parseMoveTrial(debug: boolean, value: string | null): MoveTrial {
  if (!debug) return 'fixed';
  if (value === 'tour' || value === 'all' || value === 'fixed') return value;
  return 'fixed';
}

export function usesWalkMove(trial: MoveTrial, touring: boolean): boolean {
  return trial === 'all' || (trial === 'tour' && touring);
}

function travelDurationAt(distance: number, speed: number, accel: number): { duration: number; peakSpeed: number; triangular: boolean } {
  if (distance <= 1e-6) return { duration: 0, peakSpeed: 0, triangular: true };
  const rampDistance = (speed * speed) / (2 * accel);
  if (2 * rampDistance >= distance) {
    const peakSpeed = Math.sqrt(accel * distance);
    return { duration: 2 * peakSpeed / accel, peakSpeed, triangular: true };
  }
  return { duration: 2 * (speed / accel) + (distance - 2 * rampDistance) / speed, peakSpeed: speed, triangular: false };
}

export function planWalk(distance: number): WalkPlan {
  const length = Math.max(0, distance);
  let speed: number = WALK_TRIAL.cruise;
  let planned = travelDurationAt(length, speed, WALK_TRIAL.accel);
  if (planned.duration > WALK_TRIAL.softDuration) {
    let low: number = WALK_TRIAL.cruise;
    let high: number = WALK_TRIAL.maxSpeed;
    for (let i = 0; i < 24; i++) {
      const mid = (low + high) / 2;
      if (travelDurationAt(length, mid, WALK_TRIAL.accel).duration > WALK_TRIAL.softDuration) low = mid;
      else high = mid;
    }
    speed = high;
    planned = travelDurationAt(length, speed, WALK_TRIAL.accel);
  }
  return {
    distance: length,
    speed,
    peakSpeed: planned.peakSpeed,
    travelDuration: planned.duration,
    triangular: planned.triangular,
  };
}

export function walkDistanceAt(elapsed: number, plan: WalkPlan): number {
  if (plan.distance <= 0 || plan.travelDuration <= 0) return plan.distance;
  if (elapsed <= 0) return 0;
  if (elapsed >= plan.travelDuration) return plan.distance;
  const accel = WALK_TRIAL.accel;
  if (plan.triangular) {
    const half = plan.travelDuration / 2;
    if (elapsed <= half) return 0.5 * accel * elapsed * elapsed;
    const remain = plan.travelDuration - elapsed;
    return plan.distance - 0.5 * accel * remain * remain;
  }
  const ramp = plan.speed / accel;
  const rampDistance = 0.5 * accel * ramp * ramp;
  if (elapsed < ramp) return 0.5 * accel * elapsed * elapsed;
  if (elapsed > plan.travelDuration - ramp) {
    const remain = plan.travelDuration - elapsed;
    return plan.distance - 0.5 * accel * remain * remain;
  }
  return rampDistance + plan.speed * (elapsed - ramp);
}

export function walkTurnDuration(angle: number): number {
  const delta = Math.abs(angle);
  if (delta < 0.04) return 0;
  return Math.min(WALK_TRIAL.maxTurn, Math.max(WALK_TRIAL.minTurn, delta / WALK_TRIAL.turnRate));
}

export function shortestYaw(from: number, to: number): number {
  const turn = Math.PI * 2;
  const delta = ((to - from + Math.PI) % turn + turn) % turn - Math.PI;
  return from + delta;
}

export function smoothstep(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}
