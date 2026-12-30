import * as THREE from 'three';
import { boardDimensions } from './board-dimensions';

// 作品の正面・背面を含め、カメラが板から離れて通れる距離。
const CLEARANCE = 0.42;
const CELL = 0.5;
const LIMIT = 500;

export function blocked(point: THREE.Vector3, boards: THREE.Mesh[]): boolean {
  return boards.some(board => {
    if (board.userData['passThrough']) return false;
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

function gates(board: THREE.Mesh, y: number): THREE.Vector3[] {
  const width = boardDimensions(board).width;
  const points: THREE.Vector3[] = [];
  for (const side of [-1, 1]) {
    for (const depth of [-1, 1]) {
      const point = board.localToWorld(new THREE.Vector3(side * (width / 2 + CLEARANCE + CELL), 0, depth * (CLEARANCE + CELL)));
      point.y = y;
      points.push(point);
    }
  }
  return points;
}

function routeLength(from: THREE.Vector3, points: THREE.Vector3[]): number {
  let length = from.distanceTo(points[0]);
  for (let i = 1; i < points.length; i++) length += points[i - 1].distanceTo(points[i]);
  return length;
}

type SegmentClear = (from: THREE.Vector3, to: THREE.Vector3) => boolean;

function reachable(from: THREE.Vector3, points: THREE.Vector3[], segmentClear: SegmentClear): boolean {
  let current = from;
  for (const point of points) {
    if (!segmentClear(current, point)) return false;
    current = point;
  }
  return true;
}

function simplify(from: THREE.Vector3, path: THREE.Vector3[], segmentClear: SegmentClear): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  let current = from;
  let index = 0;
  while (index < path.length) {
    let keep = index;
    for (let i = index; i < path.length; i++) if (segmentClear(current, path[i])) keep = i;
    out.push(path[keep]);
    current = path[keep];
    index = keep + 1;
  }
  return out;
}

function search(from: THREE.Vector3, goal: THREE.Vector3, boards: THREE.Mesh[], segmentClear: SegmentClear): THREE.Vector3[] | null {
  const pad = 12;
  const minX = Math.min(from.x, goal.x) - pad, maxX = Math.max(from.x, goal.x) + pad;
  const minZ = Math.min(from.z, goal.z) - pad, maxZ = Math.max(from.z, goal.z) + pad;
  const grid = (value: number) => Math.round(value / CELL);
  const point = (x: number, z: number) => new THREE.Vector3(x * CELL, from.y, z * CELL);
  const start = { x: grid(from.x), z: grid(from.z) };
  const end = { x: grid(goal.x), z: grid(goal.z) };
  if (blocked(point(end.x, end.z), boards)) return null;
  const seen = new Set([`${start.x},${start.z}`]);
  const queue = [{ x: start.x, z: start.z, via: -1 }];
  const steps = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (let i = 0; i < queue.length && i < 8000; i++) {
    const cur = queue[i];
    if (cur.x === end.x && cur.z === end.z) {
      const path: THREE.Vector3[] = [];
      for (let node: typeof cur | undefined = cur; node && node.via >= 0; node = queue[node.via]) path.push(point(node.x, node.z));
      path.reverse();
      if (!path.length) return [goal];
      path[path.length - 1] = goal.clone();
      return simplify(from, path, segmentClear);
    }
    for (const [dx, dz] of steps) {
      const x = cur.x + dx, z = cur.z + dz, key = `${x},${z}`;
      if (seen.has(key)) continue;
      const next = point(x, z);
      if (next.x < minX || next.x > maxX || next.z < minZ || next.z > maxZ || blocked(next, boards)) continue;
      seen.add(key);
      queue.push({ x, z, via: i });
    }
  }
  return null;
}

export function findPath(
  from: THREE.Vector3, target: THREE.Vector3, boards: THREE.Mesh[], segmentClear: SegmentClear = (a, b) => clear(a, b, boards),
): THREE.Vector3[] | null {
  const goal = target.clone().clamp(new THREE.Vector3(-LIMIT, 1.65, -LIMIT), new THREE.Vector3(LIMIT, 1.65, LIMIT));
  if (blocked(goal, boards)) {
    const safe = safeMove(from, goal, boards);
    if (safe.distanceTo(from) < 0.1) return null;
    return [safe];
  }
  if (segmentClear(from, goal)) return [goal];
  let best: THREE.Vector3[] | null = null;
  let length = Infinity;
  const consider = (points: THREE.Vector3[]) => {
    if (!reachable(from, points, segmentClear)) return;
    const candidate = routeLength(from, points);
    if (candidate < length) { best = points; length = candidate; }
  };
  for (const board of boards) {
    const points = gates(board, from.y);
    for (const point of points) consider([point, goal]);
    for (let i = 0; i < points.length; i++) for (let j = 0; j < points.length; j++) {
      if (i === j) continue;
      consider([points[i], points[j], goal]);
    }
  }
  if (best) return best;
  const routed = search(from, goal, boards, segmentClear);
  if (routed && routed[routed.length - 1].distanceTo(goal) <= 0.15) return routed;
  const safe = safeMove(from, goal, boards);
  return safe.distanceTo(from) > 0.1 ? [safe] : null;
}
