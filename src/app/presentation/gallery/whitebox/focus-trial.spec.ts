import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { projectBoardRect, retreatFocusNeighbors, visibleSpan } from './focus-trial';

function board(x: number, z: number, width = 2.8): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, 2), new THREE.MeshBasicMaterial());
  mesh.position.set(x, 1.35, z);
  mesh.userData['artworkSize'] = { width, height: 2 };
  mesh.updateMatrixWorld(true);
  return mesh;
}

describe('focus neighbor trial', () => {
  it('pushes a large edge neighbor back without moving the hero', () => {
    const camera = new THREE.PerspectiveCamera(54, 1280 / 720, 0.1, 800);
    camera.position.set(0, 1.65, 4);
    camera.lookAt(0, 1.35, -2);
    camera.updateMatrixWorld();
    const hero = board(0, -2, 2.4);
    const neighbor = board(-2.4, 2.2, 3.2);
    const before = neighbor.position.clone();
    const heroBefore = hero.position.clone();
    const spanBefore = visibleSpan(projectBoardRect(camera, neighbor));
    expect(spanBefore.width).toBeGreaterThan(0.18);
    retreatFocusNeighbors(camera, [hero, neighbor], 0);
    expect(hero.position.distanceTo(heroBefore)).toBeLessThan(1e-6);
    expect(neighbor.position.distanceTo(camera.position)).toBeGreaterThan(before.distanceTo(camera.position));
    const spanAfter = visibleSpan(projectBoardRect(camera, neighbor));
    expect(spanAfter.width).toBeLessThan(spanBefore.width);
  });
});
