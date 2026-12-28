export type MoveTrial = 'fixed' | 'tour' | 'all' | 'compact' | 'far';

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
  yawRate: 2.2,
} as const;

/**
 * 比較用の短い移動。採用値ではない。
 * 近い移動は約 3 秒、遠い移動は約 6 秒。速度上限は置かず、所要時間から速さを決める。
 */
export const COMPACT_TRIAL = {
  nearDuration: 3,
  farDuration: 6,
  nearDistance: 8,
  farDistance: 30,
  accel: 4.4,
  farWalkLimit: 8,
} as const;

export type WalkPlan = {
  distance: number;
  speed: number;
  peakSpeed: number;
  travelDuration: number;
  triangular: boolean;
  accel: number;
};

export function parseMoveTrial(debug: boolean, value: string | null): MoveTrial {
  if (debug && (value === 'tour' || value === 'all' || value === 'fixed' || value === 'compact')) return value;
  return 'far';
}

export function usesWalkMove(trial: MoveTrial, touring: boolean): boolean {
  return trial === 'all' || ((trial === 'tour' || trial === 'compact' || trial === 'far') && touring);
}

export function compactDuration(distance: number): number {
  if (distance <= COMPACT_TRIAL.nearDistance) return COMPACT_TRIAL.nearDuration;
  if (distance >= COMPACT_TRIAL.farDistance) return COMPACT_TRIAL.farDuration;
  const span = COMPACT_TRIAL.farDistance - COMPACT_TRIAL.nearDistance;
  const t = (distance - COMPACT_TRIAL.nearDistance) / span;
  return COMPACT_TRIAL.nearDuration + (COMPACT_TRIAL.farDuration - COMPACT_TRIAL.nearDuration) * t;
}

function speedForDuration(distance: number, duration: number, accel: number): number {
  let low = 0.2;
  let high = Math.max(1, distance / Math.max(duration, 0.2) * 2.5);
  for (let i = 0; i < 28; i++) {
    const mid = (low + high) / 2;
    if (travelDurationAt(distance, mid, accel).duration > duration) low = mid;
    else high = mid;
  }
  return high;
}

export function planCompact(distance: number, blend = 1): WalkPlan {
  const length = Math.max(0, distance);
  const duration = COMPACT_TRIAL.farWalkLimit + (compactDuration(length) - COMPACT_TRIAL.farWalkLimit) * blend;
  const accel = WALK_TRIAL.accel + (COMPACT_TRIAL.accel - WALK_TRIAL.accel) * blend;
  const speed = length <= 1e-6 ? 0 : speedForDuration(length, duration, accel);
  const planned = travelDurationAt(length, Math.max(speed, 0.2), accel);
  return {
    distance: length,
    speed,
    peakSpeed: planned.peakSpeed,
    travelDuration: planned.duration,
    triangular: planned.triangular,
    accel,
  };
}

export function planMove(trial: MoveTrial, touring: boolean, distance: number): WalkPlan | undefined {
  if (!usesWalkMove(trial, touring)) return undefined;
  if (trial === 'compact') return planCompact(distance);
  if (trial === 'far') {
    const walk = planWalk(distance);
    if (walk.travelDuration <= COMPACT_TRIAL.farWalkLimit) return walk;
    // 徒歩上限を超える距離から 30m まで、時間と加速度を連続的に短縮案へ移す。
    const limit = WALK_TRIAL.maxSpeed * (COMPACT_TRIAL.farWalkLimit - WALK_TRIAL.maxSpeed / WALK_TRIAL.accel);
    return planCompact(distance, smoothstep((distance - limit) / (COMPACT_TRIAL.farDistance - limit)));
  }
  return planWalk(distance);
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
    accel: WALK_TRIAL.accel,
  };
}

export function walkDistanceAt(elapsed: number, plan: WalkPlan, accel: number = plan.accel): number {
  if (plan.distance <= 0 || plan.travelDuration <= 0) return plan.distance;
  if (elapsed <= 0) return 0;
  if (elapsed >= plan.travelDuration) return plan.distance;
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
