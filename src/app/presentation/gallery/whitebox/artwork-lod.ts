import type { Work } from '../../../domain/works/works';
import { LOD_MANIFEST } from './lod-manifest';

/** 比較用。製品プレビュー既定は adaptive。固定解像度は debug 比較に残す。 */
export type LodTrial = 'baseline' | 'adaptive' | '512' | '1024' | 'original';
export type LodLevel = 512 | 1024 | 'original';

export const LOD_TRIALS: { key: LodTrial; label: string }[] = [
  { key: 'baseline', label: '現行: 全枚原本' },
  { key: 'adaptive', label: '試作: 投影寸法で切替' },
  { key: '512', label: '固定: 長辺512' },
  { key: '1024', label: '固定: 長辺1024' },
  { key: 'original', label: '固定: 原本' },
];

/** 試作のヒステリシス。境界付近の往復を抑える。採用値ではない。 */
export const LOD_HYSTERESIS = {
  upgradeSlack: 1.08,
  downgradeSlack: 0.82,
  downgradeDelayMs: 420,
} as const;

/** 試作の GPU 概算上限。原本全載せより低く、フォーカス原本は残す。採用値ではない。 */
export const LOD_MEMORY = {
  adaptiveBudgetBytes: 72 * 1024 * 1024,
  cacheEntries: 36,
  cacheBytes: 96 * 1024 * 1024,
  failBackoffMs: 2000,
} as const;

export interface LodManifestWork {
  image: string;
  original: { path: string; width: number; height: number; bytes: number; sha256: string; colorSpace: string };
  derivatives: Record<string, { path: string; width: number; height: number; bytes: number; sha256: string; reusedOriginal: boolean }>;
}

const MANIFEST_BY_IMAGE = new Map<string, LodManifestWork>(
  (LOD_MANIFEST.works as unknown as LodManifestWork[]).map(work => [work.image, work]),
);

export function parseLodTrial(debug: boolean, value: string | null): LodTrial {
  if (!debug) return 'adaptive';
  if (value === 'baseline' || value === 'adaptive' || value === '512' || value === '1024' || value === 'original') return value;
  return 'adaptive';
}

export function lodRank(level: LodLevel): number {
  return level === 512 ? 0 : level === 1024 ? 1 : 2;
}

export function manifestEntry(work: Work): LodManifestWork | undefined {
  return work.image ? MANIFEST_BY_IMAGE.get(work.image) : undefined;
}

export function originalLongSide(work: Work, loaded?: { width: number; height: number }): number {
  if (work.type === 'movie' || !work.image) return 320;
  const entry = manifestEntry(work);
  if (entry) return Math.max(entry.original.width, entry.original.height);
  if (loaded) return Math.max(loaded.width, loaded.height);
  return 0;
}

export function lodPixelSize(work: Work, level: LodLevel, loaded?: { width: number; height: number }): { width: number; height: number } {
  if (work.type === 'movie' || !work.image) return { width: 320, height: 180 };
  const entry = manifestEntry(work);
  if (!entry) {
    if (loaded) return { width: loaded.width, height: loaded.height };
    return { width: 0, height: 0 };
  }
  if (level === 'original') return { width: entry.original.width, height: entry.original.height };
  const derived = entry.derivatives[String(level)];
  if (!derived || derived.reusedOriginal) return { width: entry.original.width, height: entry.original.height };
  return { width: derived.width, height: derived.height };
}

export function rgbaMipBytes(width: number, height: number): number {
  let bytes = 0;
  let w = Math.max(1, Math.round(width));
  let h = Math.max(1, Math.round(height));
  while (true) {
    bytes += w * h * 4;
    if (w === 1 && h === 1) break;
    w = Math.max(1, Math.floor(w / 2));
    h = Math.max(1, Math.floor(h / 2));
  }
  return bytes;
}

export function estimateLodBytes(work: Work, level: LodLevel, loaded?: { width: number; height: number }): number {
  const size = lodPixelSize(work, level, loaded);
  if (!size.width || !size.height) return 0;
  return rgbaMipBytes(size.width, size.height);
}

export function posterUrl(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${youtubeId}/mqdefault.jpg`;
}

export function artworkAssetPath(work: Work, level: LodLevel): string | null {
  if (work.type === 'movie' || !work.image) return null;
  if (level === 'original') return work.image;
  const entry = manifestEntry(work);
  if (!entry) return work.image;
  const derived = entry.derivatives[String(level)];
  if (!derived || derived.reusedOriginal || Math.max(entry.original.width, entry.original.height) <= level) return work.image;
  return derived.path;
}

export function artworkAssetUrl(work: Work, level: LodLevel, baseURI: string): string {
  if (work.type === 'movie' && work.youtubeId) return posterUrl(work.youtubeId);
  const path = artworkAssetPath(work, level) ?? work.image;
  return path ? new URL(path, baseURI).href : '';
}

export function projectedLongSidePx(
  boardWidth: number,
  boardHeight: number,
  distance: number,
  fovDeg: number,
  viewportHeight: number,
  pixelRatio: number,
): number {
  const safeDistance = Math.max(distance, 0.05);
  const worldPerPixel = (2 * Math.tan((fovDeg * Math.PI) / 360) * safeDistance) / Math.max(viewportHeight, 1);
  const pxH = (boardHeight / worldPerPixel) * pixelRatio;
  const pxW = (boardWidth / worldPerPixel) * pixelRatio;
  return Math.max(pxW, pxH);
}

export function neededLod(projectedPx: number, originalLong: number): LodLevel {
  if (originalLong <= 0) return 'original';
  if (originalLong <= 512) return 'original';
  if (projectedPx <= 512) return 512;
  if (originalLong <= 1024) return 'original';
  if (projectedPx <= 1024) return 1024;
  return 'original';
}

export function chooseLod(options: {
  trial: LodTrial;
  projectedPx: number;
  originalLong: number;
  current: LodLevel;
  focused: boolean;
  now: number;
  lastChangeAt: number;
}): LodLevel {
  const { trial, projectedPx, originalLong, current, focused, now, lastChangeAt } = options;
  if (trial === 'baseline' || trial === 'original') return 'original';
  if (trial === '512') return originalLong <= 512 ? 'original' : 512;
  if (trial === '1024') return originalLong <= 1024 ? 'original' : 1024;
  if (focused) return 'original';

  const wanted = neededLod(projectedPx, originalLong);
  if (lodRank(wanted) > lodRank(current)) {
    const upgradeAt = current === 512 ? 512 * LOD_HYSTERESIS.upgradeSlack : 1024 * LOD_HYSTERESIS.upgradeSlack;
    return projectedPx > upgradeAt ? wanted : current;
  }
  if (lodRank(wanted) === lodRank(current)) return current;

  const stayAbove = wanted === 512 ? 512 * LOD_HYSTERESIS.downgradeSlack : 1024 * LOD_HYSTERESIS.downgradeSlack;
  if (projectedPx > stayAbove) return current;
  if (now - lastChangeAt < LOD_HYSTERESIS.downgradeDelayMs) return current;
  return wanted;
}

export function lodManifestWorks(): LodManifestWork[] {
  return LOD_MANIFEST.works as unknown as LodManifestWork[];
}
