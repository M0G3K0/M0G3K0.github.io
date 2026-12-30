import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { coveredOverlap, guidePathFraction, guideReviewOptions, makePopPeekPath, peekPose, popPeekCorners } from './guide-review-motion';

describe('world guide motion', () => {
  it('uses the world staging and optional text only when explicitly selected', () => {
    expect(guideReviewOptions(new URLSearchParams())).toEqual({ world: false, presence: false, preparePeek: false, popPeek: false, continuous: false, travelHeading: false, cue: null, hint: true, asset: 'guide-review-red-panda.glb' });
    expect(guideReviewOptions(new URLSearchParams('guideMotion=world&guideHint=0'))).toEqual({ world: true, presence: false, preparePeek: false, popPeek: false, continuous: false, travelHeading: false, cue: null, hint: false, asset: 'guide-review-red-panda.glb' });
  });

  it('only enables the travel heading on the continuous world opt-in', () => {
    const world = 'guideMotion=world&guideFollow=continuous';
    expect(guideReviewOptions(new URLSearchParams(world)).travelHeading).toBe(false);
    expect(guideReviewOptions(new URLSearchParams(world + '&guideHeading=travel')).travelHeading).toBe(true);
    expect(guideReviewOptions(new URLSearchParams('guideHeading=travel')).travelHeading).toBe(false);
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

  it('opts into a quick peek only in world mode', () => {
    expect(guideReviewOptions(new URLSearchParams('guidePeek=pop')).popPeek).toBe(false);
    expect(guideReviewOptions(new URLSearchParams('guideMotion=world&guidePeek=pop')).popPeek).toBe(true);
    expect(guidePathFraction(true, 0, true)).toBe(0);
    expect(guidePathFraction(true, 0.25, true)).toBeGreaterThan(0.85);
    expect(guidePathFraction(true, 0.32, true)).toBeCloseTo(1);
    expect(guidePathFraction(true, 0.6, true)).toBeCloseTo(0.90);
    expect(guidePathFraction(true, 1.85, true)).toBe(0);
  });

  it.each([1, -1])('keeps both corners safely behind the artwork from side %s', side => {
    const board = new THREE.Mesh(new THREE.PlaneGeometry(4, 2));
    const camera = new THREE.PerspectiveCamera(50, 0.5, 0.1, 100);
    camera.position.set(0.4, 0, side * 5);
    camera.lookAt(board.position);
    camera.updateMatrixWorld(true);
    const model = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
    const right = makePopPeekPath(board, camera, 390, 844, model, 'right')!;
    const left = makePopPeekPath(board, camera, 390, 844, model, 'left')!;
    expect(right.to.x * side).toBeGreaterThan(0);
    expect(left.to.x * side).toBeLessThan(0);
    for (const path of [right, left]) {
      expect(path.to.y).toBeGreaterThan(path.from.y);
      expect(path.to.z * side).toBeLessThan(-path.scale * model.max.length());
      expect(path.from.z).toBeCloseTo(path.to.z, 8);
    }
  });

  it('adds interior edge candidates only in the early preparation comparison', () => {
    const common = 'debug=1&guideReview=4&guideMotion=world&guideFollow=continuous';
    expect(guideReviewOptions(new URLSearchParams(common + '&guidePeekApproach=1')).preparePeek).toBe(false);
    expect(guideReviewOptions(new URLSearchParams(common + '&guidePresence=1&guidePeekApproach=1')).preparePeek).toBe(true);
    expect(popPeekCorners(false)).not.toContain('right-inner');
    expect(popPeekCorners(true)).toContain('right-inner');

    const board = new THREE.Mesh(new THREE.PlaneGeometry(5, 4));
    const camera = new THREE.PerspectiveCamera(70, 0.5, 0.1, 100);
    camera.position.set(0, 0, 5);
    camera.updateMatrixWorld(true);
    const bounds = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
    const corner = makePopPeekPath(board, camera, 320, 700, bounds, 'right')!;
    const inner = makePopPeekPath(board, camera, 320, 700, bounds, 'right-inner')!;
    expect(inner.clearance.left + inner.clearance.width).toBeLessThan(corner.clearance.left + corner.clearance.width);
    expect(inner.to.z).toBeCloseTo(corner.to.z);
  });
});
