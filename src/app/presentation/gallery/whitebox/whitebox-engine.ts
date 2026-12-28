import * as THREE from 'three';
import { LAYOUTS, LAYOUT_SETTINGS, LayoutName, fitLayoutToLoop, winding } from './layouts';
import { Command, Navigation, NavigationInput } from './navigation';
import { Environment, Quality, selectQuality } from './environment';
import { WORKS } from '../../../domain/works/works';
import { ILLUST_RATIOS } from './board-sizes';
import { boardDimensions } from './board-dimensions';
import { BOARD_THICKNESS, EdgeFinish, backingMaterials, createGlassEdgeMaterial, createMatteBoardMaterial, createMistEnvironmentMap } from './board-finish';
import { wrapBoards } from './loop-space';
import { applyEntranceField, cameraTrialPose, defaultEntrancePose, parseSpaceTrial, type SpaceTrial } from './space-trial';
import { applyArcLayout, arcEntrancePose, debugOrder, parseDebugCount, usesArcLayout, usesFocusTrial } from './arc-layout';
import { approachOpacity, focusNeighborOpacity } from './focus-trial';
import { parseDustTrial, parseWalkRippleTrial, parseWaterLook, parseWaterMotion, parseWaterTrial, type DustTrial, type WalkRippleTrial, type WaterLook, type WaterMotion, type WaterTrial } from './water-trial';
import { parseMoveTrial, type MoveTrial } from './move-trial';
import { boardSurfaceDistance, hitsThrough, moveFadeOpacity, sightBlocked, VIEWING } from './board-visibility';
import { parseLodTrial, posterUrl, type LodTrial } from './artwork-lod';
import { parseBackTrial, parseTourEndTrial, parseUiStateTrial, type BackTrial, type TourEndTrial, type UiStateTrial } from './ui-state-trial';
import { chooseRetreatStand } from './retreat-position';
import { mapHeadingAngle } from './map-draw';
import { ArtworkTextureManager, type ArtworkLodSnapshot } from './artwork-textures';
import { PerfMeter, type PerfSnapshot } from './perf-meter';
import { rectFromNdcCorners, type ScreenRect } from './video-projection';

// 配置は画像の実寸比を使い、縦横を引き伸ばさない。
let illustIndex = 0;
const RATIOS = WORKS.map(work => work.type === 'movie' ? 16 / 9 : ILLUST_RATIOS[illustIndex++]);
const imageUrl = (index: number): string => {
  const work = WORKS[index];
  return work.image ? new URL(work.image, document.baseURI).href : posterUrl(work.youtubeId ?? '', 'high');
};
export class WhiteboxEngine {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(54, 1, 0.1, 800);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly navigation: Navigation;
  private readonly environment: Environment;
  readonly initialQuality: Quality;
  private readonly input: NavigationInput;
  private readonly boards: THREE.Mesh[] = [];
  private activeBoards: THREE.Mesh[] = [];
  private layout: LayoutName | 'winding' = 'winding';
  private spaceTrial: SpaceTrial = 'current';
  private waterTrial: WaterTrial = 'current';
  private waterMotion: WaterMotion = 'still';
  private waterLook: WaterLook;
  private dustTrial: DustTrial;
  private walkRippleTrial: WalkRippleTrial;
  private moveTrial: MoveTrial;
  private lodTrial: LodTrial = 'adaptive';
  private uiState: UiStateTrial = 'current';
  private backTrial: BackTrial = 'pull';
  private tourEnd: TourEndTrial = 'last';
  private retreatContext?: THREE.Mesh;
  private readonly artworkFogLift = new Map<THREE.Mesh, { value: number }>();
  private debugCount = 13;
  private orderSeed: number | null = null;
  private focusFade: number[] = [];
  private variation = 1;
  private edgeFinish: EdgeFinish = 'glass';
  private readonly matteBoardMaterial = createMatteBoardMaterial();
  private readonly glassEdgeMaterial = createGlassEdgeMaterial();
  private readonly mistEnvironment = createMistEnvironmentMap();
  private mistPmrem?: THREE.WebGLRenderTarget;
  private readonly observer: ResizeObserver;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly artworkTextures: ArtworkTextureManager;
  private readonly debug: boolean;
  private perfEvent?: (type: string, value?: boolean | string) => void;
  private readonly imageFailures = new Map<string, number>();
  private readonly onFocus = () => this.perfEvent?.('focus', true);
  private readonly onBlur = () => this.perfEvent?.('focus', false);
  private readonly perfMeter = new PerfMeter();
  private lastPerf: PerfSnapshot | null = null;
  private mapCanvas?: HTMLCanvasElement;
  private paused = false;
  // selected は経路・可視性・先読みの目的地。clear の詳細とリングは正対後に限る。
  private selected = -1;
  private arrived = -1;
  private selectionListener?: (target: number, position: number, total: number, title: string, kind: string) => void;
  private get displayed(): number { return this.uiState === 'clear' ? this.arrived : this.selected; }
  private zoomListener?: () => void;
  private previousTime = 0;
  private elapsed = 0;
  private frames = 0;
  private readonly onVisibility = () => {
    this.perfEvent?.('visibility', document.visibilityState);
    this.perfMeter.noteVisibility(document.hidden, performance.now());
  };

  constructor(private readonly container: HTMLElement, private readonly stats: HTMLElement, context: WebGL2RenderingContext, canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.scene.background = new THREE.Color('#eeeeee');
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.mistPmrem = pmrem.fromCubemap(this.mistEnvironment);
    this.glassEdgeMaterial.envMap = this.mistPmrem.texture;
    pmrem.dispose();
    const params = new URLSearchParams(window.location.search);
    const debug = this.debug = params.get('debug') === '1';
    const requested = debug ? params.get('edges') : null;
    if (requested === 'matte' || requested === 'glass') this.edgeFinish = requested;
    this.spaceTrial = parseSpaceTrial(debug, params.get('space'));
    this.waterTrial = parseWaterTrial(debug, params.get('water'));
    this.waterMotion = parseWaterMotion(debug, params.get('waterMotion'));
    this.waterLook = parseWaterLook(debug, params.get('waterLook'));
    this.dustTrial = parseDustTrial(debug, params.get('dust'));
    this.walkRippleTrial = parseWalkRippleTrial(debug, params.get('walkRipple'));
    this.moveTrial = parseMoveTrial(debug, params.get('move'));
    this.lodTrial = parseLodTrial(debug, params.get('lod'));
    this.debugCount = parseDebugCount(debug, params.get('count'));
    this.uiState = parseUiStateTrial(debug, params.get('uiState'));
    this.backTrial = parseBackTrial(debug, this.uiState, params.get('back'));
    this.tourEnd = parseTourEndTrial(debug, this.uiState, params.get('tourEnd'));
    this.artworkTextures = new ArtworkTextureManager(WORKS, this.lodTrial, document.baseURI);
    if (debug) {
      this.artworkTextures.onLoadFailure = (index, kind, lod, reason) => {
        const id = `${index + 1}:${kind}:${lod}:${reason}`;
        this.imageFailures.set(id, (this.imageFailures.get(id) ?? 0) + 1);
      };
      window.addEventListener('focus', this.onFocus);
      window.addEventListener('blur', this.onBlur);
    }
    const seed = debug ? params.get('order') : null;
    this.orderSeed = seed !== null && seed !== '' && Number.isFinite(Number(seed)) ? Number(seed) : null;
    this.camera.position.set(0, 1.65, 5);
    this.camera.lookAt(0, 1, -5);
    this.makeScene();
    this.environment = new Environment(this.scene, this.boards);
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    this.initialQuality = selectQuality(window.devicePixelRatio || 1, navigator.hardwareConcurrency || 4, memory);
    this.environment.setQuality(this.initialQuality);
    this.environment.setWaterTrial(this.waterTrial);
    this.environment.setWaterMotion(this.waterMotion);
    this.environment.setWaterLook(this.waterLook);
    this.environment.setDustTrial(this.dustTrial);
    this.environment.setWalkRippleTrial(this.walkRippleTrial);
    this.scene.updateMatrixWorld(true);
    this.activeBoards = [...this.boards];
    this.navigation = new Navigation(this.camera, this.activeBoards);
    this.navigation.setMoveTrial(this.moveTrial);
    this.navigation.setFocusFaceFallback(this.uiState === 'clear');
    this.input = new NavigationInput(canvas, command => this.command(command), (x, y) => this.pick(x, y));
    Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%', touchAction: 'none' });
    this.container.appendChild(canvas);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
    this.setLayout('winding');
    this.resetView();
    document.addEventListener('visibilitychange', this.onVisibility);
    this.renderer.setAnimationLoop((time) => this.render(time));
  }

  private makeScene(): void {
    RATIOS.forEach((ratio, index) => this.addBoard(index, ratio));
    this.ensureDebugBoards();
  }

  private ensureDebugBoards(): void {
    while (this.boards.length < this.debugCount) {
      const workIndex = this.boards.length % WORKS.length;
      this.addBoard(workIndex, RATIOS[workIndex], this.boards.length);
    }
  }

  private addBoard(workIndex: number, ratio: number, serial = workIndex): void {
    const height = 2;
    const geometry = new THREE.PlaneGeometry(height * ratio, height);
    // 表裏と Standard の鏡像は同じ Texture を参照する。解像度切替は image の差し替えで同期する。
    const texture: THREE.Texture = this.artworkTextures.createTexture(workIndex, ratio);
    const fogLift = { value: 0 };
    const shadeArtwork = (material: THREE.MeshBasicMaterial): void => {
      // 作品の色を大きく変えず、上からの柔らかい光を薄く加える。
      material.onBeforeCompile = shader => {
        shader.uniforms['artworkFogLift'] = fogLift;
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float artworkHeight;')
          .replace('#include <uv_vertex>', '#include <uv_vertex>\nartworkHeight = uv.y;');
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float artworkHeight;\nuniform float artworkFogLift;')
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(0.92, 1.0, clamp(artworkHeight, 0.0, 1.0));')
          .replace('#include <fog_fragment>', THREE.ShaderChunk.fog_fragment.replace(
            'fogFactor );', 'fogFactor * (1.0 - artworkFogLift) );'));
      };
    };
    const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.FrontSide, transparent: true, opacity: 1 });
    shadeArtwork(material);
    const board = new THREE.Mesh(geometry, material);
    this.artworkFogLift.set(board, fogLift);
    board.userData['artworkSize'] = { width: height * ratio, height };
    board.userData['artworkFace'] = 'front';
    board.userData['workIndex'] = workIndex;
    board.userData['layoutId'] = `${WORKS[workIndex].image ?? WORKS[workIndex].youtubeId ?? String(workIndex)}#${serial}`;
    const backingGeometry = new THREE.BoxGeometry(height * ratio, height, BOARD_THICKNESS);
    const backing = new THREE.Mesh(backingGeometry, this.cloneBackingMaterials());
    backing.position.z = -0.017;
    board.add(backing);
    const backGeometry = new THREE.PlaneGeometry(height * ratio, height);
    const backMaterial = new THREE.MeshBasicMaterial({ map: texture, side: THREE.FrontSide, transparent: true, opacity: 1 });
    shadeArtwork(backMaterial);
    const back = new THREE.Mesh(backGeometry, backMaterial);
    back.rotation.y = Math.PI;
    back.position.z = -BOARD_THICKNESS - 0.004;
    back.userData['artworkFace'] = 'back';
    board.add(back);
    this.geometries.push(backingGeometry, backGeometry);
    this.scene.add(board);
    this.boards.push(board);
    this.geometries.push(geometry);
    this.materials.push(material, backMaterial);
  }

  setQuality(quality: Quality): void { this.environment.setQuality(quality); }
  setEdgeFinish(finish: EdgeFinish): void {
    this.edgeFinish = finish;
    this.boards.forEach(board => {
      const backing = board.children[0] as THREE.Mesh | undefined;
      if (!backing) return;
      const previous = backing.material;
      backing.material = this.cloneBackingMaterials();
      (Array.isArray(previous) ? previous : [previous]).forEach(material => material.dispose());
    });
  }
  getEdgeFinish(): EdgeFinish { return this.edgeFinish; }

  isFocusSettled(): boolean { return this.navigation.isFocusSettled(); }

  getFocusedMeta(): { kind: string; workIndex: number; poster: string | null } | null {
    if (this.selected < 0) return null;
    const board = this.activeBoards[this.selected];
    const workIndex = typeof board?.userData['workIndex'] === 'number' ? board.userData['workIndex'] as number : -1;
    if (workIndex < 0) return null;
    return { kind: WORKS[workIndex].type, workIndex, poster: this.getFocusedImage(this.selected + 1) };
  }

  getFocusedScreenRect(): ScreenRect | null {
    if (this.selected < 0) return null;
    const board = this.activeBoards[this.selected];
    if (!board) return null;
    this.camera.updateMatrixWorld();
    board.updateWorldMatrix(true, false);
    const { width, height } = boardDimensions(board);
    const corners = [-1, 1].flatMap(x => [-1, 1].map(y => board.localToWorld(new THREE.Vector3(x * width / 2, y * height / 2, 0)).project(this.camera)));
    const canvas = this.renderer.domElement;
    return rectFromNdcCorners(corners, canvas.clientWidth, canvas.clientHeight);
  }

  getFocusedImage(position: number): string | null {
    const board = this.activeBoards[position - 1];
    const index = typeof board?.userData['workIndex'] === 'number' ? board.userData['workIndex'] as number : -1;
    if (index < 0) return null;
    const image = (board?.material as THREE.MeshBasicMaterial).map?.image;
    // 3D ZOOM は表示中 LOD ではなく原本、動画は高画質の静止ポスターを使う。
    return image instanceof HTMLCanvasElement ? image.toDataURL() : imageUrl(index);
  }

  setPaused(paused: boolean): void {
    if (this.paused !== paused) this.perfEvent?.('pause', paused);
    this.paused = paused;
    if (paused) { this.stopTour(); this.input.clear(); }
  }
  setMap(canvas: HTMLCanvasElement): void { this.mapCanvas = canvas; }
  setZoomListener(listener: () => void): void { this.zoomListener = listener; }
  private notifySelection(): void {
    const board = this.activeBoards[this.displayed];
    const work = board && WORKS[board.userData['workIndex']];
    this.selectionListener?.(this.selected + 1, this.displayed + 1, this.activeBoards.length, work?.caption ?? '', work?.type ?? '');
  }
  setSelectionListener(listener: NonNullable<WhiteboxEngine['selectionListener']>): void {
    this.selectionListener = listener;
    this.navigation.setArrivalListener(index => {
      this.arrived = index;
      this.notifySelection();
    });
    this.navigation.setSelectionListener(index => {
      this.selected = index;
      this.boards.forEach(item => {
        const fog = item !== this.activeBoards[index];
        const faces = [item, item.children.find(child => child.userData['artworkFace'] === 'back')].filter(Boolean) as THREE.Mesh[];
        faces.forEach(face => {
          const material = face.material as THREE.MeshBasicMaterial;
          if (material.fog !== fog) { material.fog = fog; material.needsUpdate = true; }
        });
      });
      this.arrived = -1;
      this.notifySelection();
    });
    this.notifySelection();
  }
  setTourListener(listener: (active: boolean) => void): void { this.navigation.setTourListener(listener); }
  startTour(fromIndex?: number, end?: TourEndTrial): void {
    this.retreatContext = undefined;
    if (this.uiState === 'clear') {
      const start = fromIndex ?? (this.selected >= 0 ? this.selected : 0);
      this.navigation.startTour(start, end ?? this.tourEnd, true);
      return;
    }
    this.navigation.startTour();
  }
  stopTour(): void { this.navigation.stopTour(this.uiState === 'clear'); }
  setLayout(name: LayoutName | 'winding'): void { this.layout = name; this.rebuildLayout(); }
  setSpaceTrial(trial: SpaceTrial): void { this.spaceTrial = trial; this.environment.setMistFog(trial === 'mist'); this.resetView(); }
  getSpaceTrial(): SpaceTrial { return this.spaceTrial; }
  setDebugCount(count: number): void { this.debugCount = parseDebugCount(true, String(count)); this.resetView(); }
  getDebugCount(): number { return this.debugCount; }
  focusWork(index: number): void { this.command({ type: 'focus', index }); }
  getLayoutSnapshot(): {
    aspect: number;
    fov: number;
    camera: { x: number; y: number; z: number; yaw: number };
    yaw: number;
    transitioning: boolean;
    boards: { x: number; y: number; z: number; yaw: number; width: number; height: number }[];
  } {
    return {
      aspect: this.camera.aspect,
      fov: this.camera.fov,
      camera: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z, yaw: this.camera.rotation.y },
      yaw: this.camera.rotation.y,
      transitioning: this.navigation.isTransitioning(),
      boards: this.activeBoards.map(board => {
        const size = boardDimensions(board);
        return { x: board.position.x, y: board.position.y, z: board.position.z, yaw: board.rotation.y, width: size.width, height: size.height };
      }),
    };
  }
  setWaterTrial(trial: WaterTrial): void { this.waterTrial = trial; this.environment.setWaterTrial(trial); }
  getWaterTrial(): WaterTrial { return this.waterTrial; }
  setWaterMotion(motion: WaterMotion): void { this.waterMotion = motion; this.environment.setWaterMotion(motion); }
  getWaterMotion(): WaterMotion { return this.waterMotion; }
  setWaterLook(look: WaterLook): void { this.waterLook = look; this.environment.setWaterLook(look); }
  getWaterLook(): WaterLook { return this.waterLook; }
  setDustTrial(trial: DustTrial): void { this.dustTrial = trial; this.environment.setDustTrial(trial); }
  getDustTrial(): DustTrial { return this.dustTrial; }
  setWalkRippleTrial(trial: WalkRippleTrial): void { this.walkRippleTrial = trial; this.environment.setWalkRippleTrial(trial); }
  getWalkRippleTrial(): WalkRippleTrial { return this.walkRippleTrial; }
  getWaterMotionSnapshot(): ReturnType<Environment['getWaterMotionSnapshot']> { return this.environment.getWaterMotionSnapshot(); }
  setMoveTrial(trial: MoveTrial): void { this.moveTrial = trial; this.navigation.setMoveTrial(trial); }
  getMoveTrial(): MoveTrial { return this.moveTrial; }
  getRippleSnapshot(): ReturnType<Environment['getRippleSnapshot']> { return this.environment.getRippleSnapshot(); }
  setLodTrial(trial: LodTrial): void { this.lodTrial = trial; this.artworkTextures.setTrial(trial); }
  getLodTrial(): LodTrial { return this.lodTrial; }
  getUiState(): UiStateTrial { return this.uiState; }
  getBackTrial(): BackTrial { return this.backTrial; }
  getTourEnd(): TourEndTrial { return this.tourEnd; }
  setUiState(trial: UiStateTrial): void {
    this.uiState = trial;
    this.notifySelection();
    this.navigation.setFocusFaceFallback(trial === 'clear');
    this.retreatContext = undefined;
    this.backTrial = parseBackTrial(true, trial, new URLSearchParams(window.location.search).get('back'));
    this.tourEnd = parseTourEndTrial(true, trial, new URLSearchParams(window.location.search).get('tourEnd'));
  }
  setBackTrial(trial: BackTrial): void { this.backTrial = this.uiState === 'clear' ? trial : 'pull'; }
  setTourEnd(trial: TourEndTrial): void { this.tourEnd = this.uiState === 'clear' ? trial : 'last'; }
  getLodSnapshot(): ArtworkLodSnapshot { return this.artworkTextures.snapshot(this.activeBoards, this.selected); }
  notePerfSettingsChange(): void { this.perfEvent?.('settings-control-changed'); }

  private perfConditions(hud: string) {
    const canvas = this.renderer.domElement;
    return {
      viewport: [window.innerWidth, window.innerHeight],
      canvasCss: [canvas.clientWidth, canvas.clientHeight],
      drawingBuffer: [canvas.width, canvas.height],
      deviceDpr: window.devicePixelRatio,
      renderDpr: this.renderer.getPixelRatio(),
      visibility: document.visibilityState,
      focused: document.hasFocus(),
      paused: this.paused,
      touring: this.navigation.isTouring(),
      selected: this.selected + 1,
      settings: {
        quality: this.getWaterMotionSnapshot().quality, layout: this.layout, space: this.spaceTrial,
        edges: this.edgeFinish, water: this.waterTrial, waterLook: this.waterLook,
        waterMotion: this.waterMotion, dust: this.dustTrial, walkRipple: this.walkRippleTrial,
        move: this.moveTrial, lod: this.lodTrial, hud, uiState: this.uiState,
        back: this.backTrial, tourEnd: this.tourEnd, works: this.activeBoards.length,
        variation: this.variation, orderSeed: this.orderSeed,
      },
    };
  }

  startPerfMeasure(durationMs = 30000, hud = () => 'unknown'): Promise<PerfSnapshot & {
    diagnostics?: { comparison: string };
  }> {
    if (!this.debug) return this.perfMeter.start(durationMs);
    this.cancelPerfMeasure('restarted');
    const start = this.perfConditions(hud());
    const gl = this.renderer.getContext();
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = extension ? String(gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)) : '';
    const rendererClass = /swiftshader|llvmpipe|softpipe|software|warp|lavapipe|basic render/i.test(renderer)
      ? 'software' : /intel|nvidia|amd|radeon|apple|adreno|mali|powervr/i.test(renderer)
        ? 'hardware-likely' : 'unknown';
    const started = performance.now();
    const events: { atMs: number; type: string; value?: boolean | string }[] = [];
    const reasons = new Set<string>();
    let omittedEvents = 0;
    if (start.visibility !== 'visible' || !start.focused) reasons.add('started-outside-focused-visible-window');
    if (start.paused) reasons.add('started-paused');
    const note = (type: string, value?: boolean | string) => {
      reasons.add(type);
      if (events.length < 64) events.push({ atMs: Math.round(performance.now() - started), type, value });
      else omittedEvents++;
    };
    const failuresBefore = new Map(this.imageFailures);
    this.perfEvent = note;
    return this.perfMeter.start(durationMs, started).then(result => {
      if (this.perfEvent === note) this.perfEvent = undefined;
      const end = this.perfConditions(hud());
      if (JSON.stringify(start.settings) !== JSON.stringify(end.settings)) reasons.add('settings-changed');
      if (start.focused !== end.focused || start.visibility !== end.visibility) reasons.add('window-state-changed');
      if (result.excludedHidden || result.excludedResume) reasons.add('visibility-exclusions');
      if (result.failed) reasons.add('measurement-failed');
      if ((result.frameDiagnostics?.intervalCounts['900–1100'] ?? 0) >= 2) reasons.add('repeated-near-one-second-gaps');
      const imageFailures = [...this.imageFailures].map(([id, total]) => ({
        id, before: failuresBefore.get(id) ?? 0, during: total - (failuresBefore.get(id) ?? 0),
      }));
      if (imageFailures.length) reasons.add('image-load-failures');
      const report = { ...result, diagnostics: {
        version: 1, start, end, rendererClass, events, omittedEvents, imageFailures,
        comparison: reasons.size ? 'review' : 'recorded', reasons: [...reasons],
      } };
      this.lastPerf = report;
      return report;
    });
  }
  cancelPerfMeasure(reason = 'cancelled'): void {
    const result = this.perfMeter.cancel(reason);
    if (result) this.lastPerf = result;
  }
  getPerfSnapshot(): PerfSnapshot { return this.lastPerf ?? this.perfMeter.snapshot(); }

  setVariation(value: number): void { this.variation = value; this.rebuildLayout(); }

  private rebuildLayout(): void {
    this.retreatContext = undefined;
    const restartTour = this.navigation.isTouring();
    this.navigation.stopTour();
    this.focusFade = [];
    this.ensureDebugBoards();
    const pool = this.boards.slice(0, Math.min(this.debugCount, this.boards.length));
    const order = debugOrder(pool.length, this.orderSeed);
    this.activeBoards = order.map(index => pool[index]);
    this.boards.forEach(board => { board.visible = this.activeBoards.includes(board); });
    const sizes = this.activeBoards.map(board => {
      const { width, height } = boardDimensions(board);
      return { width, height, id: String(board.userData['layoutId'] ?? board.uuid) };
    });
    let placements;
    if (usesArcLayout(this.spaceTrial) && this.activeBoards.length > 1) {
      const pose = arcEntrancePose(this.camera.aspect);
      placements = applyArcLayout(sizes, pose.position, pose.target, this.camera.aspect, LAYOUT_SETTINGS.gap);
    } else {
      const raw = this.layout === 'winding' ? winding(sizes, LAYOUT_SETTINGS.gap, this.variation) : LAYOUTS[this.layout].place(sizes, LAYOUT_SETTINGS.gap);
      const fitCamera = this.spaceTrial === 'camera' || this.spaceTrial === 'field' ? this.layoutCamera() : this.camera.position;
      placements = fitLayoutToLoop(raw, sizes, fitCamera, LAYOUT_SETTINGS.gap);
      if (this.spaceTrial === 'field' && this.activeBoards.length > 1) {
        const first = placements[0], second = placements[1];
        const pose = defaultEntrancePose(first, second, this.camera.aspect);
        placements = applyEntranceField(placements, sizes, pose.position, pose.target, this.camera.aspect, LAYOUT_SETTINGS.gap);
      }
    }
    placements.forEach((placement, i) => {
      this.activeBoards[i].position.set(placement.x, placement.y, placement.z);
      this.activeBoards[i].rotation.set(0, placement.yaw, 0);
    });
    this.scene.updateMatrixWorld(true);
    wrapBoards(this.activeBoards, this.camera.position);
    this.scene.updateMatrixWorld(true);
    this.navigation.setBoards(this.activeBoards);
    if (restartTour) this.navigation.startTour();
  }

  private layoutCamera(): THREE.Vector3 {
    if (!this.activeBoards.length) return this.camera.position;
    const first = this.activeBoards[0];
    const second = this.activeBoards[Math.min(1, this.activeBoards.length - 1)];
    return defaultEntrancePose(first.position, second.position, this.camera.aspect).position;
  }

  resetView(): void {
    this.navigation.stopTour();
    if (!this.activeBoards.length) return;
    const first = this.activeBoards[0];
    const second = this.activeBoards[Math.min(1, this.activeBoards.length - 1)];
    // 入口位置は板の向きに引きずられない。向きのばらつきは入口から見える。
    const base = defaultEntrancePose(first.position, second.position, this.camera.aspect);
    this.navigation.reset(base.position, base.target);
    this.rebuildLayout();
    const view = usesArcLayout(this.spaceTrial)
      ? arcEntrancePose(this.camera.aspect)
      : this.spaceTrial === 'camera'
        ? cameraTrialPose(this.activeBoards[0].position, this.activeBoards[Math.min(1, this.activeBoards.length - 1)].position, this.camera.aspect)
        : defaultEntrancePose(this.activeBoards[0].position, this.activeBoards[Math.min(1, this.activeBoards.length - 1)].position, this.camera.aspect);
    this.environment.setMistFog(this.spaceTrial === 'mist');
    this.navigation.reset(view.position, view.target);
  }

  command(command: Command): void {
    if (this.paused) return;
    if (command.type !== 'move' || command.x || command.y || command.z) this.retreatContext = undefined;
    if (command.type === 'release' && this.uiState === 'clear' && this.backTrial === 'pull' && this.isFocusSettled()) {
      const board = this.activeBoards[this.selected];
      this.navigation.command({ type: 'release' });
      if (board) {
        const view = chooseRetreatStand(this.camera, board, this.activeBoards);
        if (view) {
          this.navigation.command({ type: 'retreat', position: view.position, lookAt: view.lookAt, via: view.via });
          // In the portrait layout a visible neighbor may be deep in the existing fog.
          if (this.camera.aspect < 0.8 && view.context && view.position.distanceTo(view.context.position) > 18) {
            this.retreatContext = view.context;
          }
        }
      }
      return;
    }
    this.navigation.command(command);
  }

  private pick(x: number, y: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2((x - rect.left) / rect.width * 2 - 1, -(y - rect.top) / rect.height * 2 + 1), this.camera);
    const hits = raycaster.intersectObjects(this.activeBoards, true);
    for (const hit of hits) {
      if (!hit.object.userData['artworkFace']) continue;
      let object: THREE.Object3D | null = hit.object;
      let board: THREE.Mesh | undefined;
      while (object) {
        const match = this.activeBoards.find(item => item === object);
        if (match) { board = match; break; }
        object = object.parent;
      }
      if (!board) continue;
      const index = this.activeBoards.indexOf(board);
      const opacity = (board.material as THREE.MeshBasicMaterial).opacity;
      if (this.selected >= 0 ? opacity < 0.2 : hitsThrough(opacity)) continue;
      if (index === this.selected && this.navigation.isFocusSettled()) { this.zoomListener?.(); return; }
      this.command({ type: 'focus', index });
      return;
    }
    const floorHit = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), floorHit)) {
      floorHit.y = 1.65;
      this.command({ type: 'walk', position: floorHit });
    }
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.container;
    if (!clientWidth || !clientHeight) return;
    this.perfEvent?.('resize', `${clientWidth}x${clientHeight}`);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    // 縦長画面でも初期配置全体が視野に収まるよう横方向の視野を確保する。
    this.camera.fov = this.camera.aspect < 0.8 ? 70 : this.camera.aspect < 1.2 ? 62 : 54;
    this.camera.updateProjectionMatrix();
  }

  private render(time: number): void {
    const callbackStart = this.perfMeter.isRunning ? performance.now() : null;
    const delta = this.previousTime ? (time - this.previousTime) / 1000 : 0;
    this.previousTime = time;
    if (!this.paused) {
      this.scene.updateMatrixWorld(true);
      this.updateBoardVisibility();
      this.navigation.update(delta);
    }
    this.syncFocusTrial(this.paused ? 0 : delta);
    if (!this.paused) {
      for (const [board, uniform] of this.artworkFogLift) {
        uniform.value = THREE.MathUtils.damp(uniform.value, board === this.retreatContext ? 0.22 : 0, 5, delta);
      }
    }
    wrapBoards(this.activeBoards, this.camera.position);
    this.scene.updateMatrixWorld(true);
    this.updateBoardVisibility();
    this.environment.update(this.boards, this.camera, this.paused ? 0 : delta, {
      touring: this.navigation.isTouring(),
      transitioning: this.navigation.isTransitioning(),
    });
    this.artworkTextures.update({
      camera: this.camera,
      boards: this.activeBoards,
      selected: this.selected,
      viewportHeight: this.container.clientHeight,
      pixelRatio: this.renderer.getPixelRatio(),
      now: time,
    });
    this.renderer.render(this.scene, this.camera);
    this.drawMap();
    const measured = this.perfMeter.sample({
      now: time,
      hidden: document.hidden,
      callbackMs: callbackStart === null ? undefined : Math.round((performance.now() - callbackStart) * 10) / 10,
      drawCalls: this.renderer.info.render.calls,
      textures: this.renderer.info.memory.textures,
    });
    if (measured) this.lastPerf = measured;
    this.elapsed += delta;
    this.frames++;
    if (this.elapsed >= 0.5) {
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      const lod = this.artworkTextures.snapshot(this.activeBoards, this.selected);
      const estimateMiB = (lod.estimatedBytes / 1024 / 1024).toFixed(2);
      this.stats.textContent = `live FPS: ${(this.frames / this.elapsed).toFixed(1)} (非正式) | Draw calls: ${this.renderer.info.render.calls} | tex ${this.renderer.info.memory.textures} | LOD ${this.lodTrial} ~${estimateMiB} MiB | ${size.x} × ${size.y} | DPR: ${this.renderer.getPixelRatio()}`;
      this.frames = 0;
      this.elapsed = 0;
    }
  }

  private cloneBackingMaterials(): THREE.Material[] {
    return backingMaterials(this.edgeFinish, this.matteBoardMaterial, this.glassEdgeMaterial).map(material => {
      const cloned = material.clone();
      cloned.transparent = true;
      cloned.opacity = 1;
      this.materials.push(cloned);
      return cloned;
    });
  }

  private syncFocusTrial(delta: number): void {
    const focused = usesFocusTrial(this.spaceTrial) && this.selected >= 0 && this.navigation.isFocusSettled();
    const targets = focused
      ? focusNeighborOpacity(this.camera, this.activeBoards, this.selected)
      : this.activeBoards.map(() => 1);
    if (this.focusFade.length !== this.activeBoards.length) this.focusFade = this.activeBoards.map(() => 1);
    this.activeBoards.forEach((board, index) => {
      this.focusFade[index] = approachOpacity(this.focusFade[index] ?? 1, targets[index] ?? 1, delta);
    });
  }

  private updateBoardVisibility(): void {
    const hero = this.selected >= 0 ? this.activeBoards[this.selected] : undefined;
    this.boards.forEach(board => {
      const focusedHero = board === hero;
      const activeIndex = this.activeBoards.indexOf(board);
      let opacity = 1;
      if (hero && !focusedHero && sightBlocked(this.camera.position, hero, board)) opacity = 0;
      else if (!hero) opacity = moveFadeOpacity(boardSurfaceDistance(this.camera.position, board), false);
      if (activeIndex >= 0) opacity *= this.focusFade[activeIndex] ?? 1;
      const faces = [board, board.children.find(child => child.userData['artworkFace'] === 'back')].filter(Boolean) as THREE.Mesh[];
      faces.forEach(face => {
        const material = face.material as THREE.MeshBasicMaterial;
        material.opacity = opacity;
        material.depthWrite = opacity > 0.98;
      });
      const backing = board.children.find(child => !child.userData['artworkFace']) as THREE.Mesh | undefined;
      if (backing) {
        backing.visible = opacity > 0.08;
        const materials = Array.isArray(backing.material) ? backing.material : [backing.material];
        materials.forEach(material => {
          material.transparent = opacity < 0.98;
          material.opacity = opacity;
          material.depthWrite = opacity > 0.98;
        });
      }
      board.userData['fadeOpacity'] = opacity;
      board.userData['passThrough'] = hero
        ? opacity < 0.95
        : boardSurfaceDistance(this.camera.position, board) < VIEWING.fadeStart;
    });
  }

  private drawMap(): void {
    const canvas = this.mapCanvas;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const points = this.activeBoards.map(board => board.position);
    const all = [...points, this.camera.position];
    const minX = Math.min(...all.map(p => p.x)), maxX = Math.max(...all.map(p => p.x));
    const minZ = Math.min(...all.map(p => p.z)), maxZ = Math.max(...all.map(p => p.z));
    const scale = (canvas.width - 14) / Math.max(maxX - minX, maxZ - minZ, 1);
    const x = (v: number) => canvas.width / 2 + (v - (minX + maxX) / 2) * scale;
    const y = (v: number) => canvas.height / 2 + (v - (minZ + maxZ) / 2) * scale;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = ctx.fillStyle = '#222222';
    ctx.lineWidth = 1;
    if (this.uiState === 'clear') {
      points.forEach((p, i) => {
        ctx.beginPath();
        ctx.arc(x(p.x), y(p.z), i === this.displayed ? 5 : 2, 0, Math.PI * 2);
        if (i === this.displayed) { ctx.lineWidth = 1.6; ctx.stroke(); ctx.lineWidth = 1; }
        else ctx.fill();
      });
      const heading = mapHeadingAngle(this.camera.rotation.y);
      ctx.save();
      ctx.translate(x(this.camera.position.x), y(this.camera.position.z));
      ctx.rotate(heading);
      ctx.beginPath();
      ctx.moveTo(6.2, 0);
      ctx.lineTo(-4.2, 3.6);
      ctx.lineTo(-4.2, -3.6);
      ctx.closePath();
      ctx.strokeStyle = '#eef3f5';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fill();
      ctx.restore();
      return;
    }
    points.forEach((p, i) => {
      ctx.beginPath(); ctx.arc(x(p.x), y(p.z), i === this.displayed ? 4 : 2, 0, Math.PI * 2);
      if (i === this.displayed) ctx.stroke(); else ctx.fill();
    });
    ctx.beginPath(); ctx.arc(x(this.camera.position.x), y(this.camera.position.z), 4, 0, Math.PI * 2); ctx.stroke();
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('focus', this.onFocus);
    window.removeEventListener('blur', this.onBlur);
    this.cancelPerfMeasure('disposed');
    this.observer.disconnect();
    this.input.dispose();
    this.environment.dispose();
    this.geometries.forEach(geometry => geometry.dispose());
    this.materials.forEach(material => material.dispose());
    this.matteBoardMaterial.dispose();
    this.glassEdgeMaterial.dispose();
    this.mistEnvironment.dispose();
    this.mistPmrem?.dispose();
    this.artworkTextures.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
