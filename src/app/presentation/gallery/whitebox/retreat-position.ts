import * as THREE from 'three';
import { boardDimensions } from './board-dimensions';

/** BACK 後に作品が画面のおよそ半分まで下がり、周囲の板が見える距離。 */
export const RETREAT = {
  widthSpan: 0.46,
  heightSpan: 0.50,
  minPull: 0.85,
  maxPull: 4.2,
} as const;

export function retreatDistance(
  camera: THREE.PerspectiveCamera,
  board: THREE.Mesh,
  currentDistance: number,
): number {
  const { width, height } = boardDimensions(board);
  const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const byWidth = width / (2 * tangent * camera.aspect * RETREAT.widthSpan);
  const byHeight = height / (2 * tangent * RETREAT.heightSpan);
  const desired = Math.max(byWidth, byHeight, currentDistance + RETREAT.minPull);
  return Math.min(desired, currentDistance + RETREAT.maxPull);
}

/** 今見ている面のまま、作品寸法と画面占有から引く位置を返す。入口へは戻さない。 */
export function retreatPosition(camera: THREE.PerspectiveCamera, board: THREE.Mesh): THREE.Vector3 {
  const center = board.getWorldPosition(new THREE.Vector3());
  const away = camera.position.clone().sub(center);
  away.y = 0;
  if (away.lengthSq() < 1e-6) away.set(0, 0, 1);
  away.normalize();
  const current = Math.hypot(camera.position.x - center.x, camera.position.z - center.z);
  const distance = Math.max(retreatDistance(camera, board, current), current + 0.35);
  const target = center.addScaledVector(away, distance);
  target.y = 1.65;
  return target;
}
