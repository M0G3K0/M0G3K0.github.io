import * as THREE from 'three';
import { boardDimensions } from './board-dimensions';

// 作品の正面・背面を含め、カメラが板から離れて通れる距離。
const CLEARANCE = 0.42;
const CELL = 0.5;
const LIMIT = 500;

function blocked(point: THREE.Vector3, boards: THREE.Mesh[]): boolean {
  return boards.some(board => {
    const local = board.worldToLocal(point.clone());
    const width = boardDimensions(board).width;
    return Math.abs(local.x) < width / 2 + CLEARANCE && Math.abs(local.z) < CLEARANCE;
  });
}

function clear(a: THREE.Vector3, b: THREE.Vector3, boards: THREE.Mesh[]): boolean {
  const count = Math.max(1, Math.ceil(a.distanceTo(b) / 0.12));
  for (let i = 1; i <= count; i++) {
    if (blocked(a.clone().lerp(b, i / count), boards)) return false;
  }
  return true;
}

export function safeMove(from: THREE.Vector3, to: THREE.Vector3, boards: THREE.Mesh[]): THREE.Vector3 {
  const target = to.clone().clamp(new THREE.Vector3(-LIMIT, 1.65, -LIMIT), new THREE.Vector3(LIMIT, 1.65, LIMIT));
  const count = Math.max(1, Math.ceil(from.distanceTo(target) / 0.12));
  let last = from.clone();
  for (let i = 1; i <= count; i++) {
    const point = from.clone().lerp(target, i / count);
    if (blocked(point, boards)) break;
    last = point;
  }
  return last;
}

export function findPath(from: THREE.Vector3, target: THREE.Vector3, boards: THREE.Mesh[]): THREE.Vector3[] | null {
  const goal = target.clone().clamp(new THREE.Vector3(-LIMIT, 1.65, -LIMIT), new THREE.Vector3(LIMIT, 1.65, LIMIT));
  if (blocked(goal, boards)) {
    const safe = safeMove(from, goal, boards);
    if (safe.distanceTo(from) < 0.1) return null;
    return [safe];
  }
  if (clear(from, goal, boards)) return [goal];
  // 見通しの利く板の両端を経由する短い迂回を探す。通れなければ手前で止まる。
  let best: THREE.Vector3[] | null = null;
  let length = Infinity;
  for (const board of boards) {
    const width = boardDimensions(board).width;
    for (const side of [-1, 1]) {
      const corner = board.localToWorld(new THREE.Vector3(side * (width / 2 + CLEARANCE + CELL), 0, 0));
      corner.y = from.y;
      if (!clear(from, corner, boards) || !clear(corner, goal, boards)) continue;
      const candidate = from.distanceTo(corner) + corner.distanceTo(goal);
      if (candidate < length) { best = [corner, goal]; length = candidate; }
    }
  }
  return best ?? (safeMove(from, goal, boards).distanceTo(from) > 0.1 ? [safeMove(from, goal, boards)] : null);
}
