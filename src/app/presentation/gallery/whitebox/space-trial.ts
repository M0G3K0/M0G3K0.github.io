import * as THREE from 'three';
import { ensureViewingClearance, YAW_RULE, type BoardSize, type Placement } from './layouts';
import { LOOP } from './loop-space';

export type SpaceTrial = 'current' | 'camera' | 'field' | 'mist' | 'arc' | 'focus' | 'arcfocus';

/** 試作の霧。36m でほぼ消え、現行の境界切り替え距離を保つ。採用値ではない。 */
export const MIST_TRIAL = { near: 20, far: 35.5 } as const;

export function parseSpaceTrial(debug: boolean, value: string | null): SpaceTrial {
  if (!debug) return 'arcfocus';
  if (value === 'current' || value === 'camera' || value === 'field' || value === 'mist' || value === 'arc' || value === 'focus' || value === 'arcfocus') return value;
  return 'arcfocus';
}

export function fogRemainExp2(distance: number, density = LOOP.fogDensity): number {
  return Math.exp(-((density * distance) ** 2));
}

export function fogRemainMist(distance: number): number {
  const fog = Math.min(1, Math.max(0, (distance - MIST_TRIAL.near) / (MIST_TRIAL.far - MIST_TRIAL.near)));
  return 1 - fog;
}

export interface EntrancePose {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

/** 現行 resetView と同じ入口。試作の比較基準にする。 */
export function defaultEntrancePose(
  first: { x: number; y: number; z: number },
  second: { x: number; y: number; z: number },
  aspect: number,
): EntrancePose {
  const position = new THREE.Vector3(first.x, 1.65, first.z + (aspect < 0.8 ? 8 : 6));
  if (aspect >= 0.8) position.x -= 2.2;
  const target = aspect < 0.8
    ? new THREE.Vector3(first.x, first.y, first.z).lerp(new THREE.Vector3(second.x, second.y, second.z), 0.25)
    : new THREE.Vector3(second.x, second.y, second.z);
  return { position, target };
}

/** カメラだけの試作。配置と霧は現行のまま、入口の位置か向きだけ変える。 */
export function cameraTrialPose(
  first: { x: number; y: number; z: number },
  second: { x: number; y: number; z: number },
  aspect: number,
): EntrancePose {
  const base = defaultEntrancePose(first, second, aspect);
  if (aspect < 0.8) return { position: base.position, target: new THREE.Vector3(first.x, first.y, first.z) };
  const forward = base.target.clone().sub(base.position);
  forward.y = 0;
  forward.normalize();
  const left = new THREE.Vector3(forward.z, 0, -forward.x);
  // 近景の板が切れない範囲で、左端にいる既存の板を入れる。
  return { position: base.position, target: base.target.clone().addScaledVector(left, 2.2) };
}

const separated = (a: Placement, b: Placement, widthA: number, widthB: number, gap: number) =>
  Math.hypot(a.x - b.x, a.z - b.z) >= (widthA + widthB) / 2 + gap;

function separate(placements: Placement[], sizes: BoardSize[], gap: number, pinned: Set<number>): Placement[] {
  const next = placements.map(placement => ({ ...placement }));
  for (let pass = 0; pass < 80; pass++) {
    let moved = false;
    for (let i = 0; i < next.length; i++) for (let j = i + 1; j < next.length; j++) {
      if (separated(next[i], next[j], sizes[i].width, sizes[j].width, gap)) continue;
      const dx = next[j].x - next[i].x || (j % 2 === 0 ? 1 : -1);
      const dz = next[j].z - next[i].z || -1;
      const length = Math.hypot(dx, dz) || 1;
      const push = pinned.has(i) || pinned.has(j) ? 0.9 : 0.45;
      if (!pinned.has(j)) {
        next[j].x += (dx / length) * push;
        next[j].z += (dz / length) * push;
        moved = true;
      }
      if (!pinned.has(i)) {
        next[i].x -= (dx / length) * push;
        next[i].z -= (dz / length) * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return next;
}

function faceCamera(placement: Placement, camera: { x: number; z: number }): number {
  const yaw = Math.atan2(camera.x - placement.x, camera.z - placement.z);
  return Math.max(-YAW_RULE.hardLimit, Math.min(YAW_RULE.hardLimit, yaw));
}

function entranceSlots(camera: THREE.Vector3, target: THREE.Vector3, aspect: number, count: number) {
  const forward = target.clone().sub(camera);
  forward.y = 0;
  if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
  forward.normalize();
  const right = new THREE.Vector3(-forward.z, 0, forward.x);
  const fov = aspect < 0.8 ? 70 : aspect < 1.2 ? 62 : 54;
  const halfWidth = (distance: number) => Math.tan(THREE.MathUtils.degToRad(fov) / 2) * aspect * distance;
  const specs = aspect < 0.8
    ? [{ distance: 17.5, side: -0.62 }, { distance: 19, side: 0.72 }]
    : [{ distance: 12, side: -0.58 }, { distance: 16.5, side: -0.36 }, { distance: 14.5, side: 0.62 }, { distance: 19, side: -0.22 }];
  const spare = Math.max(0, count - 2);
  const use = Math.min(specs.length, Math.floor(spare / 2));
  return specs.slice(0, use).map(spec => ({
    x: camera.x + forward.x * spec.distance + right.x * spec.side * halfWidth(spec.distance),
    z: camera.z + forward.z * spec.distance + right.z * spec.side * halfWidth(spec.distance),
  }));
}

function sectorDirections(forward: THREE.Vector3): { x: number; z: number }[] {
  const base = Math.atan2(forward.x, forward.z);
  return Array.from({ length: 8 }, (_, index) => {
    const angle = base + index * Math.PI / 4;
    return { x: Math.sin(angle), z: Math.cos(angle) };
  });
}

function sees(placement: Placement, camera: { x: number; z: number }, dir: { x: number; z: number }): boolean {
  const dx = placement.x - camera.x, dz = placement.z - camera.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 6 || distance > 32) return false;
  return (dx * dir.x + dz * dir.z) / distance >= Math.cos(Math.PI / 4);
}

function repairPresence(placements: Placement[], camera: THREE.Vector3, target: THREE.Vector3, pinned: Set<number>): Placement[] {
  const next = placements.map(placement => ({ ...placement }));
  const forward = target.clone().sub(camera);
  forward.y = 0;
  if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
  forward.normalize();
  const samples = [camera.clone()];
  const half = LOOP.size / 2 - LOOP.margin;
  for (const sample of samples) {
    for (const dir of sectorDirections(forward)) {
      if (next.some(placement => sees(placement, sample, dir))) continue;
      let best = -1, bestDistance = -Infinity;
      next.forEach((placement, index) => {
        if (pinned.has(index)) return;
        const distance = Math.hypot(placement.x - sample.x, placement.z - sample.z);
        if (distance > bestDistance) { bestDistance = distance; best = index; }
      });
      if (best < 0) continue;
      next[best].x = sample.x + dir.x * 22;
      next[best].z = sample.z + dir.z * 22;
      next[best].x = camera.x + Math.max(-half, Math.min(half, next[best].x - camera.x));
      next[best].z = camera.z + Math.max(-half, Math.min(half, next[best].z - camera.z));
      next[best].yaw = faceCamera(next[best], sample);
    }
  }
  return next;
}

/** 入口の視野に中景を足す試作。座標表は持たず、画角と作品数から枠を決める。 */
export function applyEntranceField(
  placements: Placement[],
  sizes: BoardSize[],
  camera: THREE.Vector3,
  target: THREE.Vector3,
  aspect: number,
  gap: number,
): Placement[] {
  if (placements.length < 5) return placements.map(placement => ({ ...placement }));
  const pinnedEntrance = placements.slice(0, 2).map(placement => ({ ...placement }));
  const slots = entranceSlots(camera, target, aspect, placements.length);
  const next = placements.map(placement => ({ ...placement }));
  const field = new Set<number>();
  const chosen = slots.map((_, offset) => next.length - 1 - offset).filter(index => index >= 2);
  // 横長の板は遠い枠へ回し、縦画面でも切れにくくする。
  chosen.sort((a, b) => aspect < 0.8 ? sizes[a].width - sizes[b].width : sizes[b].width - sizes[a].width);
  const orderedSlots = [...slots].sort((a, b) => Math.hypot(b.x - camera.x, b.z - camera.z) - Math.hypot(a.x - camera.x, a.z - camera.z));
  chosen.forEach((index, offset) => {
    const slot = orderedSlots[offset];
    next[index].x = slot.x;
    next[index].z = slot.z;
    next[index].yaw = faceCamera(next[index], camera);
    field.add(index);
  });
  const pinned = new Set<number>([0, 1, ...field]);
  let placed = separate(next, sizes, Math.max(gap, 0.9), new Set([0, 1]));
  placed = repairPresence(placed, camera, target, pinned);
  placed = separate(placed, sizes, Math.max(gap, 0.9), new Set([0, 1]));
  placed = ensureViewingClearance(placed, sizes);
  placed = placed.map((placement, index) => index < 2 ? { ...pinnedEntrance[index] } : placement);
  const half = LOOP.size / 2 - LOOP.margin;
  const contain = (items: Placement[]) => items.map((placement, index) => index < 2 ? placement : {
    ...placement,
    x: camera.x + Math.max(-half, Math.min(half, placement.x - camera.x)),
    z: camera.z + Math.max(-half, Math.min(half, placement.z - camera.z)),
  });
  // セル端へ戻すと板が重なるので、収めたあとに離し直す。
  for (let pass = 0; pass < 6; pass++) {
    placed = contain(placed);
    placed = separate(placed, sizes, Math.max(gap, 0.9), new Set([0, 1]));
    placed = placed.map((placement, index) => index < 2 ? { ...pinnedEntrance[index] } : placement);
    const inside = placed.every(placement => Math.abs(placement.x - camera.x) <= half + 1e-6 && Math.abs(placement.z - camera.z) <= half + 1e-6);
    const clear = placed.every((placement, index) => placed.every((other, otherIndex) => index >= otherIndex || separated(placement, other, sizes[index].width, sizes[otherIndex].width, Math.max(gap, 0.9))));
    if (inside && clear) return placed;
  }
  return contain(separate(placed, sizes, Math.max(gap, 0.9), new Set([0, 1]))).map((placement, index) => index < 2 ? { ...pinnedEntrance[index] } : placement);
}
