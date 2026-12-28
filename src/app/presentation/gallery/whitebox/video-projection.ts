export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface HudReserve {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const DEFAULT_RESERVE: HudReserve = { top: 64, right: 16, bottom: 96, left: 16 };

export function hudReserveFor(viewport: ViewportSize): HudReserve {
  if (viewport.height <= 360) return { top: 44, right: 12, bottom: 76, left: 12 };
  if (viewport.width <= 400) return { top: 56, right: 12, bottom: 88, left: 12 };
  return DEFAULT_RESERVE;
}

export function rectFromNdcCorners(
  corners: { x: number; y: number }[],
  viewWidth: number,
  viewHeight: number,
): ScreenRect {
  const xs = corners.map(corner => (corner.x * 0.5 + 0.5) * viewWidth);
  const ys = corners.map(corner => (-corner.y * 0.5 + 0.5) * viewHeight);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 正対プレーヤー面。横320でも 200×200 を確保し、作品名・番号の帯を避ける。 */
export function fitFacingPlayer(
  board: ScreenRect | null,
  viewport: ViewportSize,
  minSize = 200,
  reserve: HudReserve = hudReserveFor(viewport),
): ScreenRect {
  const safeWidth = Math.max(minSize, viewport.width - reserve.left - reserve.right);
  const safeHeight = Math.max(minSize, viewport.height - reserve.top - reserve.bottom);
  const width = Math.min(safeWidth, Math.max(minSize, board?.width ?? safeWidth * 0.72));
  const height = Math.min(safeHeight, Math.max(minSize, board?.height ?? safeHeight * 0.72));
  const preferredLeft = board ? board.left + board.width / 2 - width / 2 : (viewport.width - width) / 2;
  const preferredTop = board ? board.top + board.height / 2 - height / 2 : (viewport.height - height) / 2;
  return {
    left: clamp(preferredLeft, reserve.left, Math.max(reserve.left, viewport.width - reserve.right - width)),
    top: clamp(preferredTop, reserve.top, Math.max(reserve.top, viewport.height - reserve.bottom - height)),
    width,
    height,
  };
}

/** プレーヤー面の中で 16:9 を収め、余りは余白にする。 */
export function letterbox16x9(surface: ScreenRect): ScreenRect {
  const target = 16 / 9;
  const surfaceRatio = surface.width / Math.max(surface.height, 1);
  if (surfaceRatio > target) {
    const width = surface.height * target;
    return {
      left: surface.left + (surface.width - width) / 2,
      top: surface.top,
      width,
      height: surface.height,
    };
  }
  const height = surface.width / target;
  return {
    left: surface.left,
    top: surface.top + (surface.height - height) / 2,
    width: surface.width,
    height,
  };
}

export function rectsOverlap(a: ScreenRect, b: ScreenRect): boolean {
  return a.left < b.left + b.width && a.left + a.width > b.left && a.top < b.top + b.height && a.top + a.height > b.top;
}

/** 作品名・番号と重なるときは、200px を保ったままプレーヤーをずらす。 */
export function avoidHudOverlap(
  player: ScreenRect,
  exclusions: ScreenRect[],
  viewport: ViewportSize,
  minSize = 200,
  gap = 8,
): ScreenRect {
  let next = { ...player };
  for (const zone of exclusions) {
    if (!rectsOverlap(next, zone)) continue;
    if (zone.top + zone.height / 2 >= viewport.height / 2 && zone.left + zone.width / 2 < viewport.width / 2) {
      const left = Math.min(zone.left + zone.width + gap, viewport.width - minSize);
      next = { ...next, left, width: Math.max(minSize, Math.min(next.width, viewport.width - left - gap)) };
    } else if (zone.top + zone.height / 2 >= viewport.height / 2) {
      const right = Math.max(zone.left - gap, minSize);
      next = { ...next, width: Math.max(minSize, Math.min(next.width, right - next.left)) };
    } else if (zone.top < viewport.height / 2 && zone.top + zone.height + gap + next.height <= viewport.height) {
      next = { ...next, top: Math.max(next.top, zone.top + zone.height + gap) };
    }
  }
  next.left = clamp(next.left, 0, Math.max(0, viewport.width - next.width));
  next.top = clamp(next.top, 0, Math.max(0, viewport.height - next.height));
  return next;
}
