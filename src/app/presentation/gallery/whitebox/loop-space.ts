import * as THREE from 'three';

// FogExp2 density 0.055 では 36m 前後で残り約2%。境界の切り替えはその距離で行う。
export const LOOP = {
  size: 72,
  fogDensity: 0.055,
  margin: 1.5,
  keep: 18,
  overflow: 8,
} as const;

export function wrapOffset(delta: number, size = LOOP.size): number {
  const half = size / 2;
  let value = delta;
  while (value > half) value -= size;
  while (value < -half) value += size;
  return value;
}

/** Keep each unique board in the fog-sized cell around the camera. */
export function wrapBoards(boards: THREE.Object3D[], camera: THREE.Vector3, size = LOOP.size): void {
  for (const board of boards) {
    board.position.x = camera.x + wrapOffset(board.position.x - camera.x, size);
    board.position.z = camera.z + wrapOffset(board.position.z - camera.z, size);
  }
}
