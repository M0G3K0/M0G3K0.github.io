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

function overlapArea(a: ScreenRect, b: ScreenRect): number {
  if (!a.visible || !b.visible) return 0;
  const left = Math.max(a.left, b.left);
  const right = Math.min(a.right, b.right);
  const bottom = Math.max(a.bottom, b.bottom);
  const top = Math.min(a.top, b.top);
  return Math.max(0, right - left) * Math.max(0, top - bottom);
}

function neighborTooLarge(camera: THREE.PerspectiveCamera, board: THREE.Mesh): boolean {
  const span = visibleSpan(projectBoardRect(camera, board));
  return span.width > FOCUS_TRIAL.maxNeighborWidth * 2 || span.area > FOCUS_TRIAL.maxNeighborArea || (span.cropped && span.width > 0.05);
}

function nearHero(hero: ScreenRect, other: ScreenRect): boolean {
  const heroX = (hero.left + hero.right) / 2;
  const otherX = (other.left + other.right) / 2;
  const gap = Math.max(0, Math.max(hero.left, other.left) - Math.min(hero.right, other.right));
  return gap < 0.16 || Math.abs(heroX - otherX) < 0.72;
}

/** 画面端で大きく切れる板。右端は特に霧へ溶かす。 */
export function croppedEdgeFade(rect: ScreenRect): number | null {
  const span = visibleSpan(rect);
  if (span.width < 0.03) return null;
  const full = Math.max(1e-4, rect.right - rect.left);
  const cut = 1 - span.width / full;
  const rightCut = rect.right > 0.94 && (span.cropped || cut > 0.08 || rect.left > 0.62);
  const leftCut = rect.left < -0.94 && (span.cropped || cut > 0.08 || rect.right < -0.62);
  if (!rightCut && !leftCut) return null;
  if (rightCut && (cut >= 0.12 || rect.left > 0.70 || span.width < 0.22)) return 0.14;
  if (leftCut && (cut >= 0.12 || rect.right < -0.70 || span.width < 0.22)) return 0.20;
  return null;
}

/** 物理座標は動かさず、重なる板と大きな近接板だけ薄める目標不透明度を返す。 */
export function focusNeighborOpacity(
  camera: THREE.PerspectiveCamera,
  boards: THREE.Mesh[],
  heroIndex: number,
): number[] {
  const hero = boards[heroIndex];
  if (!hero) return boards.map(() => 1);
  camera.updateMatrixWorld();
  const heroRect = projectBoardRect(camera, hero);
  return boards.map((board, index) => {
    if (index === heroIndex) return 1;
    const rect = projectBoardRect(camera, board);
    if (!rect.visible) return 1;
    const overlap = overlapArea(heroRect, rect);
    const span = visibleSpan(rect);
    if (overlap > 0.012 || (span.area > 0 && overlap / Math.max(span.area * 4, 1e-4) > 0.08)) return 0.22;
    const edgeFade = croppedEdgeFade(rect);
    if (edgeFade !== null) return edgeFade;
    if (neighborTooLarge(camera, board) && nearHero(heroRect, rect)) return 0.40;
    return 1;
  });
}

export function approachOpacity(current: number, target: number, delta: number): number {
  const step = 1 - Math.exp(-Math.max(0, delta) * 7);
  return current + (target - current) * step;
}
