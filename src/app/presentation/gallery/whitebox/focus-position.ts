import * as THREE from 'three';

// 目線高さを保ち、縦横どちらの上限にも収まる最も近い正面の鑑賞位置。
export function focusPosition(camera: THREE.PerspectiveCamera, board: THREE.Mesh, heightLimit: number, widthLimit: number): THREE.Vector3 {
  const { width, height } = (board.geometry as THREE.PlaneGeometry).parameters;
  const normal = new THREE.Vector3(0, 0, 1).transformDirection(board.matrixWorld);
  const center = board.getWorldPosition(new THREE.Vector3());
  const probe = camera.clone();
  const corners = [-1, 1].flatMap(x => [-1, 1].map(y =>
    board.localToWorld(new THREE.Vector3(x * width / 2, y * height / 2, 0)),
  ));
  const fits = (distance: number): boolean => {
    probe.position.copy(center).addScaledVector(normal, distance);
    probe.position.y = 1.6;
    probe.lookAt(center);
    probe.updateMatrixWorld();
    const projected = corners.map(corner => corner.clone().project(probe));
    const xs = projected.map(point => point.x), ys = projected.map(point => point.y);
    return (Math.max(...xs) - Math.min(...xs)) / 2 <= widthLimit
      && (Math.max(...ys) - Math.min(...ys)) / 2 <= heightLimit;
  };
  let low = 0.1, high = 100;
  for (let i = 0; i < 30; i++) {
    const mid = (low + high) / 2;
    if (fits(mid)) high = mid; else low = mid;
  }
  const position = center.clone().addScaledVector(normal, high);
  position.y = 1.6;
  return position;
}
