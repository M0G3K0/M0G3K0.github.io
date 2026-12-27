export const PROXIMITY_FADE = {
  start: 1.75,
  full: 0.55,
  minOpacity: 0.15,
  hitThrough: 0.92,
} as const;

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Unfocused boards fade toward 15% as the camera closes inside the start distance. */
export function proximityOpacity(distance: number, focused: boolean): number {
  if (focused || distance >= PROXIMITY_FADE.start) return 1;
  if (distance <= PROXIMITY_FADE.full) return PROXIMITY_FADE.minOpacity;
  const t = (PROXIMITY_FADE.start - distance) / (PROXIMITY_FADE.start - PROXIMITY_FADE.full);
  return 1 - (1 - PROXIMITY_FADE.minOpacity) * smooth(Math.min(1, Math.max(0, t)));
}

export function hitsThrough(opacity: number): boolean {
  return opacity < PROXIMITY_FADE.hitThrough;
}
