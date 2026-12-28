import * as THREE from 'three';
import { boardDimensions } from './board-dimensions';

/** BACK 後に作品が一段小さくなり、近くの選択肢が見える距離。入口へは戻さない。 */
export const RETREAT = {
  widthSpan: 0.36,
  heightSpan: 0.40,
  minPull: 1.55,
  maxPull: 5.2,
  neighborRange: 18,
  viewMargin: 0.86,
  clearance: 0.72,
  sideStep: 3.2,
  maxPath: 6.4,
} as const;

export type RetreatView = {
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
  via?: THREE.Vector3;
};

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

function horizontalHalfFov(camera: THREE.PerspectiveCamera): number {
  return Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect);
}

function angleFromLook(camera: THREE.Vector3, look: THREE.Vector3, point: THREE.Vector3): number {
  const yaw = Math.atan2(-(look.x - camera.x), -(look.z - camera.z));
  let delta = Math.atan2(-(point.x - camera.x), -(point.z - camera.z)) - yaw;
  delta = THREE.MathUtils.euclideanModulo(delta + Math.PI, 2 * Math.PI) - Math.PI;
  return delta;
}

function visibleNeighbors(
  camera: THREE.Vector3,
  look: THREE.Vector3,
  neighbors: THREE.Vector3[],
  halfFov: number,
): THREE.Vector3[] {
  const limit = halfFov * RETREAT.viewMargin;
  return neighbors.filter(point => {
    const distance = Math.hypot(point.x - camera.x, point.z - camera.z);
    return distance <= RETREAT.neighborRange && Math.abs(angleFromLook(camera, look, point)) <= limit;
  });
}

function standPoint(center: THREE.Vector3, away: THREE.Vector3, distance: number): THREE.Vector3 {
  const target = center.clone().addScaledVector(away, distance);
  target.y = 1.65;
  return target;
}

/** 通過扱いになっていても、板の近くには立たない。 */
export function retreatPointClear(point: THREE.Vector3, boards: THREE.Mesh[]): boolean {
  return boards.every(board => {
    const local = board.worldToLocal(point.clone());
    const width = boardDimensions(board).width;
    return Math.abs(local.x) >= width / 2 + RETREAT.clearance || Math.abs(local.z) >= RETREAT.clearance;
  });
}

export function retreatPathClear(from: THREE.Vector3, to: THREE.Vector3, boards: THREE.Mesh[], step = 0.12): boolean {
  const count = Math.max(1, Math.ceil(from.distanceTo(to) / step));
  const point = new THREE.Vector3();
  for (let i = 1; i <= count; i++) {
    if (!retreatPointClear(point.copy(from).lerp(to, i / count), boards)) return false;
  }
  return true;
}

function yawToward(from: THREE.Vector3, to: THREE.Vector3): number {
  return Math.atan2(-(to.x - from.x), -(to.z - from.z));
}

function wrapAngle(delta: number): number {
  return THREE.MathUtils.euclideanModulo(delta + Math.PI, 2 * Math.PI) - Math.PI;
}

function lookFromYaw(position: THREE.Vector3, yaw: number): THREE.Vector3 {
  return new THREE.Vector3(position.x - Math.sin(yaw) * 4, position.y, position.z - Math.cos(yaw) * 4);
}

function nearestNeighbor(position: THREE.Vector3, neighbors: THREE.Vector3[]): THREE.Vector3 | undefined {
  return neighbors
    .filter(point => Math.hypot(point.x - position.x, point.z - position.z) <= RETREAT.neighborRange)
    .sort((a, b) => Math.hypot(a.x - position.x, a.z - position.z) - Math.hypot(b.x - position.x, b.z - position.z))[0];
}

function frameLook(
  position: THREE.Vector3,
  board: THREE.Vector3,
  neighbors: THREE.Vector3[],
  halfFov: number,
): THREE.Vector3 {
  if (visibleNeighbors(position, board, neighbors, halfFov).length) return board.clone();
  const nearest = nearestNeighbor(position, neighbors);
  if (!nearest) return board.clone();
  const boardYaw = yawToward(position, board);
  const gap = wrapAngle(yawToward(position, nearest) - boardYaw);
  const limit = halfFov * RETREAT.viewMargin;
  const turn = Math.sign(gap) * Math.min(Math.abs(gap) / 2, limit * 0.55);
  return lookFromYaw(position, boardYaw + turn);
}

const probeCamera = new THREE.PerspectiveCamera();

function projectedBoard(camera: THREE.PerspectiveCamera, position: THREE.Vector3, lookAt: THREE.Vector3, board: THREE.Mesh): { minX: number; maxX: number; minY: number; maxY: number; inFront: boolean } {
  if (probeCamera.fov !== camera.fov || probeCamera.aspect !== camera.aspect || probeCamera.near !== camera.near || probeCamera.far !== camera.far) {
    probeCamera.fov = camera.fov;
    probeCamera.aspect = camera.aspect;
    probeCamera.near = camera.near;
    probeCamera.far = camera.far;
    probeCamera.updateProjectionMatrix();
  }
  probeCamera.position.copy(position);
  probeCamera.lookAt(lookAt);
  probeCamera.updateMatrixWorld();
  const { width, height } = boardDimensions(board);
  const corners = [-1, 1].flatMap(x => [-1, 1].map(y => board.localToWorld(new THREE.Vector3(x * width / 2, y * height / 2, 0)).project(probeCamera)));
  return {
    minX: Math.min(...corners.map(point => point.x)),
    maxX: Math.max(...corners.map(point => point.x)),
    minY: Math.min(...corners.map(point => point.y)),
    maxY: Math.max(...corners.map(point => point.y)),
    inFront: corners.every(point => point.z < 1),
  };
}

function boardFullyVisible(camera: THREE.PerspectiveCamera, position: THREE.Vector3, lookAt: THREE.Vector3, board: THREE.Mesh): boolean {
  const box = projectedBoard(camera, position, lookAt, board);
  return box.inFront && box.minX >= -0.92 && box.maxX <= 0.92 && box.minY >= -0.96 && box.maxY <= 0.96;
}

function boardPartlyVisible(camera: THREE.PerspectiveCamera, position: THREE.Vector3, lookAt: THREE.Vector3, board: THREE.Mesh): boolean {
  const box = projectedBoard(camera, position, lookAt, board);
  if (!box.inFront || box.maxY < -0.98 || box.minY > 0.98) return false;
  const visibleWidth = Math.min(box.maxX, 0.96) - Math.max(box.minX, -0.96);
  return visibleWidth >= 0.14;
}

function nearbyBoards(position: THREE.Vector3, board: THREE.Mesh, boards: THREE.Mesh[]): THREE.Mesh[] {
  return boards.filter(other => other !== board && Math.hypot(other.position.x - position.x, other.position.z - position.z) <= RETREAT.neighborRange);
}

function seenNearby(camera: THREE.PerspectiveCamera, position: THREE.Vector3, lookAt: THREE.Vector3, board: THREE.Mesh, boards: THREE.Mesh[]): number {
  return nearbyBoards(position, board, boards).filter(other => boardPartlyVisible(camera, position, lookAt, other)).length;
}

function clearHops(from: THREE.Vector3, boards: THREE.Mesh[]): THREE.Vector3[] {
  const hops: THREE.Vector3[] = [];
  for (let dx = -2.6; dx <= 2.6 + 1e-6; dx += 0.5) {
    for (let dz = -2.6; dz <= 2.6 + 1e-6; dz += 0.5) {
      if (Math.hypot(dx, dz) < 0.4) continue;
      const via = new THREE.Vector3(from.x + dx, 1.65, from.z + dz);
      if (retreatPathClear(from, via, boards, 0.22)) hops.push(via);
    }
  }
  return hops;
}

function retreatRoute(from: THREE.Vector3, to: THREE.Vector3, boards: THREE.Mesh[], hops?: THREE.Vector3[]): THREE.Vector3[] | null {
  if (retreatPathClear(from, to, boards, hops ? 0.22 : 0.12)) return [to.clone()];
  if (!hops) return null;
  let bestVia: THREE.Vector3 | null = null;
  let bestLength = Infinity;
  for (const via of hops) {
    if (!retreatPathClear(via, to, boards, 0.22)) continue;
    const length = from.distanceTo(via) + via.distanceTo(to);
    if (length > RETREAT.maxPath || length >= bestLength) continue;
    bestLength = length;
    bestVia = via;
  }
  return bestVia ? [bestVia.clone(), to.clone()] : null;
}

/** 今見ている面のまま、作品寸法と画面占有から引く位置を返す。入口へは戻さない。 */
export function retreatPosition(camera: THREE.PerspectiveCamera, board: THREE.Mesh): THREE.Vector3 {
  return retreatViewpoint(camera, board, []).position;
}

export function retreatViewpoint(
  camera: THREE.PerspectiveCamera,
  board: THREE.Mesh,
  neighbors: THREE.Vector3[],
): RetreatView {
  const center = board.getWorldPosition(new THREE.Vector3());
  const away = camera.position.clone().sub(center);
  away.y = 0;
  if (away.lengthSq() < 1e-6) away.set(0, 0, 1);
  away.normalize();
  const current = Math.hypot(camera.position.x - center.x, camera.position.z - center.z);
  const sizeDistance = Math.max(retreatDistance(camera, board, current), current + 0.35);
  const maxDistance = current + RETREAT.maxPull;
  const halfFov = horizontalHalfFov(camera);
  const nearby = neighbors.filter(point => Math.hypot(point.x - center.x, point.z - center.z) <= RETREAT.neighborRange + current);

  for (let distance = sizeDistance; distance <= maxDistance + 1e-6; distance += 0.2) {
    const position = standPoint(center, away, distance);
    if (visibleNeighbors(position, center, nearby, halfFov).length >= 1) {
      return { position, lookAt: frameLook(position, center, nearby, halfFov) };
    }
  }

  const position = standPoint(center, away, Math.min(sizeDistance, maxDistance));
  return { position, lookAt: frameLook(position, center, nearby, halfFov) };
}

/** 直線の引きが塞がれていれば、今の作品の近くで空いている立ち位置を選ぶ。 */
export function chooseRetreatStand(
  camera: THREE.PerspectiveCamera,
  board: THREE.Mesh,
  boards: THREE.Mesh[],
): RetreatView | null {
  const neighbors = boards.filter(other => other !== board).map(other => other.getWorldPosition(new THREE.Vector3()));
  const view = retreatViewpoint(camera, board, neighbors);
  const from = camera.position;
  const center = board.getWorldPosition(new THREE.Vector3());
  const away = from.clone().sub(center);
  away.y = 0;
  if (away.lengthSq() < 1e-6) away.set(0, 0, 1);
  away.normalize();
  const right = new THREE.Vector3(-away.z, 0, away.x);
  const current = Math.hypot(from.x - center.x, from.z - center.z);
  const desiredPull = Math.min(RETREAT.maxPull, Math.max(RETREAT.minPull, Math.hypot(view.position.x - from.x, view.position.z - from.z)));
  const halfFov = horizontalHalfFov(camera);
  const sides = [0];
  for (let side = 0.45; side <= RETREAT.sideStep + 1e-6; side += 0.45) sides.push(side, -side);

  let bestView: RetreatView | undefined;
  let bestScore = -Infinity;
  let hops: THREE.Vector3[] | undefined;
  const consider = (position: THREE.Vector3) => {
    const travel = Math.hypot(position.x - from.x, position.z - from.z);
    const next = Math.hypot(position.x - center.x, position.z - center.z);
    if (travel < 1.15 || travel > RETREAT.maxPull + 0.8 || next < current + Math.min(desiredPull, RETREAT.minPull)) return;
    if (!retreatPointClear(position, boards)) return;
    const nearby = nearbyBoards(position, board, boards).map(other => other.getWorldPosition(new THREE.Vector3()));
    let lookAt = center.clone();
    if (!seenNearby(camera, position, lookAt, board, boards)) lookAt = frameLook(position, center, nearby, halfFov);
    if (!boardFullyVisible(camera, position, lookAt, board)) {
      lookAt = center.clone();
      if (!boardFullyVisible(camera, position, lookAt, board)) return;
    }
    const seen = seenNearby(camera, position, lookAt, board, boards);
    if (hops && seen < 1) return;
    const route = retreatRoute(from, position, boards, hops);
    if (!route) return;
    const pathLength = route.reduce((sum, point, index) => sum + point.distanceTo(index === 0 ? from : route[index - 1]), 0);
    if (pathLength > RETREAT.maxPath) return;
    const workBox = projectedBoard(camera, position, lookAt, board);
    const workCenter = (workBox.minX + workBox.maxX) / 2;
    const closeSide = nearbyBoards(position, board, boards).some(other => {
      const box = projectedBoard(camera, position, lookAt, other);
      return box.inFront && Math.min(box.maxX, 1) - Math.max(box.minX, -1) > 0.55;
    });
    const score = seen * 36 + Math.min(seen, 2) * 8 - Math.abs(workCenter) * 12 - Math.abs(next - (current + desiredPull)) * 5 - pathLength * 1.6 - (route.length > 1 ? 1.5 : 0) - (closeSide ? 18 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestView = route.length > 1 ? { position: position.clone(), lookAt, via: route[0] } : { position: position.clone(), lookAt };
    }
  };
  for (let pull = 0.9; pull <= RETREAT.maxPull + 1e-6; pull += 0.25) {
    for (const side of sides) {
      const position = from.clone().addScaledVector(away, pull).addScaledVector(right, side);
      position.y = 1.65;
      consider(position);
    }
  }
  const candidates: { position: THREE.Vector3; rank: number }[] = [];
  for (let dx = -RETREAT.maxPull; dx <= RETREAT.maxPull + 1e-6; dx += 0.55) {
    for (let dz = -RETREAT.maxPull; dz <= RETREAT.maxPull + 1e-6; dz += 0.55) {
      const position = new THREE.Vector3(from.x + dx, 1.65, from.z + dz);
      const travel = Math.hypot(dx, dz);
      const next = Math.hypot(position.x - center.x, position.z - center.z);
      if (travel < 1.15 || travel > RETREAT.maxPull + 0.8 || next < current + Math.min(desiredPull, RETREAT.minPull)) continue;
      if (!retreatPointClear(position, boards)) continue;
      if (!boardFullyVisible(camera, position, center, board)) continue;
      const seen = seenNearby(camera, position, center, board, boards);
      candidates.push({ position, rank: seen * 4 - Math.abs(next - (current + desiredPull)) - travel * 0.15 });
    }
  }
  candidates.sort((a, b) => b.rank - a.rank);
  for (const candidate of candidates.slice(0, 16)) consider(candidate.position);
  const currentBest = bestView;
  if (!currentBest || seenNearby(camera, currentBest.position, currentBest.lookAt, board, boards) < 1) {
    hops = clearHops(from, boards);
    for (const candidate of candidates.slice(0, 16)) consider(candidate.position);
  }
  const chosen = bestView;
  if (chosen) {
    const route = chosen.via ? [from, chosen.via, chosen.position] : [from, chosen.position];
    if (route.slice(1).every((point, index) => retreatPathClear(route[index], point, boards))) return chosen;
  }
  for (let pull = desiredPull; pull >= 0.9 - 1e-6; pull -= 0.25) {
    const position = from.clone().addScaledVector(away, pull);
    position.y = 1.65;
    if (!retreatPathClear(from, position, boards)) continue;
    if (!boardFullyVisible(camera, position, center, board)) continue;
    return { position, lookAt: center.clone() };
  }
  return null;
}
