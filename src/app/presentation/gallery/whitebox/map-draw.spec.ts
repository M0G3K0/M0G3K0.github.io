import { describe, expect, it } from 'vitest';
import { mapAriaLabel, mapHeadingAngle } from './map-draw';

describe('map draw', () => {
  it('turns the heading with camera yaw on a map whose +Z points down', () => {
    const heading = (yaw: number) => {
      const angle = mapHeadingAngle(yaw);
      return { x: Math.cos(angle), y: Math.sin(angle) };
    };
    expect(heading(0).x).toBeCloseTo(0, 5);
    expect(heading(0).y).toBeCloseTo(-1, 5);
    expect(heading(Math.PI / 2).x).toBeCloseTo(-1, 5);
    expect(heading(Math.PI / 2).y).toBeCloseTo(0, 5);
    expect(heading(Math.PI).x).toBeCloseTo(0, 5);
    expect(heading(Math.PI).y).toBeCloseTo(1, 5);
    expect(heading(-Math.PI / 2).x).toBeCloseTo(1, 5);
    expect(heading(-Math.PI / 2).y).toBeCloseTo(0, 5);
  });

  it('names the heading, selection ring, and other works only for the clear trial', () => {
    expect(mapAriaLabel(false)).toContain('円は現在地');
    expect(mapAriaLabel(true)).toContain('三角は現在地と向き');
    expect(mapAriaLabel(true)).toContain('輪は選択中の作品');
  });
});
