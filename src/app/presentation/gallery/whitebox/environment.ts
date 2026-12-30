import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { boardDimensions } from './board-dimensions';
import { MIST_TRIAL } from './space-trial';
import {
  CURRENT_WALK_RIPPLE,
  CURRENT_WATER,
  DEPTH_WATER,
  DUST_MODEST,
  FLOOR_DRIFT,
  FLOOR_MELT,
  SWELL_WALK_RIPPLE,
  FLOOR_WALK_RIPPLE,
  FLOOR_WASH,
  FLOOR_WATER,
  RIPPLE_WATER,
  floorDriftPhase,
  floorWalkRipple,
  shouldSpawnFloorRipple,
  usesFineWaves,
  usesFloorDepth,
  usesMeltLook,
  usesSingleSampleLook,
  usesWashLook,
  type DustTrial,
  type WalkRippleTrial,
  type WaterLook,
  type WaterMotion,
  type WaterTrial,
} from './water-trial';

export type Quality = 'high' | 'standard' | 'low';

// Step 4 検証用の暫定値。初期モードは既存の白箱を維持し、最終決定ではない。
const MODES = {
  light: { background: '#e7eff2', floor: '#e7eff2', particle: '#aab3be', fog: 0.055, ambient: 1.2, directional: 0.6, light: '#ffffff', reflection: 0.24, particles: 0.28 },
} as const;
// Two differently scaled, rotated fields give a drifting surface normal without
// sampling the reflection again. Different advection prevents a shared loop.
const SURFACE_SWELL_GLSL = `
  float swellHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  // Analytic derivative of quintic interpolation in one value-noise cell.
  vec2 swellGradient(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f*f*f*(f*(6.0*f - 15.0) + 10.0);
    vec2 d = 30.0*f*f*(f - 1.0)*(f - 1.0);
    float a = swellHash(i);
    float b = swellHash(i + vec2(1.0, 0.0));
    float c = swellHash(i + vec2(0.0, 1.0));
    float e = swellHash(i + vec2(1.0, 1.0));
    return d * vec2(mix(b-a, e-c, u.y), mix(c-a, e-b, u.x));
  }

  float crossRipple(vec2 p, float t) {
    vec2 q = p * vec2(0.40, 5.4) + vec2(0.13, -0.82) * t;
    vec2 i = floor(q);
    vec2 f = smoothstep(0.0, 1.0, fract(q));
    return mix(mix(swellHash(i), swellHash(i + vec2(1,0)), f.x),
               mix(swellHash(i + vec2(0,1)), swellHash(i + vec2(1,1)), f.x), f.y);
  }

  vec3 crossRippleLight(vec2 p, float t, float distanceXZ) {
    float light = (crossRipple(p, t) - 0.5) * 0.022;
    return vec3(light * (1.0 - smoothstep(4.0, 17.0, distanceXZ)));
  }

  vec3 swellLight(vec2 p, float t, float distanceXZ) {
    mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
    vec2 broadScale = vec2(0.46, 1.04);
    vec2 fineScale = vec2(0.80, 1.58);
    vec2 broad = broadScale * swellGradient(p*broadScale + t*vec2(0.11, 0.29));
    vec2 fine = transpose(turn) * (fineScale * swellGradient(fineScale*(turn*p) - t*vec2(0.19, 0.24) + 17.0));
    vec2 slope = broad + 0.24 * fine;
    vec3 normal = normalize(vec3(-0.20*slope.x, 1.0, -0.20*slope.y));
    vec3 skyLight = vec3(-0.25, 0.78, -0.57);
    float shade = clamp(dot(normal, skyLight) - skyLight.y, -0.19, 0.19);
    float sheen = 0.005 * smoothstep(0.06, 0.17, shade);
    float attenuation = 1.0 - smoothstep(5.0, 21.0, distanceXZ);
    return vec3(0.91, 0.97, 1.0) * ((0.25 * shade + sheen) * attenuation);
  }
`;

const CONTINUOUS_REFLECTION_Y = 0.72;

const COUNTS: Record<Quality, number> = { high: 900, standard: 450, low: 120 };

export function selectQuality(dpr: number, cores: number, memory?: number): Quality {
  if ((memory !== undefined && memory <= 2) || cores <= 2) return 'low';
  if (cores >= 8 && (memory === undefined || memory >= 8) && dpr <= 2) return 'high';
  return 'standard';
}

function depthWater(trial: WaterTrial) {
  return trial === 'floor' ? FLOOR_WATER : DEPTH_WATER;
}

function floorReflectorBase(look: WaterLook): string {
  if (usesSingleSampleLook(look)) return 'texture2DProj(tDiffuse, waveUv)';
  if (look === 'soft') {
    const near = FLOOR_MELT.highSoft.toFixed(4);
    const mid = (FLOOR_MELT.highSoft * 1.4).toFixed(4);
    const far = (FLOOR_MELT.highSoft * 2.2).toFixed(4);
    return `(texture2DProj(tDiffuse, waveUv) * 2.0 + texture2DProj(tDiffuse, waveUv + vec4(${near} * vUv.w, 0.0, 0.0, 0.0)) + texture2DProj(tDiffuse, waveUv - vec4(${near} * vUv.w, 0.0, 0.0, 0.0)) + texture2DProj(tDiffuse, waveUv + vec4(0.0, ${mid} * vUv.w, 0.0, 0.0)) + texture2DProj(tDiffuse, waveUv - vec4(0.0, ${mid} * vUv.w, 0.0, 0.0)) + texture2DProj(tDiffuse, waveUv + vec4(0.0, ${far} * vUv.w, 0.0, 0.0)) + texture2DProj(tDiffuse, waveUv - vec4(0.0, ${far} * vUv.w, 0.0, 0.0))) / 8.0`;
  }
  const taps = [1, 2.2, 3.6];
  const vertical = taps.map(scale => {
    const offset = (FLOOR_WATER.highBlurV * scale).toFixed(4);
    return `texture2DProj(tDiffuse, waveUv + vec4(0.0, ${offset} * vUv.w, 0.0, 0.0)) + texture2DProj(tDiffuse, waveUv - vec4(0.0, ${offset} * vUv.w, 0.0, 0.0))`;
  }).join(' + ');
  return `(texture2DProj(tDiffuse, waveUv) * 2.0 + texture2DProj(tDiffuse, waveUv + vec4(${FLOOR_WATER.highBlur} * vUv.w, 0.0, 0.0, 0.0)) + texture2DProj(tDiffuse, waveUv - vec4(${FLOOR_WATER.highBlur} * vUv.w, 0.0, 0.0, 0.0)) + ${vertical}) / 10.0`;
}

function washDisplace(drift: boolean): string {
  const phaseX = drift ? ` + waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodX).toFixed(6)}` : '';
  const phaseZ = drift ? ` - waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodZ).toFixed(6)}` : '';
  const phaseD = drift ? ` + waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodD).toFixed(6)}` : '';
  return ` float washA = sin(waterWorld.x * ${FLOOR_WASH.freqA.toFixed(2)} + waterWorld.z * ${FLOOR_WASH.freqB.toFixed(2)}${phaseX}); float washB = sin(waterWorld.z * ${FLOOR_WASH.freqC.toFixed(2)} - waterWorld.x * ${FLOOR_WASH.freqD.toFixed(2)}${phaseZ}); float washC = sin(waterWorld.x * ${FLOOR_WASH.freqE.toFixed(2)} + waterWorld.z * ${FLOOR_WASH.freqF.toFixed(2)}${phaseD}); waveUv.x += (washA + 0.55 * washB + 0.28 * washC) * ${FLOOR_WASH.ampX} * vUv.w; waveUv.y += (washB * 0.42 + washC * 0.22) * ${FLOOR_WASH.ampY} * vUv.w;`;
}

function floorReflectorSample(drift: boolean, look: WaterLook, refined: boolean, visible: boolean, continuous: boolean): string {
  const freqX = (FLOOR_WATER.highFreqA / 180).toFixed(3);
  const freqZ = (FLOOR_WATER.highFreqY / 220).toFixed(3);
  const swayZ = (FLOOR_WATER.highFreqB / 240).toFixed(3);
  const swayX = (FLOOR_WATER.highFreqY / 200).toFixed(3);
  const swayD = (FLOOR_WATER.highFreqA / 260).toFixed(3);
  const base = floorReflectorBase(look);
  const wash = usesWashLook(look) ? washDisplace(drift) : '';
  if (visible) {
    return `vec4 waveUv = vUv;
      float crossWave = crossRipple(waterWorld.xz, waterTime);
      float refraction = crossRipple(waterWorld.xz, waterTime * 1.35);
      float lift = crossRipple(waterWorld.xz + vec2(3.7, 0.83), waterTime * 1.16);
      waveUv.xy += (vec2(refraction, lift) - 0.5) * vec2(0.026, 0.004) * vUv.w;
      ${continuous ? `waveUv.y = (waveUv.y - 0.5 * waveUv.w) / ${CONTINUOUS_REFLECTION_Y} + 0.5 * waveUv.w;
      vec2 reflectionUv = waveUv.xy / waveUv.w;
      vec2 edge = min(reflectionUv, 1.0 - reflectionUv);
      float reflectionEdge = smoothstep(0.0, 0.025, min(edge.x, edge.y));
      float nearReflection = smoothstep(1.25, 4.0, distance(cameraPosition.xz, waterWorld.xz));` : ''}
      vec4 base = ${base};`;
  }
  if (refined) {
    return `vec4 waveUv = vUv; float crossWave = crossRipple(waterWorld.xz, waterTime); waveUv.x += (crossWave - 0.5) * 0.009 * vUv.w; vec4 base = ${base};`;
  }
  if (!drift) {
    return `vec4 waveUv = vUv; float wave = sin(waterWorld.x * ${freqX} + waterWorld.z * ${freqZ}); float sway = sin(waterWorld.z * ${swayZ}) + 0.45 * sin(waterWorld.x * ${swayX} + waterWorld.z * ${swayD}); waveUv.y += wave * ${FLOOR_WATER.highAmpY} * vUv.w; waveUv.x += sway * ${FLOOR_WATER.highAmpA} * vUv.w;${wash} vec4 base = ${base};`;
  }
  const speedX = (Math.PI * 2 / FLOOR_DRIFT.periodX).toFixed(6);
  const speedZ = (Math.PI * 2 / FLOOR_DRIFT.periodZ).toFixed(6);
  const speedD = (Math.PI * 2 / FLOOR_DRIFT.periodD).toFixed(6);
  const speedB = (Math.PI * 2 / FLOOR_DRIFT.periodBreath).toFixed(6);
  return `vec4 waveUv = vUv; float waterDist = clamp(distance(cameraPosition.xz, waterWorld.xz) / ${FLOOR_WATER.fadeDistance.toFixed(1)}, 0.0, 1.0); float atten = mix(${FLOOR_DRIFT.nearAtten.toFixed(2)}, ${FLOOR_DRIFT.farAtten.toFixed(2)}, waterDist); float breath = ${FLOOR_DRIFT.breathMin.toFixed(2)} + ${FLOOR_DRIFT.breathAmp.toFixed(2)} * (0.5 + 0.5 * sin(waterTime * ${speedB})); float wave = sin(waterWorld.x * ${freqX} + waterWorld.z * ${freqZ} + waterTime * ${speedX}); float sway = sin(waterWorld.z * ${swayZ} + waterTime * ${speedZ}) + 0.45 * sin(waterWorld.x * ${swayX} + waterWorld.z * ${swayD} - waterTime * ${speedD}); float driftX = sin(waterTime * ${speedX} + waterWorld.z * 0.18); float driftY = sin(waterTime * ${speedZ} - waterWorld.x * 0.14); waveUv.y += (wave * ${FLOOR_WATER.highAmpY} * ${FLOOR_DRIFT.lattice.toFixed(2)} + driftY * ${FLOOR_DRIFT.ampY}) * atten * breath * vUv.w; waveUv.x += (sway * ${FLOOR_WATER.highAmpA} * ${FLOOR_DRIFT.lattice.toFixed(2)} + driftX * ${FLOOR_DRIFT.ampX}) * atten * breath * vUv.w;${wash} vec4 base = ${base};`;
}

function linearFog(color: THREE.Color): string {
  return `vec3(${color.r.toFixed(4)}, ${color.g.toFixed(4)}, ${color.b.toFixed(4)})`;
}

function waveWater(trial: WaterTrial) {
  if (trial === 'floor') return FLOOR_WATER;
  if (trial === 'ripple') return RIPPLE_WATER;
  return CURRENT_WATER;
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
  private readonly shadowMaterials: THREE.MeshBasicMaterial[] = [];
  private readonly shadowTexture: THREE.CanvasTexture;
  private readonly shadows: THREE.Mesh[] = [];
  private shadowBaseOpacity: number = CURRENT_WATER.shadowOpacity;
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
  private readonly floorRippleGeometry = new THREE.PlaneGeometry(2, 2);
  private readonly floorRipples: THREE.Mesh[] = [];
  private readonly floorRippleMaterials: THREE.ShaderMaterial[] = [];
  private readonly floorRippleAges: number[] = [];
  private floorRippleCursor = 0;
  private readonly lastRipplePosition = new THREE.Vector3();
  private rippleAge = 2;
  private rippleInitialized = false;
  private quality: Quality = 'standard';
  private waterTrial: WaterTrial = 'current';
  private waterMotion: WaterMotion = 'still';
  private waterLook: WaterLook = 'ghost';
  private dustTrial: DustTrial = 'current';
  private walkRippleTrial: WalkRippleTrial = 'current';
  private waterTime = 0;
  private waterClockLast = 0;
  private readonly floorWaterTime = { value: 0 };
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
    const renderReflection = this.reflector.onBeforeRender;
    const projectionCamera = new THREE.PerspectiveCamera();
    this.reflector.onBeforeRender = (...args) => {
      const camera = args[2];
      if (camera instanceof THREE.PerspectiveCamera && this.waterTrial === 'floor' && this.waterMotion === 'swell-continuous') {
        // Capture extra vertical room for the compressed reflection while
        // leaving the gallery camera and the visible work geometry untouched.
        projectionCamera.matrixWorld.copy(camera.matrixWorld);
        projectionCamera.projectionMatrix.copy(camera.projectionMatrix);
        projectionCamera.projectionMatrix.elements[5] *= CONTINUOUS_REFLECTION_Y;
        projectionCamera.far = camera.far;
        args[2] = projectionCamera;
      }
      renderReflection.apply(this.reflector, args);
    };
    this.floorMaterial.customProgramCacheKey = () => `floor-${this.waterTrial}-${this.waterMotion}-${this.waterLook}`;
    this.floorMaterial.onBeforeCompile = shader => {
      this.patchFloor(shader);
      if (this.usesFloorDrift() || this.usesSurfaceSwell()) {
        shader.uniforms['waterTime'] = this.floorWaterTime;
      }
    };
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
    for (let i = 0; i < FLOOR_WALK_RIPPLE.rings; i++) {
      const material = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: {
          strength: { value: 0 },
          band0: { value: FLOOR_WALK_RIPPLE.band[0] },
          band1: { value: FLOOR_WALK_RIPPLE.band[1] },
          band2: { value: FLOOR_WALK_RIPPLE.band[2] },
          band3: { value: FLOOR_WALK_RIPPLE.band[3] },
        },
        vertexShader: 'varying vec2 p; void main(){ p=uv*2.0-1.0; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: `varying vec2 p; uniform float strength; uniform float band0; uniform float band1; uniform float band2; uniform float band3; void main(){
          float r = length(p);
          if (r > 1.0) discard;
          float ring = smoothstep(band0, band1, r) * (1.0 - smoothstep(band2, band3, r));
          gl_FragColor = vec4(vec3(${FLOOR_WALK_RIPPLE.color.join(', ')}), ring * strength);
        }`,
      });
      const mesh = new THREE.Mesh(this.floorRippleGeometry, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.028;
      mesh.renderOrder = 3;
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.floorRipples.push(mesh);
      this.floorRippleMaterials.push(material);
      this.floorRippleAges.push(FLOOR_WALK_RIPPLE.life);
    }
    boards.forEach(board => {
      const shadowMaterial = this.shadowMaterial.clone();
      const shadow = new THREE.Mesh(this.shadowGeometry, shadowMaterial);
      shadow.scale.set((board.userData['artworkSize']?.width ?? 2) / 2.5, 0.45, 1);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.015;
      scene.add(shadow);
      this.shadows.push(shadow);
      this.shadowMaterials.push(shadowMaterial);
      const source = board.material as THREE.MeshBasicMaterial;
      const material = new THREE.MeshBasicMaterial({ map: source.map, side: THREE.DoubleSide, transparent: true, opacity: 0.26, depthWrite: false });
      material.customProgramCacheKey = () => `mirror-${this.waterTrial}-${this.waterMotion}-${this.waterLook}`;
      material.onBeforeCompile = shader => {
        this.patchMirror(shader);
        if (this.usesFloorDrift() || (this.usesSurfaceSwell() && this.usesRefinedSwell())) {
          shader.uniforms['waterTime'] = this.floorWaterTime;
        }
      };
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
    this.mirrorMaterials.forEach(material => {
      material.opacity = trial === 'floor' ? FLOOR_WATER.mirrorOpacityNear : CURRENT_WATER.mirrorOpacity;
      material.needsUpdate = true;
    });
    const shadowCanvas = this.shadowTexture.image as HTMLCanvasElement;
    const shadowContext = shadowCanvas.getContext('2d');
    if (shadowContext) {
      this.paintShadow(shadowContext, trial);
      this.shadowTexture.needsUpdate = true;
    }
    const depth = usesFloorDepth(trial) ? depthWater(trial) : null;
    this.shadowBaseOpacity = depth ? depth.shadowOpacity : CURRENT_WATER.shadowOpacity;
    this.shadowMaterial.opacity = this.shadowBaseOpacity;
    this.shadowMaterials.forEach(material => { material.opacity = this.shadowBaseOpacity; });
    const scaleY = depth ? depth.shadowScaleY : CURRENT_WATER.shadowScaleY;
    this.shadows.forEach(shadow => shadow.scale.setY(scaleY));
    this.applyFloorRippleLook();
    this.floorRippleCursor = 0;
    this.ripple.visible = trial !== 'floor';
    this.floorRipples.forEach(mesh => { mesh.visible = false; });
    this.rippleAge = CURRENT_WALK_RIPPLE.life;
    this.floorRippleAges.fill(this.floorRippleSpec().life);
    this.rippleInitialized = false;
  }

  getWaterTrial(): WaterTrial { return this.waterTrial; }

  setWaterMotion(motion: WaterMotion): void {
    if (this.waterMotion === motion) return;
    const before = this.floorRippleSpec();
    this.waterMotion = motion;
    if (before !== this.floorRippleSpec()) {
      this.applyFloorRippleLook();
      this.floorRippleCursor = 0;
      this.floorRipples.forEach(mesh => { mesh.visible = false; });
      this.floorRippleAges.fill(this.floorRippleSpec().life);
      this.rippleInitialized = false;
    }
    this.applyReflectorTrial();
    this.floorMaterial.needsUpdate = true;
    this.mirrorMaterials.forEach(material => { material.needsUpdate = true; });
  }

  getWaterMotion(): WaterMotion { return this.waterMotion; }

  setWaterLook(look: WaterLook): void {
    if (this.waterLook === look) return;
    this.waterLook = look;
    this.applyReflectorTrial();
    this.floorMaterial.needsUpdate = true;
    this.mirrorMaterials.forEach(material => { material.needsUpdate = true; });
  }

  getWaterLook(): WaterLook { return this.waterLook; }

  setDustTrial(trial: DustTrial): void {
    this.dustTrial = trial;
    this.applyDust();
  }

  getDustTrial(): DustTrial { return this.dustTrial; }

  setWalkRippleTrial(trial: WalkRippleTrial): void {
    this.walkRippleTrial = trial;
    this.applyFloorRippleLook();
    this.floorRipples.forEach(mesh => { mesh.visible = false; });
    this.floorRippleAges.fill(this.floorRippleSpec().life);
    this.floorRippleCursor = 0;
  }

  getWalkRippleTrial(): WalkRippleTrial { return this.walkRippleTrial; }

  getWaterMotionSnapshot(): {
    motion: WaterMotion;
    trial: WaterTrial;
    look: WaterLook;
    dust: DustTrial;
    walkRipple: WalkRippleTrial;
    time: number;
    phase: { x: number; z: number; d: number; breath: number };
    quality: Quality;
    nearVisible: boolean;
    farVisible: boolean;
  } {
    return {
      motion: this.waterTrial === 'floor' ? this.waterMotion : 'still',
      trial: this.waterTrial,
      look: this.waterLook,
      dust: this.dustTrial,
      walkRipple: this.walkRippleTrial,
      time: this.waterTime,
      phase: floorDriftPhase(this.waterTime),
      quality: this.quality,
      nearVisible: this.nearParticles.visible,
      farVisible: this.particles.visible,
    };
  }

  private applyDust(): void {
    this.nearParticles.visible = this.dustTrial === 'current';
    this.particles.visible = this.dustTrial !== 'off';
    const modest = this.dustTrial === 'modest';
    this.particleMaterial.size = modest ? DUST_MODEST.size : 0.035;
    this.particleMaterial.opacity = modest ? DUST_MODEST.opacity : 0.28;
  }

  private floorRippleSpec() {
    return this.usesSurfaceSwell() && this.walkRippleTrial === 'modest'
      ? SWELL_WALK_RIPPLE : floorWalkRipple(this.walkRippleTrial);
  }

  private applyFloorRippleLook(): void {
    const spec = this.floorRippleSpec();
    this.floorRippleMaterials.forEach(material => {
      material.uniforms['band0'].value = spec.band[0];
      material.uniforms['band1'].value = spec.band[1];
      material.uniforms['band2'].value = spec.band[2];
      material.uniforms['band3'].value = spec.band[3];
    });
  }

  private usesFloorDrift(): boolean {
    return this.waterTrial === 'floor' && this.waterMotion === 'drift';
  }

  private usesRefinedSwell(): boolean {
    return this.waterMotion === 'swell-refined' || this.waterMotion === 'swell-visible' || this.waterMotion === 'swell-continuous';
  }

  private usesSurfaceSwell(): boolean {
    return this.waterTrial === 'floor' && (this.waterMotion === 'swell' || this.usesRefinedSwell());
  }

  private ensureWashUniforms(material: THREE.ShaderMaterial): void {
    material.uniforms['washBoardCount'] = material.uniforms['washBoardCount'] ?? { value: 0 };
    material.uniforms['washBoards'] = material.uniforms['washBoards'] ?? { value: Array.from({ length: 30 }, () => new THREE.Vector2()) };
    material.uniforms['washAxis'] = material.uniforms['washAxis'] ?? { value: Array.from({ length: 30 }, () => new THREE.Vector2(1, 0)) };
    material.uniforms['washHalf'] = material.uniforms['washHalf'] ?? { value: new Float32Array(30) };
    material.uniforms['washReach'] = material.uniforms['washReach'] ?? { value: new Float32Array(30) };
  }

  private syncWashBoards(boards: THREE.Mesh[]): void {
    if (this.quality !== 'high' || !usesWashLook(this.waterLook) || this.waterTrial !== 'floor') return;
    const material = this.reflector.material as THREE.ShaderMaterial;
    this.ensureWashUniforms(material);
    const count = Math.min(30, boards.length);
    const positions = material.uniforms['washBoards'].value as THREE.Vector2[];
    const axes = material.uniforms['washAxis'].value as THREE.Vector2[];
    const halves = material.uniforms['washHalf'].value as Float32Array;
    const reaches = material.uniforms['washReach'].value as Float32Array;
    material.uniforms['washBoardCount'].value = count;
    for (let i = 0; i < count; i++) {
      const board = boards[i];
      const size = boardDimensions(board);
      positions[i].set(board.position.x, board.position.z);
      axes[i].set(Math.cos(board.rotation.y), -Math.sin(board.rotation.y));
      halves[i] = size.width * 0.5;
      reaches[i] = (size.height * FLOOR_WASH.reachScale + FLOOR_WASH.reachPad) * (this.usesRefinedSwell() ? 0.94 : 1);
    }
  }

  private syncWaterTime(): void {
    const reflectorMaterial = this.reflector.material as THREE.ShaderMaterial;
    if (reflectorMaterial.uniforms['waterTime']) reflectorMaterial.uniforms['waterTime'].value = this.waterTime;
    this.floorWaterTime.value = this.waterTime;
  }

  getRippleSnapshot(): {
    trial: WaterTrial;
    rings: { x: number; z: number; age: number; scale: number; strength: number; visible: boolean }[];
  } {
    if (this.waterTrial === 'floor') {
      return {
        trial: this.waterTrial,
        rings: this.floorRipples.map((mesh, i) => ({
          x: mesh.position.x,
          z: mesh.position.z,
          age: this.floorRippleAges[i],
          scale: mesh.scale.x,
          strength: this.floorRippleMaterials[i].uniforms['strength'].value as number,
          visible: mesh.visible && (this.floorRippleMaterials[i].uniforms['strength'].value as number) > 0.01,
        })),
      };
    }
    return {
      trial: this.waterTrial,
      rings: [{
        x: this.ripple.position.x,
        z: this.ripple.position.z,
        age: this.rippleAge,
        scale: this.ripple.scale.x,
        strength: this.rippleMaterial.uniforms['strength'].value as number,
        visible: this.ripple.visible && (this.rippleMaterial.uniforms['strength'].value as number) > 0.01,
      }],
    };
  }

  private applyReflectorTrial(): void {
    const material = this.reflector.material as THREE.ShaderMaterial;
    const wave = waveWater(this.waterTrial);
    const glintFreq = usesFineWaves(this.waterTrial) ? wave.glintFreq : CURRENT_WATER.glintFreq;
    const glintStrength = this.waterTrial === 'floor' ? FLOOR_WATER.glintStrength : this.waterTrial === 'depth' ? DEPTH_WATER.glintStrength : CURRENT_WATER.glintStrength;
    const swell = this.usesSurfaceSwell();
    const continuous = this.waterTrial === 'floor' && this.waterMotion === 'swell-continuous';
    const horizontal = usesFineWaves(this.waterTrial);
    const blur = this.waterTrial === 'floor' ? FLOOR_WATER.highBlur : wave.highBlur;
    const drift = this.usesFloorDrift();
    const waveLine = this.waterTrial === 'floor'
      ? floorReflectorSample(drift, this.waterLook, this.usesRefinedSwell(), this.waterMotion === 'swell-visible' || continuous, continuous)
      : horizontal
        ? `vec4 waveUv = vUv; float y = vUv.y / vUv.w; waveUv.y += (sin(y * ${wave.highFreqA}.0) * ${wave.highAmpY} + sin(y * ${wave.highFreqB}.0) * ${wave.highAmpB}) * vUv.w; waveUv.x += sin(y * ${wave.highFreqY}.0) * ${wave.highAmpA} * vUv.w; vec4 base = (texture2DProj(tDiffuse, waveUv) * 2.0 + texture2DProj(tDiffuse, waveUv + vec4(${blur} * vUv.w, 0.0, 0.0, 0.0)) + texture2DProj(tDiffuse, waveUv - vec4(${blur} * vUv.w, 0.0, 0.0, 0.0))) / 4.0;`
        : `vec4 waveUv = vUv; float y = vUv.y / vUv.w; waveUv.x += (sin(y * ${CURRENT_WATER.highFreqA}.0) * ${CURRENT_WATER.highAmpA} + sin(y * ${CURRENT_WATER.highFreqB}.0) * ${CURRENT_WATER.highAmpB}) * vUv.w; waveUv.y += sin(y * ${CURRENT_WATER.highFreqY}.0) * ${CURRENT_WATER.highAmpY} * vUv.w; vec4 base = (texture2DProj(tDiffuse, waveUv) * 2.0 + texture2DProj(tDiffuse, waveUv + vec4(${CURRENT_WATER.highBlur} * vUv.w, 0.0, 0.0, 0.0)) + texture2DProj(tDiffuse, waveUv - vec4(${CURRENT_WATER.highBlur} * vUv.w, 0.0, 0.0, 0.0))) / 4.0;`;
    const glintPhase = drift ? ` + waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodZ).toFixed(6)}` : '';
    const glint = this.waterTrial === 'floor'
      ? `vec3(${swell ? "0.002" : FLOOR_WATER.glintStrength.toFixed(3)}) * smoothstep(0.62, 1.0, sin(waterWorld.x * ${FLOOR_WATER.glintFreq.toFixed(2)} + waterWorld.z * ${(FLOOR_WATER.glintFreq * 0.72).toFixed(2)}${glintPhase}))`
      : `vec3( ${glintStrength} ) * smoothstep(0.80, 1.0, sin(gl_FragCoord.y * ${glintFreq} + sin(gl_FragCoord.y * 0.025) * 1.4 + sin(gl_FragCoord.x * 0.012) * 0.6))`;
    let vertex = this.reflectorVertex;
    let blend = `mix( color * vec3(0.95, 0.98, 1.0), base.rgb, ${CURRENT_WATER.highMix.toFixed(2)} ) + ${glint}`;
    if (usesFloorDepth(this.waterTrial)) {
      const spec = depthWater(this.waterTrial);
      vertex = vertex.replace('varying vec4 vUv;', 'varying vec4 vUv;\n\t\tvarying vec3 waterWorld;').replace('vUv = textureMatrix * vec4( position, 1.0 );', 'vUv = textureMatrix * vec4( position, 1.0 );\n\t\t\twaterWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz;');
      const reflection = this.waterTrial === 'floor'
        ? `mix(vec3(dot(base.rgb, vec3(0.299, 0.587, 0.114))), base.rgb, ${FLOOR_WATER.reflectionChroma.toFixed(2)})`
        : 'base.rgb';
      const reflectionMixExpr = `mix(${spec.highMixNear.toFixed(3)}, ${spec.highMixFar.toFixed(3)}, smoothstep(${spec.fadeStartHigh.toFixed(2)}, 1.0, clamp(distance(cameraPosition.xz, waterWorld.xz) / ${spec.fadeDistance.toFixed(1)}, 0.0, 1.0)))`;
      const continuousKeep = continuous ? ' * reflectionEdge * nearReflection' : '';
      const contact = continuous ? 'mix(0.36, 0.67, washContact)' : `mix(${FLOOR_WASH.keepAway.toFixed(2)}, ${FLOOR_WASH.keepContact.toFixed(2)}, washContact)`;
      const meltKeep = this.waterTrial === 'floor' && usesWashLook(this.waterLook)
        ? ` * ${contact} * mix(1.0, ${FLOOR_WASH.keepFar.toFixed(2)}, smoothstep(${FLOOR_WASH.farStart.toFixed(2)}, ${FLOOR_WASH.farEnd.toFixed(2)}, clamp(distance(cameraPosition.xz, waterWorld.xz) / ${spec.fadeDistance.toFixed(1)}, 0.0, 1.0)))`
        : this.waterTrial === 'floor' && usesMeltLook(this.waterLook)
          ? ` * mix(${FLOOR_MELT.keepNear.toFixed(2)}, 1.0, smoothstep(${FLOOR_MELT.fadeStart.toFixed(2)}, ${FLOOR_MELT.fadeEnd.toFixed(2)}, clamp(distance(cameraPosition.xz, waterWorld.xz) / ${spec.fadeDistance.toFixed(1)}, 0.0, 1.0)))`
          : '';
      blend = `mix( mix( color * vec3(${spec.floorNear.join(', ')}), color * vec3(${spec.floorFar.join(', ')}), smoothstep(${spec.fadeStartFloor.toFixed(2)}, 1.0, clamp(distance(cameraPosition.xz, waterWorld.xz) / ${spec.fadeDistance.toFixed(1)}, 0.0, 1.0)) ), ${reflection}, (${reflectionMixExpr})${meltKeep}${continuousKeep}${this.waterTrial === 'floor' && this.usesRefinedSwell() ? ' * mix(0.80, 1.0, crossWave)' : ''} ) + ${glint}`;
    }
    let fragment = this.reflectorFragment.replace('vec4 base = texture2DProj( tDiffuse, vUv );', waveLine).replace('blendOverlay( base.rgb, color )', blend);
    if (usesFloorDepth(this.waterTrial)) fragment = fragment.replace('varying vec4 vUv;', 'varying vec4 vUv;\n\t\tvarying vec3 waterWorld;');
    if (this.waterTrial === 'floor' && usesWashLook(this.waterLook)) {
      // 比較用 contact は板直下の減衰開始だけを 20cm 遅らせ、終点と反射量は維持。
      const fadeStart = this.usesRefinedSwell() ? 0.39
        : this.waterLook === 'contact' ? FLOOR_WASH.contactFadeStart : FLOOR_WASH.fadeStart;
      fragment = fragment.replace('varying vec3 waterWorld;', `varying vec3 waterWorld;
		uniform float washBoardCount;
		uniform vec2 washBoards[30];
		uniform vec2 washAxis[30];
		uniform float washHalf[30];
		uniform float washReach[30];
		float washContactAt(vec2 floorXz) {
			float contact = 0.0;
			for (int i = 0; i < 30; i++) {
				if (float(i) >= washBoardCount) break;
				vec2 delta = floorXz - washBoards[i];
				float along = clamp(dot(delta, washAxis[i]), -washHalf[i], washHalf[i]);
				float dist = distance(floorXz, washBoards[i] + washAxis[i] * along);
				contact = max(contact, 1.0 - smoothstep(${fadeStart.toFixed(2)}, washReach[i], dist));
			}
			return contact;
		}`);
      fragment = fragment.replace('void main() {', 'void main() {\n\t\t\tfloat washContact = washContactAt(waterWorld.xz);');
    }
    if (this.waterTrial === 'floor') {
      const surfaceShade = swell
        ? ` waterColor += ${this.usesRefinedSwell() ? '1.42 * ' : ''}swellLight(waterWorld.xz, waterTime, distance(cameraPosition.xz, waterWorld.xz));${this.usesRefinedSwell() ? ' waterColor += crossRippleLight(waterWorld.xz, waterTime, distance(cameraPosition.xz, waterWorld.xz));' : ''}`
        : '';
      const driftShade = drift
        ? ` float driftDist = clamp(distance(cameraPosition.xz, waterWorld.xz) / ${FLOOR_WATER.fadeDistance.toFixed(1)}, 0.0, 1.0); float driftAtten = mix(${FLOOR_DRIFT.nearAtten.toFixed(2)}, ${FLOOR_DRIFT.farAtten.toFixed(2)}, driftDist); float driftBreath = ${FLOOR_DRIFT.breathMin.toFixed(2)} + ${FLOOR_DRIFT.breathAmp.toFixed(2)} * (0.5 + 0.5 * sin(waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodBreath).toFixed(6)})); float driftSheen = 0.5 + 0.5 * sin(waterWorld.x * 0.31 + waterWorld.z * 0.19 + waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodD).toFixed(6)}); float driftLift = 0.5 + 0.5 * sin(waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodBreath).toFixed(6)} + waterWorld.z * 0.11 + waterWorld.x * 0.04); waterColor *= mix(1.0, 1.0 - ${FLOOR_DRIFT.floorBreath.toFixed(3)} + ${FLOOR_DRIFT.floorBreath.toFixed(3)} * driftLift, driftAtten); waterColor += vec3(${FLOOR_DRIFT.sheen.toFixed(3)}) * driftSheen * driftBreath * driftAtten * (1.0 - driftDist);`
        : '';
      fragment = fragment.replace(
        'gl_FragColor = vec4( ' + blend + ', 1.0 );',
        'vec3 waterColor = ' + blend + ';' + driftShade + surfaceShade + ' float fogDepth = distance(cameraPosition, waterWorld); float fogFactor = 1.0 - exp(-0.055 * 0.055 * fogDepth * fogDepth); gl_FragColor = vec4(mix(waterColor, ' + linearFog(this.background) + ', fogFactor), 1.0);',
      );
    }
    if (drift || swell) fragment = 'uniform float waterTime;\n' + (swell ? SURFACE_SWELL_GLSL : '') + fragment;
    material.uniforms['waterTime'] = material.uniforms['waterTime'] ?? { value: this.waterTime };
    material.uniforms['waterTime'].value = this.waterTime;
    this.ensureWashUniforms(material);
    material.vertexShader = vertex;
    material.fragmentShader = fragment;
    material.needsUpdate = true;
  }

  private patchFloor(shader: THREE.WebGLProgramParametersWithUniforms): void {
    const glintFreq = usesFineWaves(this.waterTrial) ? waveWater(this.waterTrial).glintFreq : CURRENT_WATER.glintFreq;
    const glintStrength = this.waterTrial === 'floor' ? FLOOR_WATER.glintStrength : this.waterTrial === 'depth' ? DEPTH_WATER.glintStrength : CURRENT_WATER.glintStrength;
    const depth = usesFloorDepth(this.waterTrial) ? depthWater(this.waterTrial) : null;
    const fade = depth ? depth.fadeDistance : CURRENT_WATER.floorFade;
    const near = depth ? `vec3(${depth.floorNear.join(', ')})` : 'vec3(0.92, 0.96, 0.98)';
    const far = this.waterTrial === 'floor' ? `vec3(${FLOOR_WATER.floorFar.join(', ')})` : 'vec3(1.0)';
    const tint = this.waterTrial === 'floor'
      ? `mix(${near}, ${far}, smoothstep(${FLOOR_WATER.fadeStartFloor.toFixed(2)}, 1.0, waterDistance))`
      : `mix(${near}, ${far}, waterDistance)`;
    const drift = this.usesFloorDrift();
    const glintPhase = drift ? ` + waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodZ).toFixed(6)}` : '';
    const glint = this.waterTrial === 'floor'
      ? `smoothstep(0.62, 1.0, sin(waterWorld.x * ${FLOOR_WATER.glintFreq.toFixed(2)} + waterWorld.z * ${(FLOOR_WATER.glintFreq * 0.72).toFixed(2)}${glintPhase}))`
      : `smoothstep(0.80, 1.0, sin(gl_FragCoord.y * ${glintFreq} + sin(gl_FragCoord.y * 0.025) * 1.4 + sin(gl_FragCoord.x * 0.012) * 0.6))`;
    const swell = this.usesSurfaceSwell();
    const timeDecl = drift || swell ? '\nuniform float waterTime;' : '';
    const surfaceShade = swell
      ? ` diffuseColor.rgb += ${this.usesRefinedSwell() ? '1.42 * ' : ''}swellLight(waterWorld.xz, waterTime, distance(cameraPosition.xz, waterWorld.xz));${this.usesRefinedSwell() ? ' diffuseColor.rgb += crossRippleLight(waterWorld.xz, waterTime, distance(cameraPosition.xz, waterWorld.xz));' : ''}`
      : '';
    const driftFloor = drift
      ? ` float waterDist = waterDistance; float atten = mix(${FLOOR_DRIFT.nearAtten.toFixed(2)}, ${FLOOR_DRIFT.farAtten.toFixed(2)}, waterDist); float breath = ${FLOOR_DRIFT.breathMin.toFixed(2)} + ${FLOOR_DRIFT.breathAmp.toFixed(2)} * (0.5 + 0.5 * sin(waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodBreath).toFixed(6)})); float sheen = 0.5 + 0.5 * sin(waterWorld.x * 0.31 + waterWorld.z * 0.19 + waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodD).toFixed(6)}); float lift = 0.5 + 0.5 * sin(waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodBreath).toFixed(6)} + waterWorld.z * 0.11 + waterWorld.x * 0.04); diffuseColor.rgb *= mix(1.0, 1.0 - ${FLOOR_DRIFT.floorBreath.toFixed(3)} + ${FLOOR_DRIFT.floorBreath.toFixed(3)} * lift, atten); diffuseColor.rgb += vec3(${FLOOR_DRIFT.sheen.toFixed(3)}) * sheen * breath * atten * (1.0 - waterDistance);`
      : '';
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 waterWorld;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nwaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 waterWorld;' + timeDecl + (swell ? SURFACE_SWELL_GLSL : '')).replace('#include <color_fragment>', `#include <color_fragment>\nfloat waterDistance = clamp(distance(cameraPosition.xz, waterWorld.xz) / ${fade.toFixed(1)}, 0.0, 1.0); float glint = ${glint}; diffuseColor.rgb *= ${tint}; diffuseColor.rgb += vec3(${swell ? 0.002 : glintStrength}) * glint * (1.0 - waterDistance);${driftFloor}${surfaceShade}`);
  }

  private patchMirror(shader: THREE.WebGLProgramParametersWithUniforms): void {
    const wave = waveWater(this.waterTrial);
    const blur = this.waterTrial === 'floor' ? FLOOR_WATER.mirrorBlur : this.waterTrial === 'ripple' ? 0.0008 : 0.002;
    const depth = usesFloorDepth(this.waterTrial) ? depthWater(this.waterTrial) : null;
    const fade = depth
      ? `float mirrorDistance = clamp(distance(cameraPosition.xz, waterMirrorWorld.xz) / ${depth.fadeDistance.toFixed(1)}, 0.0, 1.0); sampledDiffuseColor.a *= mix(${(depth.mirrorOpacityNear / CURRENT_WATER.mirrorOpacity).toFixed(3)}, ${(depth.mirrorOpacityFar / CURRENT_WATER.mirrorOpacity).toFixed(3)}, smoothstep(${depth.fadeStartMirror.toFixed(2)}, 1.0, mirrorDistance));`
      : '';
    const drift = this.usesFloorDrift();
    const refined = this.usesSurfaceSwell() && this.usesRefinedSwell();
    const continuous = refined && this.waterMotion === 'swell-continuous';
    if (depth) {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 waterMirrorWorld;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nwaterMirrorWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 waterMirrorWorld;${drift || refined ? '\nuniform float waterTime;' : ''}${refined ? SURFACE_SWELL_GLSL : ''}`);
    } else if (drift) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float waterTime;');
    }
    // Mirror v=0 is the edge closest to the board. Weight it before the
    // inverted image grows toward the camera, with one continuous falloff.
    const feather = continuous
      ? 'float feather = smoothstep(0.0, 0.20, vMapUv.x) * smoothstep(0.0, 0.20, 1.0 - vMapUv.x) * smoothstep(0.0, 0.16, vMapUv.y) * (1.0 - smoothstep(0.18, 0.88, vMapUv.y));'
      : this.waterTrial === 'floor'
      ? 'float feather = smoothstep(0.0, 0.24, vMapUv.x) * smoothstep(0.0, 0.24, 1.0 - vMapUv.x) * smoothstep(0.0, 0.46, vMapUv.y) * smoothstep(0.0, 0.28, 1.0 - vMapUv.y);'
      : 'float feather = smoothstep(0.0, 0.04, vMapUv.x) * smoothstep(0.0, 0.04, 1.0 - vMapUv.x) * smoothstep(0.0, 0.08, vMapUv.y) * smoothstep(0.0, 0.06, 1.0 - vMapUv.y);';
    const bandPhase = drift ? ` + waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodX).toFixed(6)}` : '';
    const bands = this.waterTrial === 'floor'
      ? `float bands = mix(0.90, 1.0, smoothstep(-0.20, 0.85, sin(waterMirrorWorld.x * 1.4 + waterMirrorWorld.z * 1.1${bandPhase})));`
      : 'float bands = mix(0.62, 1.0, smoothstep(-0.45, 0.75, sin(vMapUv.y * 230.0 + sin(vMapUv.x * 11.0))));';
    const meltMirror = this.waterTrial === 'floor' && usesMeltLook(this.waterLook);
    const washMirror = this.waterTrial === 'floor' && usesWashLook(this.waterLook);
    const vertical = continuous
      ? `sampledDiffuseColor.rgb = mix(vec3(dot(sampledDiffuseColor.rgb, vec3(0.299, 0.587, 0.114))), sampledDiffuseColor.rgb, ${FLOOR_WATER.reflectionChroma.toFixed(2)});`
      : this.waterTrial === 'floor'
      ? `sampledDiffuseColor.a *= mix(${washMirror ? FLOOR_WASH.mirrorKeepFar.toFixed(2) : meltMirror ? FLOOR_MELT.mirrorKeepFar.toFixed(2) : '0.46'}, 1.0, smoothstep(0.0, ${washMirror ? FLOOR_WASH.mirrorFadeEnd.toFixed(2) : meltMirror ? '0.88' : '0.72'}, vMapUv.y)); sampledDiffuseColor.rgb = mix(vec3(dot(sampledDiffuseColor.rgb, vec3(0.299, 0.587, 0.114))), sampledDiffuseColor.rgb, ${FLOOR_WATER.reflectionChroma.toFixed(2)});`
      : '';
    const soft = FLOOR_MELT.mirrorSoft;
    const sample = this.waterTrial === 'floor'
      ? usesSingleSampleLook(this.waterLook)
        ? 'vec4 sampledDiffuseColor = texture2D(map, clamp(waterUv, 0.0, 1.0));'
        : this.waterLook === 'soft'
          ? `vec4 sampledDiffuseColor = (texture2D(map, clamp(waterUv, 0.0, 1.0)) * 2.0 + texture2D(map, clamp(waterUv + vec2(${soft.toFixed(4)}, 0.0), 0.0, 1.0)) + texture2D(map, clamp(waterUv - vec2(${soft.toFixed(4)}, 0.0), 0.0, 1.0)) + texture2D(map, clamp(waterUv + vec2(0.0, ${(soft * 1.4).toFixed(4)}), 0.0, 1.0)) + texture2D(map, clamp(waterUv - vec2(0.0, ${(soft * 1.4).toFixed(4)}), 0.0, 1.0))) / 6.0;`
          : `vec4 sampledDiffuseColor = (texture2D(map, clamp(waterUv, 0.0, 1.0)) * 2.0 + texture2D(map, clamp(waterUv + vec2(${blur}, 0.0), 0.0, 1.0)) + texture2D(map, clamp(waterUv - vec2(${blur}, 0.0), 0.0, 1.0)) + texture2D(map, clamp(waterUv + vec2(0.0, ${(blur * 1.6).toFixed(4)}), 0.0, 1.0)) + texture2D(map, clamp(waterUv - vec2(0.0, ${(blur * 1.6).toFixed(4)}), 0.0, 1.0)) + texture2D(map, clamp(waterUv + vec2(0.0, ${(blur * 3.0).toFixed(4)}), 0.0, 1.0)) + texture2D(map, clamp(waterUv - vec2(0.0, ${(blur * 3.0).toFixed(4)}), 0.0, 1.0)) + texture2D(map, clamp(waterUv + vec2(0.0, ${(blur * 4.6).toFixed(4)}), 0.0, 1.0)) + texture2D(map, clamp(waterUv - vec2(0.0, ${(blur * 4.6).toFixed(4)}), 0.0, 1.0))) / 10.0;`
      : `vec4 sampledDiffuseColor = (texture2D(map, clamp(waterUv, 0.0, 1.0)) * 2.0 + texture2D(map, clamp(waterUv + vec2(${blur}, 0.0), 0.0, 1.0)) + texture2D(map, clamp(waterUv - vec2(${blur}, 0.0), 0.0, 1.0))) / 4.0;`;
    const mirrorPhase = drift ? ` + waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodD).toFixed(6)}` : '';
    const mirrorDrift = drift
      ? `waterUv.x += sin(waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodX).toFixed(6)}) * ${FLOOR_DRIFT.ampX}; waterUv.y += sin(waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodZ).toFixed(6)}) * ${FLOOR_DRIFT.ampY};`
      : '';
    const washMirrorUv = washMirror
      ? `waterUv.x += (sin(waterMirrorWorld.x * ${FLOOR_WASH.freqA.toFixed(2)} + waterMirrorWorld.z * ${FLOOR_WASH.freqB.toFixed(2)}${drift ? ` + waterTime * ${(Math.PI * 2 / FLOOR_DRIFT.periodX).toFixed(6)}` : ''}) + 0.55 * sin(waterMirrorWorld.z * ${FLOOR_WASH.freqC.toFixed(2)} - waterMirrorWorld.x * ${FLOOR_WASH.freqD.toFixed(2)})) * ${FLOOR_WASH.ampX};`
      : '';
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
          #ifdef USE_MAP
            vec2 waterUv = vMapUv;
             ${refined && (continuous || this.waterMotion === 'swell-visible') ? `
              // The mirror mesh is upright, so height maps to distance across the virtual water.
              float crossWave = crossRipple(waterMirrorWorld.xz, waterTime);
              ${continuous
                ? 'float waterIntersection = cameraPosition.y / max(0.01, cameraPosition.y - waterMirrorWorld.y); vec2 waterPoint = mix(cameraPosition.xz, waterMirrorWorld.xz, clamp(waterIntersection, 0.0, 1.0));'
                : 'vec2 waterPoint = waterMirrorWorld.xz + vec2(0.18, 0.62) * waterMirrorWorld.y;'}
              float refraction = crossRipple(waterPoint, waterTime * 1.35);
              float lift = crossRipple(waterPoint + vec2(3.7, 0.83), waterTime * 1.16);
              waterUv += (vec2(refraction, lift) - 0.5) * vec2(${continuous ? '0.140, 0.028' : '0.120, 0.021'});
            ` : refined ? 'float crossWave = crossRipple(waterMirrorWorld.xz, waterTime); waterUv.x += (crossWave - 0.5) * 0.048;' : `waterUv.x += sin(waterUv.y * ${wave.mirrorFreqA}.0 + sin(waterUv.y * 17.0)${mirrorPhase}) * ${wave.mirrorAmpA} + sin(waterUv.y * ${wave.mirrorFreqB}.0) * ${wave.mirrorAmpB};
            waterUv.y = (waterUv.y - 0.5) * 0.84 + 0.5 + sin(waterUv.y * ${wave.mirrorFreqY}.0) * ${wave.mirrorAmpY};`}
            ${mirrorDrift}
            ${refined ? '' : washMirrorUv}
            ${sample}
            ${feather}
            ${refined ? '' : bands}
            sampledDiffuseColor.a *= feather * ${refined ? 'mix(0.76, 1.0, crossWave)' : 'bands'};
            ${vertical}
            ${washMirror && this.usesRefinedSwell() && !continuous ? 'sampledDiffuseColor.a *= smoothstep(0.10, 0.78, vMapUv.y);' : ''}
            ${fade}
            diffuseColor *= sampledDiffuseColor;
          #endif`);
  }

  private paintShadow(context: CanvasRenderingContext2D, trial: WaterTrial): void {
    context.clearRect(0, 0, 128, 128);
    const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
    if (trial === 'floor') {
      gradient.addColorStop(0, 'rgba(58,78,90,.52)');
      gradient.addColorStop(0.46, 'rgba(66,86,98,.18)');
      gradient.addColorStop(1, 'rgba(80,100,110,0)');
    } else if (usesFloorDepth(trial)) {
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
    this.applyDust();
  }
  update(boards: THREE.Mesh[], camera: THREE.Camera, delta: number, motion: { touring?: boolean; transitioning?: boolean } = {}): void {
    this.sky.position.copy(camera.position);
    if (this.usesFloorDrift() || this.usesSurfaceSwell()) {
      const now = performance.now();
      if (this.waterClockLast > 0) this.waterTime += Math.min(0.25, Math.max(0, (now - this.waterClockLast) / 1000));
      this.waterClockLast = now;
    } else {
      this.waterClockLast = 0;
      this.waterTime = 0;
    }
    this.syncWaterTime();
    this.syncWashBoards(boards);
    if (!this.rippleInitialized) { this.lastRipplePosition.copy(camera.position); this.rippleInitialized = true; }
    const moved = Math.hypot(camera.position.x - this.lastRipplePosition.x, camera.position.z - this.lastRipplePosition.z);
    const spawn = shouldSpawnFloorRipple(!!motion.touring, !!motion.transitioning);
    if (this.waterTrial === 'floor') this.updateFloorRipples(camera, delta, moved, spawn);
    else this.updateCurrentRipple(camera, delta, moved, spawn);
    const mirrorBase = this.waterTrial === 'floor' ? FLOOR_WATER.mirrorOpacityNear : CURRENT_WATER.mirrorOpacity;
    boards.forEach((board, i) => {
      const fade = typeof board.userData['fadeOpacity'] === 'number' ? board.userData['fadeOpacity'] as number : 1;
      this.shadows[i].visible = board.visible && fade > 0.04;
      this.shadows[i].position.set(board.position.x, 0.015, board.position.z);
      this.shadows[i].rotation.z = -board.rotation.y;
      this.shadowMaterials[i].opacity = this.shadowBaseOpacity * fade;
      const mirror = this.mirrors[i];
      this.mirrorMaterials[i].opacity = mirrorBase * fade;
      if (this.quality === 'standard') {
        mirror.visible = board.visible && fade > 0.04;
        mirror.position.set(board.position.x, -board.position.y + 0.35, board.position.z);
        mirror.rotation.set(-board.rotation.x, board.rotation.y, -board.rotation.z);
        mirror.scale.set(1, -1.2, 1);
      }
    });
  }

  private updateCurrentRipple(camera: THREE.Camera, delta: number, moved: number, spawn: boolean): void {
    if (!spawn) this.lastRipplePosition.copy(camera.position);
    else if (moved > CURRENT_WALK_RIPPLE.spawnDistance) {
      this.lastRipplePosition.copy(camera.position);
      const ahead = camera.getWorldDirection(new THREE.Vector3());
      ahead.y = 0;
      ahead.normalize();
      this.ripple.position.set(camera.position.x + ahead.x * CURRENT_WALK_RIPPLE.ahead, 0.025, camera.position.z + ahead.z * CURRENT_WALK_RIPPLE.ahead);
      this.rippleAge = 0;
    }
    this.rippleAge = Math.min(CURRENT_WALK_RIPPLE.life, this.rippleAge + Math.min(delta, 0.05));
    this.ripple.scale.setScalar(CURRENT_WALK_RIPPLE.startScale + this.rippleAge * CURRENT_WALK_RIPPLE.expand);
    this.rippleMaterial.uniforms['strength'].value = CURRENT_WALK_RIPPLE.alpha * (1 - this.rippleAge / CURRENT_WALK_RIPPLE.life);
  }

  private updateFloorRipples(camera: THREE.Camera, delta: number, moved: number, spawn: boolean): void {
    const spec = this.floorRippleSpec();
    const ringCount = Math.min(spec.rings, this.floorRipples.length);
    if (!spawn) {
      this.lastRipplePosition.copy(camera.position);
    } else if (moved > 8) {
      this.lastRipplePosition.copy(camera.position);
    } else if (moved > spec.spawnDistance) {
      this.lastRipplePosition.copy(camera.position);
      const ahead = camera.getWorldDirection(new THREE.Vector3());
      ahead.y = 0;
      ahead.normalize();
      const mesh = this.floorRipples[this.floorRippleCursor];
      mesh.position.set(camera.position.x + ahead.x * spec.ahead, 0.026, camera.position.z + ahead.z * spec.ahead);
      this.floorRippleAges[this.floorRippleCursor] = 0;
      this.floorRippleCursor = (this.floorRippleCursor + 1) % ringCount;
    }
    this.floorRipples.forEach((mesh, i) => {
      if (i >= ringCount) {
        mesh.visible = false;
        this.floorRippleMaterials[i].uniforms['strength'].value = 0;
        return;
      }
      this.floorRippleAges[i] = Math.min(spec.life, this.floorRippleAges[i] + Math.min(delta, 0.25));
      mesh.scale.setScalar(spec.startScale + this.floorRippleAges[i] * spec.expand);
      const age = this.floorRippleAges[i];
      const fadeIn = Math.min(1, age / spec.fadeIn);
      const strength = spec.alpha * fadeIn * (1 - age / spec.life);
      this.floorRippleMaterials[i].uniforms['strength'].value = strength;
      mesh.visible = strength > 0.01;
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
    this.shadowMaterials.forEach(material => material.dispose());
    this.shadowTexture.dispose();
    this.ripple.geometry.dispose();
    this.rippleMaterial.dispose();
    this.floorRippleGeometry.dispose();
    this.floorRippleMaterials.forEach(material => material.dispose());
    this.mirrorMaterials.forEach(material => material.dispose());
  }
}
