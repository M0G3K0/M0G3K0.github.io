import * as THREE from 'three';
import { boardDimensions } from './board-dimensions';
import { FOCUS_TRIAL } from './arc-layout';

export interface ScreenRect {
  left: number;
  right: number;
  bottom: number;
  top: number;
  visible: boolean;
}

export function projectBoardRect(camera: THREE.PerspectiveCamera, board: THREE.Mesh): ScreenRect {
  const { width, height } = boardDimensions(board);
  board.updateMatrixWorld();
  const corners = [-1, 1].flatMap(x => [-1, 1].map(y =>
    board.localToWorld(new THREE.Vector3(x * width / 2, y * height / 2, 0)).project(camera),
  ));
  const left = Math.min(...corners.map(point => point.x));
  const right = Math.max(...corners.map(point => point.x));
  const bottom = Math.min(...corners.map(point => point.y));
  const top = Math.max(...corners.map(point => point.y));
  const visible = corners.some(point => point.z >= -1 && point.z <= 1) && right > -1 && left < 1 && top > -1 && bottom < 1;
  return { left, right, bottom, top, visible };
}

export function visibleSpan(rect: ScreenRect): { width: number; height: number; area: number; cropped: boolean } {
  if (!rect.visible) return { width: 0, height: 0, area: 0, cropped: false };
  const left = Math.max(-1, rect.left);
  const right = Math.min(1, rect.right);
  const bottom = Math.max(-1, rect.bottom);
  const top = Math.min(1, rect.top);
  const width = Math.max(0, right - left);
  const height = Math.max(0, top - bottom);
  const cropped = rect.left < -0.98 || rect.right > 0.98;
  return { width, height, area: width * height / 4, cropped };
}

function neighborTooLarge(camera: THREE.PerspectiveCamera, board: THREE.Mesh): boolean {
  const span = visibleSpan(projectBoardRect(camera, board));
  return span.width > FOCUS_TRIAL.maxNeighborWidth * 2 || span.area > FOCUS_TRIAL.maxNeighborArea || (span.cropped && span.width > 0.05);
}

/** 主役の大きさは変えず、画面端の大きな隣作品だけ奥へ下げる。 */
export function retreatFocusNeighbors(
  camera: THREE.PerspectiveCamera,
  boards: THREE.Mesh[],
  heroIndex: number,
): boolean {
  const hero = boards[heroIndex];
  if (!hero) return false;
  camera.updateMatrixWorld();
  let moved = false;
  for (let pass = 0; pass < FOCUS_TRIAL.passes; pass++) {
    let stepMoved = false;
    boards.forEach((board, index) => {
      if (index === heroIndex || !neighborTooLarge(camera, board)) return;
      const away = board.position.clone().sub(camera.position);
      away.y = 0;
      if (away.lengthSq() < 1e-6) away.set(0, 0, -1);
      away.normalize();
      board.position.addScaledVector(away, FOCUS_TRIAL.step);
      stepMoved = true;
      moved = true;
    });
    if (!stepMoved) break;
    boards.forEach(board => board.updateMatrixWorld(true));
  }
  for (let pass = 0; pass < 24; pass++) {
    let separatedPass = false;
    for (let i = 0; i < boards.length; i++) for (let j = i + 1; j < boards.length; j++) {
      const widthI = boardDimensions(boards[i]).width;
      const widthJ = boardDimensions(boards[j]).width;
      const gap = Math.hypot(boards[i].position.x - boards[j].position.x, boards[i].position.z - boards[j].position.z);
      if (gap >= (widthI + widthJ) / 2 + 0.9) continue;
      const mover = i === heroIndex ? j : j === heroIndex ? i : j;
      if (mover === heroIndex) continue;
      const other = mover === i ? j : i;
      const dx = boards[mover].position.x - boards[other].position.x || 1;
      const dz = boards[mover].position.z - boards[other].position.z || -1;
      const length = Math.hypot(dx, dz) || 1;
      boards[mover].position.x += (dx / length) * 0.7;
      boards[mover].position.z += (dz / length) * 0.7;
      separatedPass = true;
    }
    if (!separatedPass) break;
  }
  boards.forEach(board => board.updateMatrixWorld(true));
  return moved;
}
