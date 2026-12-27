import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { findPath, safeMove } from './pathfinding';
import { winding } from './layouts';
import { Navigation } from './navigation';
import { WORKS } from '../../../domain/works/works';
import { ILLUST_RATIOS } from './board-sizes';

describe('floor movement', () => {
  const board = new THREE.Mesh(new THREE.PlaneGeometry(4, 2));
  board.position.set(0, 1.25, 0);
  board.updateMatrixWorld();
  it('stops before a board and keeps destinations inside the bounds', () => {
    const start = new THREE.Vector3(0, 1.65, 4);
    const stop = safeMove(start, new THREE.Vector3(0, 1.65, -4), [board]);
    expect(stop.z).toBeGreaterThan(0.42);
    expect(safeMove(start, new THREE.Vector3(900, 1.65, 4), []).x).toBeLessThanOrEqual(500);
  });
  it('walks through a board once it is marked pass-through', () => {
    board.userData['passThrough'] = true;
    const start = new THREE.Vector3(0, 1.65, 1);
    const through = safeMove(start, new THREE.Vector3(0, 1.65, -1), [board]);
    expect(through.z).toBeCloseTo(-1, 5);
    board.userData['passThrough'] = false;
  });
  it('routes around a board or stops before it', () => {
    const start = new THREE.Vector3(0, 1.65, 4);
    const end = new THREE.Vector3(0, 1.65, -4);
    const path = findPath(start, end, [board]);
    expect(path).not.toBeNull();
    let current = start;
    for (const point of path!) {
      const safe = safeMove(current, point, [board]);
      expect(safe.distanceTo(point)).toBeLessThan(0.001);
      current = point;
    }
  });
});

describe('depth layout', () => {
  let illustration = 0;
  const widths = WORKS.map(work => 2 * (work.type === 'movie' ? 16 / 9 : ILLUST_RATIOS[illustration++]));
  const sizes = widths.map((width, i) => ({ id: WORKS[i].image ?? WORKS[i].youtubeId ?? String(i), width, height: 2 }));
  it('is deterministic and supports 0, 3, 9, 17 and 30 works', () => {
    expect(winding(sizes, 1.5)).toEqual(winding(sizes, 1.5));
    for (const count of [0, 3, 9, 17, 30]) {
      const works = Array.from({length: count}, (_, i) => ({id: `dummy-${count}-${i}`, width: 2 * (i % 3 === 0 ? 1.7 : i % 3 === 1 ? 0.8 : 1.2), height: 2}));
      const layout = winding(works, 1.5);
      expect(layout).toHaveLength(count);
      expect(layout.every(p => Object.values(p).every(Number.isFinite))).toBe(true);
      expect(winding(works, 1.5)).toEqual(layout);
      for (let i = 0; i < layout.length; i++) for (let j = i + 1; j < layout.length; j++) {
        expect(Math.hypot(layout[i].x - layout[j].x, layout[i].z - layout[j].z)).toBeGreaterThanOrEqual((works[i].width + works[j].width) / 2 + 0.9);
      }
    }
  });
  it('keeps the same rule when the exhibition ids change', () => {
    const renamed = sizes.map((size, i) => ({ ...size, id: `other-${i}` }));
    const original = winding(sizes, 1.5);
    const shifted = winding(renamed, 1.5);
    expect(shifted).toHaveLength(original.length);
    expect(shifted).not.toEqual(original);
    const signs = original.slice(2).map(p => Math.sign(p.x) || 1);
    const alternating = signs.length > 2 && signs.every((sign, i) => i === 0 || sign !== signs[i - 1]);
    expect(alternating, 'later works should not form a V of alternating sides').toBe(false);
    const rear = original.slice(2);
    const meanI = (rear.length - 1) / 2;
    const zs = rear.map(p => p.z);
    const meanZ = zs.reduce((sum, z) => sum + z, 0) / zs.length;
    let num = 0, denI = 0, denZ = 0;
    zs.forEach((z, i) => {
      num += (i - meanI) * (z - meanZ);
      denI += (i - meanI) ** 2;
      denZ += (z - meanZ) ** 2;
    });
    const correlation = num / Math.sqrt(denI * denZ);
    expect(Math.abs(correlation), 'depth should not follow exhibition order').toBeLessThan(0.75);
  });
  it('keeps boards separated for each filter', () => {
    for (const filter of ['all', 'illust', 'movie'] as const) {
      const selected = sizes.filter((_, i) => filter === 'all' || WORKS[i].type === filter);
      const placements = winding(selected, 1.5);
      for (let i = 0; i < placements.length; i++) for (let j = i + 1; j < placements.length; j++) {
        const a = placements[i], b = placements[j];
        const a0 = { x: a.x - Math.cos(a.yaw) * selected[i].width / 2, z: a.z + Math.sin(a.yaw) * selected[i].width / 2 };
        const a1 = { x: a.x + Math.cos(a.yaw) * selected[i].width / 2, z: a.z - Math.sin(a.yaw) * selected[i].width / 2 };
        const b0 = { x: b.x - Math.cos(b.yaw) * selected[j].width / 2, z: b.z + Math.sin(b.yaw) * selected[j].width / 2 };
        const b1 = { x: b.x + Math.cos(b.yaw) * selected[j].width / 2, z: b.z - Math.sin(b.yaw) * selected[j].width / 2 };
        const cross = (p: typeof a0, q: typeof a0, r: typeof a0) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
        const intersects = cross(a0,a1,b0) * cross(a0,a1,b1) <= 0 && cross(b0,b1,a0) * cross(b0,b1,a1) <= 0;
        expect(intersects, `boards ${i} and ${j} intersect (${filter})`).toBe(false);
      }
    }
  });
  it('keeps a viewing clearance on at least one face of each board', () => {
    const placements = winding(sizes, 1.5);
    placements.forEach((placement, index) => {
      const clear = ([1, -1] as const).some(side => {
        const point = {
          x: placement.x + Math.sin(placement.yaw) * side * 3.5,
          z: placement.z + Math.cos(placement.yaw) * side * 3.5,
        };
        return placements.every((other, otherIndex) => {
          if (otherIndex === index) return true;
          const localX = (point.x - other.x) * Math.cos(other.yaw) - (point.z - other.z) * Math.sin(other.yaw);
          const localZ = (point.x - other.x) * Math.sin(other.yaw) + (point.z - other.z) * Math.cos(other.yaw);
          return !(Math.abs(localX) < sizes[otherIndex].width / 2 + 0.7 && Math.abs(localZ) < 1.1);
        });
      });
      expect(clear, `board ${index} needs one open viewing face`).toBe(true);
    });
  });
  it('orients boards from count, order and aspect within 80 degrees', () => {
    const placements = winding(sizes, 1.5);
    const yaws = placements.map(placement => placement.yaw);
    expect(yaws.every(yaw => Math.abs(yaw) <= Math.PI * 80 / 180 + 1e-9)).toBe(true);
    expect(Math.max(...yaws) - Math.min(...yaws)).toBeGreaterThan(Math.PI / 9);
    expect(winding(sizes, 1.5).map(placement => placement.yaw)).toEqual(yaws);
  });
  it.each([
    { filter: 'all' as const, aspect: 1.5, fov: 54 },
    { filter: 'illust' as const, aspect: 1.5, fov: 54 },
    { filter: 'movie' as const, aspect: 1.5, fov: 54 },
    { filter: 'movie' as const, aspect: 390 / 844, fov: 70 },
  ])('can focus every $filter work at aspect $aspect without losing the tour', ({ filter, aspect, fov }) => {
    const selected = sizes.filter((_, index) => filter === 'all' || WORKS[index].type === filter);
    const placements = winding(selected, 1.5);
    const boards = placements.map((placement) => {
      const board = new THREE.Mesh(new THREE.PlaneGeometry(selected[placements.indexOf(placement)].width, 2));
      board.position.set(placement.x, placement.y, placement.z);
      board.rotation.y = placement.yaw;
      board.updateMatrixWorld();
      return board;
    });
    const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 800);
    camera.position.set(0, 1.65, 6);
    const navigation = new Navigation(camera, boards);
    const seen: number[] = [];
    navigation.setSelectionListener(index => seen.push(index));
    navigation.startTour();
    for (let i = 0; i < 30000 && navigation.isTouring(); i++) navigation.update(0.05);
    expect(seen.filter(i => i >= 0)).toEqual(boards.map((_, i) => i));
    expect(seen).not.toContain(-1);
    expect(navigation.isTouring()).toBe(false);
  });
  it('moves from the second movie to the third on a 390×844 screen', () => {
    const selected = sizes.filter((_, index) => WORKS[index].type === 'movie');
    const placements = winding(selected, 1.5);
    const boards = placements.map((placement, i) => {
      const board = new THREE.Mesh(new THREE.PlaneGeometry(selected[i].width, 2));
      board.position.set(placement.x, placement.y, placement.z);
      board.rotation.y = placement.yaw;
      board.updateMatrixWorld();
      return board;
    });
    const camera = new THREE.PerspectiveCamera(70, 390 / 844, 0.1, 800);
    camera.position.set(0, 1.65, 6);
    const navigation = new Navigation(camera, boards);
    const seen: number[] = [];
    navigation.setSelectionListener(index => seen.push(index));
    navigation.command({ type: 'focus', index: 1 });
    for (let i = 0; i < 200; i++) navigation.update(0.05);
    expect(seen.at(-1)).toBe(1);
    navigation.command({ type: 'next' });
    for (let i = 0; i < 200; i++) navigation.update(0.05);
    expect(seen.at(-1)).toBe(2);
  });

});
