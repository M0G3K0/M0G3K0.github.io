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

const EXHIBITION_IDS = [
  'img/rin01.jpg', 'img/mizuki01.jpg', 'img/rei01.jpg', 'img/napoli02.jpg', 'img/kaworu01.jpg',
  'vnPYA9OejwE', 'img/nico.jpg', 'img/SP.jpg', 'img/200_voting.jpg', '3cB3e12_n1o',
  'img/rantan.jpg', 'img/minecraft01.jpg', 'q9XqaENFPHQ',
] as const;
// 手前のまとまりと、左右へ広がる奥の層。13点の展示で背景の段差を作る。
const EXHIBITION_SPOTS: ReadonlyArray<readonly [number, number]> = [
  [5.42, -4.20], [2.57, -13.26], [-19.20, -29.40], [4.71, -47.62], [-11.50, -22.53],
  [10.06, -23.18], [18.61, -21.31], [-13.40, -34.80], [1.69, -23.74],
  [25.73, -40.22], [-6.50, -44.00], [-4.33, -31.68], [-31.50, -54.00],
];

const noise = (id: string, salt: number, variation: number): number => {
  let hash = (2166136261 ^ salt) >>> 0;
  for (const c of id) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
  return (hash / 4294967295 * 2 - 1) * Math.max(0, Math.min(1, variation));
};

const separatedEnough = (a: Placement, b: Placement, widthA: number, widthB: number, gap: number) =>
  Math.hypot(a.x - b.x, a.z - b.z) >= (widthA + widthB) / 2 + gap;

function settle(placements: Placement[], sizes: BoardSize[], gap: number): Placement[] {
  const next = placements.map(placement => ({ ...placement }));
  for (let pass = 0; pass < 24; pass++) {
    let moved = false;
    for (let i = 0; i < next.length; i++) for (let j = i + 1; j < next.length; j++) {
      if (separatedEnough(next[i], next[j], sizes[i].width, sizes[j].width, gap)) continue;
      const outward = next[j].x === 0 ? (j % 2 === 0 ? 1 : -1) : Math.sign(next[j].x);
      next[j].x += outward * 0.7;
      next[j].z -= 1.1;
      moved = true;
    }
    if (!moved) break;
  }
  return next;
}

function generatedField(sizes: (BoardSize & { id: string })[], gap: number, variation: number): Placement[] {
  const n = sizes.length;
  const placements = sizes.map((size, i) => {
    const rear = n > 2 && i >= n - 2;
    const depth = rear ? n + 1 : i;
    const side = i === 0 ? 0 : i % 2 === 0 ? 1 : -1;
    return {
      x: side * (1.4 + depth * 1.05) + noise(size.id, 23, variation) * 0.35,
      y: 1.35 + noise(size.id, 31, variation) * 0.06,
      z: -6.2 - depth * 3.6 + noise(size.id, 17, variation) * 0.25,
      yaw: noise(size.id, 41, variation) * Math.PI / 48,
    };
  });
  return settle(placements, sizes, Math.max(gap, 0.9));
}

// 奥行きの段差を持つ配置。各作品の ID による揺らぎは絞り込み後も再現できる。
export function winding(sizes: (BoardSize & { id: string })[], gap: number, variation = 1): Placement[] {
  if (!sizes.length) return [];
  const exhibition = sizes.length === EXHIBITION_IDS.length && sizes.every((size, i) => size.id === EXHIBITION_IDS[i]);
  if (!exhibition) return generatedField(sizes, gap, variation);
  const placements = sizes.map((size, i) => {
    const [x, z] = EXHIBITION_SPOTS[i];
    return {
      x: x + noise(size.id, 23, variation) * 0.04,
      y: 1.35 + noise(size.id, 31, variation) * 0.04,
      z: z + noise(size.id, 17, variation) * 0.04,
      yaw: 0,
    };
  });
  return settle(placements, sizes, Math.max(gap, 0.9));
}
