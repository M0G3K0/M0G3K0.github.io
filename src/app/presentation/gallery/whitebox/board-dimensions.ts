import * as THREE from 'three';

export interface BoardDimensions { width: number; height: number }

/** The visible artwork dimensions are independent of its supporting geometry. */
export function boardDimensions(board: THREE.Mesh): BoardDimensions {
  const size = board.userData['artworkSize'] as BoardDimensions | undefined;
  if (size && size.width > 0 && size.height > 0) return size;
  // Compatibility for callers constructing a bare mesh (including test fixtures).
  board.geometry.computeBoundingBox();
  const bounds = board.geometry.boundingBox;
  if (!bounds) throw new Error('作品寸法を取得できません');
  return { width: bounds.max.x - bounds.min.x, height: bounds.max.y - bounds.min.y };
}
