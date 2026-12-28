import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { fitLayoutToLoop, winding } from './layouts';
import { LOOP } from './loop-space';
import { WORKS } from '../../../domain/works/works';
import { ILLUST_RATIOS } from './board-sizes';
import {
  applyEntranceField,
  cameraTrialPose,
  defaultEntrancePose,
  fogRemainExp2,
  fogRemainMist,
  parseSpaceTrial,
} from './space-trial';

function sizesOf(count: number) {
  const ratios = [1.44, 1.13, 1.06, 2.29, 1.44, 1.43, 1.06, 0.68, 0.71, 0.94, 16 / 9];
  return Array.from({ length: count }, (_, index) => ({
    width: 2 * ratios[index % ratios.length],
    height: 2,
    id: `work-${index}`,
  }));
}

function fitted(count: number, aspect: number) {
  const sizes = count === WORKS.length
    ? (() => {
      let illustration = 0;
      return WORKS.map((work, index) => {
        const ratio = work.type === 'movie' ? 16 / 9 : ILLUST_RATIOS[illustration++];
        return { width: 2 * ratio, height: 2, id: work.image ?? work.youtubeId ?? String(index) };
      });
    })()
    : sizesOf(count);
  const raw = winding(sizes, 1.5);
  const pose = defaultEntrancePose(raw[0], raw[1] ?? raw[0], aspect);
  return { sizes, pose, placements: fitLayoutToLoop(raw, sizes, pose.position, 1.5) };
}

function separated(placements: { x: number; z: number }[], sizes: { width: number }[]) {
  for (let i = 0; i < placements.length; i++) for (let j = i + 1; j < placements.length; j++) {
    const gap = Math.hypot(placements[i].x - placements[j].x, placements[i].z - placements[j].z);
    if (gap < (sizes[i].width + sizes[j].width) / 2 + 0.9 - 1e-6) return false;
  }
  return true;
}

describe('space trials', () => {
  it('keeps product defaults when debug is off', () => {
    expect(parseSpaceTrial(false, 'field')).toBe('arcfocus');
    expect(parseSpaceTrial(true, 'field')).toBe('field');
    expect(parseSpaceTrial(true, 'nope')).toBe('arcfocus');
    expect(parseSpaceTrial(false, 'arc')).toBe('arcfocus');
    expect(parseSpaceTrial(true, 'current')).toBe('current');
    expect(parseSpaceTrial(true, 'arcfocus')).toBe('arcfocus');
  });

  it('changes only the entrance aim in the camera trial', () => {
    const first = { x: 6.23, y: 1.35, z: -4.55 };
    const second = { x: 3.57, y: 1.35, z: -13.23 };
    const desktop = defaultEntrancePose(first, second, 1280 / 720);
    const desktopTrial = cameraTrialPose(first, second, 1280 / 720);
    expect(desktopTrial.position.distanceTo(desktop.position)).toBeLessThan(1e-6);
    expect(desktopTrial.target.distanceTo(desktop.target)).toBeGreaterThan(1);
    const phone = defaultEntrancePose(first, second, 390 / 844);
    const phoneTrial = cameraTrialPose(first, second, 390 / 844);
    expect(phoneTrial.position.distanceTo(phone.position)).toBeLessThan(1e-6);
    expect(phoneTrial.target.x).toBeCloseTo(first.x, 5);
    expect(phoneTrial.target.z).toBeCloseTo(first.z, 5);
  });

  it('keeps the wrap boundary fogged while opening the mid field', () => {
    expect(fogRemainExp2(LOOP.size / 2)).toBeLessThan(0.03);
    expect(fogRemainMist(LOOP.size / 2)).toBeLessThan(0.04);
    expect(fogRemainMist(16)).toBeGreaterThan(fogRemainExp2(16));
    expect(fogRemainMist(22)).toBeGreaterThan(0.5);
  });

  it.each([9, 13, 17, 30].flatMap(count => [1280 / 720, 390 / 844].map(aspect => ({ count, aspect }))))(
    'places a separated entrance field for $count works at aspect $aspect',
    ({ count, aspect }) => {
      const { sizes, pose, placements } = fitted(count, aspect);
      const field = applyEntranceField(placements, sizes, pose.position, pose.target, aspect, 1.5);
      expect(field).toHaveLength(count);
      expect(field[0].x).toBeCloseTo(placements[0].x, 5);
      expect(field[0].z).toBeCloseTo(placements[0].z, 5);
      expect(field[1].x).toBeCloseTo(placements[1].x, 5);
      expect(field[1].z).toBeCloseTo(placements[1].z, 5);
      expect(separated(field, sizes)).toBe(true);
      const half = LOOP.size / 2 - LOOP.margin;
      field.forEach(placement => {
        expect(Math.abs(placement.x - pose.position.x)).toBeLessThanOrEqual(half + 1e-6);
        expect(Math.abs(placement.z - pose.position.z)).toBeLessThanOrEqual(half + 1e-6);
      });
      const moved = field.filter((placement, index) => index >= 2 && Math.hypot(placement.x - placements[index].x, placement.z - placements[index].z) > 1);
      expect(moved.length).toBeGreaterThan(0);
      const look = pose.target.clone().sub(pose.position);
      look.y = 0;
      look.normalize();
      const mid = field.filter((placement, index) => {
        if (index < 2) return false;
        const dx = placement.x - pose.position.x, dz = placement.z - pose.position.z;
        const distance = Math.hypot(dx, dz);
        return distance >= 9 && distance <= 22 && (dx * look.x + dz * look.z) / distance > 0.72;
      });
      expect(mid.length).toBeGreaterThanOrEqual(aspect < 0.8 ? 2 : 3);
    },
  );
});
