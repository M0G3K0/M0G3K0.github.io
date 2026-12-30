export type WaterTrial = 'current' | 'ripple' | 'depth' | 'floor';
export type WaterMotion = 'still' | 'drift' | 'swell' | 'swell-refined' | 'swell-visible' | 'swell-continuous';
export type WaterLook = 'ghost' | 'melt' | 'soft' | 'wash' | 'contact';
export type DustTrial = 'current' | 'nearoff' | 'off' | 'modest';
export type WalkRippleTrial = 'current' | 'modest';

/** 現行の波。比較の基準値。製品プレビュー既定は floor。 */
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
  fadeStartHigh: 0.12,
  fadeStartMirror: 0.08,
  fadeStartFloor: 0.18,
  floorNear: [0.84, 0.9, 0.95] as const,
  floorFar: [0.95, 0.98, 1.0] as const,
  mirrorOpacityNear: 0.22,
  mirrorOpacityFar: 0.04,
  shadowOpacity: 0.32,
  shadowScaleY: 0.62,
  glintStrength: 0.008,
} as const;

/**
 * 試作: 細波と床。さざ波の細かさを土台に、淡い青灰の床、距離で霧へ消える反射、柔らかい影を足す。
 * 採用値ではない。
 */
export const FLOOR_WATER = {
  highFreqA: 680,
  highFreqB: 1040,
  highFreqY: 760,
  highAmpA: 0.00068,
  highAmpB: 0.00022,
  highAmpY: 0.00082,
  highBlur: 0.0068,
  highBlurV: 0.012,
  highMixNear: 0.49,
  highMixFar: 0.09,
  fadeDistance: 40,
  fadeStartHigh: 0.20,
  fadeStartMirror: 0.16,
  fadeStartFloor: 0.22,
  floorNear: [0.74, 0.81, 0.86] as const,
  floorFar: [0.97, 0.985, 0.995] as const,
  mirrorOpacityNear: 0.36,
  mirrorOpacityFar: 0.06,
  shadowOpacity: 0.34,
  shadowScaleY: 0.56,
  glintFreq: 1.35,
  glintStrength: 0.009,
  mirrorFreqA: 430,
  mirrorFreqB: 790,
  mirrorFreqY: 520,
  mirrorAmpA: 0.0024,
  mirrorAmpB: 0.0008,
  mirrorAmpY: 0.0012,
  mirrorBlur: 0.016,
  reflectionChroma: 0.78,
} as const;

/** 比較用の旧歩行波紋。通常視角ではほぼ見えない現行値。 */
export const CURRENT_WALK_RIPPLE = {
  spawnDistance: 0.8,
  ahead: 2,
  life: 2,
  startScale: 0.2,
  expand: 1.1,
  alpha: 0.07,
  rings: 1,
} as const;

/** 歩行速度。波紋の先端が、歩いているあいだに見える床へ届くかの計算に使う。 */
export const WALK_SPEED = 2.8;

/**
 * 試作の歩行波紋。足元近くから出し、通常視角で見える床まで広げる。
 * 入口高 1.65m、PC 垂直半画角 27°、既定俯角約 3.7° では、見える床はおよそ 2.8m 先から。
 * 速度 2.8m/s では、拡大が遅いと先端がカメラに追い越され、視野の外に残る。
 */
/** シェーダの有効帯の中心。名目半径 r=1 では alpha が 0 になる。 */
export const FLOOR_RIPPLE_BAND = 0.69;

export const FLOOR_WALK_RIPPLE = {
  spawnDistance: 0.9,
  ahead: 2.8,
  life: 1.7,
  startScale: 2.2,
  expand: 4.6,
  alpha: 0.26,
  fadeIn: 0.16,
  rings: 4,
  color: [0.50, 0.58, 0.64] as const,
  band: [0.655, 0.675, 0.705, 0.725] as const,
} as const;

/** 歩行波紋の控えめ比較。元の FLOOR_WALK_RIPPLE は残す。採用値ではない。 */
export const MODEST_WALK_RIPPLE = {
  spawnDistance: 1.05,
  ahead: 2.4,
  life: 1.15,
  startScale: 1.35,
  expand: 2.8,
  alpha: 0.11,
  fadeIn: 0.22,
  rings: 2,
  color: [0.50, 0.58, 0.64] as const,
  band: [0.674, 0.684, 0.696, 0.706] as const,
} as const;

/** 水面の陰影比較で使う、同時に一つだけの柔らかい歩行波紋。 */
export const SWELL_WALK_RIPPLE = {
  ...MODEST_WALK_RIPPLE,
  spawnDistance: 1.25,
  alpha: 0.075,
  rings: 1,
  band: [0.66, 0.683, 0.695, 0.72] as const,
} as const;

/** 詳細・次へ・床クリックなどの自動移動では歩行波紋を出さない。ツアーは従来どおり移動量で出す。 */
export function shouldSpawnFloorRipple(touring: boolean, transitioning: boolean): boolean {
  return touring || !transitioning;
}

/** 比較用。製品既定は静止のまま。採用値ではない。 */
export const FLOOR_DRIFT = {
  periodX: 13,
  periodZ: 17,
  periodD: 19,
  periodBreath: 15,
  lattice: 0.62,
  ampX: 0.0046,
  ampY: 0.0032,
  sheen: 0.034,
  floorBreath: 0.018,
  nearAtten: 1,
  farAtten: 0.22,
  breathMin: 0.92,
  breathAmp: 0.08,
} as const;

export function parseWaterTrial(debug: boolean, value: string | null): WaterTrial {
  if (!debug) return 'floor';
  if (value === 'current' || value === 'ripple' || value === 'depth' || value === 'floor') return value;
  return 'floor';
}

export function parseWaterMotion(debug: boolean, value: string | null): WaterMotion {
  if (!debug) return 'still';
  return value === 'drift' || value === 'swell' || value === 'swell-refined' || value === 'swell-visible' || value === 'swell-continuous' ? value : 'still';
}

/** 縦に溶ける反射。追加の render pass は使わない。採用値ではない。 */
export const FLOOR_MELT = {
  highSoft: 0.0016,
  mirrorSoft: 0.0022,
  fadeStart: 0.02,
  fadeEnd: 0.40,
  keepNear: 0.22,
  mirrorKeepFar: 0.08,
} as const;

/** 遠景だけを残す控えめ案。完全なしとの比較用。 */
export const DUST_MODEST = {
  size: 0.022,
  opacity: 0.1,
} as const;

/**
 * melt を土台にした水面比較。単一サンプルのまま、下端と遠景を連続で溶かし、
 * 横方向の不規則な変位で矩形の輪郭を崩す。採用値ではない。
 */
export const FLOOR_WASH = {
  ampX: 0.0054,
  ampY: 0.00135,
  freqA: 2.15,
  freqB: 1.37,
  freqC: 3.41,
  freqD: 0.83,
  freqE: 0.61,
  freqF: 4.07,
  keepAway: 0.08,
  keepContact: 0.92,
  fadeStart: 0.28,
  contactFadeStart: 0.48,
  reachScale: 0.70,
  reachPad: 0.42,
  farStart: 0.38,
  farEnd: 0.94,
  keepFar: 0.14,
  mirrorKeepFar: 0.02,
  mirrorFadeEnd: 0.98,
} as const;

export function parseWaterLook(debug: boolean, value: string | null): WaterLook {
  if (debug && (value === 'ghost' || value === 'melt' || value === 'soft' || value === 'wash')) return value;
  return 'contact';
}

export function parseWalkRippleTrial(debug: boolean, value: string | null): WalkRippleTrial {
  return debug && value === 'current' ? 'current' : 'modest';
}

export function floorWalkRipple(trial: WalkRippleTrial) {
  return trial === 'modest' ? MODEST_WALK_RIPPLE : FLOOR_WALK_RIPPLE;
}

export function parseDustTrial(debug: boolean, value: string | null): DustTrial {
  if (debug && (value === 'current' || value === 'nearoff' || value === 'modest')) return value;
  return 'off';
}

export function usesMeltLook(look: WaterLook): boolean {
  return look === 'soft' || usesSingleSampleLook(look);
}

export function usesWashLook(look: WaterLook): boolean {
  return look === 'wash' || look === 'contact';
}

export function usesSingleSampleLook(look: WaterLook): boolean {
  return look === 'melt' || usesWashLook(look);
}

export function floorDriftPhase(timeSec: number): { x: number; z: number; d: number; breath: number } {
  const t = Math.max(0, timeSec);
  const tau = Math.PI * 2;
  const breathWave = 0.5 + 0.5 * Math.sin(t * (tau / FLOOR_DRIFT.periodBreath));
  return {
    x: t * (tau / FLOOR_DRIFT.periodX),
    z: t * (tau / FLOOR_DRIFT.periodZ),
    d: t * (tau / FLOOR_DRIFT.periodD),
    breath: FLOOR_DRIFT.breathMin + FLOOR_DRIFT.breathAmp * breathWave,
  };
}

export function floorDriftAttenuation(distance: number, fadeDistance = 40): number {
  const t = Math.min(1, Math.max(0, distance / fadeDistance));
  return FLOOR_DRIFT.nearAtten + (FLOOR_DRIFT.farAtten - FLOOR_DRIFT.nearAtten) * t;
}

export function usesFineWaves(trial: WaterTrial): boolean {
  return trial === 'ripple' || trial === 'floor';
}

export function usesFloorDepth(trial: WaterTrial): boolean {
  return trial === 'depth' || trial === 'floor';
}

export function fadeAmount(distance: number, fadeDistance: number, start: number): number {
  const t = Math.min(1, Math.max(0, distance / fadeDistance));
  if (t <= start) return 0;
  if (t >= 1) return 1;
  const u = (t - start) / (1 - start);
  return u * u * (3 - 2 * u);
}

function depthSpec(trial: WaterTrial) {
  return trial === 'floor' ? FLOOR_WATER : DEPTH_WATER;
}

export function reflectionMix(trial: WaterTrial, distance: number): number {
  if (!usesFloorDepth(trial)) return CURRENT_WATER.highMix;
  const spec = depthSpec(trial);
  const fade = fadeAmount(distance, spec.fadeDistance, spec.fadeStartHigh);
  return spec.highMixNear + (spec.highMixFar - spec.highMixNear) * fade;
}

export function mirrorOpacity(trial: WaterTrial, distance: number): number {
  if (!usesFloorDepth(trial)) return CURRENT_WATER.mirrorOpacity;
  const spec = depthSpec(trial);
  const fade = fadeAmount(distance, spec.fadeDistance, spec.fadeStartMirror);
  return spec.mirrorOpacityNear + (spec.mirrorOpacityFar - spec.mirrorOpacityNear) * fade;
}

export function floorTint(trial: WaterTrial, distance: number): readonly [number, number, number] {
  if (!usesFloorDepth(trial)) return [0.92, 0.96, 0.98];
  const spec = depthSpec(trial);
  const fade = fadeAmount(distance, spec.fadeDistance, spec.fadeStartFloor);
  return [
    spec.floorNear[0] + (spec.floorFar[0] - spec.floorNear[0]) * fade,
    spec.floorNear[1] + (spec.floorFar[1] - spec.floorNear[1]) * fade,
    spec.floorNear[2] + (spec.floorFar[2] - spec.floorNear[2]) * fade,
  ];
}

export function walkRippleRadius(trial: WaterTrial, age: number): number {
  const spec = trial === 'floor' ? FLOOR_WALK_RIPPLE : CURRENT_WALK_RIPPLE;
  const clamped = Math.min(spec.life, Math.max(0, age));
  return spec.startScale + clamped * spec.expand;
}

/** 目に見える帯の半径。床試作では名目半径ではなく有効帯を使う。 */
export function walkRippleBandRadius(trial: WaterTrial, age: number): number {
  const radius = walkRippleRadius(trial, age);
  return trial === 'floor' ? radius * FLOOR_RIPPLE_BAND : radius;
}

/** 歩行中のカメラから見た、波紋の先端までの距離。停止中は speed に 0 を渡す。 */
export function walkRippleLead(trial: WaterTrial, age: number, speed = WALK_SPEED): number {
  const spec = trial === 'floor' ? FLOOR_WALK_RIPPLE : CURRENT_WALK_RIPPLE;
  return spec.ahead - speed * Math.max(0, age) + walkRippleBandRadius(trial, age);
}
