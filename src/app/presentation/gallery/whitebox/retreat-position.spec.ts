import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { focusPosition } from './focus-position';
import { retreatDistance, retreatPosition, RETREAT } from './retreat-position';

describe('retreat position', () => {
  it('pulls back from the current viewing face using artwork size and screen span', () => {
    const camera = new THREE.PerspectiveCamera(54, 1265 / 720, 0.1, 800);
    camera.updateProjectionMatrix();
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6));
    board.position.set(0, 1.25, 0);
    board.updateMatrixWorld();
    camera.position.copy(focusPosition(camera, board, 0.58, 0.70));
    camera.lookAt(board.position);
    const current = camera.position.distanceTo(new THREE.Vector3(0, 1.65, 0));
    const target = retreatPosition(camera, board);
    const next = Math.hypot(target.x, target.z);
    expect(next).toBeGreaterThan(current + 0.3);
    expect(next - current).toBeLessThanOrEqual(RETREAT.maxPull + 0.01);
    expect(target.y).toBe(1.65);
    expect(retreatDistance(camera, board, current)).toBeGreaterThan(current);
  });

  it('asks a phone portrait camera to stand farther back than the close focus pose', () => {
    const camera = new THREE.PerspectiveCamera(70, 390 / 844, 0.1, 800);
    camera.updateProjectionMatrix();
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 2));
    board.position.set(2, 1.25, -3);
    board.updateMatrixWorld();
    camera.position.set(2, 1.65, -1.2);
    const target = retreatPosition(camera, board);
    expect(target.z).toBeGreaterThan(camera.position.z);
    expect(target.x).toBeCloseTo(2, 5);
  });
});
