import { LOOP, wrapOffset } from './loop-space';

// Step 3 の比較用暫定値。距離は板の最大幅と最低余白から決める。
export const LAYOUT_SETTINGS = { gap: 1.5, columns: 5, arcAngle: Math.PI * 0.8, spiralStepAngle: Math.PI / 3, spiralRadiusFactor: 0.6, centerHeight: 1.25 } as const;
export interface BoardSize { width: number; height: number }
export interface Placement { x: number; y: number; z: number; yaw: number }
export type Layout = (sizes: BoardSize[], gap: number) => Placement[];
const spacing = (sizes: BoardSize[], gap: number) => Math.max(0, ...sizes.map(s => s.width)) + gap;
const circleRadius = (count: number, step: number, angle: number) => count < 2 ? 0 : step / (2 * Math.sin(angle / 2));
const rows: Layout = (sizes, gap) => {
  const step = spacing(sizes, gap), columns = LAYOUT_SETTINGS.columns;
  return sizes.map((_, i) => { const row = Math.floor(i / columns), count = Math.min(columns, sizes.length - row * columns); return { x: (i % columns - (count - 1) / 2) * step, y: LAYOUT_SETTINGS.centerHeight, z: -row * step, yaw: 0 }; });
};
const arc: Layout = (sizes, gap) => {
  const n = sizes.length, angle = n > 1 ? LAYOUT_SETTINGS.arcAngle / (n - 1) : 0, radius = circleRadius(n, spacing(sizes, gap), angle);
  return sizes.map((_, i) => { const a = (i - (n - 1) / 2) * angle; return { x: radius * Math.sin(a), y: LAYOUT_SETTINGS.centerHeight, z: -radius * Math.cos(a), yaw: -a }; });
};
const circles: Layout = (sizes, gap) => {
  const n = sizes.length, angle = n ? 2 * Math.PI / n : 0, radius = circleRadius(n, spacing(sizes, gap), angle);
  return sizes.map((_, i) => { const a = i * angle; return { x: radius * Math.sin(a), y: LAYOUT_SETTINGS.centerHeight, z: radius * Math.cos(a), yaw: a + Math.PI }; });
};
const spiral: Layout = (sizes, gap) => {
  const step = spacing(sizes, gap), radius = step * LAYOUT_SETTINGS.spiralRadiusFactor;
  return sizes.map((_, i) => { const a = i * LAYOUT_SETTINGS.spiralStepAngle; return { x: radius * Math.sin(a), y: LAYOUT_SETTINGS.centerHeight + radius * (1 + Math.cos(a)), z: -i * step, yaw: 0 }; });
};
export const LAYOUTS = { rows: { label: 'A: 列配置', place: rows }, arc: { label: 'B: 円弧配置', place: arc }, circles: { label: 'C: 同心円配置', place: circles }, spiral: { label: 'D: 螺旋配置', place: spiral } } satisfies Record<string, { label: string; place: Layout }>;
export type LayoutName = keyof typeof LAYOUTS;

// 入口の二点と、V 字前（fb943dc）の散らばりを基準にした平面上の場。点数ごとの手指定はしない。
const FIELD_RULE = {
  frontX: 5.4,
  frontZ: -4.2,
  secondX: 2.6,
  secondZ: -13.3,
  fieldStart: 18,
  fieldDepth: 8,
  depthGrow: 2.55,
  halfWidth: 12,
  widthGrow: 5.7,
  r2x: 0.7548776662466927,
  r2z: 0.5698402909980532,
  hashMix: 0.42,
  jitterX: 1.1,
  jitterZ: 1.0,
  jitterY: 0.05,
} as const;

export const YAW_RULE = {
  startLimit: Math.PI / 4,
  hardLimit: Math.PI * 80 / 180,
} as const;

/** Count, order and aspect decide yaw. No per-work table. */
export function boardYaw(count: number, index: number, aspect: number): number {
  const order = count <= 1 ? 0 : (index / (count - 1)) * 2 - 1;
  const aspectTerm = Math.tanh((aspect - 1) * 0.95);
  const wave = Math.sin((index + 1) * 1.73 + aspect * 0.81 + count * 0.17);
  const mixed = Math.max(-1, Math.min(1, order * 0.46 + aspectTerm * 0.34 + wave * 0.38));
  const yaw = mixed * YAW_RULE.startLimit;
  return Math.max(-YAW_RULE.hardLimit, Math.min(YAW_RULE.hardLimit, yaw));
}

const unit = (id: string, salt: number): number => {
  let hash = (2166136261 ^ salt) >>> 0;
  for (const c of id) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
  return hash / 4294967295;
};

const noise = (id: string, salt: number, variation: number): number => {
  let hash = (2166136261 ^ salt) >>> 0;
  for (const c of id) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
  return (hash / 4294967295 * 2 - 1) * Math.max(0, Math.min(1, variation));
};

const separatedEnough = (a: Placement, b: Placement, widthA: number, widthB: number, gap: number) =>
  Math.hypot(a.x - b.x, a.z - b.z) >= (widthA + widthB) / 2 + gap;

function settle(placements: Placement[], sizes: BoardSize[], gap: number): Placement[] {
  const next = placements.map(placement => ({ ...placement }));
  for (let pass = 0; pass < 36; pass++) {
    let moved = false;
    for (let i = 0; i < next.length; i++) for (let j = i + 1; j < next.length; j++) {
      if (separatedEnough(next[i], next[j], sizes[i].width, sizes[j].width, gap)) continue;
      const dx = next[j].x - next[i].x || (j % 2 === 0 ? 1 : -1);
      const dz = next[j].z - next[i].z || -1;
      const length = Math.hypot(dx, dz) || 1;
      next[j].x += (dx / length) * 0.85;
      next[j].z += (dz / length) * 0.85 - 0.35;
      moved = true;
    }
    if (!moved) break;
  }
  return next;
}

const fract = (value: number): number => value - Math.floor(value);

// 点数・縦横比・順番から位置を決め、ゆらぎは作品 ID から決める。奥行きは順番に積まず、平面に散らす。
/** Numbered rows turn at their ends. Stagger rows to keep adjacent viewing lanes open. */
export function adjacentRows(sizes: BoardSize[]): Placement[] {
  const columns = Math.max(2, Math.ceil(Math.sqrt(sizes.length)));
  const spacing = Math.max(6, ...sizes.map(size => size.width + 2));
  return sizes.map((_, index) => {
    const row = Math.floor(index / columns);
    const slot = index % columns;
    const column = row % 2 ? columns - 1 - slot : slot;
    return { x: (column - 0.5 + (row % 2) * 0.48) * spacing, y: 1.35, z: -3 - row * 11, yaw: 0 };
  });
}

export function winding(sizes: (BoardSize & { id: string })[], gap: number, variation = 1): Placement[] {
  if (!sizes.length) return [];
  const rear = Math.max(0, sizes.length - 2);
  const halfWidth = FIELD_RULE.halfWidth + Math.sqrt(rear) * FIELD_RULE.widthGrow;
  const fieldDepth = FIELD_RULE.fieldDepth + rear * FIELD_RULE.depthGrow;
  const placements = sizes.map((size, i) => {
    let x: number = FIELD_RULE.frontX;
    let z: number = FIELD_RULE.frontZ;
    if (i === 1) {
      x = FIELD_RULE.secondX;
      z = FIELD_RULE.secondZ;
    } else if (i > 1) {
      const t = i - 1;
      const u = fract(t * FIELD_RULE.r2x + unit(size.id, 23) * FIELD_RULE.hashMix);
      const v = fract(t * FIELD_RULE.r2z + unit(size.id, 17) * FIELD_RULE.hashMix);
      x = (u * 2 - 1) * halfWidth;
      z = -FIELD_RULE.fieldStart - v * fieldDepth;
    }
    return {
      x: x + noise(size.id, 29, variation) * FIELD_RULE.jitterX,
      y: 1.35 + noise(size.id, 31, variation) * FIELD_RULE.jitterY,
      z: z + noise(size.id, 17, variation) * FIELD_RULE.jitterZ,
      yaw: boardYaw(sizes.length, i, size.width / Math.max(size.height, 1e-6)),
    };
  });
  return ensureViewingClearance(settle(placements, sizes, Math.max(gap, 0.9)), sizes);
}

const VIEWING_CLEARANCE = 3.5;

function facePoint(placement: Placement, side: 1 | -1, distance: number): { x: number; z: number } {
  return {
    x: placement.x + Math.sin(placement.yaw) * side * distance,
    z: placement.z + Math.cos(placement.yaw) * side * distance,
  };
}

function pointBlocked(point: { x: number; z: number }, placements: Placement[], sizes: BoardSize[], skip: number): boolean {
  return placements.some((placement, index) => {
    if (index === skip) return false;
    const localX = (point.x - placement.x) * Math.cos(placement.yaw) - (point.z - placement.z) * Math.sin(placement.yaw);
    const localZ = (point.x - placement.x) * Math.sin(placement.yaw) + (point.z - placement.z) * Math.cos(placement.yaw);
    return Math.abs(localX) < sizes[index].width / 2 + 0.7 && Math.abs(localZ) < 1.1;
  });
}

function faceClear(placements: Placement[], sizes: BoardSize[], index: number, side: 1 | -1): boolean {
  return !pointBlocked(facePoint(placements[index], side, VIEWING_CLEARANCE), placements, sizes, index);
}

/** Keep at least one face of each board open for a viewing distance of about 3.5m. */
export function ensureViewingClearance(placements: Placement[], sizes: BoardSize[]): Placement[] {
  const next = placements.map(placement => ({ ...placement }));
  for (let pass = 0; pass < 24; pass++) {
    let moved = false;
    for (let i = 0; i < next.length; i++) {
      if (faceClear(next, sizes, i, 1) || faceClear(next, sizes, i, -1)) continue;
      const front = facePoint(next[i], 1, VIEWING_CLEARANCE);
      let nearest = -1, best = Infinity;
      for (let j = 0; j < next.length; j++) {
        if (j === i) continue;
        const distance = Math.hypot(next[j].x - front.x, next[j].z - front.z);
        if (distance < best) { best = distance; nearest = j; }
      }
      if (nearest < 0) continue;
      const dx = next[nearest].x - next[i].x || 1;
      const dz = next[nearest].z - next[i].z || -1;
      const length = Math.hypot(dx, dz) || 1;
      next[nearest].x += (dx / length) * 0.7;
      next[nearest].z += (dz / length) * 0.7;
      moved = true;
    }
    if (!moved) break;
  }
  return next;
}

function compressAxis(values: number[], camera: number, half: number, keep: number): number[] {
  const deltas = values.map(value => value - camera);
  const max = Math.max(0, ...deltas.map(delta => Math.abs(delta)));
  if (max <= half) return values;
  const span = Math.max(max - keep, 1e-6);
  const target = Math.max(half - keep, 1e-6);
  return values.map((value, index) => {
    const delta = deltas[index];
    const distance = Math.abs(delta);
    if (distance <= keep) return value;
    const scaled = keep + (distance - keep) * (target / span);
    return camera + Math.sign(delta) * Math.min(scaled, half);
  });
}

const HINT_DISTANCE = 22;
const HINT_MIN = 10;
const HINT_MAX = 28;
const HINT_CONE = Math.PI / 5;

function wrappedRelative(placement: Placement, camera: { x: number; z: number }): { x: number; z: number } {
  return { x: wrapOffset(placement.x - camera.x), z: wrapOffset(placement.z - camera.z) };
}

function facesDirection(placement: Placement, camera: { x: number; z: number }, dir: { x: number; z: number }): boolean {
  const relative = wrappedRelative(placement, camera);
  const distance = Math.hypot(relative.x, relative.z);
  if (distance < HINT_MIN || distance > HINT_MAX) return false;
  const alignment = (relative.x * dir.x + relative.z * dir.z) / distance;
  return alignment >= Math.cos(HINT_CONE);
}

function forwardDirection(placements: Placement[], camera: { x: number; z: number }): { x: number; z: number } {
  const target = placements[Math.min(1, placements.length - 1)] ?? placements[0];
  const dx = target.x - camera.x, dz = target.z - camera.z;
  const length = Math.hypot(dx, dz) || 1;
  return { x: dx / length, z: dz / length };
}

function lookDirections(placements: Placement[], camera: { x: number; z: number }): { x: number; z: number }[] {
  const forward = forwardDirection(placements, camera);
  return [forward, { x: -forward.x, z: -forward.z }, { x: -forward.z, z: forward.x }, { x: forward.z, z: -forward.x }];
}

function sectorDirections(placements: Placement[], camera: { x: number; z: number }): { x: number; z: number }[] {
  const forward = forwardDirection(placements, camera);
  const base = Math.atan2(forward.x, forward.z);
  return Array.from({ length: 8 }, (_, index) => {
    const angle = base + index * Math.PI / 4;
    return { x: Math.sin(angle), z: Math.cos(angle) };
  });
}

function yawForHint(dir: { x: number; z: number }): number {
  const facing = Math.atan2(-dir.x, -dir.z);
  const candidates = [facing, facing + Math.PI, facing - Math.PI]
    .map(yaw => Math.atan2(Math.sin(yaw), Math.cos(yaw)))
    .filter(yaw => Math.abs(yaw) <= YAW_RULE.hardLimit);
  return candidates.sort((a, b) => Math.abs(a - facing) - Math.abs(b - facing))[0]
    ?? Math.max(-YAW_RULE.hardLimit, Math.min(YAW_RULE.hardLimit, facing));
}

function pinEntrance(next: Placement[], pinned: Placement[]): Placement[] {
  return next.map((placement, index) => index < pinned.length ? { ...pinned[index] } : placement);
}

/** Keep a fog-distance work in each look sector, without moving the entrance pair. */
function ensureLoopPresence(placements: Placement[], camera: { x: number; z: number }): Placement[] {
  if (placements.length < 3) return placements;
  const next = placements.map(placement => ({ ...placement }));
  const dirs = sectorDirections(next, camera);
  for (const dir of dirs) {
    if (next.some(placement => facesDirection(placement, camera, dir))) continue;
    let best = -1, bestScore = -Infinity;
    next.forEach((placement, index) => {
      if (index < 2) return;
      const coversOther = dirs.some(other => other !== dir && facesDirection(placement, camera, other)
        && next.filter(item => facesDirection(item, camera, other)).length === 1);
      if (coversOther) return;
      const relative = wrappedRelative(placement, camera);
      const distance = Math.hypot(relative.x, relative.z) || 1;
      const alignment = (relative.x * dir.x + relative.z * dir.z) / distance;
      const score = alignment + distance / 80;
      if (score > bestScore) { bestScore = score; best = index; }
    });
    if (best < 0) {
      next.forEach((placement, index) => {
        if (index < 2) return;
        const relative = wrappedRelative(placement, camera);
        const distance = Math.hypot(relative.x, relative.z) || 1;
        const alignment = (relative.x * dir.x + relative.z * dir.z) / distance;
        if (alignment > bestScore) { bestScore = alignment; best = index; }
      });
    }
    if (best < 0) continue;
    next[best].x = camera.x + dir.x * HINT_DISTANCE;
    next[best].z = camera.z + dir.z * HINT_DISTANCE;
    next[best].yaw = yawForHint(dir);
  }
  return next;
}

function containInCell(placements: Placement[], camera: { x: number; z: number }, half: number): Placement[] {
  return placements.map((placement, index) => {
    if (index < 2) return placement;
    return {
      ...placement,
      x: camera.x + Math.max(-half, Math.min(half, placement.x - camera.x)),
      z: camera.z + Math.max(-half, Math.min(half, placement.z - camera.z)),
    };
  });
}

const PRESENCE_MIN = 6;
const PRESENCE_MAX = 32;
const PRESENCE_CONE = Math.PI / 4;

function wrappedDistance(a: Placement, b: { x: number; z: number }): number {
  return Math.hypot(wrapOffset(a.x - b.x), wrapOffset(a.z - b.z));
}

function seesPresence(placement: Placement, camera: { x: number; z: number }, dir: { x: number; z: number }): boolean {
  const relative = wrappedRelative(placement, camera);
  const distance = Math.hypot(relative.x, relative.z);
  if (distance < PRESENCE_MIN || distance > PRESENCE_MAX) return false;
  return (relative.x * dir.x + relative.z * dir.z) / distance >= Math.cos(PRESENCE_CONE);
}

function walkCameras(placements: Placement[], camera: { x: number; z: number }): { x: number; z: number }[] {
  const forward = forwardDirection(placements, camera);
  const cameras = [{ ...camera }];
  for (let step = 8; step < LOOP.size; step += 8) {
    cameras.push({ x: camera.x + forward.x * step, z: camera.z + forward.z * step });
  }
  return cameras;
}

function lookCovered(placements: Placement[], camera: { x: number; z: number }): boolean {
  return sectorDirections(placements, camera).every(dir => placements.some(placement => seesPresence(placement, camera, dir)));
}

/** Spread unique works across the fog cell so a walk still meets a work in each look. */
function spreadLoopWorks(placements: Placement[], camera: { x: number; z: number }, half: number): Placement[] {
  if (placements.length < 8) return placements;
  const next = placements.map(placement => ({ ...placement }));
  const step = 16;
  const slots: { x: number; z: number }[] = [];
  for (let x = -half + 8; x <= half - 8 + 1e-6; x += step) {
    for (let z = -half + 8; z <= half - 8 + 1e-6; z += step) {
      const slot = { x: camera.x + x, z: camera.z + z };
      if (next.slice(0, 2).every(pin => Math.hypot(slot.x - pin.x, slot.z - pin.z) > 11)) slots.push(slot);
    }
  }
  const chosen = next.slice(0, 2).map(placement => ({ x: placement.x, z: placement.z }));
  for (let index = 2; index < next.length; index++) {
    let best = slots[0] ?? { x: next[index].x, z: next[index].z };
    let bestScore = -Infinity;
    for (const slot of slots) {
      const nearest = Math.min(...chosen.map(point => Math.hypot(slot.x - point.x, slot.z - point.z)));
      if (nearest > bestScore) { bestScore = nearest; best = slot; }
    }
    next[index].x = best.x;
    next[index].z = best.z;
    chosen.push({ x: best.x, z: best.z });
    const used = slots.findIndex(slot => slot.x === best.x && slot.z === best.z);
    if (used >= 0) slots.splice(used, 1);
  }
  return next;
}

function repairWalkPresence(placements: Placement[], camera: { x: number; z: number }, half: number): Placement[] {
  if (placements.length < 8) return placements;
  const next = placements.map(placement => ({ ...placement }));
  const samples = walkCameras(next, camera);
  for (const sample of samples) {
    for (const dir of sectorDirections(next, sample)) {
      if (next.some(placement => seesPresence(placement, sample, dir))) continue;
      let best = -1, bestScore = -Infinity;
      next.forEach((placement, index) => {
        if (index < 2) return;
        const soleEntrance = sectorDirections(next, camera).some(entranceDir =>
          seesPresence(placement, camera, entranceDir)
          && next.filter(item => seesPresence(item, camera, entranceDir)).length === 1);
        if (soleEntrance) return;
        const distance = wrappedDistance(placement, sample);
        if (distance > bestScore) { bestScore = distance; best = index; }
      });
      if (best < 0) continue;
      next[best].x = sample.x + dir.x * HINT_DISTANCE;
      next[best].z = sample.z + dir.z * HINT_DISTANCE;
      next[best].x = camera.x + Math.max(-half, Math.min(half, next[best].x - camera.x));
      next[best].z = camera.z + Math.max(-half, Math.min(half, next[best].z - camera.z));
      next[best].yaw = yawForHint(dir);
    }
  }
  return next;
}

/** Pull a layout into the fog-sized loop cell, keeping the near entrance works in place. */
export function fitLayoutToLoop(
  placements: Placement[],
  sizes: BoardSize[],
  camera: { x: number; z: number },
  gap: number,
  size = LOOP.size,
): Placement[] {
  const half = size / 2 - LOOP.margin;
  const pinned = placements.slice(0, Math.min(2, placements.length)).map(placement => ({ ...placement }));
  let next = placements.map(placement => ({ ...placement }));
  for (let pass = 0; pass < 8; pass++) {
    const xs = compressAxis(next.map(placement => placement.x), camera.x, half, LOOP.keep);
    const zs = compressAxis(next.map(placement => placement.z), camera.z, half, LOOP.keep);
    next = pinEntrance(next.map((placement, index) => ({ ...placement, x: xs[index], z: zs[index] })), pinned);
    if (pass === 0) next = pinEntrance(spreadLoopWorks(next, camera, half), pinned);
    next = pinEntrance(ensureLoopPresence(next, camera), pinned);
    next = pinEntrance(repairWalkPresence(next, camera, half), pinned);
    next = pinEntrance(containInCell(ensureViewingClearance(settle(next, sizes, Math.max(gap, 0.9)), sizes), camera, half), pinned);
    const covered = sectorDirections(next, camera).every(dir => next.some(placement => facesDirection(placement, camera, dir)))
      && walkCameras(next, camera).every(sample => lookCovered(next, sample));
    const inside = next.every(placement => Math.abs(placement.x - camera.x) <= half + 1e-6 && Math.abs(placement.z - camera.z) <= half + 1e-6);
    if (covered && inside) return next;
  }
  return pinEntrance(containInCell(repairWalkPresence(ensureLoopPresence(next, camera), camera, half), camera, half), pinned);
}
