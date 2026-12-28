import { describe, expect, it } from 'vitest';
import {
  canShowPlayAffordance,
  initialVideoUiState,
  isVideoViewing,
  parseVideoTrial,
  reduceVideoUi,
  videoFocusSelector,
  type VideoSyncInput,
} from './video-ui';
import { avoidHudOverlap, fitFacingPlayer, letterbox16x9, rectFromNdcCorners, rectsOverlap } from './video-projection';

const movieReady = (overrides: Partial<VideoSyncInput> = {}): VideoSyncInput => ({
  debug: true,
  trial: 'center',
  selected: true,
  kind: 'movie',
  settled: true,
  workIndex: 5,
  ...overrides,
});

describe('video trial', () => {
  it('keeps the product default when debug is off', () => {
    expect(parseVideoTrial(false, 'center')).toBe('current');
    expect(parseVideoTrial(false, 'nav')).toBe('current');
    expect(parseVideoTrial(true, null)).toBe('current');
    expect(parseVideoTrial(true, 'center')).toBe('center');
    expect(parseVideoTrial(true, 'nav')).toBe('nav');
  });

  it('shows play only after a movie selection settles', () => {
    let state = initialVideoUiState();
    state = reduceVideoUi(state, { type: 'sync', input: movieReady({ settled: false }) });
    expect(state.phase).toBe('approaching');
    expect(canShowPlayAffordance(state)).toBe(false);
    state = reduceVideoUi(state, { type: 'sync', input: movieReady() });
    expect(state.phase).toBe('ready');
    expect(canShowPlayAffordance(state)).toBe(true);
  });

  it('does not offer play for illustrations or the product default', () => {
    let state = reduceVideoUi(initialVideoUiState(), { type: 'sync', input: movieReady({ kind: 'illust' }) });
    expect(canShowPlayAffordance(state)).toBe(false);
    state = reduceVideoUi(initialVideoUiState(), { type: 'sync', input: movieReady({ debug: false, trial: 'center' }) });
    expect(state.phase).toBe('off');
    state = reduceVideoUi(initialVideoUiState(), { type: 'sync', input: movieReady({ trial: 'current' }) });
    expect(state.phase).toBe('off');
  });

  it('opens a facing mock surface and returns to the same ready poster', () => {
    let state = reduceVideoUi(initialVideoUiState(), { type: 'sync', input: movieReady() });
    state = reduceVideoUi(state, { type: 'play' });
    expect(isVideoViewing(state)).toBe(true);
    state = reduceVideoUi(state, { type: 'close' });
    expect(state).toEqual({ phase: 'ready', workIndex: 5 });
    expect(videoFocusSelector(true)).toBe('.video-close');
    expect(videoFocusSelector(false)).toBe('.video-play');
  });

  it('dismisses viewing on back, next, tour, leave, or hide', () => {
    let state = reduceVideoUi(initialVideoUiState(), { type: 'sync', input: movieReady() });
    state = reduceVideoUi(state, { type: 'play' });
    state = reduceVideoUi(state, { type: 'dismiss' });
    expect(state.phase).toBe('idle');
    state = reduceVideoUi(state, { type: 'sync', input: movieReady({ selected: false, settled: false, workIndex: -1, kind: '' }) });
    expect(state.phase).toBe('idle');
  });

  it('keeps a 200px facing surface on a 320-tall landscape viewport and letterboxes 16:9', () => {
    const board = rectFromNdcCorners(
      [{ x: -0.4, y: 0.3 }, { x: 0.4, y: 0.3 }, { x: 0.4, y: -0.3 }, { x: -0.4, y: -0.3 }],
      568,
      320,
    );
    const player = fitFacingPlayer(board, { width: 568, height: 320 });
    expect(player.width).toBeGreaterThanOrEqual(200);
    expect(player.height).toBeGreaterThanOrEqual(200);
    const picture = letterbox16x9(player);
    expect(picture.width / picture.height).toBeCloseTo(16 / 9);
    expect(picture.width).toBeLessThanOrEqual(player.width + 1e-6);
    expect(picture.height).toBeLessThanOrEqual(player.height + 1e-6);
    const title = { left: 16, top: 216, width: 140, height: 36 };
    const index = { left: 568 - 90, top: 258, width: 74, height: 46 };
    const cleared = avoidHudOverlap(player, [title, index], { width: 568, height: 320 });
    expect(cleared.width).toBeGreaterThanOrEqual(200);
    expect(cleared.height).toBeGreaterThanOrEqual(200);
    expect(rectsOverlap(cleared, title)).toBe(false);
    expect(rectsOverlap(cleared, index)).toBe(false);
  });
});
