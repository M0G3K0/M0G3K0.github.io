export type HudTrial = 'current' | 'frame' | 'bracket';

/** 製品プレビュー既定は角括弧。比較用の現行と細枠は debug=1 のときだけ選べる。 */
export function parseHudTrial(debug: boolean, value: string | null): HudTrial {
  if (!debug) return 'bracket';
  if (value === 'current' || value === 'frame' || value === 'bracket') return value;
  return 'bracket';
}

/** 現行は4秒後に全体20%。試作は読めない濃度まで落とさない。 */
export function hudIdleOpacity(trial: HudTrial): number {
  return trial === 'current' ? 0.2 : 0.9;
}

export function hudTrialClass(trial: HudTrial): string {
  if (trial === 'frame') return 'hud-trial-frame';
  if (trial === 'bracket') return 'hud-trial-bracket';
  return '';
}
