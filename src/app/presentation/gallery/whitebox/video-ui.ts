export type VideoTrial = 'current' | 'center' | 'nav';
export type VideoPhase = 'off' | 'idle' | 'approaching' | 'ready' | 'viewing';

export interface VideoUiState {
  phase: VideoPhase;
  workIndex: number;
}

export interface VideoSyncInput {
  debug: boolean;
  trial: VideoTrial;
  selected: boolean;
  kind: string;
  settled: boolean;
  workIndex: number;
}

export type VideoUiEvent =
  | { type: 'sync'; input: VideoSyncInput }
  | { type: 'play' }
  | { type: 'close' }
  | { type: 'dismiss' };

/** 製品既定では動画UI試作を出さない。 */
export function parseVideoTrial(debug: boolean, value: string | null): VideoTrial {
  if (!debug) return 'current';
  if (value === 'center' || value === 'nav') return value;
  return 'current';
}

export function initialVideoUiState(): VideoUiState {
  return { phase: 'off', workIndex: -1 };
}

function idleState(trialActive: boolean): VideoUiState {
  return { phase: trialActive ? 'idle' : 'off', workIndex: -1 };
}

/** 選択と再生を分け、iframe を後から挿せる単一の正対表示用状態機械。 */
export function reduceVideoUi(state: VideoUiState, event: VideoUiEvent): VideoUiState {
  if (event.type === 'play') {
    return state.phase === 'ready' ? { phase: 'viewing', workIndex: state.workIndex } : state;
  }
  if (event.type === 'close') {
    return state.phase === 'viewing' ? { phase: 'ready', workIndex: state.workIndex } : state;
  }
  if (event.type === 'dismiss') {
    return state.phase === 'off' ? state : idleState(true);
  }

  const { debug, trial, selected, kind, settled, workIndex } = event.input;
  const trialActive = debug && trial !== 'current';
  if (!trialActive) return initialVideoUiState();
  if (!selected || kind !== 'movie' || workIndex < 0) return idleState(true);

  if (state.phase === 'viewing' && state.workIndex === workIndex && settled) {
    return state;
  }
  if (!settled) return { phase: 'approaching', workIndex };
  return { phase: 'ready', workIndex };
}

export function canShowPlayAffordance(state: VideoUiState): boolean {
  return state.phase === 'ready';
}

export function isVideoViewing(state: VideoUiState): boolean {
  return state.phase === 'viewing';
}

/** 視聴面を開いたら閉じるへ、閉じたら再生操作へ focus を戻す。 */
export function videoFocusSelector(viewing: boolean): '.video-close' | '.video-play' {
  return viewing ? '.video-close' : '.video-play';
}

/** 試作 mock は静止ポスターか無地だけ。外部動画・音源は扱わない。 */
export const VIDEO_MOCK_NOTE = 'MOCK · 非再生 · 実再生未検証';
