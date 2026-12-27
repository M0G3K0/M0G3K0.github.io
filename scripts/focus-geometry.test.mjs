import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { boardGap, contiguousWidth } from './focus-geometry.mjs';

describe('focus layout diagnostic geometry', () => {
  const a = { x: 0, z: 0, yaw: 0 };
  it('accounts for the backing when measuring separated parallel boards', () => {
    assert.ok(Math.abs(boardGap(a, 2, { x: 0, z: 1, yaw: 0 }, 2) - 0.936) < 1e-9);
    assert.ok(Math.abs(boardGap(a, 2, { x: 3, z: 0, yaw: 0 }, 2) - 0.936) < 1e-9);
  });
  it('reports zero when board planes cross or overlap', () => {
    assert.equal(boardGap(a, 2, { x: 0, z: 0, yaw: Math.PI / 2 }, 2), 0);
    assert.equal(boardGap(a, 2, { x: 0.5, z: 0, yaw: 0 }, 2), 0);
  });
  it('requires contiguous sampled width, not disconnected visible points', () => {
    assert.equal(contiguousWidth(new Set([-4, -3, -2])), 0.2);
    assert.equal(contiguousWidth(new Set([-4, -2, 0])), 0);
  });
});
