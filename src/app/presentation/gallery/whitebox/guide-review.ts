import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { leadEnvelope, leadPosition, planGuideLead, type GuideLead } from './guide-lead';
import { GuideCue, GUIDE_CUE_DURATION } from './guide-cue';
import { GuideFlight, clearsGuideCamera } from './guide-flight';
import { GuideFollow } from './guide-follow';
import { boardDimensions } from './board-dimensions';
import { guideFollowSlot, guideSlot, overlaps, type GuidePhase, type PeekDelay } from './guide-review-placement';
import { coveredOverlap, guidePathFraction, makeGuidePath, type GuidePath, type guideReviewOptions } from './guide-review-motion';
import { rectFromNdcCorners, type ScreenRect } from './video-projection';

interface GuideFrame {
  blocked: boolean;
  paused: boolean;
  touring: boolean;
  manualWalk: boolean;
  artwork: THREE.Mesh | undefined;
  eligibleWork: number;
  boards: THREE.Mesh[];
}

const HUD_OBSTACLES = '.hud-header, .map-wrap, .controls, .index, .work-info, .profile, .debug, .stats, .video-play';

export class GuideReview {
  private readonly root = new THREE.Group();
  private readonly cue = new GuideCue();
  private readonly viewed = new Set<number>();
  private readonly cueBones = new Map<string, { bone: THREE.Object3D; rest: THREE.Quaternion }>();
  private cueArm?: string;
  private lead?: GuideLead;
  private previousYaw = 0;
  private readonly follow: GuideFollow | GuideFlight;
  private berth?: THREE.Vector3;
  private berthCheck = 0;
  private wingAmplitude = 0.18;
  private readonly followRotation = new THREE.Quaternion();
  private readonly wings: { bone: THREE.Object3D; rest: THREE.Quaternion; side: number }[] = [];
  private readonly clip = new THREE.Plane();
  private readonly previousPosition = new THREE.Vector3();
  private readonly previousRotation = new THREE.Quaternion();
  private readonly abort = new AbortController();
  private readonly greeted = new Set<number>();
  private model?: THREE.Group;
  private mixer?: THREE.AnimationMixer;
  private wave?: THREE.AnimationAction;
  private disposed = false;
  private initialized = false;
  private explored = false;
  private turned = false;
  private quiet = 0;
  private elapsed = 0;
  private focusedWork = -1;
  private peekUntil = 0;
  private phase?: GuidePhase;
  private phaseTime = 0;
  private hintDismissed = false;
  private waved = false;
  private path?: GuidePath;
  private readonly bounds = new THREE.Box3();
  private viewport = '';
  private readonly label: HTMLDivElement;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly container: HTMLElement,
    private readonly delay: PeekDelay,
    private readonly options: ReturnType<typeof guideReviewOptions>,
  ) {
    this.follow = options.flight ? new GuideFlight(options.companion) : new GuideFollow();
    if (options.cue === 'lead') this.cue.arm(0, 'entry');
    this.label = document.createElement('div');
    this.label.className = 'guide-review-note';
    this.label.textContent = 'ドラッグで見回す・作品を押して近づく';
    Object.assign(this.label.style, {
      position: 'absolute', zIndex: '1', pointerEvents: 'none', transition: 'none', color: '#1d3039',
      font: '11px sans-serif', textAlign: 'right', lineHeight: '1.4', whiteSpace: 'nowrap',
      background: 'rgba(245,249,250,.88)', padding: '4px 6px', borderRadius: '4px',
    });
    this.label.hidden = true;
    container.append(this.label);
    this.root.visible = false;
    scene.add(this.root);
    for (const event of ['pointerdown', 'keydown', 'wheel']) {
      container.addEventListener(event, () => {
        this.dismissHint();
        this.cue.cancel();
        this.quiet = 0;
        this.peekUntil = 0;
      }, { signal: this.abort.signal });
    }
    if (options.cue) {
      window.addEventListener('keydown', event => {
        if (event.code !== 'KeyG' || event.repeat || event.ctrlKey || event.metaKey || event.altKey
          || (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName))) return;
        event.preventDefault();
        this.dismissHint();
        this.cue.request(this.elapsed);
      }, { signal: this.abort.signal });
    }
    void new GLTFLoader().loadAsync(`img/${options.asset}`).then(gltf => {
      if (this.disposed) { disposeModel(gltf.scene); return; }
      this.model = gltf.scene;
      if (this.options.world) {
        // Use the baked color at its original strength. The gallery fog still applies.
        const replaced = new Map<THREE.Material, THREE.MeshBasicMaterial>();
        this.model.traverse(node => {
          if (!(node instanceof THREE.Mesh)) return;
          const convert = (original: THREE.MeshStandardMaterial) => {
            let material = replaced.get(original);
            if (!material) {
              material = new THREE.MeshBasicMaterial({
                map: original.map, color: original.color, side: original.side,
                alphaTest: original.alphaTest, fog: true,
              });
              replaced.set(original, material);
            }
            return material;
          };
          node.material = Array.isArray(node.material) ? node.material.map(convert) : convert(node.material);
        });
        for (const original of replaced.keys()) original.dispose();
      }
      const bounds = new THREE.Box3().setFromObject(this.model);
      const center = bounds.getCenter(new THREE.Vector3());
      const scale = 1 / Math.max(...bounds.getSize(new THREE.Vector3()).toArray());
      this.model.position.sub(center).multiplyScalar(scale);
      this.model.scale.multiplyScalar(scale);
      this.root.add(this.model);
      this.bounds.setFromObject(this.root);
      for (const [name, side] of [['wing_L', 1], ['wing_R', -1]] as const) {
        const bone = this.model.getObjectByName(name);
        if (bone) this.wings.push({ bone, rest: bone.quaternion.clone(), side });
      }
      if (options.cue) {
        for (const name of ['head', 'arm_L', 'arm_R']) {
          const bone = this.model.getObjectByName(name);
          if (bone) this.cueBones.set(name, { bone, rest: bone.quaternion.clone() });
        }
      }
      this.mixer = new THREE.AnimationMixer(this.model);
      const wave = THREE.AnimationClip.findByName(gltf.animations, 'wave');
      if (wave) this.wave = this.mixer.clipAction(wave).setLoop(THREE.LoopOnce, 1);
    }).catch(error => {
      if (!this.disposed) console.warn('Guide review model could not be loaded', error);
    });
  }

  private dismissHint(): void {
    this.hintDismissed = true;
    this.label.hidden = true;
  }

  noteBack(): void {
    if (this.options.cue) this.cue.arm(this.elapsed);
  }

  noteManualWalk(): void {
    this.explored = true;
    this.quiet = 0;
  }

  update(delta: number, frame: GuideFrame): void {
    const dt = Math.min(delta, 0.1);
    this.elapsed += dt;
    const moved = this.initialized && this.camera.position.distanceTo(this.previousPosition) > 0.10 * dt;
    const angularSpeed = this.initialized && dt > 0
      ? this.camera.quaternion.angleTo(this.previousRotation) / dt : 0;
    const turned = angularSpeed > 0.10;
    const yawDelta = this.initialized
      ? angleDelta(this.previousYaw, this.camera.rotation.y) : 0;
    this.previousYaw = this.camera.rotation.y;
    const blocked = frame.blocked && !(this.options.continuous && frame.manualWalk && !frame.paused);
    this.previousPosition.copy(this.camera.position);
    this.previousRotation.copy(this.camera.quaternion);
    this.initialized = true;
    if (!blocked && !frame.artwork && moved) this.explored = true;
    if (turned) this.turned = true;
    if (moved || turned || blocked) this.dismissHint();
    if (blocked || moved || turned || frame.eligibleWork !== this.focusedWork) {
      this.quiet = 0;
      this.peekUntil = 0;
    } else {
      this.quiet += dt;
    }
    this.focusedWork = frame.eligibleWork;
    if (this.options.cue) {
      const work = frame.artwork?.userData['workIndex'];
      if (typeof work === 'number') this.viewed.add(work);
      if (frame.artwork || frame.paused || frame.touring) this.cue.leaveExploration();
      else if (blocked || moved || turned) {
        this.cue.cancel();
        if (this.options.cue === 'lead' && !blocked && (moved || turned)) this.cue.explore(this.elapsed);
      }
    }
    if (!this.model || blocked || (!this.options.continuous && (moved || turned))) { this.hide(); return; }

    const peekState = frame.artwork
      ? !this.delay || frame.eligibleWork < 0 ? 'ineligible'
        : this.peekUntil > this.elapsed ? 'active'
          : this.greeted.has(frame.eligibleWork) ? 'greeted'
            : this.quiet < this.delay ? 'quiet' : 'ready'
      : undefined;
    if (peekState) this.container.dataset['guidePeekState'] = peekState;
    else delete this.container.dataset['guidePeekState'];
    const phase = this.desiredPhase(frame);
    if (!phase) { this.hide(); return; }
    const { clientWidth: width, clientHeight: height } = this.container;
    const viewport = `${width}x${height}`;
    if (this.viewport !== viewport) this.hide();
    this.viewport = viewport;
    this.camera.updateMatrixWorld();
    const artwork = frame.artwork ? this.boardRect(frame.artwork, width, height) : undefined;
    const worldMotion = this.options.world && phase !== 'entrance';
    const continuous = this.options.continuous && phase === 'follow';
    const obstacles = frame.boards.flatMap(board => {
      if (worldMotion && phase === 'peek' && board === frame.artwork) return [];
      if (worldMotion && board.userData['fadeOpacity'] < 0.08) return [];

      const rect = this.boardRect(board, width, height);
      return rect ? [rect] : [];
    });
    const artworkCount = obstacles.length;
    const origin = this.container.getBoundingClientRect();
    for (const el of this.container.querySelectorAll<HTMLElement>(HUD_OBSTACLES)) {
      if (el.hidden || el.getClientRects().length === 0) continue;
      const rect = el.getBoundingClientRect();
      obstacles.push({ left: rect.left - origin.left, top: rect.top - origin.top, width: rect.width, height: rect.height });
    }
    const slot = continuous ? guideFollowSlot({ width, height }, obstacles)
      : guideSlot(phase === 'peek' && worldMotion ? 'follow' : phase, { width, height }, obstacles, artwork);
    if (continuous) {
      const cueTarget = this.options.cue
        ? this.cueTarget(frame.boards, obstacles.slice(artworkCount), width, height, yawDelta, moved || turned)
        : undefined;
      this.updateFollow(dt, angularSpeed, moved, slot, frame.boards, obstacles.slice(artworkCount), width, height, cueTarget);
      return;
    }
    if (worldMotion) {
      if (phase === 'peek' && (!frame.artwork || frame.artwork.userData['fadeOpacity'] < 0.99)) {
        this.container.dataset['guidePeekState'] = 'fade';
        this.hide();
        return;
      }
      const clear = (path: GuidePath | undefined): path is GuidePath => !!path
        && !obstacles.some((rect, i) => overlaps(path.clearance, rect, 3)
          && (i >= artworkCount || !coveredOverlap(path.clearance, rect, artwork)))
        && (phase !== 'peek' || (path.clearance.left >= 8 && path.clearance.top >= 8
          && path.clearance.left + path.clearance.width <= width - 8));
      const candidate = (above: boolean) =>
        makeGuidePath(frame.artwork, slot, this.camera, width, height, this.bounds, above);
      let path = this.path ?? candidate(false);
      if (!this.path && !clear(path) && phase === 'peek') path = candidate(true);
      if (!clear(path)) {
        if (phase === 'peek') this.container.dataset['guidePeekState'] = 'safe-path';
        this.hide();
        return;
      }
      this.path = path;
    } else if (!slot) { this.hide(); return; }

    if (phase !== this.phase) {
      for (const { bone, rest } of this.wings) bone.quaternion.copy(rest);
      this.phase = phase;
      this.phaseTime = 0;
      if (phase === 'entrance' && !this.waved) {
        this.wave?.reset().play();
        this.waved = true;
      }
      if (phase === 'peek' && !this.greeted.has(frame.eligibleWork)) {
        this.greeted.add(frame.eligibleWork);
        this.peekUntil = this.elapsed + 2.5;
      }
    }
    this.phaseTime += dt;
    if (worldMotion && this.path) {
      const { from, to, rotation, scale } = this.path;
      this.root.position.lerpVectors(from, to, guidePathFraction(phase === 'peek', this.phaseTime));
      if (phase === 'follow') this.root.position.y += Math.sin(this.phaseTime * 2.3) * scale * 0.025;
      this.root.quaternion.copy(rotation);
      this.root.scale.setScalar(scale);
      this.root.visible = true;
      this.container.dataset['guideReviewState'] = phase;
      this.label.hidden = true;
      return;
    }
    if (!slot) return;
    const depth = phase === 'peek' && frame.artwork
      ? -frame.artwork.position.clone().applyMatrix4(this.camera.matrixWorldInverse).z + 0.25
      : 4;
    const worldPerPixel = 2 * depth * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / height;
    const rise = 8 * Math.exp(-this.phaseTime * 6);
    const x = slot.left + slot.width * 0.5 + (phase === 'follow' ? rise : 0);
    const y = slot.top + slot.height * 0.5 + rise + Math.sin(this.phaseTime * 2.3) * 3;
    const position = new THREE.Vector3(
      (x - width / 2) * worldPerPixel,
      (height / 2 - y) * worldPerPixel,
      -depth,
    ).applyMatrix4(this.camera.matrixWorld);
    this.root.position.copy(position);
    this.root.quaternion.copy(this.camera.quaternion);
    this.root.rotateY(phase === 'peek' ? -0.27 : -0.14);
    const scale = slot.width * worldPerPixel * 0.72;
    this.root.scale.setScalar(scale);
    if (phase === 'entrance' && this.options.continuous) {
      this.follow.seed(position, this.camera.rotation.y - 0.14);
      this.followRotation.copy(this.root.quaternion);
    }
    this.clip.setFromNormalAndCoplanarPoint(
      new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion),
      position.clone().addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion), -scale * 0.26),
    );
    this.model.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      for (const material of [node.material].flat() as THREE.Material[]) {
        material.clippingPlanes = phase === 'peek' && !this.options.world ? [this.clip] : null;
      }
    });
    this.mixer?.update(dt);
    this.root.visible = true;
    this.container.dataset['guideReviewState'] = phase;
    this.label.hidden = true;
    if (phase === 'entrance' && this.options.hint && !this.options.cue && !this.hintDismissed) {
      this.label.style.right = `${width - slot.left - slot.width}px`;
      this.label.hidden = false;
      const labelHeight = this.label.offsetHeight;
      const left = slot.left + slot.width - this.label.offsetWidth;
      const right = slot.left + slot.width;
      const top = [slot.top + slot.height, slot.top - labelHeight - 4].find(y =>
        y >= 12 && y + labelHeight <= height - 12 && !obstacles.some(b =>
          left < b.left + b.width && right > b.left && y < b.top + b.height && y + labelHeight > b.top));
      this.label.hidden = top === undefined;
      if (top !== undefined) this.label.style.top = `${top}px`;
    }
  }

  private updateFollow(
    dt: number, angularSpeed: number, moving: boolean, slot: ScreenRect | undefined,
    boards: THREE.Mesh[], hud: ScreenRect[], width: number, height: number,
    cueTarget?: THREE.Mesh,
  ): void {
    this.phase = 'follow';
    this.label.hidden = true;
    const target = makeGuidePath(undefined, slot, this.camera, width, height, this.bounds);
    if (!this.follow.seeded) {
      if (!target) { this.hide(); return; }
      // A first appearance may enter from the side. Subsequent movements retain this position.
      this.follow.seed(target.from, this.camera.rotation.y - 0.21);
      this.followRotation.copy(target.rotation);
    }
    const activeLead = this.cue.active ? this.lead : undefined;
    if (!activeLead) this.lead = undefined;
    const cueTime = this.cue.active ? this.elapsed - this.cue.active.started : 0;
    const envelope = activeLead ? leadEnvelope(activeLead, cueTime) : undefined;
    const flight = this.follow instanceof GuideFlight ? this.follow : undefined;
    const scale = Math.min(112, Math.max(64, width * 0.19)) / height
      * 2 * 4.2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 0.68;
    const destination = this.cue.active ? undefined : this.options.companion
      ? this.companionBerth(angularSpeed, width, height, boards, hud, scale) : target?.to;
    const movement = activeLead && envelope ? 'drift' : this.follow instanceof GuideFlight
      ? this.follow.update(destination, this.camera.position, dt, angularSpeed)
      : this.follow.update(destination, dt, angularSpeed);
    if (activeLead && envelope) this.follow.seed(leadPosition(activeLead, envelope.motion));
    const t = this.elapsed;
    this.root.position.copy(this.follow.position);
    this.root.position.y += flight ? flight.lift + Math.sin(t * 3.3) * 0.024 : Math.sin(t * 4.4) * 0.055;
    const facing = this.camera.position.clone().sub(this.root.position);
    const viewerYaw = Math.atan2(facing.x, facing.z);
    const strength = envelope?.lift ?? (cueTarget ? Math.min(
      THREE.MathUtils.smoothstep(cueTime, 0, 0.36),
      THREE.MathUtils.smoothstep(GUIDE_CUE_DURATION - cueTime, 0, 0.32),
    ) : 0);
    const targetVector = cueTarget?.position.clone().sub(this.root.position);
    const turn = targetVector
      ? THREE.MathUtils.clamp(angleDelta(viewerYaw, Math.atan2(targetVector.x, targetVector.z)), -1.05, 1.05) : 0;
    const yaw = flight && !cueTarget ? flight.yaw : viewerYaw + turn * strength;
    this.root.position.y += activeLead?.kind === 'beside' ? 0.04 * strength : 0.10 * strength;
    if (activeLead?.kind === 'in-place' || activeLead?.kind === 'toward') {
      this.root.position.y += Math.sin(Math.PI * Math.min(1, cueTime / 0.68)) * 0.13;
    }
    const pitch = flight && !cueTarget ? flight.pitch : Math.sin(t * 4.4) * 0.09;
    const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, flight && !cueTarget ? 'YXZ' : 'XYZ'));
    if (flight && !cueTarget) this.followRotation.copy(orientation);
    else this.followRotation.slerp(orientation, 1 - Math.exp(-4 * dt));
    this.root.quaternion.copy(this.followRotation);
    if (flight && cueTarget) flight.yaw = new THREE.Euler().setFromQuaternion(this.followRotation, 'YXZ').y;
    this.root.scale.setScalar(scale);
    this.wave?.stop();
    this.poseCue(cueTarget, strength, turn, envelope?.arm);
    this.wingAmplitude = THREE.MathUtils.damp(this.wingAmplitude, moving || movement === 'drift' ? 0.32 : 0.17, 4, dt);
    for (const { bone, rest, side } of this.wings) {
      const flap = Math.sin(t * 9) * this.wingAmplitude;
      bone.quaternion.copy(rest).multiply(new THREE.Quaternion().setFromEuler(
        new THREE.Euler(0, side * flap, side * flap * 0.52),
      ));
    }
    const reason = this.followMask(boards, hud, width, height, this.cue.active ? 0.16 : 0, activeLead?.kind === 'beside');
    if (this.options.cue) {
      if (reason !== 'clear' && this.cue.active) this.cue.cancel();
      this.container.dataset['guideCueState'] = this.cue.active ? this.options.cue : 'idle';
      if (this.cue.active && activeLead) this.container.dataset['guideLeadStage'] = activeLead.kind;
      else delete this.container.dataset['guideLeadStage'];
      if (this.cue.active) this.container.dataset['guideCueWork'] = String(this.cue.active.work + 1);
      else delete this.container.dataset['guideCueWork'];
    }
    this.root.visible = reason === 'clear' || reason === 'offscreen';
    this.container.dataset['guideReviewState'] = this.root.visible ? 'follow' : 'hidden';
    this.container.dataset['guideFollowState'] = movement;
    this.container.dataset['guideFollowMask'] = reason;
  }

  private companionBerth(
    angularSpeed: number, width: number, height: number,
    boards: THREE.Mesh[], hud: ScreenRect[], scale: number,
  ): THREE.Vector3 | undefined {
    if (angularSpeed > 2.4) {
      this.berth = undefined;
      this.berthCheck = this.elapsed + 0.16;
      return;
    }
    if (this.elapsed < this.berthCheck) return this.berth;
    this.berthCheck = this.elapsed + 0.20;
    const camera = this.camera;
    const position = this.follow.position;
    const view = camera.matrixWorldInverse;
    const projection = camera.projectionMatrix;
    const yaw = this.follow instanceof GuideFlight ? this.follow.yaw : 0;
    const padded = this.bounds.clone().expandByScalar(0.14);
    // Reserve room for the model turning and bobbing at the berth.
    const radius = Math.max(
      Math.hypot(padded.min.x, padded.min.z), Math.hypot(padded.min.x, padded.max.z),
      Math.hypot(padded.max.x, padded.min.z), Math.hypot(padded.max.x, padded.max.z),
    ) * scale;
    const obstacles = hud.concat(boards.flatMap(board => {
      const area = board.userData['fadeOpacity'] >= 0.08 && this.boardRect(board, width, height);
      return area ? [area] : [];
    }));
    const valid = (candidate: THREE.Vector3) => {
      const center = candidate.clone().applyMatrix4(view);
      if (center.z + radius > -2.85 || center.z < -6.4) return false;
      const corners = [-radius, radius].flatMap(x => [padded.min.y, padded.max.y].flatMap(y =>
        [-radius, radius].map(z => new THREE.Vector3(x, y * scale, z).add(center).applyMatrix4(projection))));
      const rect = rectFromNdcCorners(corners, width, height);
      return rect.left >= 10 && rect.top >= 14 && rect.left + rect.width <= width - 10
        && rect.top + rect.height <= height - 18 && !obstacles.some(area => overlaps(rect, area, 4));
    };
    const routeSafe = (candidate: THREE.Vector3) => clearsGuideCamera(position, candidate, camera.position);
    // Keep a satisfactory world position or destination as the camera pans around it.
    if (valid(position)) this.berth = position.clone();
    else if (!this.berth || !valid(this.berth)) {
      const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      let best = Infinity;
      this.berth = undefined;
      for (const depth of [3.7, 4.6, 5.7]) {
        for (const x of [0.17, 0.32, 0.5, 0.68, 0.83]) {
          for (const y of [0.22, 0.35, 0.49, 0.64, 0.76]) {
            const candidate = new THREE.Vector3(
              (x * 2 - 1) * depth * tan * camera.aspect, (1 - y * 2) * depth * tan, -depth,
            ).applyMatrix4(camera.matrixWorld);
            if (candidate.y < 0.8 || candidate.y > 4.1 || !valid(candidate)) continue;
            const heading = Math.atan2(candidate.x - position.x, candidate.z - position.z);
            const cost = candidate.distanceTo(position) + Math.abs(angleDelta(yaw, heading)) * 0.55
              + (routeSafe(candidate) ? 0 : 4) + Math.abs(depth - 4.6) * 0.3 + Math.abs(x - 0.5) * -0.65;
            if (cost < best) { this.berth = candidate; best = cost; }
          }
        }
      }
    }
    return this.berth;
  }

  private followMask(boards: THREE.Mesh[], hud: ScreenRect[], width: number, height: number, padding = 0, edgeSafe = false): string {
    this.root.updateMatrixWorld(true);
    const { min, max } = this.bounds.clone().expandByScalar(padding);
    const transform = this.camera.matrixWorldInverse.clone().multiply(this.root.matrixWorld);
    const corners = [min.x, max.x].flatMap(x => [min.y, max.y].flatMap(y => [min.z, max.z].map(z =>
      new THREE.Vector3(x, y, z).applyMatrix4(transform))));
    if (corners.every(p => p.z >= 0)) return 'offscreen';
    const nearest = Math.max(...corners.map(p => p.z));
    if (nearest > -0.9) return 'near-camera';
    const rect = rectFromNdcCorners(corners.map(p => p.applyMatrix4(this.camera.projectionMatrix)), width, height);
    if (!overlaps(rect, { left: 0, top: 0, width, height }, 0)) return 'offscreen';
    if (this.options.flight && (nearest > -1.95 || (nearest > -3.2 && rect.top + rect.height > height - 14))) {
      return 'near-camera';
    }
    if (edgeSafe && (rect.left < 10 || rect.top < 14 || rect.left + rect.width > width - 10
      || rect.top + rect.height > height - 14)) return 'edge';
    if (hud.some(area => overlaps(rect, area, 3))) return 'hud';
    for (const board of boards) {
      const opacity = board.userData['fadeOpacity'];
      if (opacity < 0.08) continue;
      const area = this.boardRect(board, width, height);
      if (!area || !overlaps(rect, area, 3)) continue;
      // Fully opaque boards in front can hide the model with their own depth buffer.
      const { width: boardWidth } = boardDimensions(board);
      const matrix = this.camera.matrixWorldInverse.clone().multiply(board.matrixWorld);
      const farthest = Math.min(...[-1, 1].map(side =>
        new THREE.Vector3(side * boardWidth / 2, 0, 0).applyMatrix4(matrix).z));
      if (edgeSafe || opacity < 0.99 || nearest > farthest - 0.10) return 'artwork';
    }
    return 'clear';
  }

  private cueTarget(
    boards: THREE.Mesh[], hud: ScreenRect[], width: number, height: number, yawDelta: number, moving: boolean,
  ): THREE.Mesh | undefined {
    const visible = boards.filter(board => {
      if (board.userData['fadeOpacity'] < 0.58) return false;
      const rect = this.boardRect(board, width, height);
      if (!rect) return false;
      const x = Math.min(width, rect.left + rect.width) - Math.max(0, rect.left);
      const y = Math.min(height, rect.top + rect.height) - Math.max(0, rect.top);
      return x > 29 && y > 24;
    });
    this.cue.observe(this.elapsed, yawDelta, visible.length > 0);
    this.cue.finishIfDue(this.elapsed);
    const lead = this.options.cue === 'lead';
    if (this.cue.active) {
      const target = (lead ? boards : visible).find(board => board.userData['workIndex'] === this.cue.active?.work);
      if (!target) this.cue.cancel();
      return target;
    }
    const continuation = lead ? this.cue.continuation(this.elapsed) : undefined;
    const continued = continuation === undefined || this.quiet < 0.48 ? undefined
      : visible.find(board => board.userData['workIndex'] === continuation);
    if (moving || (!continued && !this.cue.ready(this.elapsed, this.quiet))
      || this.container.dataset['guideFollowMask'] !== 'clear'
      || this.followMask(boards, hud, width, height, 0.16) !== 'clear') return;
    const candidates = (lead && !visible.length ? boards : visible).filter(board => {
      const work = board.userData['workIndex'];
      return typeof work === 'number' && !this.viewed.has(work) && this.cue.available(work, this.elapsed)
        && board.position.distanceTo(this.camera.position) < 22;
    }).sort((a, b) => {
      const position = visible.length ? this.root.position : this.camera.position;
      return a.position.distanceToSquared(position) - b.position.distanceToSquared(position);
    });
    let target = continued ?? candidates[0];
    if (!target) return;
    if (lead) {
      const savedPosition = this.root.position.clone();
      const safe = (position: THREE.Vector3) => {
        this.root.position.copy(position);
        return this.followMask(boards, hud, width, height, 0.24, true) === 'clear';
      };
      const from = this.follow.position.clone();
      const planFor = (board: THREE.Mesh, inView: boolean) =>
        planGuideLead(from, board, inView, safe, this.root.scale.x,
          inView ? this.leadCorners(board, width, height) : []);
      let plan = planFor(target, visible.includes(target));
      if (!continued && plan?.kind === 'in-place') {
        for (const alternative of candidates.slice(1, 4)) {
          const alternatePlan = planFor(alternative, true);
          if (alternatePlan?.kind !== 'beside') continue;
          target = alternative;
          plan = alternatePlan;
          break;
        }
      }
      this.root.position.copy(savedPosition);
      if (!plan) return;
      this.lead = plan;
      this.dismissHint();
      this.cue.begin(target.userData['workIndex'], this.elapsed, plan.duration, plan.kind === 'toward');
    } else {
      this.cue.begin(target.userData['workIndex'], this.elapsed);
    }
    this.cueArm = undefined;
    return target;
  }

  // Reserve clearance around the corner as seen by the current camera, then freeze it in world space.
  private leadCorners(board: THREE.Mesh, width: number, height: number): THREE.Vector3[] {
    const rect = this.boardRect(board, width, height);
    if (!rect) return [];
    const depth = -board.position.clone().applyMatrix4(this.camera.matrixWorldInverse).z;
    if (depth < 1.2) return [];
    const unit = 2 * depth * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / height;
    const pad = this.root.scale.x * 0.92 / unit + 10;
    return [
      [rect.left + rect.width * 0.80, rect.top - pad],
      [rect.left + rect.width * 0.20, rect.top - pad],
      [rect.left + rect.width + pad, rect.top + rect.height * 0.24],
      [rect.left - pad, rect.top + rect.height * 0.24],
    ].map(([x, y]) => new THREE.Vector3(
      (x - width / 2) * unit, (height / 2 - y) * unit, -depth,
    ).applyMatrix4(this.camera.matrixWorld));
  }

  private poseCue(target: THREE.Mesh | undefined, strength: number, turn: number, leadArm?: number): void {
    for (const { bone, rest } of this.cueBones.values()) bone.quaternion.copy(rest);
    if (!target || strength <= 0) return;
    const head = this.cueBones.get('head')?.bone;
    head?.rotateY(turn * strength * 0.26);
    const armStrength = leadArm ?? (this.options.cue === 'arm' ? strength : 0);
    if (!armStrength) return;

    this.root.updateMatrixWorld(true);
    this.cueArm ??= ['arm_L', 'arm_R'].filter(name => this.cueBones.has(name)).sort((a, b) =>
      this.cueBones.get(a)!.bone.getWorldPosition(new THREE.Vector3()).distanceToSquared(target.position)
      - this.cueBones.get(b)!.bone.getWorldPosition(new THREE.Vector3()).distanceToSquared(target.position))[0];
    const arm = this.cueBones.get(this.cueArm ?? '');
    if (!arm?.bone.parent || !arm.bone.children[0]) return;
    const restDirection = arm.bone.children[0].position.clone().normalize().applyQuaternion(arm.rest);
    const toward = arm.bone.parent.worldToLocal(target.position.clone()).sub(arm.bone.position);
    toward.y = 0.45 * Math.hypot(toward.x, toward.z);
    const raise = new THREE.Quaternion().setFromUnitVectors(restDirection, toward.normalize());
    const limit = Math.min(1, (leadArm === undefined ? 1.05 : 1.60) / Math.max(0.01, new THREE.Quaternion().angleTo(raise)));
    arm.bone.quaternion.premultiply(new THREE.Quaternion().slerp(raise, armStrength * limit));
  }

  private desiredPhase(frame: GuideFrame): GuidePhase | undefined {
    if (frame.artwork) {
      if (!this.delay || frame.eligibleWork < 0) return;
      if (this.peekUntil > this.elapsed
        || (this.quiet >= this.delay && !this.greeted.has(frame.eligibleWork))) return 'peek';
      return;
    }
    if (this.explored || this.turned || this.options.cue && this.hintDismissed
      || this.options.cue === 'lead' && this.quiet >= 7) return this.options.continuous || this.quiet >= 0.85 ? 'follow' : undefined;
    return 'entrance';
  }

  // Clip board edges in camera space before projection so near boards still reserve their visible area.
  private boardRect(board: THREE.Mesh, width: number, height: number): ScreenRect | undefined {
    const size = boardDimensions(board);
    const transform = new THREE.Matrix4().multiplyMatrices(this.camera.matrixWorldInverse, board.matrixWorld);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) =>
      new THREE.Vector3(x * size.width / 2, y * size.height / 2, 0).applyMatrix4(transform));
    const near = -this.camera.near;
    const front = corners.flatMap((a, i) => {
      const b = corners[(i + 1) % corners.length];
      const points = a.z <= near ? [a] : [];
      if ((a.z <= near) !== (b.z <= near)) points.push(a.clone().lerp(b, (near - a.z) / (b.z - a.z)));
      return points;
    });
    if (!front.length) return;
    return rectFromNdcCorners(front.map(p => p.applyMatrix4(this.camera.projectionMatrix)), width, height);
  }

  private hide(): void {
    for (const { bone, rest } of this.cueBones.values()) bone.quaternion.copy(rest);
    this.root.visible = false;
    this.label.hidden = true;
    this.phase = undefined;
    this.path = undefined;
    this.container.dataset['guideReviewState'] = 'hidden';
    delete this.container.dataset['guideLeadStage'];
    delete this.container.dataset['guideCueState'];
    delete this.container.dataset['guideCueWork'];
    this.berth = undefined;
    this.berthCheck = 0;
    delete this.container.dataset['guideFollowState'];
    delete this.container.dataset['guideFollowMask'];
  }

  dispose(): void {
    this.disposed = true;
    this.abort.abort();
    this.mixer?.stopAllAction();
    this.root.removeFromParent();
    if (this.model) disposeModel(this.model);
    this.label.remove();
  }
}

function angleDelta(from: number, to: number): number {
  return THREE.MathUtils.euclideanModulo(to - from + Math.PI, 2 * Math.PI) - Math.PI;
}

function disposeModel(model: THREE.Object3D): void {
  const textures = new Set<THREE.Texture>();
  model.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.dispose();
    if (node instanceof THREE.SkinnedMesh) node.skeleton.dispose();
    for (const material of [node.material].flat() as THREE.MeshStandardMaterial[]) {
      if (material.map) textures.add(material.map);
      material.dispose();
    }
  });
  textures.forEach(texture => texture.dispose());
}
