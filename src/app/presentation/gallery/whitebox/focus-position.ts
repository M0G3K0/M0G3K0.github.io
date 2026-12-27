import * as THREE from 'three';
import { boardDimensions } from './board-dimensions';

// 目線高さを保ち、縦横どちらの上限にも収まる最も近い正面の鑑賞位置。
export function focusPosition(camera: THREE.PerspectiveCamera, board: THREE.Mesh, heightLimit: number, widthLimit: number): THREE.Vector3 {
  const { width, height } = boardDimensions(board);
  const normal = new THREE.Vector3(0, 0, 1).transformDirection(board.matrixWorld);
  const center = board.getWorldPosition(new THREE.Vector3());
  const probe = camera.clone();
  const corners = [-1, 1].flatMap(x => [-1, 1].map(y =>
    board.localToWorld(new THREE.Vector3(x * width / 2, y * height / 2, 0)),
  ));
  const fits = (distance: number): boolean => {
    probe.position.copy(center).addScaledVector(normal, distance);
    probe.position.y = 1.65;
    probe.lookAt(center);
    probe.updateMatrixWorld();
    const projected = corners.map(corner => corner.clone().project(probe));
    const xs = projected.map(point => point.x), ys = projected.map(point => point.y);
    return (Math.max(...xs) - Math.min(...xs)) / 2 <= widthLimit
      && (Math.max(...ys) - Math.min(...ys)) / 2 <= heightLimit;
  };
  // 正対の式を出発点とし、目線と作品中心の高低差は四隅の投影で補正する。
  const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const estimate = Math.max(height / (2 * tangent * heightLimit), width / (2 * tangent * camera.aspect * widthLimit));
  let low = 0.1, high = Math.max(estimate, low * 2);
  while (!fits(high)) high *= 2;
  for (let i = 0; i < 30; i++) {
    const mid = (low + high) / 2;
    if (fits(mid)) high = mid; else low = mid;
  }
  const position = center.clone().addScaledVector(normal, high);
  position.y = 1.65;
  return position;
}

// PC は隣の見え方を確認し、58%から48%まで正面軸上で後退する。
export function focusWithNeighbors(camera: THREE.PerspectiveCamera, boards: THREE.Mesh[], index: number): THREE.Vector3 {
  const board = boards[index];
  const start = focusPosition(camera, board, 0.58, 0.70);
  if (camera.aspect < 0.8 || boards.length < 3) return start;
  const end = focusPosition(camera, board, 0.48, 0.70);
  const neighbors = index === 0 ? [1, 2] : index === boards.length - 1 ? [index - 2, index - 1] : [index - 1, index + 1];
  const center = board.getWorldPosition(new THREE.Vector3());
  const probe = camera.clone();
  const projected = (item: THREE.Mesh) => {
    const { width, height } = boardDimensions(item);
    const points = [-1, 1].flatMap(x => [-1, 1].map(y =>
      item.localToWorld(new THREE.Vector3(x * width / 2, y * height / 2, 0)).project(probe)));
    return { left: Math.min(...points.map(p => p.x)), right: Math.max(...points.map(p => p.x)),
      bottom: Math.min(...points.map(p => p.y)), top: Math.max(...points.map(p => p.y)),
      inFront: points.every(p => p.z >= -1 && p.z <= 1) };
  };
  for (let step = 0; step <= 10; step++) {
    probe.position.copy(start).lerp(end, step / 10);
    probe.lookAt(center); probe.updateMatrixWorld();
    const target = projected(board);
    const surrounding = neighbors.map(i => projected(boards[i]));
    const fitsSide = (p: ReturnType<typeof projected>, side: 'left' | 'right') => {
      const visibleWidth = Math.max(0, Math.min(p.right, 1) - Math.max(p.left, -1));
      const visibleHeight = Math.max(0, Math.min(p.top, 1) - Math.max(p.bottom, -1));
      const backgroundGap = side === 'left' ? p.right <= target.left - 0.01 : p.left >= target.right + 0.01;
      return p.inFront && visibleWidth >= (p.right - p.left) * 0.2 && visibleHeight > 0 && backgroundGap;
    };
    const edge = index === 0 || index === boards.length - 1;
    if ((edge && surrounding.every(p => fitsSide(p, 'left') || fitsSide(p, 'right'))) ||
        (fitsSide(surrounding[0], 'left') && fitsSide(surrounding[1], 'right')) ||
        (fitsSide(surrounding[1], 'left') && fitsSide(surrounding[0], 'right'))) return probe.position.clone();
  }
  return start;
}
