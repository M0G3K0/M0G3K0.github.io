import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Navigation } from './navigation';

describe('Navigation', () => {
  function setup(ratio = 1, aspect = 1, fov = 50) {
    const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 100);
    camera.position.set(0, 5, 15);
    camera.lookAt(0, 1.25, 0);
    camera.updateProjectionMatrix();
    const board = new THREE.Mesh(new THREE.PlaneGeometry(ratio * 2, 2));
    board.position.set(0, 1.25, 0);
    board.updateMatrixWorld();
    return { camera, board, navigation: new Navigation(camera, [board]) };
  }
  it.each([0.68, 0.71, 0.94, 1.06, 1.13, 1.43, 1.44, 2.29, 16 / 9].flatMap(ratio => [0.5, 1, 16 / 9].map(aspect => [ratio, aspect])))('fits ratio %s at aspect %s', (ratio, aspect) => {
    const { camera, board, navigation } = setup(ratio, aspect);
    navigation.command({ type: 'focus', index: 0 });
    for (let i = 0; i < 100; i++) navigation.update(0.02);
    camera.updateMatrixWorld();
    const corners = [-ratio, ratio].flatMap(x => [-1, 1].map(y =>
      new THREE.Vector3(x, y + board.position.y, 0).project(camera)));
    const xs = corners.map(point => point.x), ys = corners.map(point => point.y);
    expect((Math.max(...xs) - Math.min(...xs)) / 2).toBeLessThanOrEqual(0.701);
    expect((Math.max(...ys) - Math.min(...ys)) / 2).toBeLessThanOrEqual(0.601);
    expect(camera.rotation.z).toBe(0);
  });
  it.each([0.68, 1.13, 2.29].flatMap(ratio => [
    { ratio, aspect: 1280 / 800, fov: 54 },
    { ratio, aspect: 390 / 844, fov: 70 },
  ]))('fits representative ratio $ratio in the actual viewport', ({ ratio, aspect, fov }) => {
    const { camera, board, navigation } = setup(ratio, aspect, fov);
    navigation.command({ type: 'focus', index: 0 });
    for (let i = 0; i < 100; i++) navigation.update(0.02);
    camera.updateMatrixWorld();
    const corners = [-ratio, ratio].flatMap(x => [-1, 1].map(y =>
      new THREE.Vector3(x, y + board.position.y, 0).project(camera)));
    const xs = corners.map(point => point.x), ys = corners.map(point => point.y);
    const width = (Math.max(...xs) - Math.min(...xs)) / 2;
    const height = (Math.max(...ys) - Math.min(...ys)) / 2;
    expect(width).toBeLessThanOrEqual(0.701);
    expect(height).toBeLessThanOrEqual(0.581);
    expect(Math.max(width / 0.70, height / 0.58)).toBeCloseTo(1, 2);
  });
  it('responds to movement immediately, coasts after release and cancels focus', () => {
    const { camera, navigation } = setup();
    navigation.command({ type: 'focus', index: 0 });
    navigation.update(0.1);
    const start = camera.position.clone();
    navigation.command({ type: 'move', x: 1, y: 0, z: 0 });
    navigation.update(0.016);
    expect(camera.position.distanceTo(start)).toBeGreaterThan(0);
    const moving = camera.position.clone();
    navigation.command({ type: 'move', x: 0, y: 0, z: 0 });
    navigation.update(0.016);
    expect(camera.position.distanceTo(moving)).toBeGreaterThan(0);
  });
  it('tours boards in order, dwells, and stops at the end', () => {
    const { camera, board, navigation } = setup();
    const second = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    second.position.set(6, 1.25, 0); second.updateMatrixWorld();
    navigation.setBoards([board, second]);
    navigation.startTour();
    for (let i = 0; i < 30; i++) navigation.update(0.05);
    expect(camera.position.x).toBeCloseTo(0, 2);
    for (let i = 0; i < 105; i++) navigation.update(0.05);
    expect(camera.position.x).toBeCloseTo(6, 2);
    expect(navigation.isTouring()).toBe(true);
    for (let i = 0; i < 70; i++) navigation.update(0.05);
    expect(navigation.isTouring()).toBe(false);
  });
  it.each([
    { type: 'move', x: 1, y: 0, z: 0 } as const,
    { type: 'look', x: 2, y: 0 } as const,
    { type: 'focus', index: 0 } as const,
    { type: 'next' } as const,
  ])('interrupts the tour for $type', command => {
    const { navigation } = setup();
    navigation.startTour(); navigation.update(0.05);
    navigation.command(command);
    expect(navigation.isTouring()).toBe(false);
  });
  it('handles no eligible boards and navigates only the replacement list', () => {
    const { camera, board, navigation } = setup();
    navigation.setBoards([]);
    navigation.startTour(); navigation.command({ type: 'next' }); navigation.update(0.05);
    expect(navigation.isTouring()).toBe(false);
    const other = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    other.position.set(8, 1.25, 0); other.updateMatrixWorld();
    navigation.setBoards([other]);
    navigation.command({ type: 'next' });
    for (let i = 0; i < 100; i++) navigation.update(0.02);
    expect(camera.position.x).toBeCloseTo(8, 2);
    expect(camera.position.x).not.toBe(board.position.x);
  });

  it('reports focus changes and clears the displayed selection on manual input and list changes', () => {
    const { navigation, board } = setup();
    const changes: number[] = [];
    navigation.setSelectionListener(index => changes.push(index));
    navigation.command({ type: 'focus', index: 0 });
    navigation.command({ type: 'look', x: 5, y: 0 });
    navigation.command({ type: 'focus', index: 0 });
    navigation.setBoards([board]);
    expect(changes).toEqual([0, -1, 0, -1]);
  });

});
