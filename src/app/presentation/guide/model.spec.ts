import { describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { createGuide, createHeadGeometry } from './model';

describe('guide shape', () => {
  it('has thirteen outward polygon planes and a closed surface', () => {
    const geometry = createHeadGeometry();
    const p = geometry.getAttribute('position');
    const planes: T.Vector3[] = [];
    const edges = new Map<string, number>();
    const key = (v: T.Vector3) =>
      v
        .toArray()
        .map((x) => x.toFixed(5))
        .join(',');
    for (let i = 0; i < p.count; i += 3) {
      const triangle = [0, 1, 2].map((j) => new T.Vector3().fromBufferAttribute(p, i + j));
      const [a, b, c] = triangle;
      const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      expect(normal.dot(a)).toBeGreaterThan(0);
      if (!planes.some((p) => p.distanceTo(normal) < 1e-4)) planes.push(normal);
      for (let j = 0; j < 3; j++) {
        const edge = [key(triangle[j]), key(triangle[(j + 1) % 3])].sort().join('|');
        edges.set(edge, (edges.get(edge) ?? 0) + 1);
      }
    }
    expect(planes.length).toBe(13);
    expect([...edges.values()].every((count) => count === 2)).toBe(true);
    geometry.dispose();
  });

  it('keeps smooth shared normals across triangulation and texture seams', () => {
    const geometry = createHeadGeometry();
    const p = geometry.getAttribute('position'),
      normals = geometry.getAttribute('normal');
    const shared = new Map<string, T.Vector3>();
    for (let i = 0; i < p.count; i++) {
      const key = [p.getX(i), p.getY(i), p.getZ(i)].join(',');
      const n = new T.Vector3().fromBufferAttribute(normals, i);
      expect(n.length()).toBeCloseTo(1, 5);
      if (shared.has(key)) expect(n.distanceTo(shared.get(key)!)).toBeLessThan(1e-6);
      shared.set(key, n);
    }
    geometry.dispose();
  });

  it('measures 1.6–1.8 heads excluding ears and tail', () => {
    const context = Object.fromEntries(
      [
        'fillRect',
        'beginPath',
        'ellipse',
        'fill',
        'moveTo',
        'lineTo',
        'closePath',
        'bezierCurveTo',
        'stroke',
      ].map((name) => [name, () => {}]),
    );
    const mock = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(context as unknown as CanvasRenderingContext2D);
    try {
      const guide = createGuide();
      expect(guide.userData['headCount']).toBeGreaterThanOrEqual(1.6);
      expect(guide.userData['headCount']).toBeLessThanOrEqual(1.8);
      const bounds = new T.Box3().setFromObject(guide);
      expect(bounds.min.y).toBeGreaterThan(0.5);
    } finally {
      mock.mockRestore();
    }
  });
});
