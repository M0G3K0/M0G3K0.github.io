export type UiStateTrial = 'current' | 'clear';
export type BackTrial = 'pull' | 'tone';
export type TourEndTrial = 'last' | 'loop';

/** 製品プレビューは現行のまま。比較試作は debug=1 のときだけ選べる。 */
export function parseUiStateTrial(debug: boolean, value: string | null): UiStateTrial {
  if (!debug) return 'current';
  return value === 'clear' ? 'clear' : 'current';
}

/** clear 試作の BACK。既定は引き、tone は周辺の見え方だけを比べる。 */
export function parseBackTrial(debug: boolean, uiState: UiStateTrial, value: string | null): BackTrial {
  if (!debug || uiState !== 'clear') return 'pull';
  return value === 'tone' ? 'tone' : 'pull';
}

/** clear 試作のツアー終端。last は最終作品、loop は開始作の直前で1周停止。 */
export function parseTourEndTrial(debug: boolean, uiState: UiStateTrial, value: string | null): TourEndTrial {
  if (!debug || uiState !== 'clear') return 'last';
  return value === 'loop' ? 'loop' : 'last';
}

export function parseZoomHint(debug: boolean, uiState: UiStateTrial, value: string | null): boolean {
  return debug && uiState === 'clear' && value === '1';
}
