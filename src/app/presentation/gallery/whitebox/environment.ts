import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

export type Quality = 'high' | 'standard' | 'low';

// Step 4 検証用の暫定値。初期モードは既存の白箱を維持し、最終決定ではない。
const MODES = {
  light: { background: '#e7eff2', floor: '#e7eff2', particle: '#aab3be', fog: 0.025, ambient: 1.2, directional: 0.6, light: '#ffffff', reflection: 0.24, particles: 0.28 },
} as const;
const COUNTS: Record<Quality, number> = { high: 900, standard: 450, low: 120 };

export function selectQuality(dpr: number, cores: number, memory?: number): Quality {
  if ((memory !== undefined && memory <= 2) || cores <= 2) return 'low';
  if (cores >= 8 && (memory === undefined || memory >= 8) && dpr <= 2) return 'high';
  return 'standard';
}

export class Environment {
  private readonly background = new THREE.Color(MODES.light.background);
  private readonly fog = new THREE.FogExp2(this.background, MODES.light.fog);
  private readonly floorMaterial = new THREE.MeshBasicMaterial({ color: MODES.light.floor });
  private readonly floor = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), this.floorMaterial);
  private readonly reflector = new Reflector(new THREE.PlaneGeometry(1200, 1200), { textureWidth: 1024, textureHeight: 1024, color: MODES.light.floor });
  private readonly ambient = new THREE.AmbientLight(MODES.light.light, MODES.light.ambient);
  private readonly directional = new THREE.DirectionalLight(MODES.light.light, MODES.light.directional);
  private readonly particleMaterial = new THREE.PointsMaterial({ color: MODES.light.particle, size: 0.035, transparent: true, opacity: MODES.light.particles, depthWrite: false });
  private readonly particles: THREE.Points;
  private readonly nearMaterial = new THREE.PointsMaterial({ color: '#ffffff', size: 0.045, transparent: true, opacity: 0.35, depthWrite: false });
  private readonly nearParticles: THREE.Points;
  private readonly shadowGeometry = new THREE.PlaneGeometry(3, 2);
  private readonly shadowMaterial: THREE.MeshBasicMaterial;
  private readonly shadowTexture: THREE.CanvasTexture;
  private readonly shadows: THREE.Mesh[] = [];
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
      'blendOverlay( base.rgb, color )', 'mix( color, (base.rgb + texture2DProj(tDiffuse, vUv + vec4(0.0015 * vUv.w, 0.0, 0.0, 0.0)).rgb + texture2DProj(tDiffuse, vUv - vec4(0.0015 * vUv.w, 0.0, 0.0, 0.0)).rgb) / 3.0, 0.45 )',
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
    const nearGeometry = new THREE.BufferGeometry();
    const nearValues = new Float32Array(150 * 3);
    for (let i = 0; i < nearValues.length; i += 3) {
      nearValues[i] = (random() - 0.5) * 20;
      nearValues[i + 1] = random() * 7 + 0.1;
      nearValues[i + 2] = -random() * 60;
    }
    nearGeometry.setAttribute('position', new THREE.BufferAttribute(nearValues, 3));
    this.nearParticles = new THREE.Points(nearGeometry, this.nearMaterial);
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = shadowCanvas.height = 128;
    const shadowContext = shadowCanvas.getContext('2d')!;
    const gradient = shadowContext.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(80,100,110,.32)');
    gradient.addColorStop(1, 'rgba(80,100,110,0)');
    shadowContext.fillStyle = gradient;
    shadowContext.fillRect(0, 0, 128, 128);
    this.shadowTexture = new THREE.CanvasTexture(shadowCanvas);
    this.shadowMaterial = new THREE.MeshBasicMaterial({ map: this.shadowTexture, transparent: true, depthWrite: false, opacity: 0.5 });
    scene.add(this.particles, this.nearParticles, this.mirrored);
    boards.forEach(board => {
      const shadow = new THREE.Mesh(this.shadowGeometry, this.shadowMaterial);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.015;
      scene.add(shadow);
      this.shadows.push(shadow);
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

  setQuality(quality: Quality): void {
    this.quality = quality;
    this.reflector.visible = quality === 'high';
    this.floor.visible = quality !== 'high';
    this.floorMaterial.depthWrite = quality !== 'standard';
    this.mirrored.visible = quality === 'standard';
    this.particles.geometry.setDrawRange(0, COUNTS[quality]);
    this.nearParticles.geometry.setDrawRange(0, quality === 'high' ? 150 : quality === 'standard' ? 80 : 25);
  }
  update(boards: THREE.Mesh[]): void {
    boards.forEach((board, i) => {
      this.shadows[i].visible = board.visible;
      this.shadows[i].position.set(board.position.x, 0.015, board.position.z);
      this.shadows[i].rotation.z = -board.rotation.y;
    });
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
    this.nearParticles.geometry.dispose();
    this.nearMaterial.dispose();
    this.shadowGeometry.dispose();
    this.shadowMaterial.dispose();
    this.shadowTexture.dispose();
    this.mirrorMaterials.forEach(material => material.dispose());
  }
}
