export const GUIDE_CUE_DURATION = 1.45;
export const GUIDE_CUE_COOLDOWN = 45;

export type CueContext = 'entry' | 'back' | 'exploration';
export class GuideCue {
  private armedUntil = 0;
  private context: CueContext = 'back';
  private armedAt = 0;
  private nextExploration = 0;
  private resume?: { work: number; until: number };
  private manualUntil = 0;
  private lost = false;
  private leg = 0;
  private lastDirection = 0;
  private sweeps = 0;
  private readonly lastShown = new Map<number, number>();
  active?: { work: number; started: number; duration: number };

  arm(now: number, context: CueContext = 'back'): void {
    this.cancel();
    this.context = context;
    this.armedAt = now;
    this.resume = undefined;
    this.armedUntil = now + 24;
    this.lost = false;
    this.leg = 0;
    this.lastDirection = 0;
    this.sweeps = 0;
  }

  explore(now: number): void {
    if (now >= this.nextExploration && (this.context === 'entry' || !this.armedUntil || now >= this.armedUntil)
      && (!this.resume || now >= this.resume.until)) this.arm(now, 'exploration');
  }

  continuation(now: number): number | undefined {
    return this.resume && now < this.resume.until ? this.resume.work : undefined;
  }

  request(now: number): void { if (!this.active) this.manualUntil = now + 2; }

  observe(now: number, yawDelta: number, hasArtworkInView: boolean): void {
    if (now >= this.armedUntil) return;
    this.lost ||= !hasArtworkInView;
    if ((!this.lost && this.context !== 'exploration') || Math.abs(yawDelta) < 0.001) return;
    if (this.leg * yawDelta < 0) this.leg = 0;
    this.leg += yawDelta;
    const direction = Math.sign(this.leg);
    if (Math.abs(this.leg) < 0.19 || direction === this.lastDirection) return;
    this.sweeps++;
    this.lastDirection = direction;
  }

  ready(now: number, quiet: number): boolean {
    return !this.active && (now < this.manualUntil
      || (now < this.armedUntil && (
        (this.context === 'entry' && quiet >= 7)
        || (this.context === 'back' && this.lost && this.sweeps >= 3 && quiet >= 0.42)
        || (this.context === 'exploration' && this.sweeps >= 4 && now - this.armedAt >= 5 && quiet >= 1.15)
      )));
  }

  available(work: number, now: number): boolean {
    return now - (this.lastShown.get(work) ?? -Infinity) >= GUIDE_CUE_COOLDOWN;
  }

  begin(work: number, now: number, duration = GUIDE_CUE_DURATION, outOfView = false): void {
    this.active = { work, started: now, duration };
    this.resume = outOfView ? { work, until: now + 8 } : undefined;
    this.nextExploration = now + 7;
    this.lastShown.set(work, now);
    this.manualUntil = 0;
    this.armedUntil = 0;
  }

  cancel(): void { this.active = undefined; this.manualUntil = 0; }

  leaveExploration(): void { this.cancel(); this.armedUntil = 0; this.resume = undefined; }

  finishIfDue(now: number): void {
    if (this.active && now - this.active.started >= this.active.duration) this.cancel();
  }
}
