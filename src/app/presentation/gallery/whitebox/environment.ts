import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

export type EnvironmentMode = 'light' | 'dark';
export type Quality = 'high' | 'standard' | 'low';

// Step 4 検証用の暫定値。初期モードは既存の白箱を維持し、最終決定ではない。
const MODES = {
  light: { background: '#eeeeee', floor: '#dedede', particle: '#aab3be', fog: 0.008, ambient: 1.2, directional: 0.6, light: '#ffffff', reflection: 0.5, particles: 0.28 },
  dark: { background: '#080d19', floor: '#101827', particle: '#c5d9f0', fog: 0.012, ambient: 0.38, directional: 0.35, light: '#b8cbed', reflection: 0.5, particles: 0.7 },
} as const;
const COUNTS: Record<Quality, number> = { high: 900, standard: 450, low: 120 };

export function selectQuality(dpr: number, cores: number, memory?: number): Quality {
  if ((memory !== undefined && memory <= 2) || cores <= 2) return 'low';
  if (cores >= 8 && (memory === undefined || memory >= 8) && dpr <= 2) return 'high';
  return 'standard';
}

export class Environment {
  private mode: EnvironmentMode = 'light';
  private readonly background = new THREE.Color(MODES.light.background);
  private readonly fog = new THREE.FogExp2(this.background, MODES.light.fog);
  private readonly floorMaterial = new THREE.MeshBasicMaterial({ color: MODES.light.floor });
  private readonly floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), this.floorMaterial);
  private readonly reflector = new Reflector(new THREE.PlaneGeometry(40, 40), { textureWidth: 1024, textureHeight: 1024, color: MODES.light.floor });
  private readonly ambient = new THREE.AmbientLight(MODES.light.light, MODES.light.ambient);
  private readonly directional = new THREE.DirectionalLight(MODES.light.light, MODES.light.directional);
  private readonly particleMaterial = new THREE.PointsMaterial({ color: MODES.light.particle, size: 0.035, transparent: true, opacity: MODES.light.particles, depthWrite: false });
  private readonly particles: THREE.Points;
  private readonly mirrored = new THREE.Group();
  private readonly mirrors: THREE.Mesh[] = [];
  private readonly mirrorMaterials: THREE.MeshBasicMaterial[] = [];
  private quality: Quality = 'standard';

  constructor(private readonly scene: THREE.Scene, boards: THREE.Mesh[]) {
    scene.background = this.background;
    scene.fog = this.fog;
    this.floor.rotation.x = this.reflector.rotation.x = -Math.PI / 2;
    this.reflector.position.y = 0.001;
    // Reflector の既定の overlay 合成は明るい床で反射が消えるため、床色と反射画像を混ぜる。
    const reflectorMaterial = this.reflector.material as THREE.ShaderMaterial;
    reflectorMaterial.fragmentShader = reflectorMaterial.fragmentShader.replace(
      'blendOverlay( base.rgb, color )', 'mix( color, base.rgb, 0.7 )',
    );
    // 床の範囲だけに鏡像を描き、実際の板による深度遮蔽は維持する。
    this.floorMaterial.stencilWrite = true;
    this.floorMaterial.stencilRef = 1;
    this.floorMaterial.stencilFunc = THREE.AlwaysStencilFunc;
    this.floorMaterial.stencilZPass = THREE.ReplaceStencilOp;
    scene.add(this.floor, this.reflector, this.ambient, this.directional);
    this.directional.position.set(4, 8, 5);
    const values = new Float32Array(COUNTS.high * 3);
    // 固定シードで品質を切り替えても粒子位置が跳ねない。
    let seed = 42;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < values.length; i += 3) {
      values[i] = (random() - 0.5) * 50;
      values[i + 1] = random() * 18 + 0.2;
      values[i + 2] = (random() - 0.5) * 50;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(values, 3));
    this.particles = new THREE.Points(geometry, this.particleMaterial);
    scene.add(this.particles, this.mirrored);
    boards.forEach(board => {
      const source = board.material as THREE.MeshBasicMaterial;
      const material = new THREE.MeshBasicMaterial({ map: source.map, side: THREE.DoubleSide, transparent: true, opacity: MODES.light.reflection, depthWrite: false });
      material.stencilWrite = true;
      material.stencilRef = 1;
      material.stencilFunc = THREE.EqualStencilFunc;
      const mirror = new THREE.Mesh(board.geometry, material);
      this.mirrorMaterials.push(material);
      this.mirrors.push(mirror);
      this.mirrored.add(mirror);
    });
    this.setQuality('standard');
  }

  setMode(mode: EnvironmentMode): void { this.mode = mode; }
  setQuality(quality: Quality): void {
    this.quality = quality;
    this.reflector.visible = quality === 'high';
    this.floor.visible = quality !== 'high';
    this.floorMaterial.depthWrite = quality !== 'standard';
    this.mirrored.visible = quality === 'standard';
    this.particles.geometry.setDrawRange(0, COUNTS[quality]);
  }
  update(delta: number, boards: THREE.Mesh[]): void {
    const target = MODES[this.mode];
    const t = 1 - Math.exp(-Math.min(delta, 0.1) / 0.65);
    this.background.lerp(new THREE.Color(target.background), t);
    this.fog.color.copy(this.background);
    this.fog.density = THREE.MathUtils.lerp(this.fog.density, target.fog, t);
    this.floorMaterial.color.lerp(new THREE.Color(target.floor), t);
    ((this.reflector.material as THREE.ShaderMaterial).uniforms['color'].value as THREE.Color).lerp(new THREE.Color(target.floor), t);
    this.particleMaterial.color.lerp(new THREE.Color(target.particle), t);
    this.particleMaterial.opacity = THREE.MathUtils.lerp(this.particleMaterial.opacity, target.particles, t);
    this.ambient.color.lerp(new THREE.Color(target.light), t);
    this.directional.color.copy(this.ambient.color);
    this.ambient.intensity = THREE.MathUtils.lerp(this.ambient.intensity, target.ambient, t);
    this.directional.intensity = THREE.MathUtils.lerp(this.directional.intensity, target.directional, t);
    this.mirrorMaterials.forEach(material => material.opacity = THREE.MathUtils.lerp(material.opacity, target.reflection, t));
    if (this.quality === 'standard') boards.forEach((board, i) => {
      const mirror = this.mirrors[i];
      mirror.visible = board.visible;
      mirror.position.set(board.position.x, -board.position.y, board.position.z);
      mirror.rotation.set(-board.rotation.x, board.rotation.y, -board.rotation.z);
      mirror.scale.set(1, -1, 1);
    });
  }
  dispose(): void {
    this.floor.geometry.dispose();
    this.floorMaterial.dispose();
    this.reflector.geometry.dispose();
    this.reflector.dispose();
    this.particles.geometry.dispose();
    this.particleMaterial.dispose();
    this.mirrorMaterials.forEach(material => material.dispose());
  }
}
