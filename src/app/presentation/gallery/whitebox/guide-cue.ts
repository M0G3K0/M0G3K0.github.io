export const GUIDE_CUE_DURATION = 1.45;
export const GUIDE_CUE_COOLDOWN = 45;

export class GuideCue {
  private armedUntil = 0;
  private manualUntil = 0;
  private lost = false;
  private leg = 0;
  private lastDirection = 0;
  private sweeps = 0;
  private readonly lastShown = new Map<number, number>();
  active?: { work: number; started: number };

  arm(now: number): void {
    this.cancel();
    this.armedUntil = now + 24;
    this.lost = false;
    this.leg = 0;
    this.lastDirection = 0;
    this.sweeps = 0;
  }

  request(now: number): void { if (!this.active) this.manualUntil = now + 2; }

  observe(now: number, yawDelta: number, hasArtworkInView: boolean): void {
    if (now >= this.armedUntil) return;
    this.lost ||= !hasArtworkInView;
    if (!this.lost || Math.abs(yawDelta) < 0.001) return;
    if (this.leg * yawDelta < 0) this.leg = 0;
    this.leg += yawDelta;
    const direction = Math.sign(this.leg);
    if (Math.abs(this.leg) < 0.19 || direction === this.lastDirection) return;
    this.sweeps++;
    this.lastDirection = direction;
  }

  ready(now: number, quiet: number): boolean {
    return !this.active && (now < this.manualUntil
      || (now < this.armedUntil && this.lost && this.sweeps >= 3 && quiet >= 0.42));
  }

  available(work: number, now: number): boolean {
    return now - (this.lastShown.get(work) ?? -Infinity) >= GUIDE_CUE_COOLDOWN;
  }

  begin(work: number, now: number): void {
    this.active = { work, started: now };
    this.lastShown.set(work, now);
    this.manualUntil = 0;
    this.armedUntil = 0;
  }

  cancel(): void { this.active = undefined; this.manualUntil = 0; }

  leaveExploration(): void { this.cancel(); this.armedUntil = 0; }

  finishIfDue(now: number): void {
    if (this.active && now - this.active.started >= GUIDE_CUE_DURATION) this.cancel();
  }
}
