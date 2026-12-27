import * as T from 'three';

// Preview units. Head count uses the head itself, excluding ears and tail.
export const GUIDE = {
  headFaces: 14,
  headHalfSize: [0.93, 0.72, 0.62],
  bodyRadius: 0.25,
  bodyHeight: 0.4,
  bodyY: -0.84,
  eyeY: 0.66,
  browY: 0.53,
  noseY: 0.8,
  eyeSpacing: 0.2,
  eyeRadius: 0.025,
  textureSize: 128,
  floatHeight: 0.65,
  earHeight: 0.28,
  earWidth: 0.43,
  limbLength: 0.18,
  footLength: 0.16,
  headTilt: -0.045,
  tailRadius: 0.16,
  tailSegments: 12,
  tailSides: 6,
  ambient: 1.65,
  directional: 0.65,
} as const;

// Truncated octahedron: six square planes and eight hexagonal planes.
// Its octagonal outline keeps full lower cheeks without a pointed chin.
export function createHeadGeometry(): T.BufferGeometry {
  const vertices: T.Vector3[] = [];
  for (let zero = 0; zero < 3; zero++) {
    const axes = [0, 1, 2].filter((a) => a !== zero);
    for (const swap of [false, true])
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          const p = [0, 0, 0];
          p[axes[0]] = a * (swap ? 2 : 1);
          p[axes[1]] = b * (swap ? 1 : 2);
          vertices.push(new T.Vector3(...(p as [number, number, number])));
        }
  }
  const polygons: number[][] = [];
  const plane = (normal: T.Vector3, offset: number) => {
    const face = vertices
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => Math.abs(normal.dot(p) - offset) < 1e-6);
    const center = face
      .reduce((sum, { p }) => sum.add(p), new T.Vector3())
      .divideScalar(face.length);
    const u = face[0].p.clone().sub(center).normalize();
    const v = normal.clone().normalize().cross(u);
    face.sort(
      (a, b) =>
        Math.atan2(a.p.clone().sub(center).dot(v), a.p.clone().sub(center).dot(u)) -
        Math.atan2(b.p.clone().sub(center).dot(v), b.p.clone().sub(center).dot(u)),
    );
    polygons.push(face.map(({ i }) => i));
  };
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [-1, 1]) {
      const n = new T.Vector3();
      n.setComponent(axis, sign);
      plane(n, 2);
    }
  for (const x of [-1, 1])
    for (const y of [-1, 1]) for (const z of [-1, 1]) plane(new T.Vector3(x, y, z), 3);
  const triangles: number[] = [];
  for (const face of polygons) {
    const [a, b, c] = face.map((i) => vertices[i]);
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    const center = face.reduce((sum, i) => sum.add(vertices[i]), new T.Vector3());
    if (normal.dot(center) < 0) face.reverse();
    for (let i = 1; i < face.length - 1; i++) triangles.push(face[0], face[i], face[i + 1]);
  }
  const geometry = new T.BufferGeometry();
  const scaled = vertices.map((p) =>
    p
      .clone()
      .multiplyScalar(0.5)
      .multiply(new T.Vector3(...GUIDE.headHalfSize)),
  );
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      scaled.flatMap((p) => p.toArray()),
      3,
    ),
  );
  geometry.setIndex(triangles);
  // Ellipsoidal smooth normals avoid the triangulation affecting the shading.
  const normals = scaled.map((p) =>
    new T.Vector3(
      p.x / GUIDE.headHalfSize[0] ** 2,
      p.y / GUIDE.headHalfSize[1] ** 2,
      p.z / GUIDE.headHalfSize[2] ** 2,
    ).normalize(),
  );
  geometry.setAttribute(
    'normal',
    new T.Float32BufferAttribute(
      normals.flatMap((p) => p.toArray()),
      3,
    ),
  );
  // Frontal projection preserves the painted shapes on the coarse surface.
  // The rear half uses the plain orange material, so the face never repeats.
  const rawUv = scaled.map((p) => [
    0.5 + p.x / (2 * GUIDE.headHalfSize[0]),
    p.y / (2 * GUIDE.headHalfSize[1]) + 0.5,
  ]);
  const expanded = geometry.toNonIndexed();
  const uv: number[] = [];
  for (let i = 0; i < triangles.length; i += 3) {
    const group = triangles.slice(i, i + 3);
    group.forEach((j) => uv.push(...rawUv[j]));
    expanded.addGroup(i, 3, group.reduce((sum, j) => sum + scaled[j].z, 0) > 0 ? 0 : 1);
  }
  expanded.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  expanded.userData = { polygonFaces: polygons.length, triangles: triangles.length / 3 };
  geometry.dispose();
  return expanded;
}

export function createGuide(): T.Group {
  const root = new T.Group();
  root.name = 'MGK red panda guide';
  const orange = new T.MeshLambertMaterial({ color: '#ef914f' });
  const brown = new T.MeshLambertMaterial({ color: '#624139' });
  const add = (
    geometry: T.BufferGeometry,
    material: T.Material | T.Material[],
    x: number,
    y: number,
    z: number,
  ) => {
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  };
  const canvas = document.createElement('canvas');
  canvas.width = GUIDE.textureSize;
  canvas.height = GUIDE.textureSize;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#ef914f';
  c.fillRect(0, 0, canvas.width, canvas.height);
  const ellipse = (x: number, y: number, rx: number, ry: number, color: string, rotation = 0) => {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(
      x * canvas.width,
      y * canvas.height,
      rx * canvas.width,
      ry * canvas.height,
      rotation,
      0,
      Math.PI * 2,
    );
    c.fill();
  };
  // White cheek stripes follow the sides; they do not form a moustache.
  c.filter = 'blur(0.25px)';
  const cheek = (side: number) => {
    const x = (u: number) => (0.5 + side * (u - 0.5)) * canvas.width;
    const y = (v: number) => v * canvas.height;
    c.fillStyle = '#f5d9c7';
    c.beginPath();
    c.moveTo(x(0.23), y(0.65));
    c.bezierCurveTo(x(0.12), y(0.71), x(0.13), y(0.84), x(0.24), y(0.93));
    c.lineTo(x(0.32), y(0.9));
    c.bezierCurveTo(x(0.25), y(0.81), x(0.24), y(0.73), x(0.27), y(0.67));
    c.closePath();
    c.fill();
  };
  for (const side of [-1, 1]) {
    cheek(side);
    ellipse(0.5 + side * GUIDE.eyeSpacing, GUIDE.browY, 0.047, 0.06, '#f5d9c7', side * 0.1);
  }
  ellipse(0.5, 0.84, 0.105, 0.06, '#f5d9c7');
  c.filter = 'blur(0.15px)';
  for (const side of [-1, 1])
    ellipse(
      0.5 + side * GUIDE.eyeSpacing,
      GUIDE.eyeY,
      GUIDE.eyeRadius,
      0.034,
      '#302724',
      -side * 0.08,
    );
  ellipse(0.5, GUIDE.noseY, 0.022, 0.014, '#302724');
  // A tiny deterministic pigment variation, rather than a glossy material.
  c.filter = 'none';
  c.globalAlpha = 0.012;
  let pigmentSeed = 71839;
  for (let y = 0; y < canvas.height; y++)
    for (let x = 0; x < canvas.width; x++) {
      pigmentSeed ^= pigmentSeed << 13;
      pigmentSeed ^= pigmentSeed >>> 17;
      pigmentSeed ^= pigmentSeed << 5;
      c.fillStyle = (pigmentSeed >>> 0) % 2 === 0 ? '#ffffff' : '#3d2820';
      c.fillRect(x, y, 1, 1);
    }
  c.globalAlpha = 1;
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = T.RepeatWrapping;
  texture.minFilter = texture.magFilter = T.LinearFilter;
  const head = add(
    createHeadGeometry(),
    [new T.MeshLambertMaterial({ map: texture }), orange],
    0,
    0,
    0,
  );
  head.name = 'head';
  head.rotation.z = GUIDE.headTilt;
  const body = add(
    new T.CylinderGeometry(GUIDE.bodyRadius * 0.58, GUIDE.bodyRadius, GUIDE.bodyHeight, 7),
    brown,
    0,
    GUIDE.bodyY,
    -0.06,
  );
  body.name = 'body';
  body.rotation.z = -0.07;
  for (const side of [-1, 1]) {
    const arm = add(
      new T.CylinderGeometry(0.065, 0.065, GUIDE.limbLength, 6),
      brown,
      side * 0.26,
      side < 0 ? -0.8 : -0.83,
      0.015,
    );
    arm.name = 'arm';
    arm.rotation.z = side < 0 ? -0.6 : 0.48;
    arm.rotation.x = side < 0 ? 0.08 : -0.12;
    const foot = add(
      new T.CylinderGeometry(0.066, 0.066, GUIDE.footLength, 6),
      brown,
      side * 0.15,
      side < 0 ? -1.025 : -1.005,
      0.17,
    );
    foot.name = 'foot';
    foot.rotation.x = side < 0 ? 0.95 : 1.12;
    foot.rotation.z = side * 0.12;
    // A single triangular pyramid, with the inner-ear mark painted on its front.
    const w = GUIDE.earWidth / 2,
      h = GUIDE.earHeight;
    const earGeometry = new T.BufferGeometry();
    earGeometry.setAttribute(
      'position',
      new T.Float32BufferAttribute([-w, 0, 0.12, w, 0, 0.12, 0, h, 0, 0, 0, -0.18], 3),
    );
    earGeometry.setIndex([0, 1, 2, 1, 3, 2, 3, 0, 2, 0, 3, 1]);
    earGeometry.computeVertexNormals();
    earGeometry.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1, 0.5, 0], 2));
    earGeometry.clearGroups();
    earGeometry.addGroup(0, 3, 0);
    earGeometry.addGroup(3, 9, 1);
    const ec = document.createElement('canvas');
    ec.width = ec.height = 64;
    const paint = ec.getContext('2d')!;
    paint.fillStyle = '#ef914f';
    paint.fillRect(0, 0, 64, 64);
    paint.filter = 'blur(0.5px)';
    paint.fillStyle = '#f5d9c7';
    paint.beginPath();
    paint.moveTo(32, 15);
    paint.lineTo(13, 51);
    paint.lineTo(51, 51);
    paint.closePath();
    paint.fill();
    const et = new T.CanvasTexture(ec);
    et.colorSpace = T.SRGBColorSpace;
    const ear = add(
      earGeometry,
      [new T.MeshLambertMaterial({ map: et }), orange],
      side * 0.61,
      0.6,
      -0.04,
    );
    ear.name = 'ear';
    ear.rotation.z = -side * 0.12;
  }
  const curve = new T.CatmullRomCurve3([
    new T.Vector3(0, -0.84, -0.12),
    new T.Vector3(0.38, -0.96, -0.33),
    new T.Vector3(0.78, -0.78, -0.4),
    new T.Vector3(0.94, -0.36, -0.4),
  ]);
  const tailGeometry = new T.TubeGeometry(
    curve,
    GUIDE.tailSegments,
    GUIDE.tailRadius,
    GUIDE.tailSides,
    false,
  );
  const positions = tailGeometry.getAttribute('position');
  for (let ring = 0; ring <= GUIDE.tailSegments; ring++) {
    const t = ring / GUIDE.tailSegments,
      center = curve.getPointAt(t),
      radius = 0.14 + Math.sin(t * Math.PI) * 0.025 - 0.05 * t * t;
    for (let j = 0; j <= GUIDE.tailSides; j++) {
      const i = ring * (GUIDE.tailSides + 1) + j;
      const p = new T.Vector3()
        .fromBufferAttribute(positions, i)
        .sub(center)
        .multiplyScalar(radius / GUIDE.tailRadius)
        .add(center);
      positions.setXYZ(i, p.x, p.y, p.z);
    }
  }
  tailGeometry.computeVertexNormals();
  const tc = document.createElement('canvas');
  tc.width = 128;
  tc.height = 16;
  const stripe = tc.getContext('2d')!;
  stripe.fillStyle = '#624139';
  stripe.fillRect(0, 0, 128, 16);
  stripe.filter = 'blur(0.45px)';
  stripe.fillStyle = '#ef914f';
  for (let i = 1; i < 6; i += 2) stripe.fillRect((i * 128) / 6, 0, 128 / 6, 16);
  const tt = new T.CanvasTexture(tc);
  tt.colorSpace = T.SRGBColorSpace;
  const tail = add(tailGeometry, new T.MeshLambertMaterial({ map: tt }), 0, 0, 0);
  tail.name = 'tail';
  const end = curve.getPoint(1);
  const tip = add(new T.SphereGeometry(0.09, 6, 3), orange, end.x, end.y, end.z);
  tip.name = 'tail-tip';
  root.updateMatrixWorld(true);
  root.position.y = GUIDE.floatHeight - new T.Box3().setFromObject(root).min.y;
  root.updateMatrixWorld(true);
  const headBounds = new T.Box3().setFromObject(head);
  const bodyBounds = headBounds.clone();
  root.children
    .filter((o) => ['body', 'arm', 'foot'].includes(o.name))
    .forEach((o) => bodyBounds.union(new T.Box3().setFromObject(o)));
  root.userData = {
    parameters: GUIDE,
    headCount: (bodyBounds.max.y - bodyBounds.min.y) / (headBounds.max.y - headBounds.min.y),
    note: 'Head count excludes ears and tail. Provisional colours.',
  };
  return root;
}
