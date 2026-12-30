import type { ScreenRect, ViewportSize } from './video-projection';

export type PeekDelay = 0 | 4 | 10;
export type GuidePhase = 'entrance' | 'follow' | 'peek';

export function guidePresenceEnabled(params: URLSearchParams): boolean {
  return params.get('guidePresence') === '1' && params.get('guideMotion') === 'world'
    && params.get('guideFollow') === 'continuous' && guideReviewDelay(params) !== null;
}

export function guideReviewDelay(params: URLSearchParams): PeekDelay | null {
  if (params.get('debug') !== '1') return null;
  switch (params.get('guideReview')) {
    case 'off': return 0;
    case '4': return 4;
    case '10': return 10;
    default: return null;
  }
}

export function guideSlot(
  phase: GuidePhase,
  view: ViewportSize,
  obstacles: ScreenRect[],
  artwork?: ScreenRect,
): ScreenRect | undefined {
  const size = phase === 'peek'
    ? Math.min(100, Math.max(56, view.width * 0.14))
    : Math.min(112, Math.max(64, view.width * 0.19));
  const height = phase === 'peek' ? size * 0.7 : size;
  const x = view.width - size - 18;
  const candidates = phase === 'peek'
    ? artwork ? [
        { left: artwork.left + artwork.width + 5, top: artwork.top - height * 0.2 },
        { left: artwork.left + artwork.width - size - 5, top: artwork.top - height - 5 },
      ] : []
    : [0.57, 0.38, 0.29, 0.72].map(y => ({ left: x, top: view.height * y - height / 2 }));
  return candidates.map(p => ({ ...p, width: size, height })).find(rect =>
    rect.left >= 12 && rect.top >= 12 && rect.left + size <= view.width - 12
    && rect.top + height <= view.height - 12
    && !obstacles.some(obstacle => overlaps(rect, obstacle, 4)));
}

export function overlaps(a: ScreenRect, b: ScreenRect, padding: number): boolean {
  return a.left < b.left + b.width + padding && a.left + a.width + padding > b.left
    && a.top < b.top + b.height + padding && a.top + a.height + padding > b.top;
}

/** Give a drifting companion room to lag before leaving the edge of the view. */
export function guideFollowSlot(view: ViewportSize, obstacles: ScreenRect[]): ScreenRect | undefined {
  const size = Math.min(112, Math.max(64, view.width * 0.19));
  return [0.81, 0.72, 0.88].flatMap(x => [0.37, 0.50, 0.29, 0.61, 0.72].map(y => ({
    left: view.width * x - size / 2, top: view.height * y - size / 2, width: size, height: size,
  }))).find(rect => rect.left >= 12 && rect.left + size < view.width - 12
    && rect.top >= 12 && rect.top + size < view.height - 12
    && !obstacles.some(obstacle => overlaps(rect, obstacle, 8)));
}


export function guidePresenceSlot(view: ViewportSize, obstacles: ScreenRect[]): ScreenRect | undefined {
  const size = Math.min(104, Math.max(58, view.width * 0.18));
  return [0.79, 0.22, 0.68, 0.32].flatMap(x => [0.62, 0.55, 0.69, 0.46].map(y => ({
    left: view.width * x - size / 2, top: view.height * y - size / 2, width: size, height: size,
  }))).find(rect => rect.left >= 12 && rect.left + size <= view.width - 12
    && rect.top >= 12 && rect.top + size <= view.height - 12
    && !obstacles.some(obstacle => overlaps(rect, obstacle, 8)));
}
