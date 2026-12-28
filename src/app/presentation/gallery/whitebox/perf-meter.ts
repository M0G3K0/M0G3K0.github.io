export interface PerfSample {
  now: number;
  hidden: boolean;
  drawCalls: number;
  textures: number;
}

export interface PerfSnapshot {
  running: boolean;
  failed: boolean;
  failReason: string | null;
  durationMs: number;
  foregroundMs: number;
  wallMs: number;
  frames: number;
  stallFrames: number;
  stallMs: number;
  excludedHidden: number;
  excludedResume: number;
  meanFps: number | null;
  medianFps: number | null;
  p95FrameMs: number | null;
  drawCalls: number | null;
  textures: number | null;
  note: string;
}

const RESUME_SKIP_MS = 750;
const STALL_MS = 1000;

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** 0.5秒の瞬間FPSは使わない。可視中の stall も母数と p95 に含める。 */
export class PerfMeter {
  private running = false;
  private started = false;
  private startedAt = 0;
  private durationMs = 30000;
  private lastNow: number | null = null;
  private lastHidden = false;
  private resumeUntil = 0;
  private foregroundMs = 0;
  private frames = 0;
  private stallFrames = 0;
  private stallMs = 0;
  private excludedHidden = 0;
  private excludedResume = 0;
  private readonly frameMs: number[] = [];
  private lastDrawCalls = 0;
  private lastTextures = 0;
  private failed = false;
  private failReason: string | null = null;
  private resolve?: (snapshot: PerfSnapshot) => void;

  start(durationMs = 30000): Promise<PerfSnapshot> {
    if (this.resolve) this.settle(true, 'restarted');
    this.running = true;
    this.started = false;
    this.startedAt = 0;
    this.durationMs = Math.max(30000, durationMs);
    this.lastNow = null;
    this.lastHidden = false;
    this.resumeUntil = 0;
    this.foregroundMs = 0;
    this.frames = 0;
    this.stallFrames = 0;
    this.stallMs = 0;
    this.excludedHidden = 0;
    this.excludedResume = 0;
    this.frameMs.length = 0;
    this.lastDrawCalls = 0;
    this.lastTextures = 0;
    this.failed = false;
    this.failReason = null;
    return new Promise(resolve => { this.resolve = resolve; });
  }

  cancel(reason = 'cancelled'): PerfSnapshot | null {
    if (!this.running && !this.resolve) return null;
    return this.settle(true, reason);
  }

  sample(sample: PerfSample): PerfSnapshot | null {
    if (!this.running) return null;
    if (!this.started) {
      this.started = true;
      this.startedAt = sample.now;
    }
    const hidden = sample.hidden;
    if (this.lastHidden && !hidden) this.resumeUntil = sample.now + RESUME_SKIP_MS;
    this.lastHidden = hidden;

    if (this.lastNow !== null) {
      const delta = sample.now - this.lastNow;
      if (hidden) this.excludedHidden += 1;
      else if (sample.now < this.resumeUntil) this.excludedResume += 1;
      else if (delta > 0) {
        this.frameMs.push(delta);
        this.frames += 1;
        this.foregroundMs += delta;
        this.lastDrawCalls = sample.drawCalls;
        this.lastTextures = sample.textures;
        if (delta >= STALL_MS) {
          this.stallFrames += 1;
          this.stallMs += delta;
        }
      }
    }
    this.lastNow = sample.now;

    if (this.foregroundMs >= this.durationMs) return this.settle(false, null);
    return this.snapshot(true);
  }

  snapshot(running = this.running): PerfSnapshot {
    const sorted = [...this.frameMs].sort((a, b) => a - b);
    const meanFrame = this.frameMs.length ? this.frameMs.reduce((sum, value) => sum + value, 0) / this.frameMs.length : 0;
    const medianFrame = median(this.frameMs);
    const wallMs = this.started && this.lastNow !== null ? Math.max(0, this.lastNow - this.startedAt) : 0;
    return {
      running,
      failed: this.failed,
      failReason: this.failReason,
      durationMs: this.durationMs,
      foregroundMs: this.foregroundMs,
      wallMs,
      frames: this.frames,
      stallFrames: this.stallFrames,
      stallMs: this.stallMs,
      excludedHidden: this.excludedHidden,
      excludedResume: this.excludedResume,
      meanFps: meanFrame ? 1000 / meanFrame : null,
      medianFps: medianFrame ? 1000 / medianFrame : null,
      p95FrameMs: sorted.length ? percentile(sorted, 95) : null,
      drawCalls: this.frames ? this.lastDrawCalls : null,
      textures: this.frames ? this.lastTextures : null,
      note: '可視中の1秒以上の stall は除外しない。hidden と復帰直後だけ除外する。renderer.info.memory.textures は個数。画像容量は RGBA8 mip 概算であり GPU 実測ではない。',
    };
  }

  private settle(failed: boolean, reason: string | null): PerfSnapshot {
    this.running = false;
    this.failed = failed;
    this.failReason = reason;
    const result = this.snapshot(false);
    this.resolve?.(result);
    this.resolve = undefined;
    return result;
  }
}
