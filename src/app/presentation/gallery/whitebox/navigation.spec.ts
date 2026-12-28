import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { WALK_TRIAL, planWalk } from './move-trial';
import { Navigation, NAVIGATION } from './navigation';
import { focusPosition, focusWithNeighbors } from './focus-position';

describe('Navigation', () => {
  it('projects an equally tall neighbor on the viewer side at least as tall', () => {
    for (const [aspect, fov] of [[1280 / 599, 54], [390 / 844, 70]]) {
      const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 800);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 2));
      board.position.y = 1.25;
      board.updateMatrixWorld();
      camera.updateProjectionMatrix();
      camera.position.copy(focusPosition(camera, board, 0.5, 0.7));
      camera.lookAt(board.position);
      camera.updateMatrixWorld();
      const projectedHeight = (x: number, z: number) => {
        const a = new THREE.Vector3(x, 0.25, z).project(camera);
        const b = new THREE.Vector3(x, 2.25, z).project(camera);
        return (b.y - a.y) / 2;
      };
      const target = projectedHeight(0, 0);
      for (const offset of [0.1, 0.5, 1, 2]) {
        expect(projectedHeight(1, offset)).toBeGreaterThan(target);
      }
    }
  });
  it('shows the portrait viewport angle conflict at the 50% trial distance', () => {
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 2));
    board.position.y = 1.25;
    board.updateMatrixWorld();
    const desktop = new THREE.PerspectiveCamera(54, 1280 / 599, 0.1, 800);
    const phone = new THREE.PerspectiveCamera(70, 390 / 844, 0.1, 800);
    for (const camera of [desktop, phone]) {
      camera.updateProjectionMatrix();
      camera.position.copy(focusPosition(camera, board, 0.5, 0.7));
      camera.lookAt(board.position);
      camera.updateMatrixWorld();
    }
    const phoneHalfFov = Math.atan(
      Math.tan(THREE.MathUtils.degToRad(phone.fov / 2)) * phone.aspect,
    );
    expect(phone.position.z).toBeLessThan(desktop.position.z);
    // Every sample lies between the board and both cameras. Its horizontal
    // angle at desktop is 20 degrees, regardless of its lateral placement.
    for (let z = 0; z < phone.position.z - 0.1; z += 0.1) {
      const point = new THREE.Vector3(0, board.position.y, z);
      const desktopDepth = -point.clone().applyMatrix4(desktop.matrixWorldInverse).z;
      point.x = Math.tan(THREE.MathUtils.degToRad(20)) * desktopDepth;
      const phonePoint = point.clone().applyMatrix4(phone.matrixWorldInverse);
      const phoneAngle = Math.atan2(Math.abs(phonePoint.x), -phonePoint.z);
      expect(phoneAngle).toBeGreaterThan(phoneHalfFov);
    }
  });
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
  it.each([2360 / 1640, 16 / 9, 1014 / 1500, 2500 / 1752].flatMap(ratio => [
    { ratio, aspect: 1280 / 720, fov: 54 },
    { ratio, aspect: 390 / 844, fov: 70 },
    { ratio, aspect: 320 / 568, fov: 70 },
  ]))('fits work ratio $ratio at $aspect without cropping width or height', ({ ratio, aspect, fov }) => {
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
  it('checks neighboring projections without raycasting', () => {
    const camera = new THREE.PerspectiveCamera(54, 16 / 9, 0.1, 800);
    camera.updateProjectionMatrix();
    const boards = [-3, 0, 3].map((x, i) => {
      const board = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
      board.position.set(x, 1.35, i === 1 ? 0 : -2); board.updateMatrixWorld(); return board;
    });
    const spy = vi.spyOn(THREE.Raycaster.prototype, 'intersectObjects');
    const position = focusWithNeighbors(camera, boards, 1);
    expect(position.y).toBe(1.65);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
  it('uses artwork dimensions when the mesh has thick geometry', () => {
    const camera = new THREE.PerspectiveCamera(54, 16 / 9, 0.1, 800);
    const board = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 0.2));
    board.userData['artworkSize'] = { width: 2, height: 2 };
    board.position.y = 1.35; board.updateMatrixWorld(); camera.updateProjectionMatrix();
    camera.position.copy(focusPosition(camera, board, 0.58, 0.70));
    camera.lookAt(board.position); camera.updateMatrixWorld();
    const top = board.localToWorld(new THREE.Vector3(0, 1, 0)).project(camera);
    const bottom = board.localToWorld(new THREE.Vector3(0, -1, 0)).project(camera);
    expect((top.y - bottom.y) / 2).toBeCloseTo(0.58, 3);
    expect(camera.position.y).toBe(1.65);
  });
  it('moves through a waypoint without restarting the easing', () => {
    const { camera, navigation } = setup();
    camera.position.set(0, 1.65, 0);
    const internal = navigation as unknown as { startPath(path: THREE.Vector3[], yaw: number, pitch: number): void };
    internal.startPath([new THREE.Vector3(1, 1.65, 0), new THREE.Vector3(2, 1.65, 0)], 0, 0);
    let last = camera.position.x, steps: number[] = [];
    for (let i = 0; i < 90; i++) { navigation.update(0.02); steps.push(camera.position.x - last); last = camera.position.x; }
    const crossing = steps.findIndex((_, i) => i > 0 && steps.slice(0, i + 1).reduce((a, b) => a + b, 0) >= 1);
    expect(crossing).toBeGreaterThan(0);
    expect(steps[crossing + 1]).toBeGreaterThan(steps[crossing - 1] * 0.8);
  });
  it('clears the selected index after a blocked focus', () => {
    const { navigation, board, camera } = setup();
    const goal = focusPosition(camera, board, 0.58, 0.70);
    const blocker = new THREE.Mesh(new THREE.PlaneGeometry(100, 2));
    blocker.position.set(0, 1.25, goal.z); blocker.updateMatrixWorld();
    const backBlocker = new THREE.Mesh(new THREE.PlaneGeometry(100, 2));
    backBlocker.position.set(0, 1.25, -goal.z); backBlocker.updateMatrixWorld();
    navigation.setBoards([board, blocker, backBlocker]);
    const seen: number[] = []; navigation.setSelectionListener(i => seen.push(i));
    navigation.command({ type: 'focus', index: 0 });
    expect(seen.at(-1)).toBe(-1);
    navigation.command({ type: 'next' });
    expect(seen.at(-2)).toBe(0);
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
  it('retreats in a straight line and keeps the viewing yaw', () => {
    const { camera, navigation } = setup();
    camera.position.set(0, 1.65, 4);
    camera.lookAt(0, 1.25, 0);
    navigation.reset(camera.position.clone(), new THREE.Vector3(0, 1.25, 0));
    const yaw = camera.rotation.y;
    navigation.command({ type: 'retreat', position: new THREE.Vector3(0, 1.65, 6.2), lookAt: new THREE.Vector3(0, 1.25, 0) });
    for (let i = 0; i < 100; i++) navigation.update(0.02);
    expect(camera.position.z).toBeCloseTo(6.2, 2);
    expect(camera.position.x).toBeCloseTo(0, 2);
    expect(camera.rotation.y).toBeCloseTo(yaw, 5);
  });
  it('retreats around a blocker when a via point is given', () => {
    const { camera, board, navigation } = setup();
    const blocker = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2));
    blocker.position.set(0, 1.25, 5.1);
    blocker.updateMatrixWorld();
    navigation.setBoards([board, blocker]);
    camera.position.set(0, 1.65, 4);
    navigation.reset(camera.position.clone(), new THREE.Vector3(0, 1.25, 0));
    navigation.command({
      type: 'retreat',
      via: new THREE.Vector3(2.2, 1.65, 4.2),
      position: new THREE.Vector3(2.2, 1.65, 6.3),
      lookAt: new THREE.Vector3(0, 1.25, 0),
    });
    for (let i = 0; i < 120; i++) navigation.update(0.02);
    expect(camera.position.x).toBeCloseTo(2.2, 1);
    expect(camera.position.z).toBeCloseTo(6.3, 1);
  });
  it('does not retreat through another board', () => {
    const { camera, board, navigation } = setup();
    const blocker = new THREE.Mesh(new THREE.PlaneGeometry(4, 2));
    blocker.position.set(0, 1.25, 5);
    blocker.updateMatrixWorld();
    navigation.setBoards([board, blocker]);
    camera.position.set(0, 1.65, 4);
    navigation.reset(camera.position.clone(), new THREE.Vector3(0, 1.25, 0));
    navigation.command({ type: 'retreat', position: new THREE.Vector3(0, 1.65, 6.4), lookAt: new THREE.Vector3(0, 1.25, 0) });
    for (let i = 0; i < 100; i++) navigation.update(0.02);
    expect(camera.position.z).toBeCloseTo(4, 2);
  });
  it('stops a last-end tour that starts on the final work', () => {
    const { camera, board, navigation } = setup();
    const second = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    second.position.set(6, 1.25, 0); second.updateMatrixWorld();
    navigation.setBoards([board, second]);
    navigation.command({ type: 'focus', index: 1 });
    for (let i = 0; i < 40; i++) navigation.update(0.05);
    navigation.startTour(1, 'last');
    expect(navigation.isTouring()).toBe(true);
    for (let i = 0; i < 70; i++) navigation.update(0.05);
    expect(navigation.isTouring()).toBe(false);
    expect(camera.position.x).toBeCloseTo(6, 1);
  });
  it('tries the other face when the clear tour has a blocked portrait viewing point', () => {
    const { camera, board, navigation } = setup(1.5, 0.46, 70);
    const blocker = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    // Block the entire metre available for the same-face landing adjustment.
    blocker.rotation.y = Math.PI / 2;
    blocker.position.copy(focusPosition(camera, board, 0.58, 0.70)).setY(1.25);
    blocker.updateMatrixWorld();
    navigation.setBoards([board, blocker]);
    navigation.command({ type: 'focus', index: 0 });
    expect(navigation.isTransitioning()).toBe(false);

    navigation.setFocusFaceFallback(true);
    navigation.startTour(0, 'last', true);
    for (let i = 0; i < 40; i++) navigation.update(0.05);
    expect(navigation.isFocusSettled()).toBe(true);
    expect(navigation.isTouring()).toBe(true);
    expect(camera.position.z).toBeLessThan(0);
  });

  it('keeps the settled work selected when the clear tour stops', () => {
    const { navigation } = setup();
    navigation.startTour(0, 'last', true);
    for (let i = 0; i < 110; i++) navigation.update(0.05);
    expect(navigation.isTouring()).toBe(false);
    expect(navigation.isFocusSettled()).toBe(true);

    navigation.startTour(0, 'last', true);
    navigation.stopTour(true);
    expect(navigation.isFocusSettled()).toBe(true);
  });

  it('starts from the current board and can stop after one loop', () => {
    const { camera, board, navigation } = setup();
    const second = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    second.position.set(6, 1.25, 0); second.updateMatrixWorld();
    const third = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    third.position.set(12, 1.25, 0); third.updateMatrixWorld();
    navigation.setBoards([board, second, third]);
    navigation.command({ type: 'focus', index: 2 });
    for (let i = 0; i < 40; i++) navigation.update(0.05);
    navigation.startTour(2, 'loop');
    expect(navigation.isTouring()).toBe(true);
    for (let i = 0; i < 110; i++) navigation.update(0.05);
    expect(camera.position.x).toBeCloseTo(0, 1);
    for (let i = 0; i < 110; i++) navigation.update(0.05);
    expect(camera.position.x).toBeCloseTo(6, 1);
    for (let i = 0; i < 70; i++) navigation.update(0.05);
    expect(navigation.isTouring()).toBe(false);
    expect(camera.position.x).toBeCloseTo(6, 1);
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

  it('chooses the unobstructed face when the nearer face has another board in front', () => {
    const { camera, board, navigation } = setup();
    const blocker = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    blocker.userData['artworkSize'] = { width: 2, height: 2 };
    blocker.position.set(0, 1.25, 2.2);
    blocker.updateMatrixWorld();
    navigation.setBoards([board, blocker]);
    camera.position.set(0, 1.65, 8);
    camera.lookAt(0, 1.25, 0);
    navigation.reset(camera.position.clone(), new THREE.Vector3(0, 1.25, 0));
    navigation.command({ type: 'focus', index: 0 });
    for (let i = 0; i < 120; i++) navigation.update(0.02);
    expect(camera.position.z).toBeLessThan(board.position.z);
  });

  it('focuses the nearer back face without wrapping to the front', () => {
    const { camera, board, navigation } = setup();
    camera.position.set(0, 1.65, -8);
    camera.lookAt(0, 1.25, 0);
    navigation.reset(camera.position.clone(), new THREE.Vector3(0, 1.25, 0));
    navigation.command({ type: 'focus', index: 0 });
    for (let i = 0; i < 120; i++) navigation.update(0.02);
    expect(camera.position.z).toBeLessThan(board.position.z);
    const facing = new THREE.Vector3();
    camera.getWorldDirection(facing);
    expect(facing.z).toBeGreaterThan(0.7);
  });

  it('raises look sensitivity by about 1.2 from the previous value', () => {
    expect(NAVIGATION.lookSensitivity).toBeCloseTo(0.0022 * 1.2, 6);
  });

  it.each(['far', 'compact', 'tour'] as const)('keeps focus and NEXT at 1.8s with %s tours', trial => {
    const { camera, board, navigation } = setup();
    const second = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    second.position.set(8, 1.25, 0); second.updateMatrixWorld();
    navigation.setBoards([board, second]);
    navigation.setMoveTrial(trial);
    camera.position.set(0, 1.65, 6);
    navigation.command({ type: 'focus', index: 0 });
    for (let i = 0; i < 36; i++) navigation.update(0.05);
    expect(navigation.isFocusSettled()).toBe(true);
    navigation.command({ type: 'next' });
    for (let i = 0; i < 36; i++) navigation.update(0.05);
    expect(navigation.isFocusSettled()).toBe(true);
    expect(navigation.isTransitioning()).toBe(false);
  });

  it('walks a tour hop along the path and turns to the work after arrival', () => {
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 1.65, 8);
    camera.lookAt(0, 1.25, 0);
    const first = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    first.position.set(0, 1.25, 0); first.updateMatrixWorld();
    const second = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    second.position.set(10, 1.25, 0); second.updateMatrixWorld();
    const navigation = new Navigation(camera, [first, second]);
    navigation.setMoveTrial('tour');
    navigation.command({ type: 'focus', index: 0 });
    for (let i = 0; i < 80; i++) navigation.update(0.05);
    navigation.startTour();
    // startTour focuses board 0 again; advance until the dwell sends the tour to board 1.
    for (let i = 0; i < 200 && navigation.isTouring(); i++) {
      navigation.update(0.05);
      if (camera.position.x > 1 && navigation.isTransitioning()) break;
    }
    expect(navigation.isTouring()).toBe(true);
    const start = camera.position.clone();
    const facing = new THREE.Vector3();
    let sawTravelFacing = false;
    let arrived = false;
    for (let i = 0; i < 400; i++) {
      navigation.update(0.05);
      camera.getWorldDirection(facing);
      const moved = camera.position.distanceTo(start);
      if (moved > 1.5 && navigation.isTransitioning() && facing.x > 0.55) sawTravelFacing = true;
      if (!navigation.isTransitioning()) { arrived = true; break; }
    }
    expect(sawTravelFacing).toBe(true);
    expect(arrived).toBe(true);
    camera.getWorldDirection(facing);
    expect(facing.z).toBeLessThan(-0.7);
    expect(navigation.isFocusSettled()).toBe(true);
  });

  it('measures yaw and speed across a path corner during a walk move', () => {
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 1.65, 0);
    camera.lookAt(1, 1.65, 0);
    const navigation = new Navigation(camera, []);
    navigation.setMoveTrial('all');
    const internal = navigation as unknown as { startPath(path: THREE.Vector3[], yaw: number, pitch: number): void };
    internal.startPath([new THREE.Vector3(4, 1.65, 0), new THREE.Vector3(4, 1.65, -4)], camera.rotation.y, 0);
    let prevYaw = camera.rotation.y;
    let prev = camera.position.clone();
    let maxYawStep = 0;
    let maxSpeed = 0;
    let cornerYawStep = 0;
    for (let i = 0; i < 220; i++) {
      navigation.update(0.05);
      const yawStep = Math.abs(THREE.MathUtils.euclideanModulo(camera.rotation.y - prevYaw + Math.PI, Math.PI * 2) - Math.PI);
      const speed = camera.position.distanceTo(prev) / 0.05;
      maxYawStep = Math.max(maxYawStep, yawStep);
      maxSpeed = Math.max(maxSpeed, speed);
      if (camera.position.x > 3.7 && camera.position.z > -0.4) cornerYawStep = Math.max(cornerYawStep, yawStep);
      prevYaw = camera.rotation.y;
      prev = camera.position.clone();
      if (!navigation.isTransitioning() && i > 4) break;
    }
    // Recorded for the corner review. A snap would be near a quarter turn in one 0.05s step.
    expect(maxSpeed).toBeLessThan(4.2);
    expect(maxYawStep).toBeLessThan(0.35);
    expect(cornerYawStep).toBeLessThan(0.35);
  });

  it('keeps a portrait tour on the same face when another board occupies the landing', () => {
    const { camera, board, navigation } = setup(1.06, 390 / 844, 70);
    navigation.reset(new THREE.Vector3(0, 1.65, 9), board.position);
    const landing = focusWithNeighbors(camera, [board], 0);
    const blocker = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2));
    blocker.position.copy(landing);
    blocker.updateMatrixWorld();
    navigation.setBoards([board, blocker]);
    navigation.setMoveTrial('far');
    navigation.setFocusFaceFallback(true);
    navigation.startTour();
    for (let i = 0; i < 200 && !navigation.isFocusSettled(); i++) navigation.update(0.05);
    expect(navigation.isFocusSettled()).toBe(true);
    expect(camera.position.x).toBeCloseTo(landing.x);
    expect(camera.position.z - landing.z).toBeGreaterThan(0.42);
    expect(camera.position.z - landing.z).toBeLessThanOrEqual(0.52);
    const facing = camera.getWorldDirection(new THREE.Vector3());
    expect(facing.dot(board.position.clone().sub(camera.position).normalize())).toBeCloseTo(1, 7);
  });

  it('publishes only the last arrival on NEXT, PREV and reselection', () => {
    const { navigation, board } = setup();
    const second = board.clone();
    second.position.x = 6;
    second.updateMatrixWorld();
    navigation.setBoards([board, second]);
    const arrivals: number[] = [];
    navigation.setArrivalListener(index => arrivals.push(index));
    navigation.command({ type: 'focus', index: 0 });
    for (let i = 0; i < 40; i++) navigation.update(0.05);
    expect(arrivals).toEqual([0]);
    navigation.command({ type: 'next' });
    for (let i = 0; i < 20; i++) navigation.update(0.05);
    navigation.command({ type: 'previous' });
    for (let i = 0; i < 20; i++) navigation.update(0.05);
    navigation.command({ type: 'focus', index: 1 });
    for (let i = 0; i < 34; i++) navigation.update(0.05);
    expect(arrivals).toEqual([0]);
    for (let i = 0; i < 50; i++) navigation.update(0.05);
    expect(arrivals).toEqual([0, 1]);
  });

  it.each(['stop', 'release', 'look'] as const)('does not publish a stale arrival after %s during a tour turn', action => {
    const { navigation } = shortFinalSegment();
    const arrived = vi.fn();
    navigation.setArrivalListener(arrived);
    const steps = Math.ceil(planWalk(4.01).travelDuration / 0.05) + 2;
    for (let i = 0; i < steps; i++) navigation.update(0.05);
    expect(navigation.isTransitioning()).toBe(true);
    if (action === 'stop') navigation.stopTour(true);
    else if (action === 'release') navigation.command({ type: 'release' });
    else navigation.command({ type: 'look', x: 3, y: 0 });
    for (let i = 0; i < 100; i++) navigation.update(0.05);
    expect(navigation.isTouring()).toBe(false);
    expect(navigation.isFocusSettled()).toBe(false);
    expect(arrived).not.toHaveBeenCalled();
  });

  function shortFinalSegment() {
    const { camera, navigation, board } = setup();
    board.position.x = 3;
    board.updateMatrixWorld();
    navigation.reset(new THREE.Vector3(0, 1.65, 4), new THREE.Vector3(0, 1.65, 0));
    navigation.setMoveTrial('far');
    navigation.startTour();
    // A 1 cm last leg is too short to catch up to its heading before arrival.
    const end = new THREE.Vector3(0.01, 1.65, 0);
    const internal = navigation as unknown as { startPath(path: THREE.Vector3[], yaw: number, pitch: number): void };
    internal.startPath([new THREE.Vector3(0, 1.65, 0), end], -Math.PI / 2, -0.1);
    return { camera, navigation, end };
  }

  it.each([0.05, 1 / 60])('limits yaw through the last corner and settles only when facing the work (dt %s)', dt => {
    const { camera, navigation, end } = shortFinalSegment();
    const arrived = vi.fn(() => camera.rotation.y);
    navigation.setArrivalListener(arrived);
    let turningAtRest = false;
    for (let elapsed = 0; elapsed < 6 && !navigation.isFocusSettled(); elapsed += dt) {
      const previous = camera.rotation.y;
      navigation.update(dt);
      expect(Math.abs(camera.rotation.y - previous)).toBeLessThanOrEqual(WALK_TRIAL.yawRate * dt + 1e-9);
      if (camera.position.equals(end) && !navigation.isFocusSettled()) turningAtRest = true;
    }
    expect(turningAtRest).toBe(true);
    expect(arrived).toHaveBeenCalledExactlyOnceWith(0);
    expect(arrived.mock.results[0].value).toBeCloseTo(-Math.PI / 2, 8);
    expect(navigation.isFocusSettled()).toBe(true);
    expect(camera.position.equals(end)).toBe(true);
    expect(camera.rotation.y).toBeCloseTo(-Math.PI / 2, 8);
    expect(camera.rotation.x).toBeCloseTo(-0.1, 8);
  });

  it('cancels the arrival turn on manual input without resuming or settling', () => {
    const { camera, navigation, end } = shortFinalSegment();
    const steps = Math.ceil(planWalk(4.01).travelDuration / 0.05) + 2;
    for (let i = 0; i < steps; i++) navigation.update(0.05);
    expect(camera.position.equals(end)).toBe(true);
    expect(navigation.isTransitioning()).toBe(true);
    const yaw = camera.rotation.y;
    navigation.command({ type: 'move', x: 0, y: 0, z: 1 });
    for (let i = 0; i < 80; i++) navigation.update(0.05);
    expect(camera.position.distanceTo(end)).toBeGreaterThan(1);
    expect(camera.rotation.y).toBeCloseTo(yaw, 8);
    expect(navigation.isTouring()).toBe(false);
    expect(navigation.isTransitioning()).toBe(false);
    expect(navigation.isFocusSettled()).toBe(false);
  });

  it('cancels a tour walk and still dwells before the next work', () => {
    const { camera, board, navigation } = setup();
    const second = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    second.position.set(6, 1.25, 0); second.updateMatrixWorld();
    navigation.setBoards([board, second]);
    navigation.setMoveTrial('tour');
    navigation.startTour();
    navigation.update(0.05);
    navigation.command({ type: 'look', x: 4, y: 0 });
    expect(navigation.isTouring()).toBe(false);
    expect(navigation.isTransitioning()).toBe(false);

    navigation.startTour();
    for (let i = 0; i < 240 && !navigation.isFocusSettled(); i++) navigation.update(0.05);
    expect(navigation.isFocusSettled()).toBe(true);
    const parked = camera.position.x;
    for (let i = 0; i < 40; i++) navigation.update(0.05);
    expect(camera.position.x).toBeCloseTo(parked, 2);
    expect(navigation.isTouring()).toBe(true);
    for (let i = 0; i < 220; i++) navigation.update(0.05);
    expect(camera.position.x).toBeGreaterThan(parked + 3);
  });

});
