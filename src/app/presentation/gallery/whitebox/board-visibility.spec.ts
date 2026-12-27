import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { boardSurfaceDistance, faceIsClear, hitsThrough, moveFadeOpacity, sightBlocked, VIEWING } from './board-visibility';

describe('board visibility', () => {
  it('fades nearby boards to zero while moving and leaves the focused hero opaque', () => {
    expect(moveFadeOpacity(2, false)).toBe(1);
    expect(moveFadeOpacity(VIEWING.fadeStart, false)).toBe(1);
    expect(moveFadeOpacity(1.1, false)).toBeGreaterThan(0);
    expect(moveFadeOpacity(1.1, false)).toBeLessThan(1);
    expect(moveFadeOpacity(0.7, false)).toBe(0);
    expect(moveFadeOpacity(0.7, true)).toBe(1);
    expect(hitsThrough(0)).toBe(true);
    expect(hitsThrough(0.15)).toBe(true);
    expect(hitsThrough(1)).toBe(false);
  });
  it('measures proximity to a wide board from its surface, not its center', () => {
    const board = new THREE.Mesh(new THREE.PlaneGeometry(4, 2));
    board.userData['artworkSize'] = { width: 4, height: 2 };
    board.position.set(0, 1.35, 0);
    board.updateMatrixWorld();
    const beside = new THREE.Vector3(1.8, 1.65, 0.5);
    expect(board.position.distanceTo(beside)).toBeGreaterThan(VIEWING.fadeStart);
    expect(boardSurfaceDistance(beside, board)).toBeLessThan(VIEWING.fadeStart);
    expect(moveFadeOpacity(boardSurfaceDistance(beside, board), false)).toBeLessThan(1);
  });
  it('detects a clear viewing face and a board on the focus sightline', () => {
    const hero = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    hero.userData['artworkSize'] = { width: 2, height: 2 };
    hero.position.set(0, 1.35, 0);
    hero.updateMatrixWorld();
    const clear = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    clear.userData['artworkSize'] = { width: 2, height: 2 };
    clear.position.set(8, 1.35, 0);
    clear.updateMatrixWorld();
    expect(faceIsClear(hero, [hero, clear], 1)).toBe(true);
    const blocker = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    blocker.userData['artworkSize'] = { width: 2, height: 2 };
    blocker.position.set(0, 1.35, 2);
    blocker.updateMatrixWorld();
    expect(faceIsClear(hero, [hero, blocker], 1)).toBe(false);
    expect(sightBlocked(new THREE.Vector3(0, 1.65, 6), hero, blocker)).toBe(true);
    expect(sightBlocked(new THREE.Vector3(0, 1.65, 6), hero, clear)).toBe(false);
  });
});
