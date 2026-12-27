import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { artworkLookRange, easeYaw, resistYaw, yawInside, LOOK_RANGE } from './look-range';

describe('artwork look range', () => {
  const origin = new THREE.Vector3(0, 1.65, 6);
  it('covers the artwork yaws and adds a margin', () => {
    const range = artworkLookRange(origin, [
      new THREE.Vector3(-4, 1.3, -2),
      new THREE.Vector3(4, 1.3, -2),
    ]);
    expect(range).not.toBeNull();
    expect(yawInside(0, range!)).toBe(true);
    expect(yawInside(Math.PI, range!)).toBe(false);
    const span = THREE.MathUtils.euclideanModulo(range!.end - range!.start, Math.PI * 2);
    expect(span).toBeGreaterThan(LOOK_RANGE.margin * 2);
  });
  it('resists looking past the range and eases back after release', () => {
    const range = artworkLookRange(origin, [new THREE.Vector3(0, 1.3, -2)])!;
    const pushed = resistYaw(0, Math.PI, range);
    expect(Math.abs(pushed)).toBeGreaterThan(0.2);
    expect(Math.abs(pushed)).toBeLessThan(Math.PI);
    let yaw = pushed;
    for (let i = 0; i < 40; i++) yaw = easeYaw(yaw, range, 0.05);
    expect(yawInside(yaw, range)).toBe(true);
  });
});
