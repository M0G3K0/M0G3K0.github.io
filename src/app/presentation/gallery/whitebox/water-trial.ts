export type WaterTrial = 'current' | 'ripple' | 'depth';

/** 現行の波。比較の基準値で、製品既定のまま残す。 */
export const CURRENT_WATER = {
  highFreqA: 180,
  highFreqB: 351,
  highFreqY: 145,
  highAmpA: 0.0045,
  highAmpB: 0.002,
  highAmpY: 0.002,
  highBlur: 0.0015,
  highMix: 0.4,
  glintFreq: 0.18,
  glintStrength: 0.013,
  mirrorFreqA: 140,
  mirrorFreqB: 337,
  mirrorFreqY: 165,
  mirrorAmpA: 0.024,
  mirrorAmpB: 0.008,
  mirrorAmpY: 0.004,
  mirrorOpacity: 0.26,
  shadowOpacity: 0.7,
  shadowScaleY: 0.45,
  floorFade: 65,
} as const;

/** 試作: さざ波。周波数を上げ、振幅と横ずれを下げる。床色・影・反射量は現行のまま。 */
export const RIPPLE_WATER = {
  highFreqA: 520,
  highFreqB: 910,
  highFreqY: 640,
  highAmpA: 0.00055,
  highAmpB: 0.00025,
  highAmpY: 0.0011,
  highBlur: 0.0006,
  glintFreq: 0.46,
  mirrorFreqA: 420,
  mirrorFreqB: 780,
  mirrorFreqY: 480,
  mirrorAmpA: 0.006,
  mirrorAmpB: 0.002,
  mirrorAmpY: 0.0015,
} as const;

/** 試作: 奥行き。波の数値は現行のまま、反射・影・床色の距離変化だけ変える。 */
export const DEPTH_WATER = {
  highMixNear: 0.42,
  highMixFar: 0.08,
  fadeDistance: 28,
  floorNear: [0.84, 0.9, 0.95] as const,
  mirrorOpacityNear: 0.22,
  mirrorOpacityFar: 0.04,
  shadowOpacity: 0.32,
  shadowScaleY: 0.62,
  glintStrength: 0.008,
} as const;

export function parseWaterTrial(debug: boolean, value: string | null): WaterTrial {
  if (!debug) return 'current';
  if (value === 'ripple' || value === 'depth') return value;
  return 'current';
}

export function reflectionMix(trial: WaterTrial, distance: number): number {
  if (trial !== 'depth') return CURRENT_WATER.highMix;
  const t = Math.min(1, Math.max(0, distance / DEPTH_WATER.fadeDistance));
  const fade = t * t * (3 - 2 * t);
  return DEPTH_WATER.highMixNear + (DEPTH_WATER.highMixFar - DEPTH_WATER.highMixNear) * fade;
}

export function mirrorOpacity(trial: WaterTrial, distance: number): number {
  if (trial !== 'depth') return CURRENT_WATER.mirrorOpacity;
  const t = Math.min(1, Math.max(0, distance / DEPTH_WATER.fadeDistance));
  const fade = t * t * (3 - 2 * t);
  return DEPTH_WATER.mirrorOpacityNear + (DEPTH_WATER.mirrorOpacityFar - DEPTH_WATER.mirrorOpacityNear) * fade;
}
