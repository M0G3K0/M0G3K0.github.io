import { describe, expect, it } from 'vitest';
import { mapAriaLabel, mapHeadingAngle } from './map-draw';

describe('map draw', () => {
  it('turns the heading with camera yaw on a map whose +Z points down', () => {
    expect(mapHeadingAngle(0)).toBeCloseTo(Math.PI / 2, 5);
    expect(mapHeadingAngle(Math.PI / 2)).toBeCloseTo(Math.PI, 5);
    expect(mapHeadingAngle(Math.PI)).toBeCloseTo(-Math.PI / 2, 5);
    expect(mapHeadingAngle(-Math.PI / 2)).toBeCloseTo(0, 5);
  });

  it('names the heading, selection ring, and other works only for the clear trial', () => {
    expect(mapAriaLabel(false)).toContain('円は現在地');
    expect(mapAriaLabel(true)).toContain('三角は現在地と向き');
    expect(mapAriaLabel(true)).toContain('輪は選択中の作品');
  });
});
