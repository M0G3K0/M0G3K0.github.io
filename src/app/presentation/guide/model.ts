import * as T from 'three';

// Shape parameters. Dimensions are arbitrary preview units, not gallery metres.
export const GUIDE = {
  headFaces: 12, headRadius: 1, headScale: [1.05, 0.85, 0.72],
  bodyRadius: 0.25, bodyHeight: 0.38, eyeY: 0.64, browY: 0.46,
  eyeSpacing: 0.20, eyeRadius: 0.022, textureSize: 128,
  floatHeight: 0.65, earHeight: 0.40, limbLength: 0.22,
  tailRadius: 0.16, tailSegments: 12, tailSides: 6,
} as const;

export function createGuide(): T.Group {
  const root = new T.Group(); root.name = 'MGK red panda guide';
  const orange = new T.MeshLambertMaterial({ color: '#ef914f' });
  const brown = new T.MeshLambertMaterial({ color: '#624139' });
  const cream = new T.MeshLambertMaterial({ color: '#f5d9c7' });
  const add = (g: T.BufferGeometry, m: T.Material, x: number, y: number, z: number) => {
    const mesh = new T.Mesh(g, m); mesh.position.set(x, y, z); root.add(mesh); return mesh;
  };
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = GUIDE.textureSize;
  const c = canvas.getContext('2d')!; c.fillStyle = '#ef914f'; c.fillRect(0, 0, 128, 128);
  const ellipse = (x: number, y: number, rx: number, ry: number, color: string) => {
    c.fillStyle = color; c.beginPath(); c.ellipse(x * 128, y * 128, rx * 128, ry * 128, 0, 0, Math.PI * 2); c.fill();
  };
  c.filter = 'blur(0.65px)';
  for (const side of [-1, 1]) {
    ellipse(0.5 + side * 0.29, 0.73, 0.12, 0.18, '#f5d9c7');
    ellipse(0.5 + side * GUIDE.eyeSpacing, GUIDE.browY, 0.055, 0.038, '#f5d9c7');
  }
  ellipse(0.5, 0.86, 0.14, 0.09, '#f5d9c7');
  c.filter = 'blur(0.4px)';
  for (const side of [-1, 1]) ellipse(0.5 + side * GUIDE.eyeSpacing, GUIDE.eyeY, GUIDE.eyeRadius, 0.026, '#302724');
  ellipse(0.5, 0.85, 0.024, 0.017, '#302724');
  const texture = new T.CanvasTexture(canvas); texture.colorSpace = T.SRGBColorSpace;
  texture.minFilter = T.LinearFilter; texture.magFilter = T.LinearFilter;
  const headGeometry = new T.DodecahedronGeometry(GUIDE.headRadius, 0);
  const positions = headGeometry.getAttribute('position'), normals = headGeometry.getAttribute('normal'), uv = headGeometry.getAttribute('uv');
  for (let i = 0; i < positions.count; i++) {
    const p = new T.Vector3().fromBufferAttribute(positions, i);
    const normal = p.clone().normalize(); normals.setXYZ(i, normal.x, normal.y, normal.z);
    uv.setXY(i, p.x / 2 + 0.5, p.y / 2 + 0.5);
  }
  const headMaterial = new T.MeshLambertMaterial({ map: texture });
  headMaterial.onBeforeCompile = shader => {
    shader.uniforms['furColor'] = { value: new T.Color('#ef914f') };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float headDepth;').replace('#include <begin_vertex>', '#include <begin_vertex>\nheadDepth = position.z;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float headDepth; uniform vec3 furColor;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(furColor, diffuseColor.rgb, smoothstep(0.0, 0.35, headDepth));');
  };
  const head = add(headGeometry, headMaterial, 0, 0, 0);
  head.scale.set(...GUIDE.headScale); head.name = '12-face head / painted brows and eyes';
  add(new T.CylinderGeometry(GUIDE.bodyRadius * 0.8, GUIDE.bodyRadius, GUIDE.bodyHeight, 7), brown, 0, -0.98, -0.03);
  for (const side of [-1, 1]) {
    const arm = add(new T.CylinderGeometry(0.075, 0.075, GUIDE.limbLength, 6), brown, side * 0.30, -0.97, 0.01); arm.rotation.z = side * 0.24;
    add(new T.CylinderGeometry(0.075, 0.075, 0.16, 6), brown, side * 0.13, -1.23, 0.03);
    const ear = add(new T.ConeGeometry(0.22, GUIDE.earHeight, 3), orange, side * 0.69, 0.73, -0.01); ear.rotation.z = -side * 0.2;
    const inner = add(new T.ConeGeometry(0.13, GUIDE.earHeight * 0.65, 3), cream, side * 0.69, 0.74, 0.07); inner.rotation.z = -side * 0.2;
  }
  const curve = new T.CatmullRomCurve3([new T.Vector3(0,-1.0,-0.2),new T.Vector3(0.42,-0.95,-0.46),new T.Vector3(0.77,-0.65,-0.60),new T.Vector3(0.82,-0.24,-0.66)]);
  const tail = new T.TubeGeometry(curve, GUIDE.tailSegments, GUIDE.tailRadius, GUIDE.tailSides, false);
  tail.clearGroups(); const perSegment = GUIDE.tailSides * 6;
  for(let i=0;i<GUIDE.tailSegments;i++) tail.addGroup(i*perSegment,perSegment,Math.floor(i/2)%2);
  const tailMesh = new T.Mesh(tail,[brown,orange]); root.add(tailMesh); tailMesh.name='striped curved cylinder tail';
  root.position.y = 1.31 + GUIDE.floatHeight;
  root.userData = { parameters: GUIDE, note: '12 pentagonal head faces, triangulated for rendering; smooth radial normals; provisional colours' };
  return root;
}
