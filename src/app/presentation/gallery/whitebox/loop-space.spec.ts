import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LOOP, wrapBoards, wrapOffset } from './loop-space';
import { fitLayoutToLoop, winding } from './layouts';
import { WORKS } from '../../../domain/works/works';
import { ILLUST_RATIOS } from './board-sizes';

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
  it('fits the entrance layout inside the fog cell without moving the near works', () => {
    let illustration = 0;
    const sizes = WORKS.map((work, index) => {
      const ratio = work.type === 'movie' ? 16 / 9 : ILLUST_RATIOS[illustration++];
      return { width: 2 * ratio, height: 2, id: work.image ?? work.youtubeId ?? String(index) };
    });
    const raw = winding(sizes, 1.5);
    const camera = { x: raw[0].x - 2.2, z: raw[0].z + 6 };
    const fitted = fitLayoutToLoop(raw, sizes, camera, 1.5);
    const limit = LOOP.size / 2 - LOOP.margin;
    fitted.forEach(placement => {
      expect(Math.abs(placement.x - camera.x)).toBeLessThanOrEqual(limit + 1e-6);
      expect(Math.abs(placement.z - camera.z)).toBeLessThanOrEqual(limit + 1e-6);
    });
    expect(fitted[0].x).toBeCloseTo(raw[0].x, 5);
    expect(fitted[0].z).toBeCloseTo(raw[0].z, 5);
    expect(fitted[1].x).toBeCloseTo(raw[1].x, 5);
    expect(fitted[1].z).toBeCloseTo(raw[1].z, 5);
    fitted.forEach(placement => {
      expect(Math.abs(placement.yaw)).toBeLessThanOrEqual(Math.PI * 80 / 180 + 1e-6);
    });
    const look = { x: fitted[1].x - camera.x, z: fitted[1].z - camera.z };
    const length = Math.hypot(look.x, look.z) || 1;
    const forward = { x: look.x / length, z: look.z / length };
    const base = Math.atan2(forward.x, forward.z);
    const directions = Array.from({ length: 8 }, (_, index) => {
      const angle = base + index * Math.PI / 4;
      return { x: Math.sin(angle), z: Math.cos(angle) };
    });
    const hintVisible = (cx: number, cz: number, dir: { x: number; z: number }, min: number, max: number, cone: number) => fitted.some(placement => {
      const dx = wrapOffset(placement.x - cx);
      const dz = wrapOffset(placement.z - cz);
      const distance = Math.hypot(dx, dz);
      return distance >= min && distance <= max && (dx * dir.x + dz * dir.z) / distance >= Math.cos(cone);
    });
    directions.forEach(dir => {
      expect(hintVisible(camera.x, camera.z, dir, 10, 28, Math.PI / 5)).toBe(true);
    });
    for (let step = 0; step <= LOOP.size; step += 4) {
      const cx = camera.x + forward.x * step;
      const cz = camera.z + forward.z * step;
      directions.forEach(dir => {
        expect(hintVisible(cx, cz, dir, 1.2, 32, Math.PI / 4), `walk ${step} missing hint`).toBe(true);
      });
    }
    fitted.forEach((placement, index) => {
      const clear = ([1, -1] as const).some(side => {
        const point = {
          x: placement.x + Math.sin(placement.yaw) * side * 3.5,
          z: placement.z + Math.cos(placement.yaw) * side * 3.5,
        };
        return fitted.every((other, otherIndex) => {
          if (otherIndex === index) return true;
          const localX = (point.x - other.x) * Math.cos(other.yaw) - (point.z - other.z) * Math.sin(other.yaw);
          const localZ = (point.x - other.x) * Math.sin(other.yaw) + (point.z - other.z) * Math.cos(other.yaw);
          return !(Math.abs(localX) < sizes[otherIndex].width / 2 + 0.7 && Math.abs(localZ) < 1.1);
        });
      });
      expect(clear, `board ${index} needs one open viewing face`).toBe(true);
    });
  });
});
