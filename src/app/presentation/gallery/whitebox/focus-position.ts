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
  position.y = 1.6;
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
  const ray = new THREE.Raycaster();
  const visible = (item: THREE.Mesh): number => {
    const { width, height } = (item.geometry as THREE.PlaneGeometry).parameters;
    let count = 0;
    for (let x = 0; x < 9; x++) {
      let column = false;
      for (let y = 0; y < 5; y++) {
        const point = item.localToWorld(new THREE.Vector3(width * ((x + 0.5) / 9 - 0.5), height * ((y + 0.5) / 5 - 0.5), 0));
        const screen = point.clone().project(probe);
        if (Math.abs(screen.x) >= 1 || Math.abs(screen.y) >= 1 || screen.z < -1 || screen.z > 1) continue;
        ray.set(probe.position, point.clone().sub(probe.position).normalize());
        if (ray.intersectObjects(boards, false)[0]?.object === item) column = true;
      }
      if (column) count++;
    }
    return count;
  };
  for (let step = 0; step <= 10; step++) {
    probe.position.copy(start).lerp(end, step / 10);
    probe.lookAt(center); probe.updateMatrixWorld();
    if (visible(board) === 9 && neighbors.every(i => visible(boards[i]) >= 2)) return probe.position.clone();
  }
  return start;
}
