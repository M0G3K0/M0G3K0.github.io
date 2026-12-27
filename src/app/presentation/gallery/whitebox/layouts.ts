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

// 開いた円弧。各作品の ID による揺らぎは絞り込み後も再現できる。
export function winding(sizes: (BoardSize & { id: string })[], _gap: number, variation = 1): Placement[] {
  if (!sizes.length) return [];
  const noise = (id: string, salt: number): number => {
    let hash = (2166136261 ^ salt) >>> 0;
    for (const c of id) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
    return (hash / 4294967295 * 2 - 1) * Math.max(0, Math.min(1, variation));
  };
  // 3点・2点で区切り、最後の孤立した1点は前のまとまりへ加える。
  const groups: number[] = [];
  for (let i = 0, group = 0; i < sizes.length; group++) {
    let count = group % 2 === 0 ? 3 : 2;
    if (sizes.length - i - count === 1) count++;
    for (let j = 0; j < count && i < sizes.length; j++, i++) groups.push(group);
  }
  const lengths = sizes.slice(1).map((size, i) => {
    const between = groups[i] !== groups[i + 1];
    const value = (noise(sizes[i].id + size.id, 11) + 1) / 2;
    const gap = between ? 1.8 + 0.6 * value : 1.0 + 0.4 * value;
    return sizes[i].width / 2 + size.width / 2 + gap;
  });
  let low = Math.max(12, ...lengths.map(l => l / 2 + 0.001)), high = Math.max(12, lengths.reduce((a, b) => a + b, 0));
  const angle = (r: number) => lengths.reduce((sum, l) => sum + 2 * Math.asin(l / (2 * r)), 0);
  high = Math.max(high, low);
  for (let i = 0; i < 48; i++) { const mid = (low + high) / 2; if (angle(mid) > 110 * Math.PI / 180) low = mid; else high = mid; }
  const radius = high, total = angle(radius);
  const create = (factors: number[]): Placement[] => {
  let theta = -total / 2;
  return sizes.map((size, i) => {
    const factor = factors[i];
    if (i) theta += 2 * Math.asin(lengths[i - 1] / (2 * radius));
    const groupFirst = groups.indexOf(groups[i]);
    const radial = 0.5 * noise(sizes[groupFirst].id, 17) + 0.2 * noise(size.id, 23);
    const r = radius + radial * factor;
    return { x: r * Math.sin(theta), z: -r * Math.cos(theta), y: 1.35 + 0.1 * noise(size.id, 31) * factor, yaw: -theta + noise(size.id, 41) * Math.PI / 30 * factor };
  });
  };
  // 減衰は干渉した板だけに適用し、他作品の揺らぎを保つ。
  const factors = sizes.map(() => 1);
  for (let pass = 0; pass < 12; pass++) {
    const positions = create(factors);
    const first = positions[0];
    const nx = Math.sin(first.yaw), nz = Math.cos(first.yaw);
    const entrances = [
      { x: first.x + nx * 6 - nz * 4, z: first.z + nz * 6 + nx * 4 },
      { x: first.x + nx * 8, z: first.z + nz * 8 },
    ];
    const baseline = create(sizes.map(() => 0));
    const angle = (p: Placement, entrance: { x: number; z: number }) => {
      const dx = entrance.x - p.x, dz = entrance.z - p.z;
      return (dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw)) / Math.hypot(dx, dz);
    };
    const affected = new Set<number>();
    positions.forEach((a, i) => {
      // 基準方向でも70度を超える場合は揺らぎだけでは修正できない。
      if (entrances.some(entrance => angle(a, entrance) < Math.cos(70 * Math.PI / 180) && angle(a, entrance) < angle(baseline[i], entrance))) affected.add(i);
      positions.forEach((b, j) => {
        if (j > i && Math.hypot(a.x - b.x, a.z - b.z) < (sizes[i].width + sizes[j].width) / 2 + 0.864) { affected.add(i); affected.add(j); }
      });
    });
    if (!affected.size) return positions;
    affected.forEach(i => { factors[i] = factors[i] < 0.002 ? 0 : factors[i] * 0.5; });
  }
  return create(factors);
}
