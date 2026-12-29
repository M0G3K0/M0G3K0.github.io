import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { leadEnvelope, planGuideLead } from './guide-lead';

describe('lead comparison position and gesture', () => {
  const board = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  board.position.set(0, 1, -3);
  board.updateMatrixWorld(true);
  const from = new THREE.Vector3(2, 2, -2);
  it('takes one short step when the board is out of view', () => {
    const lead = planGuideLead(from, board, false, () => true, 0.7)!;
    expect(lead.kind).toBe('toward');
    expect(lead.to.distanceTo(from)).toBeCloseTo(0.6);
    expect(leadEnvelope(lead, 0.7).arm).toBe(0);
  });
  it('pauses at the edge before extending the arm once', () => {
    const lead = planGuideLead(from, board, true, () => true, 0.7)!;
    expect(lead.kind).toBe('beside');
    expect(leadEnvelope(lead, 0.85)).toMatchObject({ motion: 1, arm: 0 });
    expect(leadEnvelope(lead, 1.34).arm).toBeGreaterThan(0.8);
    expect(leadEnvelope(lead, 2.0).arm).toBe(0);
  });
  it('falls back in a narrow route and skips when its current pose is obstructed', () => {
    const onlyHere = (position: THREE.Vector3) => position.distanceTo(from) < 0.001;
    expect(planGuideLead(from, board, true, onlyHere, 0.7)?.kind).toBe('in-place');
    expect(planGuideLead(from, board, true, () => false, 0.7)).toBeUndefined();
  });
});
