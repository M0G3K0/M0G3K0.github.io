import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { coveredOverlap, guidePathFraction, guideReviewOptions, peekPose } from './guide-review-motion';

describe('world guide motion', () => {
  it('uses the world staging and optional text only when explicitly selected', () => {
    expect(guideReviewOptions(new URLSearchParams())).toEqual({ world: false, continuous: false, flight: false, companion: false, cue: null, hint: true, asset: 'guide-review-red-panda.glb' });
    expect(guideReviewOptions(new URLSearchParams('guideMotion=world&guideHint=0'))).toEqual({ world: true, continuous: false, flight: false, companion: false, cue: null, hint: false, asset: 'guide-review-red-panda.glb' });
  });

  it('keeps the flight comparison opt-in and scoped to continuous world following', () => {
    const params = 'guideMotion=world&guideFollow=continuous';
    expect(guideReviewOptions(new URLSearchParams(params)).flight).toBe(false);
    expect(guideReviewOptions(new URLSearchParams(params + '&guideFlight=1')).flight).toBe(true);
    expect(guideReviewOptions(new URLSearchParams('guideFlight=1')).flight).toBe(false);
    expect(guideReviewOptions(new URLSearchParams(params + '&guideFlight=1')).companion).toBe(false);
    expect(guideReviewOptions(new URLSearchParams(params + '&guideFlight=companion')))
      .toMatchObject({ flight: true, companion: true });
  });

  it.each(['cheeks', 'fuller'])('loads the %s model only for the world comparison', shape => {
    expect(guideReviewOptions(new URLSearchParams(`guideModel=${shape}`)).asset)
      .toBe('guide-review-red-panda.glb');
    expect(guideReviewOptions(new URLSearchParams(`guideMotion=world&guideModel=${shape}`)).asset)
      .toBe(`guide-review-red-panda-${shape}.glb`);
  });

  it('loads the approved GLB only for its explicit world comparison', () => {
    expect(guideReviewOptions(new URLSearchParams('guideMotion=world&guideModel=approved')).asset)
      .toBe('red-panda-hikako-final.glb');
    expect(guideReviewOptions(new URLSearchParams('guideModel=approved')).asset)
      .toBe('guide-review-red-panda.glb');
  });

  it.each([1, -1])('peeks behind the upper-right corner from camera side %s', side => {
    const board = new THREE.Mesh(new THREE.PlaneGeometry(4, 2));
    board.position.set(2, 1, -5);
    board.rotation.y = 0.42;
    board.updateWorldMatrix(true, false);
    const camera = new THREE.PerspectiveCamera();
    camera.position.copy(board.localToWorld(new THREE.Vector3(0, 0, 4 * side)));
    const { from, to } = peekPose(board, camera, 0.6);
    const start = board.worldToLocal(from);
    const end = board.worldToLocal(to);
    expect(start.z * side).toBeLessThan(-0.36);
    expect(end.z).toBeCloseTo(start.z);
    expect(side * start.x).toBeLessThan(side * end.x);
    expect(side * end.x).toBeGreaterThan(2);
    expect(start.y).toBeLessThan(end.y);
    expect(end.y).toBeGreaterThan(1);
  });

  it('allows only the overlap under the inset opaque board', () => {
    const guide = { left: 70, top: 22, width: 70, height: 70 };
    const artwork = { left: 0, top: 0, width: 120, height: 180 };
    expect(coveredOverlap(guide, { left: 40, top: 10, width: 60, height: 100 }, artwork)).toBe(true);
    expect(coveredOverlap(guide, { left: 100, top: 10, width: 60, height: 100 }, artwork)).toBe(false);
  });

  it('slides out, pauses, and returns behind the board', () => {
    expect(guidePathFraction(true, 0)).toBe(0);
    expect(guidePathFraction(true, 1)).toBe(1);
    expect(guidePathFraction(true, 0.35)).toBeCloseTo(0.5);
    expect(guidePathFraction(true, 2.225)).toBeCloseTo(0.5);
    expect(guidePathFraction(true, 2.5)).toBe(0);
    expect(guidePathFraction(false, 1)).toBe(1);
  });
});
