import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyArcLayout, arcEntrancePose, arcSlots, debugOrder, parseDebugCount, usesArcLayout, usesFocusTrial } from './arc-layout';
import { parseSpaceTrial } from './space-trial';
import { LOOP } from './loop-space';
import { WORKS } from '../../../domain/works/works';
import { ILLUST_RATIOS } from './board-sizes';

function sizesOf(count: number, shuffle = false) {
  const ratios = [1.44, 1.13, 1.06, 2.29, 1.44, 0.68, 1.43, 0.71, 0.94, 16 / 9, 1.8, 0.62];
  const sizes = Array.from({ length: count }, (_, index) => ({
    width: 2 * ratios[index % ratios.length],
    height: 2,
    id: `work-${index}`,
  }));
  if (!shuffle) return sizes;
  return debugOrder(count, 7).map(index => sizes[index]);
}

function productSizes() {
  let illustration = 0;
  return WORKS.map((work, index) => {
    const ratio = work.type === 'movie' ? 16 / 9 : ILLUST_RATIOS[illustration++];
    return { width: 2 * ratio, height: 2, id: work.image ?? work.youtubeId ?? String(index) };
  });
}

function separated(placements: { x: number; z: number }[], sizes: { width: number }[]) {
  for (let i = 0; i < placements.length; i++) for (let j = i + 1; j < placements.length; j++) {
    const gap = Math.hypot(placements[i].x - placements[j].x, placements[i].z - placements[j].z);
    if (gap < (sizes[i].width + sizes[j].width) / 2 + 0.9 - 1e-6) return false;
  }
  return true;
}

describe('arc layout trial', () => {
  it('keeps product defaults when debug is off', () => {
    expect(parseSpaceTrial(false, 'arc')).toBe('arcfocus');
    expect(parseSpaceTrial(true, 'arc')).toBe('arc');
    expect(parseSpaceTrial(true, 'focus')).toBe('focus');
    expect(parseSpaceTrial(true, 'arcfocus')).toBe('arcfocus');
    expect(parseDebugCount(false, '30')).toBe(13);
    expect(parseDebugCount(true, '30')).toBe(30);
    expect(usesArcLayout('arc')).toBe(true);
    expect(usesFocusTrial('focus')).toBe(true);
    expect(usesArcLayout('field')).toBe(false);
  });

  it('builds an entrance camera that does not depend on the first two works', () => {
    const desktop = arcEntrancePose(1280 / 720);
    const phone = arcEntrancePose(390 / 844);
    expect(desktop.position.x).toBeCloseTo(0, 5);
    expect(phone.target.z).toBeLessThan(phone.position.z);
    expect(desktop.position.distanceTo(phone.position)).toBeGreaterThan(0.5);
  });

  it.each([9, 13, 17, 30].flatMap(count => [false, true].flatMap(shuffle => [1280 / 720, 390 / 844].map(aspect => ({ count, shuffle, aspect })))))(
    'places a separated arc for $count works shuffle=$shuffle aspect=$aspect',
    ({ count, shuffle, aspect }) => {
      const sizes = count === 13 && !shuffle ? productSizes() : sizesOf(count, shuffle);
      const pose = arcEntrancePose(aspect);
      const placements = applyArcLayout(sizes, pose.position, pose.target, aspect, 1.5);
      expect(placements).toHaveLength(count);
      const clash = placements.flatMap((placement, index) => placements.flatMap((other, otherIndex) => {
        if (index >= otherIndex) return [];
        const gap = Math.hypot(placement.x - other.x, placement.z - other.z);
        const need = (sizes[index].width + sizes[otherIndex].width) / 2 + 0.9;
        return gap < need - 1e-6 ? [`${index}-${otherIndex}:${gap.toFixed(2)}<${need.toFixed(2)}`] : [];
      }));
      expect(clash, clash.join(',')).toEqual([]);
      const half = LOOP.size / 2 - LOOP.margin;
      placements.forEach(placement => {
        expect(Math.abs(placement.x - pose.position.x)).toBeLessThanOrEqual(half + 1e-6);
        expect(Math.abs(placement.z - pose.position.z)).toBeLessThanOrEqual(half + 1e-6);
        expect(Math.abs(placement.yaw)).toBeLessThanOrEqual(Math.PI * 80 / 180 + 1e-6);
      });
      const slots = arcSlots(pose.position, pose.target, aspect, count);
      const left = slots.filter(slot => slot.side < 0);
      const right = slots.filter(slot => slot.side > 0);
      expect(left.length).toBeGreaterThan(0);
      expect(right.length).toBeGreaterThan(0);
      const look = pose.target.clone().sub(pose.position);
      look.y = 0;
      look.normalize();
      const inView = placements.filter(placement => {
        const dx = placement.x - pose.position.x, dz = placement.z - pose.position.z;
        const distance = Math.hypot(dx, dz);
        return distance >= 6 && distance <= 24 && (dx * look.x + dz * look.z) / distance > 0.55;
      });
      expect(inView.length).toBeGreaterThanOrEqual(aspect < 0.8 ? 3 : 5);
      const leftView = inView.filter(placement => {
        const right = new THREE.Vector3(-look.z, 0, look.x);
        return (placement.x - pose.position.x) * right.x + (placement.z - pose.position.z) * right.z < 0;
      });
      const rightView = inView.filter(placement => !leftView.includes(placement));
      expect(leftView.length).toBeGreaterThan(0);
      expect(rightView.length).toBeGreaterThan(0);
      placements.forEach((placement, index) => {
        const clear = ([1, -1] as const).some(side => {
          const point = {
            x: placement.x + Math.sin(placement.yaw) * side * 3.5,
            z: placement.z + Math.cos(placement.yaw) * side * 3.5,
          };
          return placements.every((other, otherIndex) => {
            if (otherIndex === index) return true;
            const localX = (point.x - other.x) * Math.cos(other.yaw) - (point.z - other.z) * Math.sin(other.yaw);
            const localZ = (point.x - other.x) * Math.sin(other.yaw) + (point.z - other.z) * Math.cos(other.yaw);
            return !(Math.abs(localX) < sizes[otherIndex].width / 2 + 0.7 && Math.abs(localZ) < 1.1);
          });
        });
        expect(clear, `board ${index} needs one open viewing face`).toBe(true);
      });
    },
  );
});
