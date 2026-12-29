import * as THREE from 'three';
import { boardDimensions } from './board-dimensions';

export interface GuideLead {
  kind: 'toward' | 'beside' | 'in-place';
  from: THREE.Vector3;
  to: THREE.Vector3;
  via?: THREE.Vector3;
  travel: number;
  duration: number;
}

export function leadEnvelope(plan: GuideLead, elapsed: number) {
  const eased = (n: number) => THREE.MathUtils.smoothstep(n, 0, 1);
  const lift = Math.min(eased(elapsed / 0.30), eased((plan.duration - elapsed) / 0.34));
  const delay = plan.travel + 0.24;
  const arm = plan.kind === 'beside'
    ? Math.min(eased((elapsed - delay) / 0.23), eased((delay + 0.63 - elapsed) / 0.22)) : 0;
  const motion = plan.travel ? eased(elapsed / plan.travel) : 1;
  return { lift, arm, motion };
}

export function planGuideLead(
  from: THREE.Vector3, board: THREE.Mesh, visible: boolean,
  safe: (position: THREE.Vector3) => boolean, scale: number,
  extraCorners: THREE.Vector3[] = [],
): GuideLead | undefined {
  if (!safe(from)) return;
  const clear = (to: THREE.Vector3, start = from) => [0.2, 0.4, 0.6, 0.8, 1]
    .every(t => safe(start.clone().lerp(to, t)));

  if (!visible) {
    const delta = board.position.clone().sub(from).setY(0);
    const to = [0.60, 0.35, 0.18].map(length => from.clone().add(delta.clone().clampLength(0, length)))
      .find(point => clear(point));
    if (to) return { kind: 'toward', from, to, travel: 0.54, duration: 1.2 };
    return { kind: 'toward', from, to: from.clone(), travel: 0, duration: 1.2 };
  }

  const { width, height } = boardDimensions(board);
  const margin = Math.max(0.40, scale * 0.83);
  const sides = [1, -1];
  const options = [
    ...sides.map(side => new THREE.Vector3(side * (width / 2 + margin), height / 2 - scale * 0.32, 0)),
    ...sides.map(side => new THREE.Vector3(side * (width / 2 - margin * 0.44), height / 2 + margin, 0)),
  ].map(point => board.localToWorld(point)).concat(extraCorners)
    .sort((a, b) => a.distanceToSquared(from) - b.distanceToSquared(from));
  for (const to of options) {
    const distance = to.distanceTo(from);
    if (distance <= 6.0 && clear(to)) return beside(from, to, distance);
    // A high route can clear the corner when a straight diagonal cuts across the picture.
    const via = from.clone().setY(Math.max(from.y, to.y) + 0.55);
    const length = via.distanceTo(from) + via.distanceTo(to);
    if (length <= 6.4 && clear(via) && clear(to, via)) return beside(from, to, length, via);
  }
  return { kind: 'in-place', from, to: from.clone(), travel: 0, duration: 1.45 };
}

function beside(from: THREE.Vector3, to: THREE.Vector3, length: number, via?: THREE.Vector3): GuideLead {
  const travel = Math.max(0.78, length / 3.9);
  return { kind: 'beside', from, to, ...(via && { via }), travel, duration: travel + 1.4 };
}

export function leadPosition(plan: GuideLead, progress: number): THREE.Vector3 {
  const { from, to, via } = plan;
  if (!via) return from.clone().lerp(to, progress);
  const first = from.distanceTo(via), second = via.distanceTo(to);
  const distance = (first + second) * progress;
  return distance < first ? from.clone().lerp(via, distance / first)
    : via.clone().lerp(to, (distance - first) / second);
}
