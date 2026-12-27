import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LOOP, wrapBoards, wrapOffset } from './loop-space';

describe('loop space', () => {
  it('wraps a board past the fog boundary to the opposite side', () => {
    expect(wrapOffset(LOOP.size / 2 + 1)).toBeCloseTo(-LOOP.size / 2 + 1, 6);
    expect(wrapOffset(-LOOP.size / 2 - 1)).toBeCloseTo(LOOP.size / 2 - 1, 6);
    const camera = new THREE.Vector3(0, 1.65, 0);
    const board = new THREE.Object3D();
    board.position.set(LOOP.size / 2 + 3, 1.35, 0);
    wrapBoards([board], camera);
    expect(board.position.x).toBeCloseTo(-LOOP.size / 2 + 3, 6);
    expect(board.position.x).toBeLessThan(0);
  });
  it('keeps one instance of each board inside the loop cell', () => {
    const camera = new THREE.Vector3(4, 1.65, -2);
    const boards = [0, 1, 2].map(i => {
      const board = new THREE.Object3D();
      board.position.set(40 + i, 1.35, -40);
      return board;
    });
    wrapBoards(boards, camera);
    expect(boards).toHaveLength(3);
    for (const board of boards) {
      expect(Math.abs(board.position.x - camera.x)).toBeLessThanOrEqual(LOOP.size / 2 + 1e-6);
      expect(Math.abs(board.position.z - camera.z)).toBeLessThanOrEqual(LOOP.size / 2 + 1e-6);
    }
  });
});
