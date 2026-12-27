import * as T from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';

export const GUIDE = {
  headFaces: 13,
  headHalfSize: [0.84, 0.73, 0.6],
  jawCut: -0.76,
  bodyRadius: 0.31,
  bodyHeight: 0.78,
  bodyY: -0.85,
  eyeY: 0.61,
  browY: 0.49,
  noseY: 0.75,
  eyeSpacing: 0.16,
  eyeRadius: 0.031,
  textureSize: 256,
  floatHeight: 0.65,
  earHeight: 0.32,
  earWidth: 0.4,
  limbLength: 0.1,
  footLength: 0.16,
  tailRadius: 0.15,
  tailSegments: 16,
  tailSides: 6,
  ambient: 1.5,
  directional: 1.6,
} as const;

// A clipped, broad-cheeked twelve-plane solid plus one flat jaw plane.
// This is independent of the preceding octahedron / ring-head studies.
export function createHeadGeometry(): T.BufferGeometry {
  const base = new T.DodecahedronGeometry(1, 0);
  const p = base.getAttribute('position');
  const points: T.Vector3[] = [];
  for (let i = 0; i < p.count; i += 3) {
    const triangle = [0, 1, 2].map((j) => new T.Vector3().fromBufferAttribute(p, i + j));
    for (let j = 0; j < 3; j++) {
      const a = triangle[j],
        b = triangle[(j + 1) % 3];
      if (a.y >= GUIDE.jawCut) points.push(a.clone());
      if ((a.y - GUIDE.jawCut) * (b.y - GUIDE.jawCut) < 0)
        points.push(a.clone().lerp(b, (GUIDE.jawCut - a.y) / (b.y - a.y)));
    }
  }
  base.dispose();
  const geometry = new ConvexGeometry(
    points.map((v) => v.multiply(new T.Vector3(...GUIDE.headHalfSize))),
  );
  const positions = geometry.getAttribute('position'),
    normals: number[] = [],
    uv: number[] = [];
  geometry.clearGroups();
  for (let i = 0; i < positions.count; i++) {
    const v = new T.Vector3().fromBufferAttribute(positions, i);
    const n = new T.Vector3(
      v.x / GUIDE.headHalfSize[0] ** 2,
      v.y / GUIDE.headHalfSize[1] ** 2,
      v.z / GUIDE.headHalfSize[2] ** 2,
    ).normalize();
    normals.push(...n.toArray());
    uv.push(0.5 + v.x / (2 * GUIDE.headHalfSize[0]), 0.5 + v.y / (2 * GUIDE.headHalfSize[1]));
    if (i % 3 === 0) {
      const z = [0, 1, 2].reduce((sum, j) => sum + positions.getZ(i + j), 0);
      geometry.addGroup(i, 3, z > 0 ? 0 : 1);
    }
  }
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.userData = { polygonFaces: 13 };
  return geometry;
}

export function createGuide(): T.Group {
  const root = new T.Group();
  root.name = 'Red panda — rebuilt toy study';
  const material = (color: string, map?: T.Texture) =>
    new T.MeshStandardMaterial({ color, ...(map ? { map } : {}), roughness: 1, metalness: 0 });
  const orange = material('#ef914f'),
    brown = material('#624139');
  const add = (
    name: string,
    g: T.BufferGeometry,
    m: T.Material | T.Material[],
    position: number[],
    scale = [1, 1, 1],
  ) => {
    const mesh = new T.Mesh(g, m);
    mesh.name = name;
    mesh.position.set(...(position as [number, number, number]));
    mesh.scale.set(...(scale as [number, number, number]));
    root.add(mesh);
    return mesh;
  };
  const face = document.createElement('canvas');
  face.width = face.height = GUIDE.textureSize;
  const c = face.getContext('2d')!,
    size = face.width;
  c.fillStyle = '#ef914f';
  c.fillRect(0, 0, size, size);
  const ellipse = (x: number, y: number, rx: number, ry: number, color: string, angle = 0) => {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x * size, y * size, rx * size, ry * size, angle, 0, Math.PI * 2);
    c.fill();
  };
  // One designed lower-face mask, with orange cheek islands, rather than oval stickers.
  c.filter = 'blur(0.5px)';
  c.fillStyle = '#f5d9c7';
  c.beginPath();
  c.moveTo(0.17 * size, 0.64 * size);
  c.bezierCurveTo(0.2 * size, 0.83 * size, 0.3 * size, 0.96 * size, 0.5 * size, 0.95 * size);
  c.bezierCurveTo(0.7 * size, 0.96 * size, 0.8 * size, 0.83 * size, 0.83 * size, 0.64 * size);
  c.bezierCurveTo(0.68 * size, 0.68 * size, 0.65 * size, 0.75 * size, 0.5 * size, 0.73 * size);
  c.bezierCurveTo(0.35 * size, 0.75 * size, 0.32 * size, 0.68 * size, 0.17 * size, 0.64 * size);
  c.fill();
  for (const side of [-1, 1]) {
    ellipse(0.5 + side * 0.21, 0.73, 0.09, 0.072, '#e98242', -side * 0.18);
    // Brows are slanted pale ovals; the distinct dark eyes sit beneath them.
    ellipse(0.5 + side * GUIDE.eyeSpacing, GUIDE.browY, 0.061, 0.035, '#f5d9c7', side * 0.18);
    ellipse(
      0.5 + side * GUIDE.eyeSpacing,
      GUIDE.eyeY,
      GUIDE.eyeRadius,
      0.041,
      '#302724',
      -side * 0.08,
    );
  }
  ellipse(0.5, GUIDE.noseY, 0.026, 0.018, '#302724');
  // A very short quiet mouth, painted flush with the face.
  c.filter = 'none';
  c.strokeStyle = '#302724';
  c.lineWidth = 1.6;
  c.beginPath();
  c.moveTo(0.466 * size, 0.815 * size);
  c.bezierCurveTo(0.48 * size, 0.83 * size, 0.49 * size, 0.83 * size, 0.5 * size, 0.816 * size);
  c.bezierCurveTo(0.51 * size, 0.83 * size, 0.52 * size, 0.83 * size, 0.534 * size, 0.815 * size);
  c.stroke();
  const map = new T.CanvasTexture(face);
  map.colorSpace = T.SRGBColorSpace;
  const head = add('head', createHeadGeometry(), [material('#ffffff', map), orange], [0, 0, 0]);
  head.rotation.z = -0.025;
  // A single pear volume with shoulders hidden inside the head. No torso hem or neck.
  const bodyGeometry = new T.SphereGeometry(1, 6, 4);
  const bp = bodyGeometry.getAttribute('position');
  for (let i = 0; i < bp.count; i++) {
    const taper = 0.86 - 0.14 * bp.getY(i);
    bp.setX(i, bp.getX(i) * taper);
    bp.setZ(i, bp.getZ(i) * taper);
  }
  bodyGeometry.computeVertexNormals();
  add(
    'body',
    bodyGeometry,
    brown,
    [0, GUIDE.bodyY, -0.035],
    [GUIDE.bodyRadius, GUIDE.bodyHeight / 2, 0.23],
  );
  for (const side of [-1, 1]) {
    const arm = add('arm', new T.CapsuleGeometry(0.085, GUIDE.limbLength, 2, 5), brown, [
      side * 0.245,
      -0.9,
      0.005,
    ]);
    arm.rotation.z = -side * 0.28;
    const foot = add('foot', new T.CapsuleGeometry(0.095, GUIDE.footLength * 0.55, 2, 5), brown, [
      side * 0.125,
      -1.23,
      0.06,
    ]);
    foot.rotation.x = 0.42;
    foot.rotation.z = -side * 0.1;
    // Ears are embedded in the skull, rather than floating above its rim.
    const w = GUIDE.earWidth / 2,
      h = GUIDE.earHeight;
    const eg = new T.BufferGeometry();
    eg.setAttribute(
      'position',
      new T.Float32BufferAttribute([-w, 0, 0.08, w, 0, 0.08, 0, h, 0, 0, 0, -0.17], 3),
    );
    eg.setIndex([0, 1, 2, 1, 3, 2, 3, 0, 2, 0, 3, 1]);
    eg.computeVertexNormals();
    eg.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1, 0.5, 0], 2));
    eg.addGroup(0, 3, 0);
    eg.addGroup(3, 9, 1);
    const ec = document.createElement('canvas');
    ec.width = ec.height = 64;
    const e = ec.getContext('2d')!;
    e.fillStyle = '#ef914f';
    e.fillRect(0, 0, 64, 64);
    e.fillStyle = '#f5d9c7';
    e.beginPath();
    e.moveTo(32, 14);
    e.lineTo(15, 50);
    e.lineTo(49, 50);
    e.fill();
    const em = new T.CanvasTexture(ec);
    em.colorSpace = T.SRGBColorSpace;
    const ear = add('ear', eg, [material('#ffffff', em), orange], [side * 0.5, 0.43, -0.04]);
    ear.rotation.z = -side * 0.12;
  }
  const curve = new T.CatmullRomCurve3([
    new T.Vector3(0, -1.09, -0.12),
    new T.Vector3(0.38, -1.27, -0.26),
    new T.Vector3(0.81, -1.14, -0.32),
    new T.Vector3(0.95, -0.72, -0.27),
  ]);
  const tube = new T.TubeGeometry(
    curve,
    GUIDE.tailSegments,
    GUIDE.tailRadius,
    GUIDE.tailSides,
    false,
  );
  const tc = document.createElement('canvas');
  tc.width = 128;
  tc.height = 16;
  const t = tc.getContext('2d')!;
  t.fillStyle = '#624139';
  t.fillRect(0, 0, 128, 16);
  t.fillStyle = '#ef914f';
  for (let i = 1; i < 6; i += 2) t.fillRect((i * 128) / 6, 0, 128 / 6, 16);
  const tm = new T.CanvasTexture(tc);
  tm.colorSpace = T.SRGBColorSpace;
  add('tail', tube, material('#ffffff', tm), [0, 0, 0]);
  const end = curve.getPoint(1);
  add('tail-tip', new T.SphereGeometry(0.15, 6, 4), orange, end.toArray());
  root.updateMatrixWorld(true);
  root.position.y = GUIDE.floatHeight - new T.Box3().setFromObject(root).min.y;
  root.updateMatrixWorld(true);
  const hb = new T.Box3().setFromObject(head),
    bb = hb.clone();
  root.children
    .filter((o) => ['body', 'arm', 'foot'].includes(o.name))
    .forEach((o) => bb.union(new T.Box3().setFromObject(o)));
  root.userData = { parameters: GUIDE, headCount: (bb.max.y - bb.min.y) / (hb.max.y - hb.min.y) };
  return root;
}
