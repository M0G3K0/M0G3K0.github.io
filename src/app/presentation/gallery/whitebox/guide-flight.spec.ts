import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { clearsGuideCamera, GuideFlight } from './guide-flight';

describe('guide flight comparison', () => {
  const v = (x: number, z: number) => new THREE.Vector3(x, 0, z);

  it('detours without shortening camera clearance when the direct segment crosses the viewer', () => {
    const flight = new GuideFlight();
    const from = v(-4, 0);
    flight.seed(from);
    const eye = v(0, 0);
    expect(clearsGuideCamera(from, v(4, 0), eye)).toBe(false);
    expect(clearsGuideCamera(v(1, 0), v(3, 0), eye)).toBe(true);
    expect(clearsGuideCamera(v(1, 0), v(-4, 0), eye)).toBe(false);
    for (let i = 0; i < 400; i++) {
      flight.update(v(4, 0), eye, 0.05, 0);
      expect(flight.position.distanceTo(eye)).toBeGreaterThanOrEqual(2.8 - 1e-8);
    }
    expect(flight.position.distanceTo(v(4, 0))).toBeLessThan(0.06);
  });

  it('turns before accelerating and stops before turning back to the viewer', () => {
    const flight = new GuideFlight();
    const from = v(0, 4), goal = v(3, 4), eye = v(0, 0);
    flight.seed(from);
    expect(flight.update(goal, eye, 0.05, 0)).toBe('turn');
    expect(flight.position.equals(from)).toBe(true);
    expect(flight.yaw).toBeGreaterThan(0);
    let peakStep = 0;
    let lastStep = 0;
    for (let i = 0; i < 60; i++) {
      const previous = flight.position.clone();
      flight.update(goal, eye, 0.05, 0);
      lastStep = previous.distanceTo(flight.position);
      peakStep = Math.max(lastStep, peakStep);
      if (lastStep > 0.001) expect(Math.cos(flight.yaw - Math.PI / 2)).toBeGreaterThan(0.93);
    }
    expect(peakStep).toBeGreaterThan(0.1);
    expect(peakStep).toBeLessThanOrEqual(0.1351);
    expect(lastStep).toBe(0);
    expect(flight.position.distanceTo(goal)).toBeLessThan(0.056);
    for (let i = 0; i < 60; i++) flight.update(goal, eye, 0.05, 0);
    expect(Math.cos(flight.yaw - Math.atan2(-3, -4))).toBeGreaterThan(0.99);
  });

  it('ignores a new slot through a rapid turn and starts from the retained position', () => {
    const flight = new GuideFlight();
    const from = v(0, 4);
    flight.seed(from);
    expect(flight.update(v(3, 4), v(0, 0), 0.05, 8)).toBe('turn-hold');
    for (let i = 0; i < 5; i++) flight.update(v(3, 4), v(0, 0), 0.05, 0);
    expect(flight.position.equals(from)).toBe(true);
  });

  it('brakes in the same world position range when a companion berth disappears', () => {
    const flight = new GuideFlight(true);
    const eye = v(0, 0), goal = v(4, 5);
    flight.seed(v(1, 5), Math.PI / 2);
    for (let i = 0; i < 9; i++) flight.update(goal, eye, 0.05, 0);
    const moving = flight.position.clone();
    expect(moving.x).toBeGreaterThan(1);
    for (let i = 0; i < 30; i++) flight.update(undefined, eye, 0.05, 0);
    expect(flight.position.x).toBeGreaterThan(moving.x);
    expect(flight.position.x - moving.x).toBeLessThan(0.4);
    expect(flight.position.distanceTo(goal)).toBeGreaterThan(1);
  });
});
