import * as THREE from 'three';
import { blocked, findPath, safeMove } from './pathfinding';
import { nearRetreatPathClear, retreatPathChecker, retreatPathClear } from './retreat-position';
import { focusPosition, focusWithNeighbors } from './focus-position';
import {
  WALK_TRIAL,
  planMove,
  shortestYaw,
  smoothstep,
  walkDistanceAt,
  walkTurnDuration,
  type MoveTrial,
  type WalkPlan,
} from './move-trial';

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
  | { type: 'retreat'; position: THREE.Vector3; lookAt?: THREE.Vector3; via?: THREE.Vector3; near?: boolean }
  | { type: 'next' | 'previous' | 'release' };

export class Navigation {
  private readonly velocity = new THREE.Vector3();
  private readonly movement = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  // カメラの選択状態のみ。動画再生状態は Step 7 で別に管理する。
  private selected = -1;
  private transition?: {
    points: THREE.Vector3[]; lengths: number[]; total: number;
    fromYaw: number; fromPitch: number; yaw: number; pitch: number; elapsed: number;
    walk?: WalkPlan;
    manualWalk?: boolean;
    arrival?: { yaw: number; pitch: number; target: number; duration: number };
  };
  private moveTrial: MoveTrial = 'fixed';
  private focused = false;
  private sharedFocusRoute = false;
  private lastFocus?: {
    target: number; touring: boolean; from: number[]; center: number[];
    candidates: { face: string; length: number | null; reason: string; stand?: number[] }[];
    points: number[][]; face?: string; length?: number; turnDegrees?: number;
  };

  setSharedFocusRoute(enabled: boolean): void { this.sharedFocusRoute = enabled; }
  focusSnapshot() { return this.lastFocus; }

  private allowOtherFocusFace = false;
  isFocusSettled(): boolean { return this.focused && !this.transition && this.selected >= 0; }
  isTransitioning(): boolean { return !!this.transition; }
  isManualWalking(): boolean { return this.transition?.manualWalk === true; }

  /** Read-only pose for companions during a manual artwork approach. */
  focusDestination() {
    const travel = this.transition;
    if (!travel || !this.focused || this.touring) return;
    const position = travel.points.at(-1);
    return position ? { position, yaw: travel.yaw, pitch: travel.pitch } : undefined;
  }
  private path: THREE.Vector3[] = [];
  private touring = false;
  private dwell = 0;
  private tourOrigin = 0;
  private tourEnd: 'last' | 'loop' = 'last';
  private keepFocusAtTourEnd = false;
  private onSelectionChange: (index: number) => void = () => {};
  private onArrival: (index: number) => void = () => {};
  private onTourChange: (active: boolean) => void = () => {};

  setMoveTrial(trial: MoveTrial): void { this.moveTrial = trial; }
  getMoveTrial(): MoveTrial { return this.moveTrial; }
  setSelectionListener(listener: (index: number) => void): void { this.onSelectionChange = listener; }
  setArrivalListener(listener: (index: number) => void): void { this.onArrival = listener; }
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
      case 'retreat': this.retreat(command.position, command.lookAt, command.via, command.near); break;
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
    const start = this.camera.position.clone();
    const front = new THREE.Vector3(0, 0, 1).transformDirection(board.matrixWorld);
    const faceOf = (position: THREE.Vector3) => position.clone().sub(center).dot(front) >= 0 ? 'front' : 'back';
    const lengthOf = (points: THREE.Vector3[]) => points.reduce(
      (sum, point, i) => sum + point.distanceTo(i ? points[i - 1] : start), 0);
    const report: NonNullable<Navigation['lastFocus']> = {
      target: index + 1, touring: this.touring, from: start.toArray(), center: center.toArray(),
      candidates: [], points: [],
    };
    this.lastFocus = report;
    let to = focusWithNeighbors(this.camera, this.boards, index);
    // 縦画面では横長作品の鑑賞位置が別の板に重なることがある。
    // ツアーの着地点が塞がるときだけ、同じ面の正面で最短の空き位置まで下がる。
    if (!this.sharedFocusRoute && this.touring && blocked(to, this.boards)) {
      const outward = to.clone().sub(center).setY(0).normalize();
      for (let i = 0; i < 10 && blocked(to, this.boards); i++) to.addScaledVector(outward, 0.1);
    }
    let path: THREE.Vector3[] | null;
    if (this.sharedFocusRoute) {
      // Visibility fading must never turn an artwork into a traversable obstacle.
      const obstacles = this.boards.map(item => {
        if (!item.userData['passThrough']) return item;
        const solid = item.clone(false);
        solid.userData['passThrough'] = false;
        solid.updateMatrixWorld(true);
        return solid;
      });
      const routeClear = retreatPathChecker(obstacles);
      const viewClear = retreatPathChecker(obstacles.filter((_, obstacleIndex) => obstacleIndex !== index));
      let best = Infinity;
      path = null;
      for (const side of [1, -1]) {
        const normal = front.clone().multiplyScalar(side);
        const pose = focusPosition(this.camera, board, NAVIGATION.focusHeight, NAVIGATION.focusWidth, this.boards, normal);
        const lateral = new THREE.Vector3(normal.z, 0, -normal.x);
        // Keep the original framing first. In tight portrait views, try a
        // nearby oblique or closer stand when the straight sight line is blocked.
        for (const [extra, sideStep] of [
          [0, 0], [0.5, 0], [1, 0], [0, 0.8], [0, -0.8], [0, 1.6], [0, -1.6],
          [-0.8, 0], [-0.8, 1.2], [-0.8, -1.2], [-1.6, 0], [-1.6, 1.2], [-1.6, -1.2],
          [-2.4, 0], [-2.4, 1.2], [-2.4, -1.2],
        ]) {
          const target = pose.clone().addScaledVector(normal, extra).addScaledVector(lateral, sideStep);
          const face = side > 0 ? 'front' : 'back';
          if (target.clone().sub(center).dot(normal) < 1 || blocked(target, obstacles)) {
            report.candidates.push({ face, length: null, reason: 'stand blocked', stand: target.toArray() });
            continue;
          }
          if (!viewClear(target, center)) {
            report.candidates.push({ face, length: null, reason: 'view blocked', stand: target.toArray() });
            continue;
          }
          const candidate = findPath(start, target, obstacles, routeClear);
          if (!this.reachesFocus(candidate, target) || !candidate.every((point, i) => routeClear(i ? candidate[i - 1] : start, point))) {
            report.candidates.push({ face, length: null, reason: 'route blocked', stand: target.toArray() });
            continue;
          }
          const length = lengthOf(candidate);
          report.candidates.push({ face, length, reason: 'clear', stand: target.toArray() });
          const score = length + Math.abs(extra) + Math.abs(sideStep) + (side < 0 ? 8 : 0);
          if (score < best) { best = score; to = target; path = candidate; }
          break;
        }
      }
    } else {
      const tryLegacy = () => {
        const candidate = findPath(start, to, this.boards);
        const reaches = this.reachesFocus(candidate, to);
        report.candidates.push({ face: faceOf(to), length: reaches ? lengthOf(candidate) : null, reason: reaches ? 'legacy accepted' : 'legacy blocked' });
        return candidate;
      };
      path = tryLegacy();
      if (this.allowOtherFocusFace && !this.reachesFocus(path, to)) {
        to = focusWithNeighbors(this.camera, this.boards, index, true);
        path = tryLegacy();
      }
    }
    if (this.reachesFocus(path, to)) {
      report.points = [start, ...path].map(point => point.toArray());
      report.face = faceOf(to);
      report.length = lengthOf(path);
    }
    const direction = center.clone().sub(to).normalize();
    let targetYaw = Math.atan2(-direction.x, -direction.z);
    targetYaw = this.yaw + THREE.MathUtils.euclideanModulo(targetYaw - this.yaw + Math.PI, 2 * Math.PI) - Math.PI;
    report.turnDegrees = Math.abs(THREE.MathUtils.radToDeg(targetYaw - this.yaw));
    if (!this.reachesFocus(path, to)) { this.selected = -1; this.transition = undefined; this.path = []; this.focused = false; this.onSelectionChange(-1); this.stopTour(); return; }
    this.startPath(path, targetYaw, Math.asin(direction.y), false, this.sharedFocusRoute);
  }

  private reachesFocus(path: THREE.Vector3[] | null, target: THREE.Vector3): path is THREE.Vector3[] {
    return !!path?.length && path[path.length - 1].distanceTo(target) <= 0.15;
  }

  private walk(position: THREE.Vector3): void {
    this.focused = false; this.onSelectionChange(-1); this.velocity.set(0, 0, 0);
    const path = findPath(this.camera.position, position, this.boards) ?? [];
    if (path.length) this.startPath(path, this.yaw, this.pitch, true);
  }

  private retreat(position: THREE.Vector3, lookAt?: THREE.Vector3, via?: THREE.Vector3, near = false): void {
    this.focused = false; this.onSelectionChange(-1); this.velocity.set(0, 0, 0);
    const path = via ? [via.clone(), position.clone()] : [position.clone()];
    const points = [this.camera.position, ...path];
    if (points.slice(1).some((point, index) => !(near ? nearRetreatPathClear : retreatPathClear)(points[index], point, this.boards))) return;
    let yaw = this.yaw, pitch = this.pitch;
    if (lookAt) {
      const direction = lookAt.clone().sub(position).normalize();
      yaw = Math.atan2(-direction.x, -direction.z);
      yaw = this.yaw + THREE.MathUtils.euclideanModulo(yaw - this.yaw + Math.PI, 2 * Math.PI) - Math.PI;
      pitch = Math.asin(direction.y);
    }
    this.startPath(path, yaw, pitch);
  }

  private startPath(path: THREE.Vector3[], yaw: number, pitch: number, manualWalk = false, sharedFocus = false): void {
    const points = [this.camera.position.clone(), ...path.map(p => p.clone())];
    const lengths = points.slice(1).map((p, i) => p.distanceTo(points[i]));
    const total = lengths.reduce((a, b) => a + b, 0);
    this.path = [];
    const walk = planMove(this.moveTrial, this.touring && !sharedFocus, total);
    this.transition = {
      points, lengths, total, fromYaw: this.yaw, fromPitch: this.pitch, yaw, pitch, elapsed: 0,
      walk, manualWalk,
    };
  }

  private approachYaw(current: number, desired: number, dt: number): number {
    const target = shortestYaw(current, desired);
    const delta = target - current;
    const limit = WALK_TRIAL.yawRate * dt;
    if (Math.abs(delta) <= limit) return target;
    return current + Math.sign(delta) * limit;
  }

  private travelYaw(points: THREE.Vector3[], lengths: number[], distance: number): number {
    let segment = 0;
    let remain = distance;
    while (segment < lengths.length - 1 && remain > lengths[segment]) remain -= lengths[segment++];
    const from = points[segment];
    const to = points[Math.min(segment + 1, points.length - 1)];
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    if (dx * dx + dz * dz < 1e-8) return this.yaw;
    return Math.atan2(-dx, -dz);
  }

  private placeAlong(points: THREE.Vector3[], lengths: number[], distance: number): void {
    let segment = 0;
    let remain = distance;
    while (segment < lengths.length - 1 && remain > lengths[segment]) remain -= lengths[segment++];
    const length = lengths[segment] ?? 0;
    const next = points[Math.min(segment + 1, points.length - 1)];
    this.camera.position.copy(points[segment]).lerp(next, length > 0 ? Math.min(1, remain / length) : 1);
  }

  update(delta: number): void {
    const dt = Math.min(delta, 0.05);
    const wasMoving = this.isTransitioning();
    if (this.transition) {
      const t = this.transition;
      t.elapsed += dt;
      if (t.walk) {
        if (t.elapsed < t.walk.travelDuration) {
          const distance = walkDistanceAt(t.elapsed, t.walk, t.walk.accel);
          this.placeAlong(t.points, t.lengths, distance);
          const travelYaw = this.travelYaw(t.points, t.lengths, distance);
          const align = smoothstep(t.elapsed / Math.min(WALK_TRIAL.alignTime, Math.max(t.walk.travelDuration, 1e-3)));
          const desired = align < 1
            ? THREE.MathUtils.lerp(t.fromYaw, shortestYaw(t.fromYaw, travelYaw), align)
            : travelYaw;
          this.yaw = this.approachYaw(this.yaw, desired, dt);
          this.pitch = THREE.MathUtils.lerp(t.fromPitch, 0, align);
        } else {
          this.camera.position.copy(t.points[t.points.length - 1]);
          // 最後の折れ点で追従が遅れていても、直前の視線から正対する。
          if (!t.arrival) {
            const target = shortestYaw(this.yaw, t.yaw);
            const angle = Math.abs(target - this.yaw);
            // smoothstep の最大傾きは 1.5。小角や反転でも角速度の上限を守る。
            const duration = Math.max(walkTurnDuration(angle), 1.5 * angle / WALK_TRIAL.yawRate);
            t.arrival = { yaw: this.yaw, pitch: this.pitch, target, duration };
          }
          const { yaw, pitch, target, duration } = t.arrival;
          const elapsed = t.elapsed - t.walk.travelDuration;
          const turn = duration > 0 ? smoothstep(elapsed / duration) : 1;
          this.yaw = THREE.MathUtils.lerp(yaw, target, turn);
          this.pitch = THREE.MathUtils.lerp(pitch, t.pitch, turn);
          if (elapsed >= duration) this.transition = undefined;
        }
      } else {
        const progress = Math.min(t.elapsed / NAVIGATION.focusDuration, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        this.placeAlong(t.points, t.lengths, eased * t.total);
        this.yaw = THREE.MathUtils.lerp(t.fromYaw, t.yaw, eased);
        this.pitch = THREE.MathUtils.lerp(t.fromPitch, t.pitch, eased);
        if (progress === 1) this.transition = undefined;
      }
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
    if (wasMoving && this.isFocusSettled()) this.onArrival(this.selected);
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
  private pointer?: { id: number; x: number; y: number; startX: number; startY: number; started: number; dragged: boolean; canceledTap?: boolean };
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
      if (e.button !== 0) return;
      if (this.pointer) {
        if (e.pointerType === 'touch') this.pointer.canceledTap = true;
        return;
      }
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
      if (!p.dragged && !p.canceledTap && performance.now() - p.started < 600) this.pick(e.clientX, e.clientY);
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
