import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { focusPosition } from './focus-position';
import { chooseRetreatStand, nearRetreatPathClear, retreatDistance, retreatPathClear, retreatPosition, retreatViewpoint, RETREAT } from './retreat-position';

describe('retreat position', () => {
  it('can back out of an occupied clearance zone without passing through a board', () => {
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    const from = new THREE.Vector3(0, 1.65, 0.4);
    const safe = new THREE.Vector3(0, 1.65, 2);
    expect(nearRetreatPathClear(from, safe, [board])).toBe(true);
    expect(nearRetreatPathClear(from, new THREE.Vector3(0, 1.65, -2), [board])).toBe(false);
    const behind = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    behind.position.z = 1.3;
    expect(nearRetreatPathClear(from, safe, [board, behind])).toBe(false);
  });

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
    expect(next).toBeGreaterThan(current + 1.4);
    expect(next - current).toBeLessThanOrEqual(RETREAT.maxPull + 0.01);
    expect(target.y).toBe(1.65);
    expect(retreatDistance(camera, board, current)).toBeGreaterThan(current + 1.4);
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

  it('stands far enough back for a side neighbor to enter the view', () => {
    const camera = new THREE.PerspectiveCamera(54, 1265 / 720, 0.1, 800);
    camera.updateProjectionMatrix();
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6));
    board.position.set(0, 1.25, 0);
    board.updateMatrixWorld();
    camera.position.copy(focusPosition(camera, board, 0.58, 0.70));
    camera.lookAt(board.position);
    const neighbor = new THREE.Vector3(4.6, 1.25, 0.4);
    const view = retreatViewpoint(camera, board, [neighbor]);
    const current = Math.hypot(camera.position.x, camera.position.z);
    const next = Math.hypot(view.position.x, view.position.z);
    expect(next).toBeGreaterThan(current + 1.4);
    expect(next - current).toBeLessThanOrEqual(RETREAT.maxPull + 0.01);
    expect(view.position.distanceTo(new THREE.Vector3(0, 1.65, 18))).toBeGreaterThan(8);
    const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect) * RETREAT.viewMargin;
    const yaw = Math.atan2(-(view.lookAt.x - view.position.x), -(view.lookAt.z - view.position.z));
    const angleTo = (point: THREE.Vector3) => {
      let delta = Math.atan2(-(point.x - view.position.x), -(point.z - view.position.z)) - yaw;
      return THREE.MathUtils.euclideanModulo(delta + Math.PI, 2 * Math.PI) - Math.PI;
    };
    expect(Math.abs(angleTo(neighbor))).toBeLessThanOrEqual(half + 0.02);
    expect(Math.abs(angleTo(new THREE.Vector3(0, 1.25, 0)))).toBeLessThanOrEqual(half + 0.02);
  });

  it('rejects a retreat point that stands inside another board', () => {
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6));
    board.position.set(0, 1.25, 0);
    board.updateMatrixWorld();
    const from = new THREE.Vector3(0, 1.65, 3.2);
    const through = new THREE.Vector3(0, 1.65, -0.2);
    expect(retreatPathClear(from, new THREE.Vector3(0, 1.65, 4.6), [board])).toBe(true);
    expect(retreatPathClear(from, through, [board])).toBe(false);
  });

  it('rejects a short diagonal that clips the corner of another board', () => {
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6));
    const from = new THREE.Vector3(1.81, 1.65, 0.81);
    expect(retreatPathClear(from, new THREE.Vector3(2.01, 1.65, 0.61), [board])).toBe(false);
    expect(retreatPathClear(from, new THREE.Vector3(2.01, 1.65, 0.65), [board])).toBe(true);
  });

  it('steps aside when a straight pull would enter the board behind the viewer', () => {
    const camera = new THREE.PerspectiveCamera(54, 1265 / 720, 0.1, 800);
    camera.updateProjectionMatrix();
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2));
    board.position.set(0, 1.25, 0);
    board.updateMatrixWorld();
    camera.position.set(0, 1.65, 3.3);
    camera.lookAt(board.position);
    const behind = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2));
    behind.position.set(0, 1.25, 4.55);
    behind.updateMatrixWorld();
    const neighbor = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2));
    neighbor.position.set(4.4, 1.25, 0.3);
    neighbor.updateMatrixWorld();
    const stand = chooseRetreatStand(camera, board, [board, behind, neighbor]);
    expect(stand).not.toBeNull();
    expect(stand!.position.distanceTo(camera.position)).toBeGreaterThan(0.8);
    expect(stand!.position.distanceTo(camera.position)).toBeLessThanOrEqual(RETREAT.maxPath);
    expect(Math.abs(stand!.position.x)).toBeGreaterThan(0.4);
    const route = stand!.via ? [camera.position, stand!.via, stand!.position] : [camera.position, stand!.position];
    expect(route.slice(1).every((point, index) => retreatPathClear(route[index], point, [board, behind, neighbor]))).toBe(true);
    expect(stand!.position.distanceTo(new THREE.Vector3(0, 1.65, 18))).toBeGreaterThan(8);
  });

  it('detours around a blocking board so a nearby work can enter the view', () => {
    const camera = new THREE.PerspectiveCamera(54, 1265 / 720, 0.1, 800);
    camera.updateProjectionMatrix();
    const boards = [
      [-4.49, -3.10, 0.44, 2.88, 2],
      [5.08, -5.30, -0.44, 2.27, 2],
      [-5.99, -7.36, 0.40, 2.13, 2],
      [6.56, -10.20, -0.40, 4.58, 2],
      [-6.50, -12.30, 0.35, 2.88, 2],
      [8.30, -15.62, -0.35, 3.56, 2],
      [-6.86, -16.50, 0.30, 1.35, 2],
      [8.18, -20.70, -0.30, 2.85, 2],
      [-3.20, -14.60, 0.16, 1.42, 2],
      [2.68, -17.58, -0.14, 3.56, 2],
    ].map(([x, z, yaw, width, height]) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height));
      mesh.position.set(x, 1.35, z);
      mesh.rotation.y = yaw;
      mesh.updateMatrixWorld(true);
      return mesh;
    });
    camera.position.set(7.17, 1.65, -17.49);
    camera.lookAt(boards[7].position);
    const stand = chooseRetreatStand(camera, boards[7], boards);
    expect(stand).not.toBeNull();
    const route = stand!.via ? [camera.position, stand!.via, stand!.position] : [camera.position, stand!.position];
    expect(route.slice(1).every((point, index) => retreatPathClear(route[index], point, boards))).toBe(true);
    expect(stand!.position.distanceTo(camera.position)).toBeLessThanOrEqual(RETREAT.maxPath);
    expect(stand!.position.distanceTo(new THREE.Vector3(0, 1.65, 5.4))).toBeGreaterThan(10);
    const probe = camera.clone();
    probe.position.copy(stand!.position);
    probe.lookAt(stand!.lookAt);
    probe.updateMatrixWorld();
    probe.updateProjectionMatrix();
    const seen = boards.filter((other, index) => {
      if (index === 7) return false;
      if (Math.hypot(other.position.x - stand!.position.x, other.position.z - stand!.position.z) > RETREAT.neighborRange) return false;
      const geometry = other.geometry as THREE.PlaneGeometry;
      const width = geometry.parameters.width, height = geometry.parameters.height;
      const corners = [-1, 1].flatMap(x => [-1, 1].map(y => other.localToWorld(new THREE.Vector3(x * width / 2, y * height / 2, 0)).project(probe)));
      const minX = Math.min(...corners.map(point => point.x)), maxX = Math.max(...corners.map(point => point.x));
      return corners.every(point => point.z < 1) && Math.min(maxX, 0.96) - Math.max(minX, -0.96) >= 0.14;
    });
    expect(seen.length).toBeGreaterThan(0);
  });

  it('limits the cropped foreground panel after BACK from 08 at desktop width', () => {
    const camera = new THREE.PerspectiveCamera(54, 1280 / 720, 0.1, 800);
    camera.position.set(7.2594, 1.65, -17.4977);
    // The nearby video panel on the left straddles the near plane at some candidate poses.
    const boards = [
      [6.6415, -10.2, -0.40249, 4.5833],
      [8.39376, -15.62185, -0.3556, 3.55556],
      [8.27469, -20.7, -0.30701, 2.85388],
      [2.67965, -17.57815, -0.13944, 3.55556],
    ].map(([x, z, yaw, width]) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, 2));
      mesh.position.set(x, 1.35, z);
      mesh.rotation.y = yaw;
      return mesh;
    });
    const stand = chooseRetreatStand(camera, boards[2], boards)!;
    const route = [camera.position, ...(stand.via ? [stand.via] : []), stand.position];
    const distance = route.slice(1).reduce((sum, point, i) => sum + route[i].distanceTo(point), 0);
    expect(distance).toBeLessThan(5.9);
    camera.position.copy(stand.position);
    camera.lookAt(stand.lookAt);
    camera.updateMatrixWorld();
    const edge = boards[3].localToWorld(new THREE.Vector3(3.55556 / 2, 0, 0)).project(camera);
    expect(edge.x).toBeLessThan(-0.88);
    for (const board of [boards[1], boards[2]]) {
      expect(Math.abs(board.position.clone().project(camera).x)).toBeLessThan(0.75);
    }
  });
});
