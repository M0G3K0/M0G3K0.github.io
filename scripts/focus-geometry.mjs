import * as T from 'three';

// Distance between the two board center-plane segments in the floor plane.
// Each backing can extend 0.032 m behind its face; account for both boards.
export function boardGap(a, aw, b, bw) {
  const ends = (p, w) =>
    [-1, 1].map(
      (s) =>
        new T.Vector2(p.x + (s * Math.cos(p.yaw) * w) / 2, p.z - (s * Math.sin(p.yaw) * w) / 2),
    );
  const [a0, a1] = ends(a, aw),
    [b0, b1] = ends(b, bw);
  const cross = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const ab0 = cross(a0, a1, b0),
    ab1 = cross(a0, a1, b1);
  const ba0 = cross(b0, b1, a0),
    ba1 = cross(b0, b1, a1);
  if (ab0 * ab1 < 0 && ba0 * ba1 < 0) return 0;
  const pointSegment = (p, s, e) => {
    const delta = e.clone().sub(s);
    const t = T.MathUtils.clamp(p.clone().sub(s).dot(delta) / delta.lengthSq(), 0, 1);
    return p.distanceTo(s.clone().addScaledVector(delta, t));
  };
  return Math.max(
    0,
    Math.min(
      pointSegment(a0, b0, b1),
      pointSegment(a1, b0, b1),
      pointSegment(b0, a0, a1),
      pointSegment(b1, a0, a1),
    ) - 0.064,
  );
}

export function contiguousWidth(columns) {
  let longest = 0,
    run = 0;
  for (let x = -4; x <= 4; x++) {
    run = columns.has(x) ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return Math.max(0, longest - 1) / 10;
}
