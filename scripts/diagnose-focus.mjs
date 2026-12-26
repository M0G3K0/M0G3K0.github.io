// Geometric diagnostic: visibility threshold is a provisional 15% residual contrast.
// Use: node scripts/check-focus-visibility.mjs --diagnose [variant] [output.json]
// For a trial: --diagnose file placements.json output.json (focus height 50%).
// filefov80 / filefov90 / filefov100 compare a different phone vertical FOV.
// Add --representative to check 02 (medium), 04 (widest), and 07 (portrait).
// This samples surfaces and does not replace collision, rendered or real-device checks.
// Projected bounds are only approximate if a board crosses the camera plane.
import * as T from 'three';
import { WORKS } from '../src/app/domain/works/works.ts';
import { ILLUST_RATIOS } from '../src/app/presentation/gallery/whitebox/board-sizes.ts';
import { winding } from '../src/app/presentation/gallery/whitebox/layouts.ts';
import { focusPosition } from '../src/app/presentation/gallery/whitebox/focus-position.ts';
import { boardGap, contiguousWidth } from './focus-geometry.mjs';
import fs from 'fs';
let n = 0;
const sizes = WORKS.map((w) => ({
  id: w.image ?? w.youtubeId,
  width: 2 * (w.type === 'movie' ? 16 / 9 : ILLUST_RATIOS[n++]),
  height: 2,
}));
const offset = process.argv[2] === '--diagnose' ? 1 : 0;
const variant = process.argv[2 + offset] || 'baseline';
const fileTrial = variant === 'file' || /^filefov(80|90|100)$/.test(variant);
const representative = process.argv.includes('--representative');
let height =
  variant === 'height48'
    ? 0.48
    : variant === 'height50' || fileTrial
      ? 0.5
      : variant === 'height52'
        ? 0.52
        : 0.58;
const fog = variant === 'fog' ? 0.0125 : 0.025;
let placements = winding(sizes, 1.5);
if (fileTrial) {
  placements = JSON.parse(fs.readFileSync(process.argv[3 + offset], 'utf8'));
  if (
    !Array.isArray(placements) ||
    placements.length !== sizes.length ||
    !placements.every((p) => ['x', 'y', 'z', 'yaw'].every((k) => Number.isFinite(p[k])))
  ) {
    throw new Error('Trial must contain one finite x/y/z/yaw placement per work');
  }
}
if (variant.startsWith('arc')) {
  const original = placements.map((p) => ({ ...p }));
  for (let group = 0; group < original.length; group += 3) {
    const first = original[group],
      radius = Number(variant.slice(3)) || 8,
      normal = new T.Vector2(Math.sin(first.yaw), Math.cos(first.yaw));
    const center = new T.Vector2(first.x, first.z).addScaledVector(normal, radius);
    let rotation = 0;
    for (let k = 0; k < Math.min(3, original.length - group); k++) {
      if (k)
        rotation += (sizes[group + k - 1].width / 2 + sizes[group + k].width / 2 + 1.5) / radius;
      const theta = (Math.floor(group / 3) % 2 ? -1 : 1) * rotation;
      const radial = new T.Vector2(first.x - center.x, first.z - center.y).rotateAround(
        new T.Vector2(),
        theta,
      );
      const x = center.x + radial.x,
        z = center.y + radial.y;
      placements[group + k] = {
        ...original[group + k],
        x,
        z,
        yaw: Math.atan2(center.x - x, center.y - z),
      };
    }
  }
}
let boards = placements.map((p, i) => {
  let b = new T.Mesh(
    new T.PlaneGeometry(sizes[i].width, 2),
    new T.MeshBasicMaterial({ side: T.DoubleSide }),
  );
  b.position.set(p.x, p.y, p.z);
  b.rotation.y = p.yaw;
  b.updateMatrixWorld(true);
  return b;
});
const boardGaps = placements.map((p, i) =>
  placements.map((q, j) => (i === j ? Infinity : boardGap(p, sizes[i].width, q, sizes[j].width))),
);
let output = [];
for (const [name, aspect, fov] of [
  ['PC', 1280 / 720, 54],
  ['スマホ', 390 / 844, 70],
])
  for (let i = 0; i < boards.length; i++) {
    if (representative && ![1, 3, 6].includes(i)) continue;
    const trialFov =
      name === 'スマホ' && variant.startsWith('filefov')
        ? Number(variant.slice('filefov'.length))
        : fov;
    let cam = new T.PerspectiveCamera(trialFov, aspect, 0.1, 800);
    cam.updateProjectionMatrix();
    let b = boards[i];
    const targetNormal = new T.Vector3(0, 0, 1).transformDirection(b.matrixWorld);
    cam.position.copy(focusPosition(cam, b, height, 0.7));
    if (variant === 'angleplus' || variant === 'angleminus') {
      let offset = cam.position.clone().sub(b.position);
      offset.applyAxisAngle(
        new T.Vector3(0, 1, 0),
        ((variant === 'angleplus' ? 1 : -1) * Math.PI) / 18,
      );
      const direction = new T.Vector3(offset.x, 0, offset.z).normalize();
      let low = 0.1,
        high = 100;
      for (let step = 0; step < 30; step++) {
        const distance = (low + high) / 2;
        cam.position.copy(b.position).addScaledVector(direction, distance);
        cam.position.y = 1.6;
        cam.lookAt(b.position);
        cam.updateMatrixWorld();
        const points = [-1, 1].flatMap((x) =>
          [-1, 1].map((y) =>
            b.localToWorld(new T.Vector3((x * sizes[i].width) / 2, y, 0)).project(cam),
          ),
        );
        const xs = points.map((p) => p.x),
          ys = points.map((p) => p.y);
        if (
          (Math.max(...xs) - Math.min(...xs)) / 2 <= 0.7 &&
          (Math.max(...ys) - Math.min(...ys)) / 2 <= height
        )
          high = distance;
        else low = distance;
      }
      cam.position.copy(b.position).addScaledVector(direction, high);
      cam.position.y = 1.6;
    }
    cam.lookAt(b.position);
    cam.updateMatrixWorld();
    let corners = [-1, 1].flatMap((x) =>
      [-1, 1].map((y) =>
        b.localToWorld(new T.Vector3((x * sizes[i].width) / 2, y, 0)).project(cam),
      ),
    );
    let xl = Math.min(...corners.map((x) => x.x)),
      xr = Math.max(...corners.map((x) => x.x));
    let targetSamplesOccluded = 0;
    for (let x = -2; x <= 2; x++)
      for (let y = -2; y <= 2; y++) {
        const point = b.localToWorld(new T.Vector3((x * sizes[i].width) / 4.1, (y * 2) / 4.1, 0));
        const ray = new T.Raycaster(
          cam.position,
          point.clone().sub(cam.position).normalize(),
          0,
          point.distanceTo(cam.position) + 0.001,
        );
        if (ray.intersectObjects(boards, false)[0]?.object !== b) targetSamplesOccluded++;
      }
    let others = [];
    for (let j = 0; j < boards.length; j++) {
      if (j === i) continue;
      let o = boards[j],
        dir = o.position.clone().sub(cam.position),
        d = dir.length(),
        local = o.position.clone().applyMatrix4(cam.matrixWorldInverse);
      let angle = (Math.atan2(local.x, -local.z) * 180) / Math.PI;
      const projectedCorners = [-1, 1].flatMap((x) =>
        [-1, 1].map((y) =>
          o.localToWorld(new T.Vector3((x * sizes[j].width) / 2, y, 0)).project(cam),
        ),
      );
      const centerline = [-1, 1].map((y) => o.localToWorld(new T.Vector3(0, y, 0)).project(cam));
      const xs = projectedCorners.map((p) => p.x),
        ys = projectedCorners.map((p) => p.y);
      const clipped = xs.some((x) => Math.abs(x) > 1) || ys.some((y) => Math.abs(y) > 1);
      const projectedWidth =
        Math.max(0, Math.min(1, Math.max(...xs)) - Math.max(-1, Math.min(...xs))) / 2;
      const projectedHeight =
        Math.max(0, Math.min(1, Math.max(...ys)) - Math.max(-1, Math.min(...ys))) / 2;
      let norm = new T.Vector3(0, 0, 1).transformDirection(o.matrixWorld);
      const faceAlignment = cam.position.clone().sub(o.position).dot(norm) / d;
      let front = faceAlignment > 0;
      let inframe = 0,
        outside = 0,
        occluded = 0,
        fogged = 0,
        visibleOutside = 0,
        good = 0,
        left = 0,
        right = 0;
      const visibleColumns = { left: new Set(), right: new Set() };
      const visibleScreenX = { left: [], right: [] };
      let trans = Math.exp(-Math.pow(fog * Math.max(0, -local.z), 2));
      for (let x = -4; x <= 4; x++)
        for (let y = -4; y <= 4; y++) {
          let v = o.localToWorld(new T.Vector3((x * sizes[j].width) / 10, (y * 2) / 10, 0)),
            q = v.clone().project(cam);
          if (q.z < -1 || q.z > 1 || Math.abs(q.x) > 1 || Math.abs(q.y) > 1) {
            outside++;
            continue;
          }
          inframe++;
          if (q.x >= xl && q.x <= xr) {
            occluded++;
            continue;
          }
          let ray = new T.Raycaster(
            cam.position,
            v.clone().sub(cam.position).normalize(),
            0,
            v.distanceTo(cam.position) + 0.001,
          );
          if (ray.intersectObjects(boards, false)[0]?.object !== o) {
            occluded++;
            continue;
          }
          if (trans < 0.15) {
            fogged++;
            continue;
          }
          visibleOutside++;
          if (!front) continue;
          good++;
          if (q.x < xl) {
            left++;
            visibleColumns.left.add(x);
            visibleScreenX.left.push(q.x);
          }
          if (q.x > xr) {
            right++;
            visibleColumns.right.add(x);
            visibleScreenX.right.push(q.x);
          }
        }
      // Alternative accepted by the brief: a visible vertical edge and nearby
      // face at two different heights, sampled just inside the actual edge.
      const edgeFace = { Left: false, Right: false };
      if (front && trans >= 0.15)
        for (const sign of [-1, 1]) {
          const shared = { Left: 0, Right: 0 };
          for (let y = -2; y <= 2; y++) {
            const sides = [0.495, 0.4].map((fraction) => {
              const point = o.localToWorld(
                new T.Vector3(sign * fraction * sizes[j].width, y * 0.4, 0),
              );
              const q = point.clone().project(cam);
              if (
                q.z < -1 ||
                q.z > 1 ||
                Math.abs(q.x) > 1 ||
                Math.abs(q.y) > 1 ||
                (q.x >= xl && q.x <= xr)
              )
                return null;
              const ray = new T.Raycaster(
                cam.position,
                point.clone().sub(cam.position).normalize(),
                0,
                point.distanceTo(cam.position) + 0.001,
              );
              if (ray.intersectObjects(boards, false)[0]?.object !== o) return null;
              return q.x < xl ? 'Left' : 'Right';
            });
            if (sides[0] && sides[0] === sides[1]) shared[sides[0]]++;
          }
          if (shared.Left >= 2) edgeFace.Left = true;
          if (shared.Right >= 2) edgeFace.Right = true;
        }
      let cause = good
        ? 'visible'
        : !inframe
          ? 'angle'
          : !front
            ? 'back'
            : occluded === inframe
              ? 'occluded'
              : fogged
                ? 'fog'
                : 'occluded';
      others.push({
        id: j + 1,
        cause,
        angle: +angle.toFixed(1),
        distance: +d.toFixed(1),
        viewerSideOffset: +o.position.clone().sub(b.position).dot(targetNormal).toFixed(2),
        boardGap: boardGaps[i][j],
        projectedWidth: +projectedWidth.toFixed(3),
        projectedHeight: +projectedHeight.toFixed(3),
        fullProjectedHeight: (Math.max(...ys) - Math.min(...ys)) / 2,
        centerlineHeight: Math.abs((centerline[1].y - centerline[0].y) / 2),
        clipped,
        crossesCameraPlane: projectedCorners.some((p) => p.z > 1),
        trans: +trans.toFixed(3),
        inframe,
        occluded,
        visibleOutside,
        front,
        faceAlignment,
        left,
        right,
        visibleWidthLeft: contiguousWidth(visibleColumns.left),
        visibleWidthRight: contiguousWidth(visibleColumns.right),
        visibleScreenWidthLeft:
          visibleScreenX.left.length > 1
            ? (Math.max(...visibleScreenX.left) - Math.min(...visibleScreenX.left)) / 2
            : 0,
        visibleScreenWidthRight:
          visibleScreenX.right.length > 1
            ? (Math.max(...visibleScreenX.right) - Math.min(...visibleScreenX.right)) / 2
            : 0,
        edgeFaceLeft: edgeFace.Left,
        edgeFaceRight: edgeFace.Right,
      });
    }
    let ids = i === 0 ? [1, 2] : i === boards.length - 1 ? [i - 2, i - 1] : [i - 1, i + 1];
    let neighbors = ids.map((id) => others.find((x) => x.id === id + 1));
    const targetHeight =
      (Math.max(...corners.map((p) => p.y)) - Math.min(...corners.map((p) => p.y))) / 2;
    // A flagged candidate still needs screen review: these thresholds merely
    // catch large, cropped nearby boards, including their visible backs.
    const edgeIntrusions = others
      .filter(
        (o) =>
          o.visibleOutside > 0 &&
          o.clipped &&
          o.projectedWidth >= 0.05 &&
          (o.crossesCameraPlane || o.projectedHeight >= 0.2),
      )
      .map((o) => ({ id: o.id, width: o.projectedWidth, height: o.centerlineHeight }));
    const validOn = (neighbor, side) =>
      (neighbor[`visibleWidth${side}`] >= 0.2 || neighbor[`edgeFace${side}`]) &&
      neighbor.viewerSideOffset < 0 &&
      neighbor.fullProjectedHeight < targetHeight &&
      neighbor.boardGap >= 0.8 &&
      !neighbor.crossesCameraPlane;
    const validPair =
      i === 0 || i === boards.length - 1
        ? neighbors.every((neighbor) => validOn(neighbor, 'Left') || validOn(neighbor, 'Right'))
        : (validOn(neighbors[0], 'Left') && validOn(neighbors[1], 'Right')) ||
          (validOn(neighbors[0], 'Right') && validOn(neighbors[1], 'Left'));
    let L = others.filter((o) => o.left),
      R = others.filter((o) => o.right);
    output.push({
      screen: name,
      index: i + 1,
      targetSamplesOccluded,
      edgeIntrusions,
      nearestBoardGap: +Math.min(...boardGaps[i]).toFixed(3),
      widthFraction:
        (Math.max(...corners.map((p) => p.x)) - Math.min(...corners.map((p) => p.x))) / 2,
      heightFraction:
        (Math.max(...corners.map((p) => p.y)) - Math.min(...corners.map((p) => p.y))) / 2,
      neighbors,
      anySides: !!L.length && !!R.length,
      seqVisible: neighbors.every((o) => o.cause === 'visible'),
      seqSides: !!(
        (neighbors[0].left && neighbors[1].right) ||
        (neighbors[0].right && neighbors[1].left)
      ),
      // A necessary geometric screen: the 20% width is sampled, not a visual QA pass.
      round5Geometric:
        targetSamplesOccluded === 0 &&
        edgeIntrusions.length === 0 &&
        Math.min(...boardGaps[i]) >= 0.8 &&
        validPair,
      left: L.map((x) => x.id),
      right: R.map((x) => x.id),
    });
  }
const candidateOutput = process.argv[(fileTrial ? 4 : 3) + offset];
const outputPath = candidateOutput?.startsWith('--') ? undefined : candidateOutput;
if (outputPath)
  fs.writeFileSync(
    outputPath,
    JSON.stringify({ variant, fog, height, placements, output }, null, 2),
  );
console.log(
  variant,
  'anySides',
  output.filter((x) => x.anySides).length,
  'sequential',
  output.filter((x) => x.seqVisible).length,
  'sequentialBothSides',
  output.filter((x) => x.seqSides).length,
  'sequentialAndTargetClear',
  output.filter((x) => x.seqSides && x.targetSamplesOccluded === 0).length,
  'round5Geometric',
  output.filter((x) => x.round5Geometric).length,
);
console.log(
  JSON.stringify(
    output.map((x) => [
      x.screen,
      x.index,
      ...x.neighbors.map(
        (n) =>
          `${n.id}:${n.cause}:${n.angle}°/${n.distance}m:depth${n.viewerSideOffset}m:height${n.centerlineHeight}${n.clipped ? ':clipped' : ''}`,
      ),
    ]),
  ),
);
