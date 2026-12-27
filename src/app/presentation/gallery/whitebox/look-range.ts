import * as THREE from 'three';

export const LOOK_RANGE = {
  margin: THREE.MathUtils.degToRad(18),
  resistance: 0.32,
  returnRate: 3.4,
} as const;

const wrap = (angle: number): number => THREE.MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI;

export function yawToward(from: THREE.Vector3, to: THREE.Vector3): number {
  return Math.atan2(-(to.x - from.x), -(to.z - from.z));
}

/** Smallest yaw arc that covers every artwork, then padded by the look margin. */
export function artworkLookRange(origin: THREE.Vector3, points: THREE.Vector3[], margin = LOOK_RANGE.margin): { start: number; end: number } | null {
  if (!points.length) return null;
  const yaws = points.map(point => wrap(yawToward(origin, point))).sort((a, b) => a - b);
  if (yaws.length === 1) {
    return { start: wrap(yaws[0] - margin), end: wrap(yaws[0] + margin) };
  }
  let gap = yaws[0] + Math.PI * 2 - yaws[yaws.length - 1];
  let gapAt = yaws.length - 1;
  for (let i = 0; i < yaws.length - 1; i++) {
    const next = yaws[i + 1] - yaws[i];
    if (next > gap) { gap = next; gapAt = i; }
  }
  const start = wrap(yaws[(gapAt + 1) % yaws.length] - margin);
  const end = wrap(yaws[gapAt] + margin);
  return { start, end };
}

export function yawInside(yaw: number, range: { start: number; end: number }): boolean {
  const value = wrap(yaw);
  const pad = 1e-4;
  if (range.start <= range.end) return value >= range.start - pad && value <= range.end + pad;
  return value >= range.start - pad || value <= range.end + pad;
}

export function nearestBound(yaw: number, range: { start: number; end: number }): number {
  const value = wrap(yaw);
  const toStart = Math.abs(wrap(value - range.start));
  const toEnd = Math.abs(wrap(value - range.end));
  return toStart <= toEnd ? range.start : range.end;
}

/** Soft resistance past the padded artwork arc. Not a hard stop. */
export function resistYaw(current: number, delta: number, range: { start: number; end: number } | null): number {
  if (!range) return wrap(current + delta);
  const next = wrap(current + delta);
  if (yawInside(next, range)) return next;
  const resisted = wrap(current + delta * LOOK_RANGE.resistance);
  return yawInside(resisted, range) ? nearestBound(next, range) : resisted;
}

export function easeYaw(current: number, range: { start: number; end: number } | null, dt: number): number {
  if (!range || yawInside(current, range)) return wrap(current);
  const target = nearestBound(current, range);
  const delta = wrap(target - current);
  if (Math.abs(delta) < 0.002) return target;
  return wrap(current + delta * (1 - Math.exp(-LOOK_RANGE.returnRate * dt)));
}
