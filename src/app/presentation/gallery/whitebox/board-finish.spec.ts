import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BOARD_THICKNESS, backingMaterials, createGlassEdgeMaterial, createMatteBoardMaterial } from './board-finish';

describe('board edge finish', () => {
  it('keeps the board thickness and applies glass only to the four edges', () => {
    const geometry = new THREE.BoxGeometry(2, 2, BOARD_THICKNESS);
    expect(geometry.parameters.depth).toBe(0.03);
    const matte = createMatteBoardMaterial();
    const glass = createGlassEdgeMaterial();
    const glassFaces = backingMaterials('glass', matte, glass);
    const matteFaces = backingMaterials('matte', matte, glass);
    expect(glassFaces).toHaveLength(6);
    expect(glassFaces.slice(0, 4).every(material => material === glass)).toBe(true);
    expect(glassFaces.slice(4).every(material => material === matte)).toBe(true);
    expect(matteFaces.every(material => material === matte)).toBe(true);
    expect(glass.envMapIntensity).toBeLessThan(0.5);
    expect(glass.roughness).toBeGreaterThan(0.2);
    matte.dispose();
    glass.dispose();
    geometry.dispose();
  });
});
