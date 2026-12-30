import { describe, expect, it } from 'vitest';
import { guideFollowSlot, guidePresenceEnabled, guidePresenceSlot, guideReviewDelay, guideSlot } from './guide-review-placement';

describe('red panda review', () => {
  it('requires both explicit debug and one of the three review values', () => {
    for (const [query, expected] of [
      ['guideReview=4', null], ['debug=1', null], ['debug=1&guideReview=0', null],
      ['debug=1&guideReview=off', 0], ['debug=1&guideReview=4', 4], ['debug=1&guideReview=10', 10],
    ] as const) expect(guideReviewDelay(new URLSearchParams(query))).toBe(expected);
  });

  it('prefers the right side and checks adjacent artwork as well as the focused picture', () => {
    const view = { width: 1280, height: 720 };
    const art = { left: 320, top: 160, width: 470, height: 420 };
    const right = guideSlot('peek', view, [art], art)!;
    expect(right.left).toBeGreaterThan(art.left + art.width);
    const above = guideSlot('peek', view, [art, right], art)!;
    expect(above.top + above.height).toBeLessThan(art.top);
    expect(guideSlot('peek', view, [art, right, above], art)).toBeUndefined();
  });

  it('skips a peek when the side is too narrow and HUD covers the top candidate', () => {
    const art = { left: 25, top: 240, width: 270, height: 200 };
    const hud = { left: 205, top: 160, width: 103, height: 80 };
    expect(guideSlot('peek', { width: 320, height: 693 }, [art, hud], art)).toBeUndefined();
  });

  it('will not target a blocked follow position', () => {
    const view = { width: 320, height: 693 };
    const initial = guideFollowSlot(view, [])!;
    const alternate = guideFollowSlot(view, [initial])!;
    expect(alternate.top).not.toBe(initial.top);
    expect(guideFollowSlot(view, [{ left: 0, top: 0, ...view }])).toBeUndefined();
  });

  it('restricts the presence comparison to explicitly enabled world following', () => {
    const query = 'guidePresence=1&guideMotion=world&guideFollow=continuous&guideReview=4';
    expect(guidePresenceEnabled(new URLSearchParams(query))).toBe(false);
    expect(guidePresenceEnabled(new URLSearchParams(query + '&debug=1'))).toBe(true);
  });

  it('selects a low screen slot and avoids both edges and obstructed space', () => {
    const view = { width: 320, height: 693 };
    const right = guidePresenceSlot(view, [])!;
    expect(right.top).toBeGreaterThan(view.height / 2);
    const left = guidePresenceSlot(view, [{ left: 160, top: 0, width: 160, height: 693 }])!;
    expect(left.left + left.width).toBeLessThan(160);
    expect(guidePresenceSlot(view, [{ left: 0, top: 0, ...view }])).toBeUndefined();
  });
});
