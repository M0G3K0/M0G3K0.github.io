import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { leadEnvelope, leadPosition, planGuideLead, type GuideLead } from './guide-lead';
import { GuideCue, GUIDE_CUE_DURATION } from './guide-cue';
import { GUIDE_FOLLOW_SPEED, GuideFollow, GuideHeading } from './guide-follow';
import { boardDimensions } from './board-dimensions';
import { guideFollowSlot, guidePresenceSlot, guideSlot, overlaps, type GuidePhase, type PeekDelay } from './guide-review-placement';
import { coveredOverlap, guidePathFraction, makeGuidePath, makePopPeekPath, popPeekCorners, type GuidePath, type PeekCorner, type guideReviewOptions } from './guide-review-motion';
import { rectFromNdcCorners, type ScreenRect } from './video-projection';

interface GuideFrame {
  blocked: boolean;
  paused: boolean;
  touring: boolean;
  manualWalk: boolean;
  artwork: THREE.Mesh | undefined;
  approach?: { artwork: THREE.Mesh; position: THREE.Vector3; yaw: number; pitch: number };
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
  private readonly follow = new GuideFollow();
  private readonly guideHeading = new GuideHeading();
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
  private visitedPeek = false;
  private preparedPeek?: {
    artwork: THREE.Mesh; position: THREE.Vector3; width: number; height: number;
    path?: GuidePath; corner?: PeekCorner;
  };
  private readonly posedBounds = new THREE.Box3();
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
      container.addEventListener(event, input => {
        if (this.presence && input instanceof PointerEvent && this.root.visible) {
          const { left, top, width, height } = container.getBoundingClientRect();
          const ray = new THREE.Raycaster();
          ray.setFromCamera(new THREE.Vector2((input.clientX - left) / width * 2 - 1,
            1 - (input.clientY - top) / height * 2), this.camera);
          if (this.profileHit(ray) !== undefined) return;
        }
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

  get presence(): boolean { return this.options.presence; }
  get preparePeek(): boolean { return this.options.preparePeek && !!this.delay; }

  profileHit(ray: THREE.Raycaster): number | undefined {
    if (!this.presence || !this.root.visible) return;
    return ray.intersectObject(this.root, true)[0]?.distance;
  }

  private followSpeed(): number {
    if (!this.presence) return GUIDE_FOLLOW_SPEED;
    // Catch up over long gallery legs while retaining the normal pace near the viewer.
    const distance = this.follow.position.distanceTo(this.camera.position);
    return GUIDE_FOLLOW_SPEED + 4.0 * THREE.MathUtils.smoothstep(distance, 8, 24);
  }

  private keepAboveWater(): void {
    if (!this.presence) return;
    // SkinnedMesh refreshes its inverse bind transform through updateMatrixWorld.
    this.root.updateMatrixWorld(true);
    // The surface reflector is at 0.001. Use the skinned world vertices, including the current pose.
    const bottom = this.posedBounds.setFromObject(this.root, true).min.y;
    if (bottom < 0.09) {
      this.root.position.y += 0.09 - bottom;
      this.root.updateMatrixWorld(true);
    }
    this.container.dataset['guideLowestY'] = Math.max(bottom, 0.09).toFixed(4);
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
    if (this.preparePeek && !frame.approach && frame.artwork !== this.preparedPeek?.artwork) {
      this.preparedPeek = undefined;
      delete this.container.dataset['guidePeekPrepared'];
    }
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
    if (frame.eligibleWork !== this.focusedWork) this.visitedPeek = false;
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
    if (!this.model || blocked || (!this.options.continuous && (moved || turned))) {
      if (this.presence && this.follow.seeded && blocked && !frame.paused) {
        const prepared = frame.approach && this.preparePeek
          ? this.preparePeekPath(frame.approach, frame.boards)?.from : undefined;
        this.camera.updateMatrixWorld();
        const goal = prepared ?? new THREE.Vector3(1.0, -0.52, -3.6).applyMatrix4(this.camera.matrixWorld);
        if (!prepared) goal.y = Math.max(0.7, goal.y);
        this.moveHiddenToward(goal, dt, prepared ? 0 : angularSpeed);
      }
      this.hide();
      if (this.presence && blocked) this.container.dataset['guidePeekState'] = 'blocked';
      return;
    }

    const phase = this.desiredPhase(frame);
    if (frame.artwork) this.container.dataset['guidePeekState'] = phase === 'peek' ? 'checking' : this.presence && this.visitedPeek ? 'greeted' : frame.eligibleWork < 0 ? 'ineligible' : 'waiting';
    else delete this.container.dataset['guidePeekState'];
    if (!phase) {
      const staging = this.preparedPeek?.path?.from;
      if (frame.artwork && staging && !this.visitedPeek && this.follow.seeded) {
        this.moveHiddenToward(staging, dt, 0);
      }
      this.hide();
      return;
    }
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
    const slot = continuous ? (this.presence ? guidePresenceSlot : guideFollowSlot)({ width, height }, obstacles)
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
      const pop = phase === 'peek' && this.options.popPeek;
      const rejection = (path?: GuidePath): string | undefined => {
        if (!path) return 'depth';
        const { left, top, width: span, height: rise } = path.clearance;
        if (phase === 'peek' && (left < 8 || top < 8 || left + span > width - 8
          || (pop && top + rise > height - 8))) return 'viewport';
        if (obstacles.some((rect, i) => i >= artworkCount && overlaps(path.clearance, rect, 3))) return 'hud';
        if (obstacles.some((rect, i) => i < artworkCount && overlaps(path.clearance, rect, 3)
          && !coveredOverlap(path.clearance, rect, artwork))) return 'artwork';
        return;
      };
      let path = this.path;
      const failures: string[] = [];
      if (!path && pop && frame.artwork) {
        const corners = popPeekCorners(this.preparePeek);
        const prepared = this.preparedPeek?.artwork === frame.artwork ? this.preparedPeek?.corner : undefined;
        if (prepared) corners.unshift(...corners.splice(corners.indexOf(prepared), 1));
        for (const corner of corners) {
          const candidate = makePopPeekPath(frame.artwork, this.camera, width, height, this.bounds, corner);
          const reason = rejection(candidate);
          if (candidate && !reason) {
            path = candidate;
            this.container.dataset['guidePeekCorner'] = corner;
            break;
          }
          failures.push(`${corner}:${reason}`);
        }
      } else if (!path) {
        path = makeGuidePath(frame.artwork, slot, this.camera, width, height, this.bounds);
        if (phase === 'peek' && rejection(path)) {
          failures.push('outer:' + rejection(path));
          path = makeGuidePath(frame.artwork, slot, this.camera, width, height, this.bounds, true);
        }
      }
      const reason = rejection(path);
      if (!path || reason) {
        this.container.dataset['guidePeekState'] = 'safe-path';
        this.container.dataset['guidePeekReason'] = [...failures, ...(path && reason ? [reason] : [])].join(',');
        this.hide();
        return;
      }
      if (phase === 'peek') {
        this.container.dataset['guidePeekState'] = 'visible-path';
        delete this.container.dataset['guidePeekReason'];
      }
      this.path = path;
      if (pop && this.presence && this.phase !== 'peek') {
        if (this.follow.seeded && this.follow.position.distanceTo(path.from) > 0.04) {
          this.container.dataset['guidePeekState'] = 'approach';
          this.updateFollow(dt, angularSpeed, moved, undefined, frame.boards, obstacles.slice(artworkCount),
            width, height, undefined, path.from);
          return;
        }
      }
    } else if (!slot) { this.hide(); return; }

    if (phase !== this.phase) {
      for (const { bone, rest } of this.wings) bone.quaternion.copy(rest);
      this.phase = phase;
      this.phaseTime = 0;
      if (phase === 'entrance' && !this.waved) {
        this.wave?.reset().play();
        this.waved = true;
      }
      if (phase === 'peek' && (this.presence ? !this.visitedPeek : !this.greeted.has(frame.eligibleWork))) {
        this.visitedPeek = true;
        this.greeted.add(frame.eligibleWork);
        this.peekUntil = this.elapsed + (this.options.popPeek ? 1.85 : 2.5);
      }
    }
    this.phaseTime += dt;
    if (worldMotion && this.path) {
      const { from, to, rotation, scale } = this.path;
      this.root.position.lerpVectors(from, to, guidePathFraction(phase === 'peek', this.phaseTime, this.options.popPeek));
      if (phase === 'follow') this.root.position.y += Math.sin(this.phaseTime * 2.3) * scale * 0.025;
      this.root.quaternion.copy(rotation);
      this.root.scale.setScalar(scale);
      this.keepAboveWater();
      if (this.presence) {
        this.follow.seed(this.root.position);
        this.followRotation.copy(this.root.quaternion);
      }
      this.root.visible = true;
      this.container.dataset['guideReviewState'] = phase;
      this.label.hidden = true;
      return;
    }
    if (!slot) return;
    const depth = phase === 'entrance' && this.presence ? 3.65 : phase === 'peek' && frame.artwork
      ? -frame.artwork.position.clone().applyMatrix4(this.camera.matrixWorldInverse).z + 0.25
      : 4;
    const worldPerPixel = 2 * depth * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / height;
    const rise = 8 * Math.exp(-this.phaseTime * 6);
    const x = slot.left + slot.width * 0.5 + (phase === 'follow' ? rise : 0);
    const y = slot.top + slot.height * 0.5 + (this.presence && phase === 'entrance' ? 14 : 0) + rise + Math.sin(this.phaseTime * 2.3) * 3;
    const position = new THREE.Vector3(
      (x - width / 2) * worldPerPixel,
      (height / 2 - y) * worldPerPixel,
      -depth,
    ).applyMatrix4(this.camera.matrixWorld);
    if (this.presence && phase === 'entrance' && this.follow.seeded) position.copy(this.follow.position);
    this.root.position.copy(position);
    this.root.quaternion.copy(this.camera.quaternion);
    this.root.rotateY(phase === 'peek' ? -0.27 : -0.14);
    const scale = slot.width * worldPerPixel * 0.72;
    this.root.scale.setScalar(scale);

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
    this.keepAboveWater();
    if (phase === 'entrance' && this.options.continuous) {
      this.guideHeading.reset();
      this.follow.seed(this.root.position);
      this.followRotation.copy(this.root.quaternion);
    }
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
    staging?: THREE.Vector3,
  ): void {
    this.phase = 'follow';
    this.label.hidden = true;
    const target = makeGuidePath(undefined, slot, this.camera, width, height, this.bounds, false, this.presence ? 3.65 : 4.2);
    if (!this.follow.seeded) {
      if (!target) { this.hide(); return; }
      // A first appearance may enter from the side. Subsequent movements retain this position.
      this.follow.seed(target.from);
      this.followRotation.copy(target.rotation);
    }
    const activeLead = this.cue.active ? this.lead : undefined;
    if (!activeLead) this.lead = undefined;
    const cueTime = this.cue.active ? this.elapsed - this.cue.active.started : 0;
    const envelope = activeLead ? leadEnvelope(activeLead, cueTime) : undefined;
    const goal = staging ?? target?.to;
    if (this.presence && goal && !staging) goal.y = Math.max(0.68, goal.y);
    const movement = activeLead && envelope ? 'drift'
      : this.follow.update(this.cue.active ? undefined : goal, dt, angularSpeed, this.followSpeed());
    if (activeLead && envelope) this.follow.seed(leadPosition(activeLead, envelope.motion));
    const t = this.elapsed;
    this.root.position.copy(this.follow.position);
    this.root.position.y += Math.sin(t * 4.4) * (staging ? 0.02 : 0.055);
    const facing = this.camera.position.clone().sub(this.root.position);
    const viewerYaw = Math.atan2(facing.x, facing.z);
    const strength = envelope?.lift ?? (cueTarget ? Math.min(
      THREE.MathUtils.smoothstep(cueTime, 0, 0.36),
      THREE.MathUtils.smoothstep(GUIDE_CUE_DURATION - cueTime, 0, 0.32),
    ) : 0);
    const targetVector = cueTarget?.position.clone().sub(this.root.position);
    const turn = targetVector
      ? THREE.MathUtils.clamp(angleDelta(viewerYaw, Math.atan2(targetVector.x, targetVector.z)), -1.05, 1.05) : 0;
    const yaw = viewerYaw + turn * strength;
    this.root.position.y += activeLead?.kind === 'beside' ? 0.04 * strength : 0.10 * strength;
    if (activeLead?.kind === 'in-place' || activeLead?.kind === 'toward') {
      this.root.position.y += Math.sin(Math.PI * Math.min(1, cueTime / 0.68)) * 0.13;
    }
    const pitch = Math.sin(t * 4.4) * 0.09;
    if (this.options.travelHeading && !this.cue.active) {
      const current = new THREE.Euler().setFromQuaternion(this.followRotation, 'YXZ').y;
      const heading = this.guideHeading.update(current, this.follow.travelYaw, viewerYaw, dt);
      this.followRotation.setFromEuler(new THREE.Euler(pitch, heading, 0, 'YXZ'));
    } else {
      this.guideHeading.reset();
      const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0));
      this.followRotation.slerp(orientation, 1 - Math.exp(-4 * dt));
    }
    this.root.quaternion.copy(this.followRotation);
    const scale = Math.min(112, Math.max(64, width * 0.19)) / height
      * 2 * (this.presence ? 3.65 : 4.2) * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 0.68;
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
    this.keepAboveWater();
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

  private followMask(boards: THREE.Mesh[], hud: ScreenRect[], width: number, height: number, padding = 0, edgeSafe = false): string {
    this.root.updateMatrixWorld(true);
    const { min, max } = this.bounds.clone().expandByScalar(padding);
    const transform = this.camera.matrixWorldInverse.clone().multiply(this.root.matrixWorld);
    const corners = [min.x, max.x].flatMap(x => [min.y, max.y].flatMap(y => [min.z, max.z].map(z =>
      new THREE.Vector3(x, y, z).applyMatrix4(transform))));
    if (corners.every(p => p.z >= 0)) return 'offscreen';
    const nearest = Math.max(...corners.map(p => p.z));
    if (nearest > -0.9) return 'near-camera';
    if (this.presence && (nearest > -1.7 || this.root.position.distanceTo(this.camera.position) < 2.25)) return 'near-camera';
    const rect = rectFromNdcCorners(corners.map(p => p.applyMatrix4(this.camera.projectionMatrix)), width, height);
    if (!overlaps(rect, { left: 0, top: 0, width, height }, 0)) return 'offscreen';
    if ((edgeSafe || this.presence) && (rect.left < 10 || rect.top < 14 || rect.left + rect.width > width - 10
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
      const delay = this.options.popPeek && this.delay === 4 ? 0.95 : this.delay;
      if (this.peekUntil > this.elapsed
        || (this.quiet >= delay && (this.presence ? !this.visitedPeek : !this.greeted.has(frame.eligibleWork)))) return 'peek';
      return;
    }
    if (this.explored || this.turned || this.options.cue && this.hintDismissed
      || this.options.cue === 'lead' && this.quiet >= 7) return this.options.continuous || this.quiet >= 0.85 ? 'follow' : undefined;
    return 'entrance';
  }

  private moveHiddenToward(goal: THREE.Vector3, dt: number, angularSpeed: number): void {
    this.follow.update(goal, dt, angularSpeed, this.followSpeed());
    this.root.position.copy(this.follow.position);
    this.keepAboveWater();
  }

  private preparePeekPath(approach: NonNullable<GuideFrame['approach']>, boards: THREE.Mesh[]): GuidePath | undefined {
    const { artwork, position, yaw, pitch } = approach;
    const { clientWidth: width, clientHeight: height } = this.container;
    const cached = this.preparedPeek;
    if (cached?.position === position && cached.artwork === artwork && cached.width === width && cached.height === height) {
      return cached.path;
    }
    const planned = { artwork, position, width, height, path: undefined as GuidePath | undefined,
      corner: undefined as PeekCorner | undefined };
    this.preparedPeek = planned;

    const view = this.camera.clone();
    view.position.copy(position);
    view.rotation.set(pitch, yaw, 0, 'YXZ');
    view.updateMatrixWorld(true);
    const art = this.boardRect(artwork, width, height, view);
    const neighbors = boards.flatMap(board => {
      if (board === artwork || board.userData['fadeOpacity'] < 0.08) return [];
      const rect = this.boardRect(board, width, height, view);
      return rect ? [rect] : [];
    });
    const origin = this.container.getBoundingClientRect();
    const hud = Array.from(this.container.querySelectorAll<HTMLElement>(HUD_OBSTACLES)).flatMap(el => {
      if (el.hidden || el.getClientRects().length === 0) return [];
      const rect = el.getBoundingClientRect();
      return [{ left: rect.left - origin.left, top: rect.top - origin.top, width: rect.width, height: rect.height }];
    });

    // Recheck all obstacles from the real camera before revealing anything.
    for (const corner of popPeekCorners(true)) {
      const path = makePopPeekPath(artwork, view, width, height, this.bounds, corner);
      if (!path) continue;
      const rect = path.clearance;
      if (rect.left < 8 || rect.top < 8 || rect.left + rect.width > width - 8 || rect.top + rect.height > height - 8) continue;
      if (hud.some(area => overlaps(rect, area, 3))) continue;
      if (neighbors.some(area => overlaps(rect, area, 3) && !coveredOverlap(rect, area, art))) continue;
      planned.path = path;
      planned.corner = corner;
      this.container.dataset['guidePeekPrepared'] = corner;
      return path;
    }
    this.container.dataset['guidePeekPrepared'] = 'no-path';
    return;
  }

  // Clip board edges in camera space before projection so near boards still reserve their visible area.
  private boardRect(board: THREE.Mesh, width: number, height: number, camera = this.camera): ScreenRect | undefined {
    const size = boardDimensions(board);
    const transform = new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, board.matrixWorld);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) =>
      new THREE.Vector3(x * size.width / 2, y * size.height / 2, 0).applyMatrix4(transform));
    const near = -camera.near;
    const front = corners.flatMap((a, i) => {
      const b = corners[(i + 1) % corners.length];
      const points = a.z <= near ? [a] : [];
      if ((a.z <= near) !== (b.z <= near)) points.push(a.clone().lerp(b, (near - a.z) / (b.z - a.z)));
      return points;
    });
    if (!front.length) return;
    return rectFromNdcCorners(front.map(p => p.applyMatrix4(camera.projectionMatrix)), width, height);
  }

  private hide(): void {
    for (const { bone, rest } of this.cueBones.values()) bone.quaternion.copy(rest);
    this.root.visible = false;
    this.label.hidden = true;
    this.phase = undefined;
    this.guideHeading.reset();
    this.path = undefined;
    delete this.container.dataset['guidePeekCorner'];
    this.container.dataset['guideReviewState'] = 'hidden';
    delete this.container.dataset['guideLeadStage'];
    delete this.container.dataset['guideCueState'];
    delete this.container.dataset['guideCueWork'];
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
