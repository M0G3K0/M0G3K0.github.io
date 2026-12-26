import * as THREE from 'three';
import { LAYOUTS, LAYOUT_SETTINGS, LayoutName, winding } from './layouts';
import { Command, Navigation, NavigationInput } from './navigation';
import { Environment, Quality, selectQuality } from './environment';
import { WORKS } from '../../../domain/works/works';

// Step 1 の検証用寸法。最終的な作品配置や作品データとは独立させる。
const ILLUST_RATIOS = [1.44, 1.13, 1.06, 2.29, 1.44, 1.43, 1.06, 0.68, 0.71, 0.94];
let illustIndex = 0;
const RATIOS = WORKS.map(work => work.type === 'movie' ? 16 / 9 : ILLUST_RATIOS[illustIndex++]);
export type WorkFilter = 'all' | 'illust' | 'movie';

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
  private variation = 1;
  private filter: WorkFilter = 'all';
  private readonly observer: ResizeObserver;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private mapCanvas?: HTMLCanvasElement;
  private paused = false;
  private selected = -1;
  private previousTime = 0;
  private elapsed = 0;
  private frames = 0;

  constructor(private readonly container: HTMLElement, private readonly stats: HTMLElement, context: WebGL2RenderingContext, canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.scene.background = new THREE.Color('#eeeeee');
    this.camera.position.set(0, 1.6, 5);
    this.camera.lookAt(0, 1, -5);
    this.makeScene();
    this.environment = new Environment(this.scene, this.boards);
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    this.initialQuality = selectQuality(window.devicePixelRatio || 1, navigator.hardwareConcurrency || 4, memory);
    this.environment.setQuality(this.initialQuality);
    this.scene.updateMatrixWorld(true);
    this.activeBoards = [...this.boards];
    this.navigation = new Navigation(this.camera, this.activeBoards);
    this.input = new NavigationInput(canvas, command => this.command(command), (x, y) => this.pick(x, y));
    Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%', touchAction: 'none' });
    this.container.appendChild(canvas);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
    this.setLayout('winding');
    this.resetView();
    this.renderer.setAnimationLoop((time) => this.render(time));
  }

  private makeScene(): void {
    RATIOS.forEach((ratio, index) => {
      const height = 2;
      const geometry = new THREE.PlaneGeometry(height * ratio, height);
      const label = document.createElement('canvas');
      label.width = Math.round(512 * ratio);
      label.height = 512;
      const ctx = label.getContext('2d');
      if (!ctx) throw new Error('作品番号を描画できません');
      ctx.fillStyle = '#fafafa';
      ctx.fillRect(0, 0, label.width, label.height);
      ctx.fillStyle = '#555555';
      ctx.font = '120px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(index + 1).padStart(2, '0'), label.width / 2, label.height / 2);
      const texture = new THREE.CanvasTexture(label);
      texture.colorSpace = THREE.SRGBColorSpace;
      const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
      const board = new THREE.Mesh(geometry, material);
      const backingGeometry = new THREE.BoxGeometry(height * ratio, height, 0.03);
      const backingMaterial = new THREE.MeshLambertMaterial({ color: '#c6d0d4' });
      const backing = new THREE.Mesh(backingGeometry, backingMaterial);
      backing.position.z = -0.017;
      board.add(backing);
      this.geometries.push(backingGeometry);
      this.materials.push(backingMaterial);
      this.scene.add(board);
      this.boards.push(board);
      this.geometries.push(geometry);
      this.materials.push(material);
      this.textures.push(texture);
    });
  }

  setQuality(quality: Quality): void { this.environment.setQuality(quality); }

  getFocusedImage(position: number): string | null {
    const board = this.activeBoards[position - 1];
    const image = (board?.material as THREE.MeshBasicMaterial | undefined)?.map?.image;
    return image instanceof HTMLCanvasElement ? image.toDataURL() : null;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) { this.navigation.stopTour(); this.input.clear(); }
  }
  setMap(canvas: HTMLCanvasElement): void { this.mapCanvas = canvas; }
  setSelectionListener(listener: (position: number, total: number, title: string, kind: string) => void): void {
    this.navigation.setSelectionListener(index => {
      this.selected = index;
      this.boards.forEach((item, i) => {
        const material = item.material as THREE.MeshBasicMaterial;
        const fog = item !== this.activeBoards[index];
        if (material.fog !== fog) { material.fog = fog; material.needsUpdate = true; }
      });
      const board = this.activeBoards[index];
      const workIndex = board ? this.boards.indexOf(board) : -1;
      listener(index + 1, this.activeBoards.length, workIndex >= 0 ? WORKS[workIndex].caption : '', workIndex >= 0 ? WORKS[workIndex].type : '');
    });
    listener(0, this.activeBoards.length, '', '');
  }
  setTourListener(listener: (active: boolean) => void): void { this.navigation.setTourListener(listener); }
  startTour(): void { this.navigation.startTour(); }
  stopTour(): void { this.navigation.stopTour(); }
  setFilter(filter: WorkFilter): void { this.filter = filter; this.rebuildLayout(); }
  setLayout(name: LayoutName | 'winding'): void { this.layout = name; this.rebuildLayout(); }

  setVariation(value: number): void { this.variation = value; this.rebuildLayout(); }

  private rebuildLayout(): void {
    const restartTour = this.navigation.isTouring();
    this.navigation.stopTour();
    this.activeBoards = this.boards.filter((board, i) => {
      board.visible = this.filter === 'all' || WORKS[i].type === this.filter;
      return board.visible;
    });
    const sizes = this.activeBoards.map(board => {
      const { width, height } = (board.geometry as THREE.PlaneGeometry).parameters;
      const index = this.boards.indexOf(board);
      return { width, height, id: WORKS[index].image ?? WORKS[index].youtubeId ?? String(index) };
    });
    const placements = this.layout === 'winding' ? winding(sizes, LAYOUT_SETTINGS.gap, this.variation) : LAYOUTS[this.layout].place(sizes, LAYOUT_SETTINGS.gap);
    placements.forEach((placement, i) => {
      this.activeBoards[i].position.set(placement.x, placement.y, placement.z);
      this.activeBoards[i].rotation.set(0, placement.yaw, 0);
    });
    this.scene.updateMatrixWorld(true);
    this.navigation.setBoards(this.activeBoards);
    if (restartTour) this.navigation.startTour();
  }

  resetView(): void {
    this.navigation.stopTour();
    if (!this.activeBoards.length) return;
    const first = this.activeBoards[0];
    const position = new THREE.Vector3(0, 1.6, 6);
    const target = first.position.clone();
    this.navigation.reset(position, target);
  }

  command(command: Command): void { if (!this.paused) this.navigation.command(command); }

  private pick(x: number, y: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2((x - rect.left) / rect.width * 2 - 1, -(y - rect.top) / rect.height * 2 + 1), this.camera);
    const hit = raycaster.intersectObjects(this.activeBoards)[0];
    if (hit) { this.command({ type: 'focus', index: this.activeBoards.indexOf(hit.object as THREE.Mesh) }); return; }
    const floorHit = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), floorHit)) {
      floorHit.y = 1.6;
      this.command({ type: 'walk', position: floorHit });
    }
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.container;
    if (!clientWidth || !clientHeight) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    // 縦長画面でも初期配置全体が視野に収まるよう横方向の視野を確保する。
    this.camera.fov = this.camera.aspect < 0.8 ? 70 : this.camera.aspect < 1.2 ? 62 : 54;
    this.camera.updateProjectionMatrix();
  }

  private render(time: number): void {
    const delta = this.previousTime ? (time - this.previousTime) / 1000 : 0;
    this.previousTime = time;
    if (!this.paused) this.navigation.update(delta);
    this.environment.update(this.boards);
    this.renderer.render(this.scene, this.camera);
    this.drawMap();
    this.elapsed += delta;
    this.frames++;
    if (this.elapsed >= 0.5) {
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.stats.textContent = `FPS: ${(this.frames / this.elapsed).toFixed(1)} | Draw calls: ${this.renderer.info.render.calls} | ${size.x} × ${size.y} | DPR: ${this.renderer.getPixelRatio()}`;
      this.frames = 0;
      this.elapsed = 0;
    }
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
    ctx.strokeRect(0.5, 0.5, canvas.width - 1, canvas.height - 1);
    points.forEach((p, i) => {
      ctx.beginPath(); ctx.arc(x(p.x), y(p.z), i === this.selected ? 4 : 2, 0, Math.PI * 2);
      if (i === this.selected) ctx.stroke(); else ctx.fill();
    });
    ctx.beginPath(); ctx.arc(x(this.camera.position.x), y(this.camera.position.z), 4, 0, Math.PI * 2); ctx.stroke();
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.observer.disconnect();
    this.input.dispose();
    this.environment.dispose();
    this.geometries.forEach(geometry => geometry.dispose());
    this.materials.forEach(material => material.dispose());
    this.textures.forEach(texture => texture.dispose());
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
