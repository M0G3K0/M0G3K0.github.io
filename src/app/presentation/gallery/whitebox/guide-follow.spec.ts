import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GUIDE_FOLLOW_SPEED, GuideFollow, GuideHeading } from './guide-follow';

describe('continuous guide following', () => {
  it('retains a position and accelerates on movement, stop and resume', () => {
    const follow = new GuideFollow();
    follow.seed(new THREE.Vector3());
    const target = new THREE.Vector3(1, 0, 0);
    follow.update(target, 0.05, 0);
    expect(follow.position.x).toBeGreaterThan(0);
    expect(follow.position.x).toBeLessThan(0.10);
    for (let i = 0; i < 120; i++) follow.update(target, 0.05, 0);
    expect(follow.position.x).toBeCloseTo(1, 1);
    const old = follow.position.clone();
    follow.update(new THREE.Vector3(3, 0, 0), 0.05, 0);
    expect(follow.position.distanceTo(old)).toBeLessThanOrEqual(GUIDE_FOLLOW_SPEED * 0.05);
    expect(follow.position.x).toBeGreaterThan(old.x);
  });

  it('keeps its old world-space goal briefly through a fast turn', () => {
    const follow = new GuideFollow();
    follow.seed(new THREE.Vector3(1, 0, 0));
    const target = new THREE.Vector3(-4, 0, 0);
    expect(follow.update(target, 0.05, 7)).toBe('turn-hold');
    for (let i = 0; i < 5; i++) expect(follow.update(target, 0.05, 0)).toBe('turn-hold');
    expect(follow.position.x).toBe(1);
    for (let i = 0; i < 5; i++) follow.update(target, 0.05, 0);
    expect(follow.position.x).toBeLessThan(1);
  });

  it('reports actual horizontal velocity through a change of destination', () => {
    const follow = new GuideFollow();
    follow.seed(new THREE.Vector3());
    expect(follow.travelYaw).toBeUndefined();
    for (let i = 0; i < 5; i++) follow.update(new THREE.Vector3(3, 0, 0), 0.05, 0);
    const old = follow.position.clone();
    follow.update(new THREE.Vector3(0, 0, -3), 0.05, 0);
    const movement = follow.position.clone().sub(old);
    expect(follow.travelYaw).toBeCloseTo(Math.atan2(movement.x, movement.z), 8);
  });

  it('turns at bounded speed and pauses before facing the viewer when travel stops', () => {
    const heading = new GuideHeading();
    let yaw = heading.update(0, Math.PI / 2, 0, 0.05);
    expect(yaw).toBeCloseTo(0.4);
    for (let i = 0; i < 5; i++) yaw = heading.update(yaw, Math.PI / 2, 0, 0.05);
    expect(yaw).toBeCloseTo(Math.PI / 2);
    for (let i = 0; i < 4; i++) yaw = heading.update(yaw, undefined, 0, 0.05);
    expect(yaw).toBeCloseTo(Math.PI / 2);
    expect(heading.update(yaw, undefined, 0, 0.05)).toBeCloseTo(Math.PI / 2 - 0.125);
  });
  it('can catch up farther away with a bounded continuous step', () => {
    const follow = new GuideFollow();
    follow.seed(new THREE.Vector3());
    let previous = 0;
    for (let i = 0; i < 40; i++) {
      follow.update(new THREE.Vector3(40, 0, 0), 0.05, 0, 7.6);
      expect(follow.position.x - previous).toBeLessThanOrEqual(0.381);
      previous = follow.position.x;
    }
    expect(follow.position.x).toBeGreaterThan(10);
  });

});
