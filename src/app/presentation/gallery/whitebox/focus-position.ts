import * as THREE from 'three';
import { boardDimensions } from './board-dimensions';
import { faceIsClear } from './board-visibility';

export function nearerFaceNormal(camera: THREE.PerspectiveCamera, board: THREE.Mesh): THREE.Vector3 {
  const front = new THREE.Vector3(0, 0, 1).transformDirection(board.matrixWorld);
  const center = board.getWorldPosition(new THREE.Vector3());
  return camera.position.clone().sub(center).dot(front) >= 0 ? front : front.negate();
}

/** Prefer a face with no other artwork in front; otherwise keep the nearer face. */
export function focusFaceNormal(camera: THREE.PerspectiveCamera, board: THREE.Mesh, boards: THREE.Mesh[]): THREE.Vector3 {
  const nearer = nearerFaceNormal(camera, board);
  const other = nearer.clone().negate();
  const nearerSide: 1 | -1 = nearer.dot(new THREE.Vector3(0, 0, 1).transformDirection(board.matrixWorld)) >= 0 ? 1 : -1;
  const otherSide: 1 | -1 = nearerSide === 1 ? -1 : 1;
  if (faceIsClear(board, boards, nearerSide)) return nearer;
  if (faceIsClear(board, boards, otherSide)) return other;
  return nearer;
}

// 目線高さを保ち、縦横どちらの上限にも収まる最も近い面の鑑賞位置。
export function focusPosition(
  camera: THREE.PerspectiveCamera,
  board: THREE.Mesh,
  heightLimit: number,
  widthLimit: number,
  boards: THREE.Mesh[] = [board],
  normal = focusFaceNormal(camera, board, boards),
): THREE.Vector3 {
  const { width, height } = boardDimensions(board);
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

// 展示順の隣を画面に入れるための後退はしない。正面の鑑賞位置を使う。
export function focusWithNeighbors(camera: THREE.PerspectiveCamera, boards: THREE.Mesh[], index: number, otherFace = false): THREE.Vector3 {
  const board = boards[index];
  const normal = focusFaceNormal(camera, board, boards);
  if (otherFace) normal.negate();
  return focusPosition(camera, board, 0.58, 0.70, boards, normal);
}
