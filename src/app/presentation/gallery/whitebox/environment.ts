import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { MIST_TRIAL } from './space-trial';
import { CURRENT_WATER, DEPTH_WATER, RIPPLE_WATER, type WaterTrial } from './water-trial';

export type Quality = 'high' | 'standard' | 'low';

// Step 4 検証用の暫定値。初期モードは既存の白箱を維持し、最終決定ではない。
const MODES = {
  light: { background: '#e7eff2', floor: '#e7eff2', particle: '#aab3be', fog: 0.055, ambient: 1.2, directional: 0.6, light: '#ffffff', reflection: 0.24, particles: 0.28 },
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
  private readonly mistFog = new THREE.Fog(this.background, MIST_TRIAL.near, MIST_TRIAL.far);
  private readonly skyMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { zenith: { value: new THREE.Color('#f9fcfd') }, horizon: { value: new THREE.Color('#e7eff2') }, nadir: { value: new THREE.Color('#d0dfe5') } },
    vertexShader: 'varying vec3 skyDirection; void main(){ vec4 world = modelMatrix * vec4(position, 1.0); skyDirection = world.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * world; }',
    fragmentShader: `uniform vec3 zenith; uniform vec3 horizon; uniform vec3 nadir; varying vec3 skyDirection;
      void main(){ float y = normalize(skyDirection).y; vec3 lower = mix(nadir, horizon, smoothstep(-0.7, 0.0, y));
        gl_FragColor = vec4(mix(lower, zenith, smoothstep(0.0, 0.75, y)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  private readonly sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), this.skyMaterial);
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
  private readonly rippleMaterial = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { strength: { value: 0 } },
    vertexShader: 'varying vec2 p; void main(){ p=uv*2.0-1.0; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'varying vec2 p; uniform float strength; void main(){ float r=length(p); float ring=smoothstep(0.72,0.84,r)*(1.0-smoothstep(0.84,1.0,r)); gl_FragColor=vec4(0.58,0.68,0.72,ring*strength); }',
  });
  private readonly ripple = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.rippleMaterial);
  private readonly lastRipplePosition = new THREE.Vector3();
  private rippleAge = 2;
  private rippleInitialized = false;
  private quality: Quality = 'standard';
  private waterTrial: WaterTrial = 'current';
  private readonly reflectorVertex: string;
  private readonly reflectorFragment: string;

  constructor(private readonly scene: THREE.Scene, boards: THREE.Mesh[]) {
    scene.background = this.background;
    scene.fog = this.fog;
    this.sky.renderOrder = -1000;
    this.sky.frustumCulled = false;
    scene.add(this.sky);
    this.floor.rotation.x = this.reflector.rotation.x = -Math.PI / 2;
    this.reflector.position.y = 0.001;
    const reflectorMaterial = this.reflector.material as THREE.ShaderMaterial;
    this.reflectorVertex = reflectorMaterial.vertexShader;
    this.reflectorFragment = reflectorMaterial.fragmentShader;
    this.floorMaterial.customProgramCacheKey = () => `floor-${this.waterTrial}`;
    this.floorMaterial.onBeforeCompile = shader => this.patchFloor(shader);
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
    this.paintShadow(shadowContext, 'current');
    this.shadowTexture = new THREE.CanvasTexture(shadowCanvas);
    this.shadowMaterial = new THREE.MeshBasicMaterial({ map: this.shadowTexture, transparent: true, depthWrite: false, opacity: 0.7 });
    scene.add(this.particles, this.nearParticles, this.mirrored);
    this.ripple.rotation.x = -Math.PI / 2;
    this.ripple.position.y = 0.025;
    scene.add(this.ripple);
    boards.forEach(board => {
      const shadow = new THREE.Mesh(this.shadowGeometry, this.shadowMaterial);
      shadow.scale.set((board.userData['artworkSize']?.width ?? 2) / 2.5, 0.45, 1);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.015;
      scene.add(shadow);
      this.shadows.push(shadow);
      const source = board.material as THREE.MeshBasicMaterial;
      const material = new THREE.MeshBasicMaterial({ map: source.map, side: THREE.DoubleSide, transparent: true, opacity: 0.26, depthWrite: false });
      material.customProgramCacheKey = () => `mirror-${this.waterTrial}`;
      material.onBeforeCompile = shader => this.patchMirror(shader);
      material.stencilWrite = true;
      material.stencilRef = 1;
      material.stencilFunc = THREE.EqualStencilFunc;
      const mirror = new THREE.Mesh(board.geometry, material);
      this.mirrorMaterials.push(material);
      this.mirrors.push(mirror);
      this.mirrored.add(mirror);
    });
    this.setQuality('standard');
    this.setWaterTrial('current');
  }

  setWaterTrial(trial: WaterTrial): void {
    this.waterTrial = trial;
    this.applyReflectorTrial();
    this.floorMaterial.needsUpdate = true;
    this.mirrorMaterials.forEach(material => { material.needsUpdate = true; });
    const shadowCanvas = this.shadowTexture.image as HTMLCanvasElement;
    const shadowContext = shadowCanvas.getContext('2d');
    if (shadowContext) {
      this.paintShadow(shadowContext, trial);
      this.shadowTexture.needsUpdate = true;
    }
    this.shadowMaterial.opacity = trial === 'depth' ? DEPTH_WATER.shadowOpacity : CURRENT_WATER.shadowOpacity;
    const scaleY = trial === 'depth' ? DEPTH_WATER.shadowScaleY : CURRENT_WATER.shadowScaleY;
    this.shadows.forEach(shadow => shadow.scale.setY(scaleY));
  }

  getWaterTrial(): WaterTrial { return this.waterTrial; }

  private applyReflectorTrial(): void {
    const material = this.reflector.material as THREE.ShaderMaterial;
    const wave = this.waterTrial === 'ripple' ? RIPPLE_WATER : CURRENT_WATER;
    const glintFreq = this.waterTrial === 'ripple' ? RIPPLE_WATER.glintFreq : CURRENT_WATER.glintFreq;
    const glintStrength = this.waterTrial === 'depth' ? DEPTH_WATER.glintStrength : CURRENT_WATER.glintStrength;
    const horizontal = this.waterTrial === 'ripple';
    const waveLine = horizontal
      ? `vec4 waveUv = vUv; float y = vUv.y / vUv.w; waveUv.y += (sin(y * ${wave.highFreqA}.0) * ${wave.highAmpY} + sin(y * ${wave.highFreqB}.0) * ${RIPPLE_WATER.highAmpB}) * vUv.w; waveUv.x += sin(y * ${wave.highFreqY}.0) * ${wave.highAmpA} * vUv.w; vec4 base = (texture2DProj(tDiffuse, waveUv) * 2.0 + texture2DProj(tDiffuse, waveUv + vec4(${wave.highBlur} * vUv.w, 0.0, 0.0, 0.0)) + texture2DProj(tDiffuse, waveUv - vec4(${wave.highBlur} * vUv.w, 0.0, 0.0, 0.0))) / 4.0;`
      : `vec4 waveUv = vUv; float y = vUv.y / vUv.w; waveUv.x += (sin(y * ${CURRENT_WATER.highFreqA}.0) * ${CURRENT_WATER.highAmpA} + sin(y * ${CURRENT_WATER.highFreqB}.0) * ${CURRENT_WATER.highAmpB}) * vUv.w; waveUv.y += sin(y * ${CURRENT_WATER.highFreqY}.0) * ${CURRENT_WATER.highAmpY} * vUv.w; vec4 base = (texture2DProj(tDiffuse, waveUv) * 2.0 + texture2DProj(tDiffuse, waveUv + vec4(${CURRENT_WATER.highBlur} * vUv.w, 0.0, 0.0, 0.0)) + texture2DProj(tDiffuse, waveUv - vec4(${CURRENT_WATER.highBlur} * vUv.w, 0.0, 0.0, 0.0))) / 4.0;`;
    const glint = `vec3( ${glintStrength} ) * smoothstep(0.80, 1.0, sin(gl_FragCoord.y * ${glintFreq} + sin(gl_FragCoord.y * 0.025) * 1.4 + sin(gl_FragCoord.x * 0.012) * 0.6))`;
    let vertex = this.reflectorVertex;
    let blend = `mix( color * vec3(0.95, 0.98, 1.0), base.rgb, ${CURRENT_WATER.highMix.toFixed(2)} ) + ${glint}`;
    if (this.waterTrial === 'depth') {
      vertex = vertex.replace('varying vec4 vUv;', 'varying vec4 vUv;\n\t\tvarying vec3 waterWorld;').replace('vUv = textureMatrix * vec4( position, 1.0 );', 'vUv = textureMatrix * vec4( position, 1.0 );\n\t\t\twaterWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz;');
      blend = `mix( mix( color * vec3(${DEPTH_WATER.floorNear.join(', ')}), color * vec3(0.95, 0.98, 1.0), smoothstep(0.18, 1.0, clamp(distance(cameraPosition.xz, waterWorld.xz) / ${DEPTH_WATER.fadeDistance.toFixed(1)}, 0.0, 1.0)) ), base.rgb, mix(${DEPTH_WATER.highMixNear.toFixed(2)}, ${DEPTH_WATER.highMixFar.toFixed(2)}, smoothstep(0.12, 1.0, clamp(distance(cameraPosition.xz, waterWorld.xz) / ${DEPTH_WATER.fadeDistance.toFixed(1)}, 0.0, 1.0))) ) + ${glint}`;
    }
    let fragment = this.reflectorFragment.replace('vec4 base = texture2DProj( tDiffuse, vUv );', waveLine).replace('blendOverlay( base.rgb, color )', blend);
    if (this.waterTrial === 'depth') fragment = fragment.replace('varying vec4 vUv;', 'varying vec4 vUv;\n\t\tvarying vec3 waterWorld;');
    material.vertexShader = vertex;
    material.fragmentShader = fragment;
    material.needsUpdate = true;
  }

  private patchFloor(shader: THREE.WebGLProgramParametersWithUniforms): void {
    const glintFreq = this.waterTrial === 'ripple' ? RIPPLE_WATER.glintFreq : CURRENT_WATER.glintFreq;
    const glintStrength = this.waterTrial === 'depth' ? DEPTH_WATER.glintStrength : CURRENT_WATER.glintStrength;
    const fade = this.waterTrial === 'depth' ? DEPTH_WATER.fadeDistance : CURRENT_WATER.floorFade;
    const near = this.waterTrial === 'depth' ? `vec3(${DEPTH_WATER.floorNear.join(', ')})` : 'vec3(0.92, 0.96, 0.98)';
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 waterWorld;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nwaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 waterWorld;').replace('#include <color_fragment>', `#include <color_fragment>\nfloat waterDistance = clamp(distance(cameraPosition.xz, waterWorld.xz) / ${fade.toFixed(1)}, 0.0, 1.0); float glint = smoothstep(0.80, 1.0, sin(gl_FragCoord.y * ${glintFreq} + sin(gl_FragCoord.y * 0.025) * 1.4 + sin(gl_FragCoord.x * 0.012) * 0.6)); diffuseColor.rgb *= mix(${near}, vec3(1.0), waterDistance); diffuseColor.rgb += vec3(${glintStrength}) * glint * (1.0 - waterDistance);`);
  }

  private patchMirror(shader: THREE.WebGLProgramParametersWithUniforms): void {
    const wave = this.waterTrial === 'ripple' ? RIPPLE_WATER : CURRENT_WATER;
    const blur = this.waterTrial === 'ripple' ? 0.0008 : 0.002;
    const fade = this.waterTrial === 'depth'
      ? `float mirrorDistance = clamp(distance(cameraPosition.xz, waterMirrorWorld.xz) / ${DEPTH_WATER.fadeDistance.toFixed(1)}, 0.0, 1.0); sampledDiffuseColor.a *= mix(${(DEPTH_WATER.mirrorOpacityNear / CURRENT_WATER.mirrorOpacity).toFixed(3)}, ${(DEPTH_WATER.mirrorOpacityFar / CURRENT_WATER.mirrorOpacity).toFixed(3)}, smoothstep(0.08, 1.0, mirrorDistance));`
      : '';
    if (this.waterTrial === 'depth') {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 waterMirrorWorld;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nwaterMirrorWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 waterMirrorWorld;');
    }
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
          #ifdef USE_MAP
            vec2 waterUv = vMapUv;
            waterUv.x += sin(waterUv.y * ${wave.mirrorFreqA}.0 + sin(waterUv.y * 17.0)) * ${wave.mirrorAmpA} + sin(waterUv.y * ${wave.mirrorFreqB}.0) * ${wave.mirrorAmpB};
            waterUv.y = (waterUv.y - 0.5) * 0.84 + 0.5 + sin(waterUv.y * ${wave.mirrorFreqY}.0) * ${wave.mirrorAmpY};
            vec4 sampledDiffuseColor = (texture2D(map, clamp(waterUv, 0.0, 1.0)) * 2.0 + texture2D(map, clamp(waterUv + vec2(${blur}, 0.0), 0.0, 1.0)) + texture2D(map, clamp(waterUv - vec2(${blur}, 0.0), 0.0, 1.0))) / 4.0;
            float feather = smoothstep(0.0, 0.04, vMapUv.x) * smoothstep(0.0, 0.04, 1.0 - vMapUv.x) * smoothstep(0.0, 0.08, vMapUv.y) * smoothstep(0.0, 0.06, 1.0 - vMapUv.y);
            float bands = mix(0.62, 1.0, smoothstep(-0.45, 0.75, sin(vMapUv.y * 230.0 + sin(vMapUv.x * 11.0))));
            sampledDiffuseColor.a *= feather * bands;
            ${fade}
            diffuseColor *= sampledDiffuseColor;
          #endif`);
  }

  private paintShadow(context: CanvasRenderingContext2D, trial: WaterTrial): void {
    context.clearRect(0, 0, 128, 128);
    const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
    if (trial === 'depth') {
      gradient.addColorStop(0, 'rgba(78,98,110,.26)');
      gradient.addColorStop(0.55, 'rgba(78,98,110,.08)');
      gradient.addColorStop(1, 'rgba(80,100,110,0)');
    } else {
      gradient.addColorStop(0, 'rgba(68,88,100,.48)');
      gradient.addColorStop(0.45, 'rgba(68,88,100,.18)');
      gradient.addColorStop(1, 'rgba(80,100,110,0)');
    }
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
  }

  setMistFog(enabled: boolean): void {
    this.scene.fog = enabled ? this.mistFog : this.fog;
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
  update(boards: THREE.Mesh[], camera: THREE.Camera, delta: number): void {
    this.sky.position.copy(camera.position);
    if (!this.rippleInitialized) { this.lastRipplePosition.copy(camera.position); this.rippleInitialized = true; }
    if (Math.hypot(camera.position.x - this.lastRipplePosition.x, camera.position.z - this.lastRipplePosition.z) > 0.8) {
      this.lastRipplePosition.copy(camera.position);
      const ahead = camera.getWorldDirection(new THREE.Vector3());
      ahead.y = 0;
      ahead.normalize();
      this.ripple.position.set(camera.position.x + ahead.x * 2, 0.025, camera.position.z + ahead.z * 2);
      this.rippleAge = 0;
    }
    this.rippleAge = Math.min(2, this.rippleAge + Math.min(delta, 0.05));
    this.ripple.scale.setScalar(0.2 + this.rippleAge * 1.1);
    this.rippleMaterial.uniforms['strength'].value = 0.07 * (1 - this.rippleAge / 2);
    boards.forEach((board, i) => {
      this.shadows[i].visible = board.visible;
      this.shadows[i].position.set(board.position.x, 0.015, board.position.z);
      this.shadows[i].rotation.z = -board.rotation.y;
    });
    if (this.quality === 'standard') boards.forEach((board, i) => {
      const mirror = this.mirrors[i];
      mirror.visible = board.visible;
      mirror.position.set(board.position.x, -board.position.y + 0.35, board.position.z);
      mirror.rotation.set(-board.rotation.x, board.rotation.y, -board.rotation.z);
      mirror.scale.set(1, -1.2, 1);
    });
  }
  dispose(): void {
    this.scene.remove(this.sky);
    this.sky.geometry.dispose();
    this.skyMaterial.dispose();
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
    this.ripple.geometry.dispose();
    this.rippleMaterial.dispose();
    this.mirrorMaterials.forEach(material => material.dispose());
  }
}
