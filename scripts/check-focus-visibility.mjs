if (process.argv[2] === '--diagnose') {
  await import('./diagnose-focus.mjs');
  process.exit(process.exitCode ?? 0);
}

// Run with Node 22.18+: node scripts/check-focus-visibility.mjs
// Necessary condition only: sampled, front-facing board points must be visible on
// both sides. This does not assess fog appearance, cropped edges, navigation
// paths, filtered layouts, or real-device rendering; review screenshots as well.
import * as THREE from 'three';
import { WORKS } from '../src/app/domain/works/works.ts';
import { ILLUST_RATIOS } from '../src/app/presentation/gallery/whitebox/board-sizes.ts';
import { winding } from '../src/app/presentation/gallery/whitebox/layouts.ts';
import { focusPosition } from '../src/app/presentation/gallery/whitebox/focus-position.ts';

let illustration = 0;
const sizes = WORKS.map(work => ({
  id: work.image ?? work.youtubeId,
  width: 2 * (work.type === 'movie' ? 16 / 9 : ILLUST_RATIOS[illustration++]),
  height: 2,
}));
const boards = winding(sizes, 1.5).map((placement, i) => {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(sizes[i].width, 2), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  mesh.position.set(placement.x, placement.y, placement.z);
  mesh.rotation.y = placement.yaw;
  mesh.updateMatrixWorld(true);
  return mesh;
});
const screens = [
  { name: 'desktop 1280x599', aspect: 1280 / 599, fov: 54 },
  { name: 'mobile 390x844', aspect: 390 / 844, fov: 70 },
];
let failures = 0;
for (const screen of screens) {
  for (let index = 0; index < boards.length; index++) {
    const board = boards[index];
    const camera = new THREE.PerspectiveCamera(screen.fov, screen.aspect, 0.1, 800);
    camera.updateProjectionMatrix();
    const center = board.position.clone();
    const corners = [-1, 1].flatMap(x => [-1, 1].map(y => board.localToWorld(new THREE.Vector3(x * sizes[index].width / 2, y, 0))));
    camera.position.copy(focusPosition(camera, board, 0.58, 0.70));
    camera.lookAt(center);
    camera.updateMatrixWorld();
    const target = corners.map(corner => corner.clone().project(camera));
    const left = Math.min(...target.map(p => p.x)), right = Math.max(...target.map(p => p.x));
    const visible = [new Set(), new Set()];
    boards.forEach((other, otherIndex) => {
      if (otherIndex === index) return;
      const faceNormal = new THREE.Vector3(0, 0, 1).transformDirection(other.matrixWorld);
      if (camera.position.clone().sub(other.position).dot(faceNormal) <= 0) return;
      for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) {
        const point = other.localToWorld(new THREE.Vector3(x * sizes[otherIndex].width / 5, y * 2 / 5, 0));
        const projected = point.clone().project(camera);
        if (projected.z > 1 || Math.abs(projected.y) > 1 || Math.abs(projected.x) > 1 || (projected.x >= left && projected.x <= right)) continue;
        const distance = point.distanceTo(camera.position);
        if (distance > 45) continue;
        const ray = new THREE.Raycaster(camera.position, point.clone().sub(camera.position).normalize(), 0, distance + 0.001);
        if (ray.intersectObjects(boards, false)[0]?.object === other) visible[Number(projected.x > right)].add(otherIndex + 1);
      }
    });
    if (!visible[0].size || !visible[1].size) failures++;
    console.log(`${screen.name} ${String(index + 1).padStart(2, '0')}: left [${[...visible[0]]}] right [${[...visible[1]]}]`);
  }
}
if (failures) {
  console.error(`${failures} focus views lack a visible board on at least one side.`);
  process.exitCode = 1;
}
