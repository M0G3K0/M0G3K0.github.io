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

// 基準曲線の左右に、作品固有の再現可能なゆらぎを与える。
export function winding(sizes: (BoardSize & { id: string })[], gap: number, variation = 1): Placement[] {
  if (!sizes.length) return [];
  let groupStart = 0;
  return sizes.map((size, index) => {
    let hash = 2166136261;
    for (const char of size.id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    const jitter = (shift: number) => (((hash >>> shift) & 255) / 127.5 - 1) * variation;
    const slot = index % 6;
    if (index && slot === 0) groupStart += 24;
    const groupSide = Math.floor(index / 6) % 2 === 0 ? -1 : 1;
    const side = slot === 1 || slot >= 4 ? -groupSide : groupSide;
    const curveX = 3 * Math.sin(groupStart / 16);
    const nx0 = -side, nz0 = 0.55;
    const normalLength = Math.hypot(nx0, nz0);
    const nx = nx0 / normalLength, nz = nz0 / normalLength;
    const tx = nz, tz = -nx;
    const groupX = curveX + side * 3.5;
    const groupZ = -groupStart - (slot === 1 || slot >= 4 ? 2.5 : 0);
    const lateral = slot === 2 || slot === 4 ? -11 : slot === 3 || slot === 5 ? 11 : 0;
    const depth = slot < 2 ? 0 : 16;
    const x = groupX - nx * depth + tx * lateral + jitter(16) * 0.3;
    const z = groupZ - nz * depth + tz * lateral + jitter(8) * 0.3;
    return { x, y: LAYOUT_SETTINGS.centerHeight, z, yaw: Math.atan2(nx, nz) + jitter(24) * Math.PI / 18 };
  });
}
