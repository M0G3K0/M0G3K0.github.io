import * as THREE from 'three';

export const BOARD_THICKNESS = 0.03;
export type EdgeFinish = 'matte' | 'glass';

const MATTE_COLOR = '#c6d0d4';

function applyHeightShade(material: THREE.MeshLambertMaterial | THREE.MeshPhysicalMaterial): void {
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float panelHeight;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\npanelHeight = clamp(position.y / 2.0 + 0.5, 0.0, 1.0);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float panelHeight;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(0.90, 1.0, panelHeight);');
  };
}

export function createMatteBoardMaterial(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ color: MATTE_COLOR });
  applyHeightShade(material);
  return material;
}

// 縁だけに弱い空の映り込みを載せる。正面の絵と厚みは変えない。
export function createGlassEdgeMaterial(): THREE.MeshPhysicalMaterial {
  const material = new THREE.MeshPhysicalMaterial({
    color: '#c5d2d7',
    metalness: 0.03,
    roughness: 0.24,
    clearcoat: 0.28,
    clearcoatRoughness: 0.38,
    reflectivity: 0.28,
    envMapIntensity: 0.42,
    fog: true,
  });
  applyHeightShade(material);
  return material;
}

export function backingMaterials(finish: EdgeFinish, matte: THREE.Material, glass: THREE.Material): THREE.Material[] {
  const edge = finish === 'glass' ? glass : matte;
  // BoxGeometry: +x, -x, +y, -y, +z, -z。側面と小口だけガラスにする。
  return [edge, edge, edge, edge, matte, matte];
}

export function createMistEnvironmentMap(): THREE.CubeTexture {
  const colors = {
    px: ['#eef5f7', '#e4eef2'],
    nx: ['#eef5f7', '#e4eef2'],
    py: ['#f9fcfd', '#f3f8fa'],
    ny: ['#d0dfe5', '#d7e4ea'],
    pz: ['#e7eff2', '#dce8ed'],
    nz: ['#e7eff2', '#dce8ed'],
  } as const;
  const images = (Object.keys(colors) as (keyof typeof colors)[]).map(face => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;
    const gradient = ctx.createLinearGradient(0, 0, 0, 32);
    gradient.addColorStop(0, colors[face][0]);
    gradient.addColorStop(1, colors[face][1]);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 32, 32);
    return canvas;
  });
  const texture = new THREE.CubeTexture(images);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
