import * as THREE from 'three';
import { boardDimensions } from './board-dimensions';
import { LOOP } from './loop-space';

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
  context?: THREE.Mesh;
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

type RetreatBoard = {
  mesh: THREE.Mesh;
  center: THREE.Vector3;
  inverse: THREE.Matrix4;
  halfWidth: number;
  corners: THREE.Vector3[];
};

function prepareBoard(mesh: THREE.Mesh): RetreatBoard {
  mesh.updateWorldMatrix(true, false);
  const { width, height } = boardDimensions(mesh);
  return {
    mesh,
    center: new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld),
    inverse: mesh.matrixWorld.clone().invert(),
    halfWidth: width / 2,
    corners: [-1, 1].flatMap(x => [-1, 1].map(y =>
      new THREE.Vector3(x * width / 2, y * height / 2, 0).applyMatrix4(mesh.matrixWorld))),
  };
}

/** Test the whole segment against a padded board in its own floor plane. */
function crossesBoard(from: THREE.Vector3, to: THREE.Vector3, board: RetreatBoard, padding: number): boolean {
  const a = from.clone().applyMatrix4(board.inverse);
  const b = to.clone().applyMatrix4(board.inverse);
  let enter = 0, exit = 1;
  for (const [start, end, extent] of [[a.x, b.x, board.halfWidth + padding], [a.z, b.z, padding]]) {
    const delta = end - start;
    if (Math.abs(delta) < 1e-8) {
      if (Math.abs(start) >= extent) return false;
      continue;
    }
    const first = (-extent - start) / delta;
    const last = (extent - start) / delta;
    enter = Math.max(enter, Math.min(first, last));
    exit = Math.min(exit, Math.max(first, last));
    if (enter >= exit) return false;
  }
  return true;
}

function pathClear(from: THREE.Vector3, to: THREE.Vector3, boards: RetreatBoard[]): boolean {
  return boards.every(board => !crossesBoard(from, to, board, RETREAT.clearance));
}

export function retreatPathClear(from: THREE.Vector3, to: THREE.Vector3, boards: THREE.Mesh[]): boolean {
  return retreatPathChecker(boards)(from, to);
}

export function retreatPathChecker(boards: THREE.Mesh[]): (from: THREE.Vector3, to: THREE.Vector3) => boolean {
  const obstacles = boards.map(prepareBoard);
  return (from, to) => pathClear(from, to, obstacles);
}

/** Backing away may leave a clearance zone it already occupies, on the same side. */
export function nearRetreatPathClear(from: THREE.Vector3, to: THREE.Vector3, boards: THREE.Mesh[]): boolean {
  return boards.map(prepareBoard).every(board => {
    if (!crossesBoard(from, to, board, RETREAT.clearance)) return true;
    const start = from.clone().applyMatrix4(board.inverse);
    const end = to.clone().applyMatrix4(board.inverse);
    return Math.abs(start.x) < board.halfWidth + RETREAT.clearance
      && Math.abs(start.z) < RETREAT.clearance
      && start.z * end.z > 0
      && Math.abs(end.z) >= RETREAT.clearance;
  });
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

type FramedBoard = { minX: number; maxX: number; minY: number; maxY: number };

function projectBoard(
  board: RetreatBoard,
  transform: THREE.Matrix4,
  cameraInverse: THREE.Matrix4,
): FramedBoard | null {
  const at = new THREE.Vector3();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  // Clip the horizontal edges at the near plane. Dropping a straddling board
  // altogether made a large sliver at the edge of a wide view score as empty.
  const [left, right] = [0, 2].map(i => at.copy(board.corners[i]).applyMatrix4(cameraInverse).z);
  if (Math.min(left, right) >= -0.1) return null;
  for (const [i, corner] of board.corners.entries()) {
    const z = i < 2 ? left : right;
    const point = z < -0.1 ? corner : corner.clone().lerp(
      board.corners[(i + 2) % 4], (-0.1 - z) / ((i < 2 ? right : left) - z),
    );
    at.copy(point).applyMatrix4(transform);
    minX = Math.min(minX, at.x);
    maxX = Math.max(maxX, at.x);
    minY = Math.min(minY, at.y);
    maxY = Math.max(maxY, at.y);
  }
  return { minX, maxX, minY, maxY };
}

function contextScore(
  position: THREE.Vector3,
  hero: FramedBoard,
  neighbors: RetreatBoard[],
  transform: THREE.Matrix4,
  cameraInverse: THREE.Matrix4,
): { value: number; board?: THREE.Mesh } {
  let best = 0;
  let foregroundPenalty = 0;
  let context: THREE.Mesh | undefined;
  for (const other of neighbors) {
    const distance = position.distanceTo(other.center);
    if (distance > LOOP.size / 2) continue;
    const local = position.clone().applyMatrix4(other.inverse);
    const surface = Math.hypot(Math.max(0, Math.abs(local.x) - other.halfWidth), local.z);
    foregroundPenalty = Math.max(foregroundPenalty, Math.max(0, 2.4 - surface) * 35);
    const box = projectBoard(other, transform, cameraInverse);
    if (!box || box.maxY < -0.92 || box.minY > 0.92) continue;
    const left = Math.max(-0.94, box.minX), right = Math.min(0.94, box.maxX);
    const visible = right - left;
    if (visible <= 0) continue;
    const overlap = Math.max(0, Math.min(right, hero.maxX) - Math.max(left, hero.minX));
    const exposed = visible - overlap;
    const fog = Math.exp(-((distance * LOOP.fogDensity) ** 2));
    const height = box.maxY - box.minY;
    const contrast = Math.min(exposed, 0.3) * fog * 285;
    if (height <= 0.95 && exposed >= 0.085 && contrast > best) {
      best = contrast;
      context = other.mesh;
    }
    // A nearby board covering a large part of the frame makes BACK feel like another detail view.
    const largeForeground = Math.max(0, Math.min(height, 3) - 0.95) * Math.min(visible * 4, 1) * 30;
    foregroundPenalty = Math.max(foregroundPenalty, largeForeground + Math.max(0, visible - 0.38) * fog * 155);
  }
  return { value: best - foregroundPenalty, board: context };
}

type RetreatCandidate = RetreatView & { frameScore: number; travel: number };

function shortestVia(
  from: THREE.Vector3,
  to: THREE.Vector3,
  hops: { position: THREE.Vector3; length: number }[],
  boards: RetreatBoard[],
): { via: THREE.Vector3; length: number } | undefined {
  let best: { via: THREE.Vector3; length: number } | undefined;
  for (const hop of hops) {
    const length = hop.length + hop.position.distanceTo(to);
    if (length > RETREAT.maxPath || length >= (best?.length ?? Infinity)) continue;
    if (pathClear(hop.position, to, boards)) best = { via: hop.position, length };
  }
  return best;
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
  const obstacles = boards.map(prepareBoard);
  const hero = obstacles.find(other => other.mesh === board) ?? prepareBoard(board);
  const neighbors = obstacles.filter(other => other !== hero);
  const { position: from } = camera;
  const { center } = hero;
  const away = from.clone().sub(center).setY(0).normalize();
  if (!away.lengthSq()) away.set(0, 0, 1);
  const right = new THREE.Vector3(-away.z, 0, away.x);
  const current = Math.hypot(from.x - center.x, from.z - center.z);
  const desired = camera.aspect < 0.8
    ? Math.min(retreatDistance(camera, board, current), current + 2.6)
    : retreatDistance(camera, board, current);
  const turn = horizontalHalfFov(camera) * 0.24;
  const probe = camera.clone();
  const transform = new THREE.Matrix4();

  let best: RetreatView | null = null;
  let bestScore = -Infinity;
  const blocked: RetreatCandidate[] = [];
  // Search in the local viewing direction, with room for a short sideways step.
  for (let pull = 0.35; pull <= RETREAT.maxPull; pull += 0.35) {
    for (let step = -8; step <= 8; step++) {
      const side = step * RETREAT.sideStep / 8;
      const position = from.clone().addScaledVector(away, pull).addScaledVector(right, side).setY(1.65);
      const travel = position.distanceTo(from);
      const distance = Math.hypot(position.x - center.x, position.z - center.z);
      if (travel > RETREAT.maxPath || distance < current + RETREAT.minPull) continue;
      if (!pathClear(position, position, obstacles)) continue;
      if (neighbors.some(other => crossesBoard(position, center, other, 0.06))) continue;

      probe.position.copy(position);
      let framing: RetreatCandidate | undefined;
      for (const offset of [0, -turn, turn, -2 * turn, 2 * turn]) {
        const lookAt = offset === 0 ? center : lookFromYaw(position, yawToward(position, center) + offset);
        probe.lookAt(lookAt);
        probe.updateMatrixWorld();
        transform.multiplyMatrices(probe.projectionMatrix, probe.matrixWorldInverse);
        const box = projectBoard(hero, transform, probe.matrixWorldInverse);
        if (!box || box.minX < -0.88 || box.maxX > 0.88 || box.minY < -0.94 || box.maxY > 0.94) continue;
        const context = contextScore(position, box, neighbors, transform, probe.matrixWorldInverse);
        const frameScore = context.value
          - Math.abs(box.minX + box.maxX) * 7
          - Math.abs(distance - desired) * 3 - travel * 2;
        if (!framing || frameScore > framing.frameScore) framing = { position, lookAt, frameScore, travel, context: context.board };
      }
      if (!framing || framing.frameScore <= bestScore) continue;
      if (pathClear(from, position, obstacles)) {
        best = { position, lookAt: framing.lookAt, context: framing.context };
        bestScore = framing.frameScore;
      } else {
        blocked.push(framing);
      }
    }
  }

  const detours = blocked.filter(candidate => candidate.frameScore - 4 > bestScore)
    .sort((a, b) => b.frameScore - a.frameScore).slice(0, 12);
  if (detours.length) {
    const hops: { position: THREE.Vector3; length: number }[] = [];
    for (let pull = 0; pull <= 2.4; pull += 0.4) {
      for (let side = -2.8; side <= 2.8; side += 0.4) {
        const position = from.clone().addScaledVector(away, pull).addScaledVector(right, side).setY(1.65);
        const length = position.distanceTo(from);
        if (length >= 0.4 && pathClear(from, position, obstacles)) hops.push({ position, length });
      }
    }
    for (const candidate of detours) {
      const detour = shortestVia(from, candidate.position, hops, obstacles);
      if (!detour) continue;
      const score = candidate.frameScore - 4 - (detour.length - candidate.travel) * 2;
      if (score <= bestScore) continue;
      best = { position: candidate.position, lookAt: candidate.lookAt, via: detour.via, context: candidate.context };
      bestScore = score;
    }
  }

  if (best) return best;
  for (let pull = RETREAT.minPull; pull >= 0.75; pull -= 0.2) {
    const position = from.clone().addScaledVector(away, pull).setY(1.65);
    if (pathClear(from, position, obstacles)) return { position, lookAt: center };
  }
  return null;
}
