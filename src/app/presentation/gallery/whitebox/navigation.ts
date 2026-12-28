import * as THREE from 'three';
import { findPath, safeMove } from './pathfinding';
import { retreatPathClear } from './retreat-position';
import { focusWithNeighbors } from './focus-position';

// Step 2 の操作検証用。実機で触って調整する値。
export const NAVIGATION = {
  speed: 2.8, acceleration: 14 / 3, damping: 10 / 3,
  lookSensitivity: 0.0022 * 1.2,
  pitchLimit: 1.05, focusHeight: 0.58, focusWidth: 0.70, focusDuration: 1.8,
  bounds: { minX: -18, maxX: 18, minY: 0.5, maxY: 20, minZ: -18, maxZ: 35 },
  dragThreshold: 5, tourDwell: 3,
} as const;

export type Command =
  | { type: 'move'; x: number; y: number; z: number }
  | { type: 'look'; x: number; y: number }
  | { type: 'focus'; index: number }
  | { type: 'walk'; position: THREE.Vector3 }
  | { type: 'retreat'; position: THREE.Vector3; lookAt?: THREE.Vector3; via?: THREE.Vector3 }
  | { type: 'next' | 'previous' | 'release' };

export class Navigation {
  private readonly velocity = new THREE.Vector3();
  private readonly movement = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  // カメラの選択状態のみ。動画再生状態は Step 7 で別に管理する。
  private selected = -1;
  private transition?: { points: THREE.Vector3[]; lengths: number[]; total: number; fromYaw: number; fromPitch: number; yaw: number; pitch: number; elapsed: number };
  private focused = false;
  private allowOtherFocusFace = false;
  isFocusSettled(): boolean { return this.focused && !this.transition && this.selected >= 0; }
  isTransitioning(): boolean { return !!this.transition; }
  private path: THREE.Vector3[] = [];
  private touring = false;
  private dwell = 0;
  private tourOrigin = 0;
  private tourEnd: 'last' | 'loop' = 'last';
  private keepFocusAtTourEnd = false;
  private onSelectionChange: (index: number) => void = () => {};
  private onTourChange: (active: boolean) => void = () => {};

  setSelectionListener(listener: (index: number) => void): void { this.onSelectionChange = listener; }
  setTourListener(listener: (active: boolean) => void): void { this.onTourChange = listener; }
  isTouring(): boolean { return this.touring; }
  setFocusFaceFallback(enabled: boolean): void { this.allowOtherFocusFace = enabled; }
  setBoards(boards: THREE.Mesh[]): void {
    this.boards = boards;
    this.selected = -1;
    this.onSelectionChange(-1);
    this.transition = undefined;
    this.focused = false;
  }
  startTour(fromIndex = 0, end: 'last' | 'loop' = 'last', keepFocusAtEnd = false): void {
    if (!this.boards.length) { this.stopTour(); return; }
    const index = Math.max(0, Math.min(this.boards.length - 1, fromIndex));
    this.touring = true;
    this.dwell = 0;
    this.tourOrigin = index;
    this.tourEnd = end;
    this.keepFocusAtTourEnd = keepFocusAtEnd;
    this.onTourChange(true);
    if (this.selected === index && this.focused && !this.transition) return;
    this.focus(index);
  }
  stopTour(keepSettledFocus = false): void {
    if (!this.touring) return;
    const settled = this.isFocusSettled();
    this.touring = false;
    this.transition = undefined;
    this.focused = keepSettledFocus && settled;
    if (keepSettledFocus && !settled) this.onSelectionChange(-1);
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
      case 'retreat': this.retreat(command.position, command.lookAt, command.via); break;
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
    const center = board.getWorldPosition(new THREE.Vector3());
    let to = focusWithNeighbors(this.camera, this.boards, index);
    let path = findPath(this.camera.position, to, this.boards);
    // Portrait framing can put the preferred viewing point inside a different board.
    if (this.allowOtherFocusFace && !this.reachesFocus(path, to)) {
      to = focusWithNeighbors(this.camera, this.boards, index, true);
      path = findPath(this.camera.position, to, this.boards);
    }
    const direction = center.clone().sub(to).normalize();
    let targetYaw = Math.atan2(-direction.x, -direction.z);
    targetYaw = this.yaw + THREE.MathUtils.euclideanModulo(targetYaw - this.yaw + Math.PI, 2 * Math.PI) - Math.PI;
    if (!this.reachesFocus(path, to)) { this.selected = -1; this.transition = undefined; this.path = []; this.focused = false; this.onSelectionChange(-1); this.stopTour(); return; }
    this.startPath(path, targetYaw, Math.asin(direction.y));
  }

  private reachesFocus(path: THREE.Vector3[] | null, target: THREE.Vector3): path is THREE.Vector3[] {
    return !!path?.length && path[path.length - 1].distanceTo(target) <= 0.15;
  }

  private walk(position: THREE.Vector3): void {
    this.focused = false; this.onSelectionChange(-1); this.velocity.set(0, 0, 0);
    const path = findPath(this.camera.position, position, this.boards) ?? [];
    if (path.length) this.startPath(path, this.yaw, this.pitch);
  }

  private retreat(position: THREE.Vector3, lookAt?: THREE.Vector3, via?: THREE.Vector3): void {
    this.focused = false; this.onSelectionChange(-1); this.velocity.set(0, 0, 0);
    const path = via ? [via.clone(), position.clone()] : [position.clone()];
    const points = [this.camera.position, ...path];
    if (points.slice(1).some((point, index) => !retreatPathClear(points[index], point, this.boards))) return;
    let yaw = this.yaw, pitch = this.pitch;
    if (lookAt) {
      const direction = lookAt.clone().sub(position).normalize();
      yaw = Math.atan2(-direction.x, -direction.z);
      yaw = this.yaw + THREE.MathUtils.euclideanModulo(yaw - this.yaw + Math.PI, 2 * Math.PI) - Math.PI;
      pitch = Math.asin(direction.y);
    }
    this.startPath(path, yaw, pitch);
  }

  private startPath(path: THREE.Vector3[], yaw: number, pitch: number): void {
    const points = [this.camera.position.clone(), ...path.map(p => p.clone())];
    const lengths = points.slice(1).map((p, i) => p.distanceTo(points[i]));
    this.path = [];
    this.transition = { points, lengths, total: lengths.reduce((a, b) => a + b, 0), fromYaw: this.yaw, fromPitch: this.pitch, yaw, pitch, elapsed: 0 };
  }

  update(delta: number): void {
    const dt = Math.min(delta, 0.05);
    if (this.transition) {
      const t = this.transition;
      t.elapsed += dt;
      const progress = Math.min(t.elapsed / NAVIGATION.focusDuration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      let distance = eased * t.total;
      let segment = 0;
      while (segment < t.lengths.length - 1 && distance > t.lengths[segment]) distance -= t.lengths[segment++];
      const length = t.lengths[segment];
      this.camera.position.copy(t.points[segment]).lerp(t.points[segment + 1], length > 0 ? Math.min(1, distance / length) : 1);
      this.yaw = THREE.MathUtils.lerp(t.fromYaw, t.yaw, eased);
      this.pitch = THREE.MathUtils.lerp(t.fromPitch, t.pitch, eased);
      if (progress === 1) this.transition = undefined;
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
        const next = (this.selected + 1) % this.boards.length;
        if (this.tourEnd === 'loop') {
          if (this.selected < 0 || next === this.tourOrigin) this.stopTour(this.keepFocusAtTourEnd);
          else this.focus(next);
        } else if (this.selected + 1 < this.boards.length) this.focus(this.selected + 1);
        else this.stopTour(this.keepFocusAtTourEnd);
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
