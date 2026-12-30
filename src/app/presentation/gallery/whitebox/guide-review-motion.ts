import * as THREE from 'three';
import { BOARD_THICKNESS } from './board-finish';
import { guidePresenceEnabled } from './guide-review-placement';
import { boardDimensions } from './board-dimensions';
import { rectFromNdcCorners, type ScreenRect } from './video-projection';

const ease = (t: number) => THREE.MathUtils.smoothstep(t, 0, 1);

export interface GuidePath {
  from: THREE.Vector3;
  to: THREE.Vector3;
  rotation: THREE.Quaternion;
  scale: number;
  clearance: ScreenRect;
}

export function guideReviewOptions(params: URLSearchParams) {
  const world = params.get('guideMotion') === 'world';
  const model = params.get('guideModel');
  const continuous = world && params.get('guideFollow') === 'continuous';
  const cue = params.get('guideCue');
  const presence = guidePresenceEnabled(params);
  return {
    world,
    presence,
    preparePeek: presence && params.get('guidePeekApproach') === '1',
    popPeek: world && (presence || params.get('guidePeek') === 'pop'),
    continuous,
    travelHeading: continuous && params.get('guideHeading') === 'travel',
    cue: continuous && (cue === 'turn' || cue === 'arm' || cue === 'lead') ? cue : null,
    asset: !world ? 'guide-review-red-panda.glb'
      : model === 'approved' ? 'red-panda-hikako-final.glb'
      : model === 'cheeks' ? 'guide-review-red-panda-cheeks.glb'
      : model === 'fuller' ? 'guide-review-red-panda-fuller.glb'
      : 'guide-review-red-panda.glb',
    hint: params.get('guideHint') !== '0',
  };
}

export function peekPose(board: THREE.Mesh, camera: THREE.PerspectiveCamera, scale: number, above = false) {
  const size = boardDimensions(board);
  const front = board.worldToLocal(camera.position.clone()).z > 0;
  const side = front ? 1 : -1;
  const corner = new THREE.Vector3(side * size.width / 2, size.height / 2, 0);
  // Leave room for the whole model behind the farther face, including when viewing the reverse.
  const depth = front ? -BOARD_THICKNESS - scale * 0.62 : scale * 0.62;
  const from = corner.clone().add(new THREE.Vector3(-side * scale * 0.72, -scale * 0.70, depth));
  const to = corner.clone().add(new THREE.Vector3(
    side * scale * (above ? -0.56 : 0.04), scale * (above ? 0.31 : 0.25), depth,
  ));
  return { from: board.localToWorld(from), to: board.localToWorld(to) };
}

function projectedBounds(
  from: THREE.Vector3, to: THREE.Vector3, scale: number,
  camera: THREE.PerspectiveCamera, width: number, height: number, bounds: THREE.Box3, rotation: THREE.Quaternion,
): ScreenRect {
  const padding = scale * 0.04; // Includes the small idle float.
  const { min, max } = bounds;
  const corners = [from, to].flatMap(point =>
    [min.x, max.x].flatMap(x => [min.y, max.y].flatMap(y => [min.z, max.z].map(z =>
      new THREE.Vector3(x, y, z).multiplyScalar(scale).applyQuaternion(rotation).add(point)
        .applyMatrix4(camera.matrixWorldInverse)))));
  const projected = corners.flatMap(p =>
    [-padding, padding].flatMap(x => [-padding, padding].map(y =>
      p.clone().add(new THREE.Vector3(x, y, 0)).applyMatrix4(camera.projectionMatrix))));
  return rectFromNdcCorners(projected, width, height);
}

export function makeGuidePath(
  board: THREE.Mesh | undefined, slot: ScreenRect | undefined, camera: THREE.PerspectiveCamera,
  width: number, height: number, bounds: THREE.Box3, above = false, followDepth = 4.2,
): GuidePath | undefined {
  const unit = (depth: number) => 2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / height;
  const rotation = camera.quaternion.clone().multiply(
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), board ? -0.32 : -0.21),
  );
  let from: THREE.Vector3, to: THREE.Vector3, scale: number;
  if (board) {
    const depth = -board.position.clone().applyMatrix4(camera.matrixWorldInverse).z;
    scale = unit(depth) * Math.min(110, Math.max(57, width * 0.135));
    ({ from, to } = peekPose(board, camera, scale, above));
  } else {
    if (!slot) return;
    const x = slot.left + slot.width * 0.48;
    const y = slot.top + slot.height * 0.5;
    const world = (px: number, py: number, depth: number) =>
      new THREE.Vector3((px - width / 2) * unit(depth), (height / 2 - py) * unit(depth), -depth)
        .applyMatrix4(camera.matrixWorld);
    from = world(x + slot.width * 0.52, y - slot.height * 0.12, 6.7);
    to = world(x, y, followDepth);
    scale = slot.width * unit(4.2) * 0.64;
  }
  return { from, to, rotation, scale, clearance: projectedBounds(from, to, scale, camera, width, height, bounds, rotation) };
}

export type PeekCorner = 'right' | 'left' | 'right-inset' | 'left-inset' | 'right-inner' | 'left-inner';

export function popPeekCorners(allowInner: boolean): PeekCorner[] {
  return allowInner
    ? ['right', 'left', 'right-inset', 'left-inset', 'right-inner', 'left-inner']
    : ['right', 'left', 'right-inset', 'left-inset'];
}

export function makePopPeekPath(
  board: THREE.Mesh, camera: THREE.PerspectiveCamera, width: number, height: number,
  bounds: THREE.Box3, corner: PeekCorner,
): GuidePath | undefined {
  const depth = -board.getWorldPosition(new THREE.Vector3()).applyMatrix4(camera.matrixWorldInverse).z;
  if (depth < 1.8) return;
  const scale = 2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / height
    * Math.min(96, Math.max(48, width * 0.127));
  const rotation = camera.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 1, 0), corner.startsWith('right') ? -0.20 : 0.20,
  ));
  const size = boardDimensions(board);
  const front = board.worldToLocal(camera.position.clone()).z > 0;
  const side = (front ? 1 : -1) * (corner.startsWith('right') ? 1 : -1);
  // Keep even the frontmost corner of the rotated model behind the opaque board.
  const extent = bounds.getCenter(new THREE.Vector3()).length() + bounds.getSize(new THREE.Vector3()).length() / 2;
  const behind = front ? -BOARD_THICKNESS - scale * (extent + 0.06) : scale * (extent + 0.06);
  const edge = side * size.width / 2;
  const inner = corner.endsWith('inner');
  const inset = inner ? size.width * 0.26 : scale * (corner.endsWith('inset') ? 0.73 : 0.27);
  const startInset = inner ? inset + scale * 0.4 : scale * 0.83;
  const from = board.localToWorld(new THREE.Vector3(edge - side * startInset, size.height / 2 - scale * 0.82, behind));
  const to = board.localToWorld(new THREE.Vector3(edge - side * inset, size.height / 2 + scale * 0.37, behind));
  return { from, to, rotation, scale, clearance: projectedBounds(from, to, scale, camera, width, height, bounds, rotation) };
}

export function guidePathFraction(peek: boolean, elapsed: number, pop = false): number {
  if (!peek) return ease(elapsed / 0.95);
  if (pop) {
    // Rise promptly, settle slightly from the crest, then duck back behind the frame.
    const up = ease(elapsed / 0.32);
    const settle = 1 - 0.10 * ease((elapsed - 0.32) / 0.22);
    return up * settle * ease((1.85 - elapsed) / 0.35);
  }
  return Math.min(ease(elapsed / 0.7), ease((2.5 - elapsed) / 0.55));
}

/** Overlap fully behind the opaque interior of the selected board is invisible. */
export function coveredOverlap(guide: ScreenRect, other: ScreenRect, artwork?: ScreenRect): boolean {
  if (!artwork) return false;
  const left = Math.max(guide.left, other.left - 3);
  const top = Math.max(guide.top, other.top - 3);
  const right = Math.min(guide.left + guide.width, other.left + other.width + 3);
  const bottom = Math.min(guide.top + guide.height, other.top + other.height + 3);
  const inset = 12;
  return left >= artwork.left + inset && top >= artwork.top + inset
    && right <= artwork.left + artwork.width - inset && bottom <= artwork.top + artwork.height - inset;
}
