import * as THREE from 'three';
import { boardDimensions } from './board-dimensions';

export const VIEWING = {
  clearance: 3.5,
  fadeStart: 1.5,
  fadeEnd: 0.8,
} as const;

const smooth = (t: number): number => t * t * (3 - 2 * t);

export function moveFadeOpacity(distance: number, focusedHero: boolean): number {
  if (focusedHero || distance >= VIEWING.fadeStart) return 1;
  if (distance <= VIEWING.fadeEnd) return 0;
  const t = (VIEWING.fadeStart - distance) / (VIEWING.fadeStart - VIEWING.fadeEnd);
  return 1 - smooth(Math.min(1, Math.max(0, t)));
}

/** Distance from the camera to the nearest point on the artwork rectangle. */
export function boardSurfaceDistance(camera: THREE.Vector3, board: THREE.Mesh): number {
  board.updateMatrixWorld();
  const local = board.worldToLocal(camera.clone());
  const { width, height } = boardDimensions(board);
  const dx = Math.max(0, Math.abs(local.x) - width / 2);
  const dy = Math.max(0, Math.abs(local.y) - height / 2);
  return Math.hypot(dx, dy, local.z);
}

export function hitsThrough(opacity: number): boolean {
  return opacity < 0.95;
}

export function faceNormal(board: THREE.Mesh, side: 1 | -1): THREE.Vector3 {
  return new THREE.Vector3(0, 0, side).transformDirection(board.matrixWorld);
}

export function viewingPoint(board: THREE.Mesh, side: 1 | -1, distance: number = VIEWING.clearance): THREE.Vector3 {
  const point = board.getWorldPosition(new THREE.Vector3()).addScaledVector(faceNormal(board, side), distance);
  point.y = 1.65;
  return point;
}

function occupies(point: THREE.Vector3, board: THREE.Mesh, pad: number): boolean {
  const local = board.worldToLocal(point.clone());
  const { width } = boardDimensions(board);
  return Math.abs(local.x) < width / 2 + pad && Math.abs(local.z) < pad + 0.4;
}

export function faceIsClear(board: THREE.Mesh, boards: THREE.Mesh[], side: 1 | -1, distance = VIEWING.clearance): boolean {
  for (let step = 1.2; step <= distance + 1e-6; step += 0.6) {
    const point = viewingPoint(board, side, step);
    if (boards.some(other => other !== board && occupies(point, other, 0.7))) return false;
  }
  return true;
}

export function sightBlocked(camera: THREE.Vector3, hero: THREE.Mesh, other: THREE.Mesh): boolean {
  if (other === hero) return false;
  const target = hero.getWorldPosition(new THREE.Vector3());
  const toHero = target.clone().sub(camera);
  const length = toHero.length();
  if (length < 0.2) return false;
  const direction = toHero.multiplyScalar(1 / length);
  const otherCenter = other.getWorldPosition(new THREE.Vector3());
  const toOther = otherCenter.clone().sub(camera);
  const along = toOther.dot(direction);
  if (along <= 0.3 || along >= length - 0.3) return false;
  const closest = camera.clone().addScaledVector(direction, along);
  return occupies(closest, other, 0.35);
}
