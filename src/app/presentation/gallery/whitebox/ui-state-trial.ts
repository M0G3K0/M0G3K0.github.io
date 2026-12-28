export type UiStateTrial = 'current' | 'clear';
export type BackTrial = 'pull' | 'tone';
export type TourEndTrial = 'last' | 'loop';

/** 統合プレビューは clear。旧 HUD は debug=1&uiState=current で比較。 */
export function parseUiStateTrial(debug: boolean, value: string | null): UiStateTrial {
  return debug && value === 'current' ? 'current' : 'clear';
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
