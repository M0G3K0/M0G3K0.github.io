import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { approachOpacity, croppedEdgeFade, focusNeighborOpacity, projectBoardRect, visibleSpan } from './focus-trial';

function board(x: number, z: number, width = 2.8): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, 2), new THREE.MeshBasicMaterial());
  mesh.position.set(x, 1.35, z);
  mesh.userData['artworkSize'] = { width, height: 2 };
  mesh.updateMatrixWorld(true);
  return mesh;
}

describe('focus neighbor trial', () => {
  it('fades an overlapping neighbor without moving either board', () => {
    const camera = new THREE.PerspectiveCamera(54, 1280 / 720, 0.1, 800);
    camera.position.set(0, 1.65, 4);
    camera.lookAt(0, 1.35, -2);
    camera.updateMatrixWorld();
    const hero = board(0, -2, 2.4);
    const neighbor = board(-0.4, -1.6, 3.2);
    const distant = board(8, -14, 2.2);
    const heroBefore = hero.position.clone();
    const neighborBefore = neighbor.position.clone();
    const span = visibleSpan(projectBoardRect(camera, neighbor));
    expect(span.width).toBeGreaterThan(0.18);
    const opacity = focusNeighborOpacity(camera, [hero, neighbor, distant], 0);
    expect(hero.position.distanceTo(heroBefore)).toBeLessThan(1e-6);
    expect(neighbor.position.distanceTo(neighborBefore)).toBeLessThan(1e-6);
    expect(opacity[0]).toBe(1);
    expect(opacity[1]).toBeLessThan(0.5);
    expect(opacity[2]).toBe(1);
  });

  it('eases opacity instead of jumping in one frame', () => {
    const next = approachOpacity(1, 0.22, 1 / 60);
    expect(next).toBeLessThan(1);
    expect(next).toBeGreaterThan(0.22);
  });

  it('fades a board that is largely cropped on the right edge without moving it', () => {
    const camera = new THREE.PerspectiveCamera(54, 1280 / 720, 0.1, 800);
    camera.position.set(0, 1.65, 4);
    camera.lookAt(0, 1.35, -2);
    camera.updateMatrixWorld();
    const hero = board(0, -2, 2.4);
    const right = board(4.6, -0.6, 2.8);
    const before = right.position.clone();
    const rect = projectBoardRect(camera, right);
    expect(rect.right).toBeGreaterThan(0.94);
    expect(croppedEdgeFade(rect)).toBe(0.14);
    const opacity = focusNeighborOpacity(camera, [hero, right], 0);
    expect(right.position.distanceTo(before)).toBeLessThan(1e-6);
    expect(opacity[1]).toBeLessThanOrEqual(0.22);
  });
});
