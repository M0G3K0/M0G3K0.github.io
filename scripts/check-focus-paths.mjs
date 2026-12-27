// Node 22.18+: node scripts/check-focus-paths.mjs placements.json
// Add --representative for 02, 04 and 07 while iterating.
// Checks whether the current pathfinder reaches each focus position, then the next.
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { WORKS } from '../src/app/domain/works/works.ts';
import { ILLUST_RATIOS } from '../src/app/presentation/gallery/whitebox/board-sizes.ts';
import { focusPosition } from '../src/app/presentation/gallery/whitebox/focus-position.ts';
import { findPath } from '../src/app/presentation/gallery/whitebox/pathfinding.ts';

const placements = JSON.parse(readFileSync(process.argv[2], 'utf8'));
if (
  !Array.isArray(placements) ||
  placements.length !== WORKS.length ||
  !placements.every((p) => ['x', 'y', 'z', 'yaw'].every((key) => Number.isFinite(p[key])))
) {
  throw new Error('Trial must contain one finite x/y/z/yaw placement per work');
}
let illustration = 0;
const boards = WORKS.map((work, i) => {
  const ratio = work.type === 'movie' ? 16 / 9 : ILLUST_RATIOS[illustration++];
  const board = new THREE.Mesh(new THREE.PlaneGeometry(ratio * 2, 2));
  const placement = placements[i];
  board.position.set(placement.x, placement.y, placement.z);
  board.rotation.y = placement.yaw;
  board.updateMatrixWorld();
  return board;
});
let failures = 0;
const indices = process.argv.includes('--representative') ? [1, 3, 6] : boards.map((_, i) => i);
for (const [screen, aspect, fov, entranceZ] of [
  ['PC 1280x720', 1280 / 720, 54, 8],
  ['mobile 390x844', 390 / 844, 70, 15],
]) {
  const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 800);
  camera.updateProjectionMatrix();
  const destinations = boards.map((board) => focusPosition(camera, board, 0.5, 0.7));
  const reaches = (from, to) => {
    const path = findPath(from, to, boards);
    return !!path && path[path.length - 1].distanceTo(to) <= 0.15;
  };
  const entrance = new THREE.Vector3(0, 1.6, entranceZ);
  const inaccessible = indices.flatMap((i) => (reaches(entrance, destinations[i]) ? [] : [i + 1]));
  const transitions = indices
    .filter((i) => i + 1 < destinations.length)
    .flatMap((i) => (reaches(destinations[i], destinations[i + 1]) ? [] : [`${i + 1}->${i + 2}`]));
  failures += inaccessible.length + transitions.length;
  console.log(screen, JSON.stringify({ inaccessible, transitions }));
}
if (failures) process.exitCode = 1;
