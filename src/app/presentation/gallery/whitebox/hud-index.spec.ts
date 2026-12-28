import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { selectedIndexLabel } from './hud-index';
import { Navigation } from './navigation';

describe('selected index label', () => {
  it('hides the counter while no work is selected', () => {
    expect(selectedIndexLabel(0, 13)).toBeNull();
  });

  it('shows the real number and total while a work is selected', () => {
    expect(selectedIndexLabel(1, 13)).toBe('01 / 13');
    expect(selectedIndexLabel(13, 13)).toBe('13 / 13');
  });

  it('hides the counter again after release', () => {
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 5, 15);
    camera.lookAt(0, 1.25, 0);
    camera.updateProjectionMatrix();
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    board.position.set(0, 1.25, 0);
    board.updateMatrixWorld();
    const navigation = new Navigation(camera, [board]);
    const labels: Array<string | null> = [];
    navigation.setSelectionListener(index => labels.push(selectedIndexLabel(index + 1, 13)));

    expect(selectedIndexLabel(0, 13)).toBeNull();
    navigation.command({ type: 'focus', index: 0 });
    expect(labels.at(-1)).toBe('01 / 13');
    navigation.command({ type: 'release' });
    expect(labels.at(-1)).toBeNull();
  });

  it('follows the actual selection during tour, not the touring flag alone', () => {
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 5, 15);
    camera.lookAt(0, 1.25, 0);
    camera.updateProjectionMatrix();
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    board.position.set(0, 1.25, 0);
    board.updateMatrixWorld();
    const navigation = new Navigation(camera, [board]);
    const labels: Array<string | null> = [];
    navigation.setSelectionListener(index => labels.push(selectedIndexLabel(index + 1, 13)));

    navigation.startTour();
    expect(navigation.isTouring()).toBe(true);
    expect(labels.at(-1)).toBe('01 / 13');
    navigation.command({ type: 'look', x: 2, y: 0 });
    expect(navigation.isTouring()).toBe(false);
    expect(labels.at(-1)).toBeNull();
  });
});
