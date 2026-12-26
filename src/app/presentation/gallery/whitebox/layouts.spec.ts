import { describe, expect, it } from 'vitest';
import { LAYOUTS, LAYOUT_SETTINGS } from './layouts';

describe('配置の最低余白', () => {
  for (const [name, layout] of Object.entries(LAYOUTS)) {
    for (const count of [5, 13, 30]) {
      it(`${name}: ${count}枚`, () => {
        const ratios = [1.44, 1.13, 1.06, 2.29, 1.44, 1.43, 1.06, 0.68, 0.71, 0.94, 16 / 9];
        const sizes = Array.from({ length: count }, (_, i) => ({ width: 2 * ratios[i % ratios.length], height: 2 }));
        const positions = layout.place(sizes, LAYOUT_SETTINGS.gap);
        expect(positions).toHaveLength(count);
        for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) {
          // 板を水平面上の線分で囲む円で評価。円同士が離れていれば回転を含めて安全。
          const a = positions[i], b = positions[j];
          const horizontal = Math.hypot(a.x - b.x, a.z - b.z);
          const verticalGap = Math.abs(a.y - b.y) - (sizes[i].height + sizes[j].height) / 2;
          expect(horizontal >= (sizes[i].width + sizes[j].width) / 2 + LAYOUT_SETTINGS.gap - 1e-8 || verticalGap >= LAYOUT_SETTINGS.gap - 1e-8).toBe(true);
        }
      });
    }
  }
});
