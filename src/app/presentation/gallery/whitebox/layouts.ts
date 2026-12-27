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

// 入口の二点と、奥へ広がる散らばり。点数ごとの手指定はせず、増えても同じ規則で置く。
const FIELD_RULE = {
  frontX: 2.6,
  frontZ: -4.2,
  secondInset: 1.8,
  secondDepth: 8.8,
  depth: 3.7,
  depthWidth: 0.22,
  spread: 11.5,
  spreadGrow: 2.4,
  golden: 0.618033988749895,
  jitterX: 2.4,
  jitterZ: 2.2,
  jitterY: 0.05,
  yaw: Math.PI / 72,
} as const;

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

// 点数・縦横比・順番から位置を決め、ゆらぎは作品 ID から決める。左右交互の V 字にはしない。
export function winding(sizes: (BoardSize & { id: string })[], gap: number, variation = 1): Placement[] {
  if (!sizes.length) return [];
  const placements = sizes.map((size, i) => {
    let x: number = FIELD_RULE.frontX;
    let z: number = FIELD_RULE.frontZ;
    if (i === 1) {
      x = FIELD_RULE.frontX - FIELD_RULE.secondInset;
      z = FIELD_RULE.frontZ - FIELD_RULE.secondDepth - size.width * 0.12;
    } else if (i > 1) {
      const lane = ((i * FIELD_RULE.golden + unit(size.id, 23)) % 1) * 2 - 1;
      const span = FIELD_RULE.spread + Math.sqrt(i) * FIELD_RULE.spreadGrow + size.width * 0.22;
      x = lane * span;
      z = FIELD_RULE.frontZ - FIELD_RULE.secondDepth - (i - 1) * FIELD_RULE.depth - size.width * FIELD_RULE.depthWidth;
    }
    return {
      x: x + noise(size.id, 29, variation) * FIELD_RULE.jitterX,
      y: 1.35 + noise(size.id, 31, variation) * FIELD_RULE.jitterY,
      z: z + noise(size.id, 17, variation) * FIELD_RULE.jitterZ,
      yaw: noise(size.id, 41, variation) * FIELD_RULE.yaw,
    };
  });
  return settle(placements, sizes, Math.max(gap, 0.9));
}
