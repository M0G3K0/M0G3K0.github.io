import * as THREE from 'three';
import { ensureViewingClearance, YAW_RULE, type BoardSize, type Placement } from './layouts';
import { LOOP } from './loop-space';
import type { EntrancePose } from './space-trial';

/** 入口カメラは作品座標に依存しない。採用値ではない。 */
export const ARC_CAMERA = {
  desktop: { x: 0, y: 1.65, z: 5.4, tx: 0, ty: 1.28, tz: -16 },
  phone: { x: 0, y: 1.65, z: 7.2, tx: -0.2, ty: 1.32, tz: -8.2 },
} as const;

export const FOCUS_TRIAL = {
  maxNeighborWidth: 0.11,
  maxNeighborArea: 0.03,
} as const;

export function usesArcLayout(trial: string): boolean {
  return trial === 'arc' || trial === 'arcfocus';
}

export function usesFocusTrial(trial: string): boolean {
  return trial === 'focus' || trial === 'arcfocus';
}

export function arcEntrancePose(aspect: number): EntrancePose {
  const spec = aspect < 0.8 ? ARC_CAMERA.phone : ARC_CAMERA.desktop;
  return {
    position: new THREE.Vector3(spec.x, spec.y, spec.z),
    target: new THREE.Vector3(spec.tx, spec.ty, spec.tz),
  };
}

export function entranceFov(aspect: number): number {
  return aspect < 0.8 ? 70 : aspect < 1.2 ? 62 : 54;
}

function halfWidth(distance: number, aspect: number): number {
  return Math.tan(THREE.MathUtils.degToRad(entranceFov(aspect)) / 2) * aspect * distance;
}

function faceCamera(placement: Placement, camera: { x: number; z: number }): number {
  const yaw = Math.atan2(camera.x - placement.x, camera.z - placement.z);
  return Math.max(-YAW_RULE.hardLimit, Math.min(YAW_RULE.hardLimit, yaw));
}

const separated = (a: Placement, b: Placement, widthA: number, widthB: number, gap: number) =>
  Math.hypot(a.x - b.x, a.z - b.z) >= (widthA + widthB) / 2 + gap;

function separate(placements: Placement[], sizes: BoardSize[], gap: number, pinned: Set<number>): Placement[] {
  const next = placements.map(placement => ({ ...placement }));
  for (let pass = 0; pass < 70; pass++) {
    let moved = false;
    for (let i = 0; i < next.length; i++) for (let j = i + 1; j < next.length; j++) {
      if (separated(next[i], next[j], sizes[i].width, sizes[j].width, gap)) continue;
      const dx = next[j].x - next[i].x || (j % 2 === 0 ? 1 : -1);
      const dz = next[j].z - next[i].z || -1;
      const length = Math.hypot(dx, dz) || 1;
      const push = pinned.has(i) || pinned.has(j) ? 0.85 : 0.45;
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

function faceOpen(placements: Placement[], sizes: BoardSize[], index: number, side: 1 | -1): boolean {
  const placement = placements[index];
  const point = {
    x: placement.x + Math.sin(placement.yaw) * side * 3.5,
    z: placement.z + Math.cos(placement.yaw) * side * 3.5,
  };
  return placements.every((other, otherIndex) => {
    if (otherIndex === index) return true;
    const localX = (point.x - other.x) * Math.cos(other.yaw) - (point.z - other.z) * Math.sin(other.yaw);
    const localZ = (point.x - other.x) * Math.sin(other.yaw) + (point.z - other.z) * Math.cos(other.yaw);
    return !(Math.abs(localX) < sizes[otherIndex].width / 2 + 0.7 && Math.abs(localZ) < 1.1);
  });
}

function openFaces(placements: Placement[], sizes: BoardSize[], camera: { x: number; z: number }): Placement[] {
  const next = placements.map(placement => ({ ...placement }));
  for (let pass = 0; pass < 18; pass++) {
    let moved = false;
    for (let index = 0; index < next.length; index++) {
      if (faceOpen(next, sizes, index, 1) || faceOpen(next, sizes, index, -1)) continue;
      const point = {
        x: next[index].x + Math.sin(next[index].yaw) * 3.5,
        z: next[index].z + Math.cos(next[index].yaw) * 3.5,
      };
      let nearest = -1, best = Infinity;
      next.forEach((other, otherIndex) => {
        if (otherIndex === index) return;
        const distance = Math.hypot(other.x - point.x, other.z - point.z);
        if (distance < best) { best = distance; nearest = otherIndex; }
      });
      if (nearest < 0) continue;
      const dx = next[nearest].x - point.x || 1;
      const dz = next[nearest].z - point.z || 0;
      const length = Math.hypot(dx, dz) || 1;
      next[nearest].x += (dx / length) * 0.8;
      next[nearest].z += (dz / length) * 0.8;
      moved = true;
    }
    if (!moved) break;
  }
  return next;
}

function contain(placements: Placement[], camera: { x: number; z: number }, pinned: Set<number>): Placement[] {
  const half = LOOP.size / 2 - LOOP.margin;
  return placements.map((placement, index) => pinned.has(index) ? placement : {
    ...placement,
    x: camera.x + Math.max(-half, Math.min(half, placement.x - camera.x)),
    z: camera.z + Math.max(-half, Math.min(half, placement.z - camera.z)),
  });
}

interface ArcSlot {
  x: number;
  z: number;
  distance: number;
  side: -1 | 1;
  depth: number;
}

/** 画角と作品数から、左右が奥へ続く弧の枠を作る。作品ごとの座標表は持たない。 */
export function arcSlots(camera: THREE.Vector3, target: THREE.Vector3, aspect: number, count: number, sizes: BoardSize[] = []): ArcSlot[] {
  const forward = target.clone().sub(camera);
  forward.y = 0;
  if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
  forward.normalize();
  const right = new THREE.Vector3(-forward.z, 0, forward.x);
  const phone = aspect < 0.8;
  const centers = phone ? (count >= 5 ? 1 : 0) : (count >= 8 ? 2 : 0);
  const visible = Math.max(0, count - centers);
  const near = phone ? 8.8 : 9.3;
  const slots: ArcSlot[] = [];
  for (let rank = 0; rank < visible; rank++) {
    const side: -1 | 1 = rank % 2 === 0 ? -1 : 1;
    const depth = Math.floor(rank / 2);
    const width = sizes[rank]?.width ?? 2.8;
    let distance = near + depth * (phone ? 5.0 : 4.2) + (side > 0 ? (phone ? 2.0 : 1.4) : 0);
    let slot = placeSlot(camera, forward, right, aspect, phone, side, depth, width, distance);
    for (let guard = 0; guard < 16; guard++) {
      const clear = slots.every((other, otherIndex) => {
        const otherWidth = sizes[otherIndex]?.width ?? 2.8;
        return Math.hypot(slot.x - other.x, slot.z - other.z) >= (width + otherWidth) / 2 + 1.05;
      });
      if (clear) break;
      distance += 0.7;
      slot = placeSlot(camera, forward, right, aspect, phone, side, depth, width, distance);
    }
    slots.push(slot);
  }
  for (let index = 0; index < centers; index++) {
    const rank = visible + index;
    const width = sizes[rank]?.width ?? 2.4;
    let distance = (phone ? 22.5 : 20.0) + index * (phone ? 3.4 : 2.8);
    const side: -1 | 1 = index === 0 ? -1 : 1;
    let slot = {
      x: 0, z: 0, distance, side, depth: 4,
    };
    for (let guard = 0; guard < 28; guard++) {
      const lateral = side * Math.min(phone ? 2.4 : 3.2, halfWidth(distance, aspect) * 0.28);
      slot = {
        x: camera.x + forward.x * distance + right.x * lateral,
        z: camera.z + forward.z * distance + right.z * lateral,
        distance,
        side,
        depth: 4,
      };
      const clear = slots.every((other, otherIndex) => {
        const otherWidth = sizes[otherIndex]?.width ?? 2.8;
        return Math.hypot(slot.x - other.x, slot.z - other.z) >= (width + otherWidth) / 2 + 1.05;
      });
      if (clear) break;
      distance += 0.7;
    }
    slots.push(slot);
  }
  return slots;
}

function placeSlot(
  camera: THREE.Vector3,
  forward: THREE.Vector3,
  right: THREE.Vector3,
  aspect: number,
  phone: boolean,
  side: -1 | 1,
  depth: number,
  width: number,
  distance: number,
): ArcSlot {
  const edge = phone ? 0.46 : 0.53;
  const pull = Math.min(phone ? 0.10 : 0.18, depth * (phone ? 0.03 : 0.06));
  const room = Math.max(0.35, halfWidth(distance, aspect) - width / 2 - 0.28);
  const lateral = side * Math.min(room, Math.max(phone ? 0.85 : width * 0.60 + 1.05, halfWidth(distance, aspect) * (edge - pull)));
  return {
    x: camera.x + forward.x * distance + right.x * lateral,
    z: camera.z + forward.z * distance + right.z * lateral,
    distance,
    side,
    depth,
  };
}

function rearSlots(camera: THREE.Vector3, target: THREE.Vector3, count: number, taken: number): { x: number; z: number }[] {
  const forward = target.clone().sub(camera);
  forward.y = 0;
  if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
  forward.normalize();
  const base = Math.atan2(forward.x, forward.z);
  const slots: { x: number; z: number }[] = [];
  const rings = [18, 24, 29];
  for (let index = 0; index < count - taken; index++) {
    const ring = rings[index % rings.length];
    const turn = Math.floor(index / rings.length);
    const angle = base + Math.PI + (index % 2 === 0 ? 1 : -1) * (0.55 + turn * 0.42 + (index % rings.length) * 0.28);
    slots.push({
      x: camera.x + Math.sin(angle) * ring,
      z: camera.z + Math.cos(angle) * ring,
    });
  }
  return slots;
}

function assignSlots(sizes: BoardSize[], slotCount: number, aspect: number): number[] {
  const order = sizes.map((_, index) => index);
  if (aspect < 0.8) order.sort((a, b) => sizes[a].width - sizes[b].width || a - b);
  return order.slice(0, slotCount);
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
  const base = Math.atan2(forward.x, forward.z);
  const dirs = Array.from({ length: 8 }, (_, index) => {
    const angle = base + index * Math.PI / 4;
    return { x: Math.sin(angle), z: Math.cos(angle) };
  });
  const half = LOOP.size / 2 - LOOP.margin;
  for (const dir of dirs) {
    if (next.some(placement => sees(placement, camera, dir))) continue;
    let best = -1, bestDistance = -Infinity;
    next.forEach((placement, index) => {
      if (pinned.has(index)) return;
      const distance = Math.hypot(placement.x - camera.x, placement.z - camera.z);
      if (distance > bestDistance) { bestDistance = distance; best = index; }
    });
    if (best < 0) continue;
    next[best].x = camera.x + dir.x * 22;
    next[best].z = camera.z + dir.z * 22;
    next[best].x = camera.x + Math.max(-half, Math.min(half, next[best].x - camera.x));
    next[best].z = camera.z + Math.max(-half, Math.min(half, next[best].z - camera.z));
    next[best].yaw = faceCamera(next[best], camera);
  }
  return next;
}

/** 先頭2枚を固定せず、入口から左右の弧として並べる。 */
export function applyArcLayout(
  sizes: BoardSize[],
  camera: THREE.Vector3,
  target: THREE.Vector3,
  aspect: number,
  gap: number,
): Placement[] {
  if (!sizes.length) return [];
  const assigned = assignSlots(sizes, Math.min(sizes.length, aspect < 0.8 ? 6 : Math.min(10, Math.max(8, sizes.length - 3))), aspect);
  const slots = arcSlots(camera, target, aspect, assigned.length, assigned.map(index => sizes[index]));
  const used = new Set(assigned);
  const rear = rearSlots(camera, target, sizes.length, assigned.length);
  const next: Placement[] = sizes.map(() => ({ x: camera.x, y: 1.35, z: camera.z - 20, yaw: 0 }));
  assigned.forEach((workIndex, slotIndex) => {
    const slot = slots[slotIndex];
    next[workIndex] = { x: slot.x, y: 1.35, z: slot.z, yaw: 0 };
    next[workIndex].yaw = faceCamera(next[workIndex], camera);
  });
  const half = LOOP.size / 2 - LOOP.margin;
  sizes.forEach((size, workIndex) => {
    if (used.has(workIndex)) return;
    let best = { x: camera.x, z: camera.z - 24 };
    let bestScore = -Infinity;
    for (let x = -half + 4; x <= half - 4; x += 3.5) {
      for (let z = -half + 4; z <= half - 4; z += 3.5) {
        const candidate = { x: camera.x + x, z: camera.z + z };
        const dx = candidate.x - camera.x, dz = candidate.z - camera.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 14) continue;
        const forward = target.clone().sub(camera);
        forward.y = 0;
        forward.normalize();
        if (distance < 26 && (dx * forward.x + dz * forward.z) / distance > 0.62) continue;
        let nearest = Infinity;
        sizes.forEach((other, otherIndex) => {
          if (otherIndex === workIndex || (next[otherIndex].x === camera.x && next[otherIndex].z === camera.z - 20 && !used.has(otherIndex) && otherIndex > workIndex)) return;
          if (!used.has(otherIndex) && otherIndex >= workIndex) return;
          const gap = Math.hypot(candidate.x - next[otherIndex].x, candidate.z - next[otherIndex].z) - (size.width + other.width) / 2;
          if (gap < nearest) nearest = gap;
        });
        if (nearest > bestScore) { bestScore = nearest; best = candidate; }
      }
    }
    next[workIndex] = { x: best.x, y: 1.35, z: best.z, yaw: 0 };
    next[workIndex].yaw = faceCamera(next[workIndex], camera);
  });
  const pinned = new Set(assigned);
  const pinnedPose = next.map(placement => ({ ...placement }));
  const restorePinned = (items: Placement[]) => items.map((placement, index) => pinned.has(index) ? { ...pinnedPose[index] } : placement);
  let placed = separate(next, sizes, Math.max(gap, 0.9), pinned);
  placed = restorePinned(repairPresence(placed, camera, target, pinned));
  placed = separate(placed, sizes, Math.max(gap, 0.9), pinned);
  placed = restorePinned(ensureViewingClearance(placed, sizes));
  for (let pass = 0; pass < 6; pass++) {
    placed = contain(placed, camera, pinned);
    placed = restorePinned(separate(placed, sizes, Math.max(gap, 0.9), pinned));
    const inside = placed.every(placement => Math.abs(placement.x - camera.x) <= LOOP.size / 2 - LOOP.margin + 1e-6 && Math.abs(placement.z - camera.z) <= LOOP.size / 2 - LOOP.margin + 1e-6);
    const clear = placed.every((placement, index) => placed.every((other, otherIndex) => index >= otherIndex || separated(placement, other, sizes[index].width, sizes[otherIndex].width, Math.max(gap, 0.9))));
    if (inside && clear) return placed;
  }
  placed = contain(separate(placed, sizes, Math.max(gap, 0.9), pinned), camera, pinned);
  for (let pass = 0; pass < 80; pass++) {
    let moved = false;
    for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
      if (separated(placed[i], placed[j], sizes[i].width, sizes[j].width, Math.max(gap, 0.9))) continue;
      const mover = !pinned.has(j) ? j : !pinned.has(i) ? i : -1;
      if (mover < 0) continue;
      const other = mover === j ? i : j;
      const dx = placed[mover].x - placed[other].x || 1;
      const dz = placed[mover].z - placed[other].z || -1;
      const length = Math.hypot(dx, dz) || 1;
      placed[mover].x += (dx / length) * 1.1;
      placed[mover].z += (dz / length) * 1.1;
      moved = true;
    }
    placed = contain(restorePinned(placed), camera, pinned);
    if (!moved) break;
  }
  for (let pass = 0; pass < 8; pass++) {
    placed = openFaces(placed, sizes, camera);
    placed = contain(placed, camera, new Set());
    for (let step = 0; step < 30; step++) {
      let moved = false;
      for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
        if (separated(placed[i], placed[j], sizes[i].width, sizes[j].width, Math.max(gap, 0.9))) continue;
        const dx = placed[j].x - placed[i].x || 1;
        const dz = placed[j].z - placed[i].z || -1;
        const length = Math.hypot(dx, dz) || 1;
        placed[j].x += (dx / length) * 0.55;
        placed[j].z += (dz / length) * 0.55;
        placed[i].x -= (dx / length) * 0.55;
        placed[i].z -= (dz / length) * 0.55;
        moved = true;
      }
      if (!moved) break;
    }
    const clearFaces = placed.every((_, index) => faceOpen(placed, sizes, index, 1) || faceOpen(placed, sizes, index, -1));
    const clearGap = placed.every((placement, index) => placed.every((other, otherIndex) => index >= otherIndex || separated(placement, other, sizes[index].width, sizes[otherIndex].width, Math.max(gap, 0.9))));
    if (clearFaces && clearGap) break;
  }
  return placed;
}

export function parseDebugCount(debug: boolean, value: string | null): number {
  if (!debug) return 13;
  const count = Number(value);
  return count === 9 || count === 13 || count === 17 || count === 30 ? count : 13;
}

export function debugOrder(count: number, seed: number | null): number[] {
  const order = Array.from({ length: count }, (_, index) => index);
  if (seed === null || !Number.isFinite(seed)) return order;
  let state = seed >>> 0 || 1;
  for (let index = order.length - 1; index > 0; index--) {
    state = Math.imul(state ^ (state >>> 15), 1 | state);
    state ^= state + Math.imul(state ^ (state >>> 7), 61 | state);
    const swap = ((state ^ (state >>> 14)) >>> 0) % (index + 1);
    [order[index], order[swap]] = [order[swap], order[index]];
  }
  return order;
}
