import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WORKS } from '../../../domain/works/works';
import { ArtworkTextureManager, type ImageLoader } from './artwork-textures';

function fakeImage(url: string): HTMLImageElement {
  return { src: url, naturalWidth: 64, naturalHeight: 64 } as HTMLImageElement;
}

function deferredLoader() {
  const pending: { url: string; resolve: (image: HTMLImageElement) => void; reject: (error: Error) => void }[] = [];
  const loader: ImageLoader = url => new Promise((resolve, reject) => pending.push({ url, resolve, reject }));
  return { loader, pending };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

function boardWith(texture: THREE.Texture, x = 0, z = -6): THREE.Mesh {
  const material = new THREE.MeshBasicMaterial({ map: texture });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2), material);
  board.position.set(x, 1.6, z);
  board.userData['artworkSize'] = { width: 2.8, height: 2 };
  return board;
}

describe('artwork textures', () => {
  it('shares one texture instance so a later image swap stays on the same map', async () => {
    const manager = new ArtworkTextureManager(WORKS, 'baseline', 'https://example.test/', async url => fakeImage(url));
    const texture = manager.createTexture(0, 2360 / 1640);
    await flush();
    expect(texture.image).toBeTruthy();
    expect((texture.image as HTMLImageElement).src).toContain('img/rin01.jpg');
    manager.dispose();
  });

  it('ignores stale loads after a newer request, dispose, or failure', async () => {
    const { loader, pending } = deferredLoader();
    const manager = new ArtworkTextureManager(WORKS, 'adaptive', 'https://example.test/', loader);
    const texture = manager.createTexture(0, 2360 / 1640);
    expect(pending).toHaveLength(1);
    expect(pending[0].url).toContain('img/lod/512/rin01.jpg');

    const camera = new THREE.PerspectiveCamera(54, 1.5, 0.1, 800);
    camera.position.set(0, 1.65, 5);
    const board = boardWith(texture, 0, -2);
    manager.update({ camera, boards: [board], selected: 0, viewportHeight: 720, pixelRatio: 1, now: 100 });
    expect(pending.length).toBeGreaterThan(1);
    const stale = pending[0];
    const latest = pending[pending.length - 1];
    latest.resolve(fakeImage(latest.url));
    await flush();
    stale.resolve(fakeImage(stale.url));
    await flush();
    expect((texture.image as HTMLImageElement).src).toBe(latest.url);
    expect(manager.loads.ignored).toBeGreaterThan(0);

    manager.disposeSlot(texture);
    const leftover = pending.find(item => item !== stale && item !== latest);
    leftover?.resolve(fakeImage(leftover.url));
    await flush();
    manager.dispose();
  });

  it('keeps the previous image while a higher lod is still loading', async () => {
    const { loader, pending } = deferredLoader();
    const manager = new ArtworkTextureManager(WORKS, 'adaptive', 'https://example.test/', loader);
    const texture = manager.createTexture(0, 2360 / 1640);
    pending[0].resolve(fakeImage(pending[0].url));
    await flush();
    const first = (texture.image as HTMLImageElement).src;
    const camera = new THREE.PerspectiveCamera(54, 1.5, 0.1, 800);
    camera.position.set(0, 1.65, 5);
    manager.update({
      camera, boards: [boardWith(texture, 0, 3.2)], selected: 0, viewportHeight: 720, pixelRatio: 1.5, now: 50,
    });
    expect((texture.image as HTMLImageElement).src).toBe(first);
    expect(manager.snapshot([boardWith(texture, 0, 3.2)], 0).slots[0].pending).toBe('original');
    manager.dispose();
  });

  it('keeps a fallback image when the first load fails', async () => {
    const manager = new ArtworkTextureManager(WORKS, 'baseline', 'https://example.test/', async () => {
      throw new Error('network');
    });
    const texture = manager.createTexture(0, 2360 / 1640);
    await flush();
    expect(texture.image).toBeInstanceOf(HTMLCanvasElement);
    expect(manager.loads.failed).toBe(1);
    manager.dispose();
  });

  it('does not fetch movie or music, only the existing poster url', async () => {
    const urls: string[] = [];
    const movieIndex = WORKS.findIndex(work => work.type === 'movie');
    const manager = new ArtworkTextureManager(WORKS, 'adaptive', 'https://example.test/', async url => {
      urls.push(url);
      return fakeImage(url);
    });
    manager.createTexture(movieIndex, 16 / 9);
    await flush();
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('i.ytimg.com');
    expect(urls[0]).toContain('mqdefault.jpg');
    expect(urls[0]).not.toContain('youtube.com/watch');
    manager.dispose();
  });
});
