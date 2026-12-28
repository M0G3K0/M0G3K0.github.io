import { describe, expect, it } from 'vitest';
import { PerfMeter } from './perf-meter';

describe('perf meter', () => {
  it('ignores hidden time and the frames right after resume, and reports mean/median/p95', async () => {
    const meter = new PerfMeter();
    const done = meter.start(30000);
    let now = 0;
    meter.sample({ now, hidden: false, drawCalls: 10, textures: 4 });
    for (let i = 0; i < 10; i++) {
      now += 16;
      meter.sample({ now, hidden: false, drawCalls: 12, textures: 5 });
    }
    now += 16;
    meter.sample({ now, hidden: true, drawCalls: 12, textures: 5 });
    now += 5000;
    meter.sample({ now, hidden: true, drawCalls: 12, textures: 5 });
    now += 16;
    meter.sample({ now, hidden: false, drawCalls: 12, textures: 5 });
    now += 16;
    meter.sample({ now, hidden: false, drawCalls: 12, textures: 5 });
    const mid = meter.snapshot();
    expect(mid.excludedHidden).toBeGreaterThan(0);
    expect(mid.excludedResume).toBeGreaterThan(0);
    expect(mid.frames).toBe(10);
    expect(mid.meanFps).toBeGreaterThan(50);
    expect(mid.medianFps).toBeGreaterThan(50);
    expect(mid.p95FrameMs).toBeGreaterThan(0);
    expect(mid.textures).toBe(5);
    expect(mid.note).toContain('概算');

    while (meter.snapshot().running) {
      now += 16;
      const result = meter.sample({ now, hidden: false, drawCalls: 20, textures: 8 });
      if (result && !result.running) {
        expect(result.failed).toBe(false);
        expect(result.foregroundMs).toBeGreaterThanOrEqual(30000);
        expect(result.wallMs).toBeGreaterThanOrEqual(result.foregroundMs);
        expect(result.drawCalls).toBe(20);
        expect(result.textures).toBe(8);
        await expect(done).resolves.toMatchObject({ running: false, failed: false, textures: 8 });
        return;
      }
    }
    throw new Error('計測が完了しませんでした');
  });

  it('keeps a visible 1.2s stall in the sample, foreground total, and p95', async () => {
    const meter = new PerfMeter();
    const done = meter.start(30000);
    let now = 0;
    meter.sample({ now, hidden: false, drawCalls: 8, textures: 3 });
    now += 16;
    meter.sample({ now, hidden: false, drawCalls: 8, textures: 3 });
    now += 1200;
    meter.sample({ now, hidden: false, drawCalls: 9, textures: 3 });
    const mid = meter.snapshot();
    expect(mid.stallFrames).toBe(1);
    expect(mid.stallMs).toBe(1200);
    expect(mid.frames).toBe(2);
    expect(mid.p95FrameMs).toBe(1200);
    expect(mid.foregroundMs).toBe(1216);

    while (meter.snapshot().running) {
      now += 16;
      const result = meter.sample({ now, hidden: false, drawCalls: 9, textures: 3 });
      if (result && !result.running) {
        expect(result.stallFrames).toBe(1);
        expect(result.p95FrameMs).toBeGreaterThanOrEqual(16);
        expect(result.failed).toBe(false);
        await expect(done).resolves.toMatchObject({ stallFrames: 1, failed: false });
        return;
      }
    }
    throw new Error('stall を含む計測が完了しませんでした');
  });

  it('excludes a hidden interval with zero samples and still counts a visible long frame', async () => {
    const meter = new PerfMeter();
    const done = meter.start(30000);
    let now = 0;
    meter.sample({ now, hidden: false, drawCalls: 4, textures: 2 });
    now += 16;
    meter.sample({ now, hidden: false, drawCalls: 4, textures: 2 });
    now += 8;
    meter.noteVisibility(true, now);
    now += 5000;
    meter.noteVisibility(false, now);
    now += 16;
    meter.sample({ now, hidden: false, drawCalls: 4, textures: 2 });
    const afterResume = meter.snapshot();
    expect(afterResume.excludedHidden).toBeGreaterThan(0);
    expect(afterResume.excludedResume).toBeGreaterThan(0);
    expect(afterResume.stallFrames).toBe(0);
    expect(afterResume.frames).toBe(1);
    expect(afterResume.foregroundMs).toBe(16);

    now += 800;
    meter.sample({ now, hidden: false, drawCalls: 5, textures: 2 });
    now += 1200;
    meter.sample({ now, hidden: false, drawCalls: 5, textures: 2 });
    const mid = meter.snapshot();
    expect(mid.stallFrames).toBe(1);
    expect(mid.stallMs).toBe(1200);
    expect(mid.p95FrameMs).toBe(1200);
    expect(mid.frames).toBe(3);

    while (meter.snapshot().running) {
      now += 16;
      const result = meter.sample({ now, hidden: false, drawCalls: 5, textures: 2 });
      if (result && !result.running) {
        expect(result.failed).toBe(false);
        expect(result.stallFrames).toBe(1);
        await expect(done).resolves.toMatchObject({ stallFrames: 1, failed: false });
        return;
      }
    }
    throw new Error('hidden 区間のあと計測が完了しませんでした');
  });

  it('settles the previous promise on restart, cancel, and does not leave it pending', async () => {
    const meter = new PerfMeter();
    const first = meter.start(30000);
    meter.sample({ now: 0, hidden: false, drawCalls: 1, textures: 1 });
    const second = meter.start(30000);
    await expect(first).resolves.toMatchObject({ failed: true, failReason: 'restarted', running: false });
    meter.sample({ now: 10, hidden: false, drawCalls: 1, textures: 1 });
    const cancelled = meter.cancel('disposed');
    expect(cancelled?.failed).toBe(true);
    expect(cancelled?.failReason).toBe('disposed');
    await expect(second).resolves.toMatchObject({ failed: true, failReason: 'disposed' });
  });

  it('records near-second gaps and callback timings without excluding visible intervals', async () => {
    const meter = new PerfMeter();
    const done = meter.start(30000, 10);
    meter.sample({ now: 20, hidden: false, drawCalls: 4, textures: 2, callbackMs: 8 });
    meter.sample({ now: 1010, hidden: false, drawCalls: 4, textures: 2, callbackMs: 900 });
    meter.sample({ now: 2011, hidden: false, drawCalls: 4, textures: 2, callbackMs: 7 });
    const result = meter.cancel()!;
    expect(result).toMatchObject({ foregroundMs: 1991, frames: 2, stallFrames: 1, p95FrameMs: 1001 });
    expect(result.frameDiagnostics).toMatchObject({
      intervalCounts: { '900–1100': 2 },
      longIntervals: [
        { endMs: 1000, gapMs: 990, previousCallbackMs: 8, callbackMs: 900 },
        { endMs: 2001, gapMs: 1001, previousCallbackMs: 900, callbackMs: 7 },
      ],
      callbackP95Ms: 900,
    });
    await done;
    meter.start();
    expect(meter.snapshot().frameDiagnostics).toBeUndefined();
  });

  it('caps stored long intervals, preserving counts and excluding the same hidden time as before', () => {
    const meter = new PerfMeter();
    meter.start(70000, 0);
    const sample = (now: number) => meter.sample({ now, hidden: false, drawCalls: 0, textures: 0 });
    sample(0);
    meter.noteVisibility(true, 2);
    meter.noteVisibility(false, 5000);
    sample(5016);
    for (let i = 1; i <= 66; i++) sample(5016 + i * 1000);
    const result = meter.cancel()!;
    expect(result.stallFrames).toBe(66);
    expect(result.frameDiagnostics?.longIntervals).toHaveLength(64);
    expect(result.frameDiagnostics?.omittedLongIntervals).toBe(2);
    expect(result.frameDiagnostics?.intervalCounts['900–1100']).toBe(66);
  });
});
