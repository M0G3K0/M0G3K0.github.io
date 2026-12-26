import * as THREE from 'three';
import { findPath, safeMove } from './pathfinding';

// Step 2 の操作検証用。実機で触って調整する値。
export const NAVIGATION = {
  speed: 2.8, acceleration: 14 / 3, damping: 10 / 3, lookSensitivity: 0.0022,
  pitchLimit: 1.05, focusHeight: 0.58, focusWidth: 0.70, focusDuration: 1.8,
  bounds: { minX: -18, maxX: 18, minY: 0.5, maxY: 20, minZ: -18, maxZ: 35 },
  dragThreshold: 5, tourDwell: 3,
} as const;

export type Command =
  | { type: 'move'; x: number; y: number; z: number }
  | { type: 'look'; x: number; y: number }
  | { type: 'focus'; index: number }
  | { type: 'walk'; position: THREE.Vector3 }
  | { type: 'next' | 'previous' | 'release' };

export class Navigation {
  private readonly velocity = new THREE.Vector3();
  private readonly movement = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  // カメラの選択状態のみ。動画再生状態は Step 7 で別に管理する。
  private selected = -1;
  private transition?: { from: THREE.Vector3; to: THREE.Vector3; yaw: number; pitch: number; elapsed: number };
  private focused = false;
  private path: THREE.Vector3[] = [];
  private touring = false;
  private dwell = 0;
  private onSelectionChange: (index: number) => void = () => {};
  private onTourChange: (active: boolean) => void = () => {};

  setSelectionListener(listener: (index: number) => void): void { this.onSelectionChange = listener; }
  setTourListener(listener: (active: boolean) => void): void { this.onTourChange = listener; }
  isTouring(): boolean { return this.touring; }
  setBoards(boards: THREE.Mesh[]): void {
    this.boards = boards;
    this.selected = -1;
    this.onSelectionChange(-1);
    this.transition = undefined;
    this.focused = false;
  }
  startTour(): void {
    if (!this.boards.length) { this.stopTour(); return; }
    this.touring = true;
    this.dwell = 0;
    this.onTourChange(true);
    this.focus(0);
  }
  stopTour(): void {
    if (!this.touring) return;
    this.touring = false;
    this.transition = undefined;
    this.focused = false;
    this.onTourChange(false);
  }

  constructor(private readonly camera: THREE.PerspectiveCamera, private boards: THREE.Mesh[]) {
    const direction = new THREE.Vector3();
    camera.getWorldDirection(direction);
    this.yaw = Math.atan2(-direction.x, -direction.z);
    this.pitch = Math.asin(direction.y);
  }

  reset(position: THREE.Vector3, target: THREE.Vector3): void {
    this.transition = undefined; this.focused = false; this.selected = -1; this.onSelectionChange(-1);
    this.velocity.set(0, 0, 0); this.movement.set(0, 0, 0);
    this.camera.position.copy(position);
    const direction = target.clone().sub(position).normalize();
    this.yaw = Math.atan2(-direction.x, -direction.z); this.pitch = Math.asin(direction.y);
    this.camera.rotation.order = 'YXZ'; this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  command(command: Command): void {
    if (command.type !== 'move' || command.x || command.y || command.z) this.path = [];
    if (command.type !== 'move' || command.x || command.y || command.z) this.stopTour();
    switch (command.type) {
      case 'move':
        this.movement.set(command.x, command.y, command.z).clampLength(0, 1);
        if (this.movement.lengthSq()) { this.transition = undefined; this.focused = false; this.onSelectionChange(-1); }
        break;
      case 'look':
        this.transition = undefined;
        this.focused = false; this.onSelectionChange(-1);
        this.yaw -= command.x * NAVIGATION.lookSensitivity;
        this.pitch = THREE.MathUtils.clamp(this.pitch - command.y * NAVIGATION.lookSensitivity, -NAVIGATION.pitchLimit, NAVIGATION.pitchLimit);
        break;
      case 'walk': this.walk(command.position); break;
      case 'focus': this.focus(command.index); break;
      case 'next': if (this.boards.length) this.focus((this.selected + 1 + this.boards.length) % this.boards.length); break;
      case 'previous': if (this.boards.length) this.focus((this.selected < 0 ? 0 : this.selected - 1 + this.boards.length) % this.boards.length); break;
      case 'release': this.transition = undefined; this.focused = false; this.onSelectionChange(-1); break;
    }
  }

  private focus(index: number): void {
    const board = this.boards[index];
    if (!board) return;
    this.selected = index;
    this.onSelectionChange(index);
    this.focused = true;
    this.velocity.set(0, 0, 0);
    const geometry = board.geometry as THREE.PlaneGeometry;
    const { width, height } = geometry.parameters;
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(board.matrixWorld);
    const center = board.getWorldPosition(new THREE.Vector3());
    const probe = this.camera.clone();
    const corners = [-1, 1].flatMap(x => [-1, 1].map(y =>
      board.localToWorld(new THREE.Vector3(x * width / 2, y * height / 2, 0)),
    ));
    const fits = (distance: number): boolean => {
      probe.position.copy(center).addScaledVector(normal, distance);
      probe.position.y = 1.6;
      probe.lookAt(center);
      probe.updateMatrixWorld();
      const projected = corners.map(corner => corner.clone().project(probe));
      const xs = projected.map(point => point.x);
      const ys = projected.map(point => point.y);
      return (Math.max(...xs) - Math.min(...xs)) / 2 <= NAVIGATION.focusWidth
        && (Math.max(...ys) - Math.min(...ys)) / 2 <= NAVIGATION.focusHeight;
    };
    let low = 0.1;
    let high = 100;
    for (let i = 0; i < 30; i++) {
      const mid = (low + high) / 2;
      if (fits(mid)) high = mid; else low = mid;
    }
    const to = center.clone().addScaledVector(normal, high);
    to.y = 1.6;
    const direction = center.clone().sub(to).normalize();
    let targetYaw = Math.atan2(-direction.x, -direction.z);
    targetYaw = this.yaw + THREE.MathUtils.euclideanModulo(targetYaw - this.yaw + Math.PI, 2 * Math.PI) - Math.PI;
    const path = findPath(this.camera.position, to, this.boards);
    if (!path || path[path.length - 1].distanceTo(to) > 0.15) { this.focused = false; this.onSelectionChange(-1); return; }
    this.path = path;
    this.nextSegment(targetYaw, Math.asin(direction.y));
  }

  private walk(position: THREE.Vector3): void {
    this.focused = false; this.onSelectionChange(-1); this.velocity.set(0, 0, 0);
    this.path = findPath(this.camera.position, position, this.boards) ?? [];
    if (this.path.length) this.nextSegment(this.yaw, this.pitch);
  }

  private nextSegment(yaw: number, pitch: number): void {
    const to = this.path.shift();
    if (to) this.transition = { from: this.camera.position.clone(), to, yaw, pitch, elapsed: 0 };
  }

  update(delta: number): void {
    const dt = Math.min(delta, 0.05);
    if (this.transition) {
      const t = this.transition;
      const previous = Math.min(t.elapsed / NAVIGATION.focusDuration, 1);
      t.elapsed += dt;
      const progress = Math.min(t.elapsed / NAVIGATION.focusDuration, 1);
      const ease = (x: number) => 1 - Math.pow(1 - x, 3);
      const fraction = previous === 1 ? 1 : (ease(progress) - ease(previous)) / (1 - ease(previous));
      this.camera.position.lerp(t.to, fraction);
      this.yaw += (t.yaw - this.yaw) * fraction;
      this.pitch += (t.pitch - this.pitch) * fraction;
      if (progress === 1) { this.transition = undefined; if (this.path.length) this.nextSegment(t.yaw, t.pitch); }
    } else if (!this.focused) {
      const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const desired = right.multiplyScalar(this.movement.x).addScaledVector(forward, this.movement.z).add(new THREE.Vector3(0, this.movement.y, 0)).multiplyScalar(NAVIGATION.speed);
      if (this.movement.lengthSq()) {
        this.velocity.lerp(desired, 1 - Math.exp(-NAVIGATION.acceleration * dt));
      } else {
        this.velocity.multiplyScalar(Math.exp(-NAVIGATION.damping * dt));
      }
      const desiredPosition = this.camera.position.clone().addScaledVector(this.velocity, dt);
      this.camera.position.copy(safeMove(this.camera.position, desiredPosition, this.boards));
      // 配置範囲は案や作品数で変わるため、固定境界でカメラを引き戻さない。
    }
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    if (this.touring && !this.transition) {
      this.dwell += dt;
      if (this.dwell >= NAVIGATION.tourDwell) {
        this.dwell = 0;
        if (this.selected + 1 < this.boards.length) this.focus(this.selected + 1);
        else this.stopTour();
      }
    }
  }
}

export class NavigationInput {
  private readonly keys = new Set<string>();
  private pointer?: { id: number; x: number; y: number; startX: number; startY: number; started: number; dragged: boolean };
  private readonly abort = new AbortController();
  constructor(private readonly canvas: HTMLCanvasElement, private readonly send: (command: Command) => void, private readonly pick: (x: number, y: number) => void) {
    const options = { signal: this.abort.signal };
    window.addEventListener('keydown', e => {
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|BUTTON|A|SELECT)$/.test(e.target.tagName)) return;
      if (['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','Space','ShiftLeft','ShiftRight'].includes(e.code)) {
        e.preventDefault(); this.keys.add(e.code); this.move();
      }
    }, options);
    window.addEventListener('keyup', e => { this.keys.delete(e.code); this.move(); }, options);
    window.addEventListener('blur', () => { this.keys.clear(); this.move(); this.pointer = undefined; }, options);
    canvas.addEventListener('pointerdown', e => {
      if (this.pointer || e.button !== 0) return;
      this.pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, started: performance.now(), dragged: false };
      canvas.setPointerCapture(e.pointerId);
    }, options);
    canvas.addEventListener('pointermove', e => {
      const p = this.pointer;
      if (!p || p.id !== e.pointerId) return;
      if (!p.dragged && Math.hypot(e.clientX - p.startX, e.clientY - p.startY) >= NAVIGATION.dragThreshold) p.dragged = true;
      if (p.dragged) this.send({ type: 'look', x: e.clientX - p.x, y: e.clientY - p.y });
      p.x = e.clientX; p.y = e.clientY;
    }, options);
    canvas.addEventListener('pointerup', e => {
      const p = this.pointer;
      if (!p || p.id !== e.pointerId) return;
      this.pointer = undefined;
      if (!p.dragged && performance.now() - p.started < 600) this.pick(e.clientX, e.clientY);
    }, options);
    canvas.addEventListener('pointercancel', () => { this.pointer = undefined; }, options);
    canvas.addEventListener('lostpointercapture', () => { this.pointer = undefined; }, options);
  }
  private move(): void {
    const has = (key: string) => Number(this.keys.has(key));
    this.send({ type: 'move', x: has('KeyD') - has('KeyA'), y: Number(this.keys.has('KeyE') || this.keys.has('Space')) - Number(this.keys.has('KeyQ') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')), z: has('KeyW') - has('KeyS') });
  }
  clear(): void { this.keys.clear(); this.move(); this.pointer = undefined; }
  dispose(): void { this.abort.abort(); }
}
