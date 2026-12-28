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
        expect(result.foregroundMs).toBeGreaterThanOrEqual(30000);
        expect(result.drawCalls).toBe(20);
        expect(result.textures).toBe(8);
        await expect(done).resolves.toMatchObject({ running: false, textures: 8 });
        return;
      }
    }
    throw new Error('計測が完了しませんでした');
  });
});
