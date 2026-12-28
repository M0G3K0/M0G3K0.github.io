import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WORKS } from '../../../domain/works/works';
import { estimateLodBytes } from './artwork-lod';
import { ArtworkTextureManager, type ImageLoader } from './artwork-textures';

function fakeImage(url: string): HTMLImageElement {
  if (url.includes('maxresdefault') || url.includes('hq720')) {
    return { src: url, naturalWidth: 1280, naturalHeight: 720 } as HTMLImageElement;
  }
  if (url.includes('mqdefault')) {
    return { src: url, naturalWidth: 320, naturalHeight: 180 } as HTMLImageElement;
  }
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

  it('reports terminal poster failures with a work index, LOD and reason', async () => {
    const movieIndex = WORKS.findIndex(work => work.type === 'movie');
    for (const reason of ['load-error', 'unusable-poster']) {
      const manager = new ArtworkTextureManager(WORKS, 'adaptive', 'https://example.test/', async url => {
        if (reason === 'load-error') throw new Error('network');
        return { src: url, naturalWidth: 120, naturalHeight: 90 } as HTMLImageElement;
      });
      const failures: unknown[][] = [];
      manager.onLoadFailure = (...details) => failures.push(details);
      const texture = manager.createTexture(movieIndex, 16 / 9);
      await flush();
      expect(texture.image).toBeInstanceOf(HTMLCanvasElement);
      expect(failures).toEqual([[movieIndex, 'movie', 512, reason]]);
      manager.dispose();
    }
  });

  it('cancels a pending original after focus is released before it arrives', async () => {
    const { loader, pending } = deferredLoader();
    const manager = new ArtworkTextureManager(WORKS, 'adaptive', 'https://example.test/', loader);
    const texture = manager.createTexture(0, 2360 / 1640);
    pending[0].resolve(fakeImage(pending[0].url));
    await flush();
    const camera = new THREE.PerspectiveCamera(54, 1.5, 0.1, 800);
    camera.position.set(0, 1.65, 5);
    const board = boardWith(texture, 0, -8);
    manager.update({ camera, boards: [board], selected: 0, viewportHeight: 720, pixelRatio: 1, now: 100 });
    const original = pending.find(item => item.url.includes('img/rin01.jpg') && !item.url.includes('/lod/'));
    expect(original).toBeTruthy();
    manager.update({ camera, boards: [board], selected: -1, viewportHeight: 720, pixelRatio: 1, now: 160 });
    original!.resolve(fakeImage(original!.url));
    await flush();
    expect((texture.image as HTMLImageElement).src).toContain('img/lod/512/rin01.jpg');
    expect(manager.loads.ignored).toBeGreaterThan(0);
    manager.dispose();
  });

  it('does not restore the cache after dispose, and keeps the last good image after a later failure', async () => {
    const { loader, pending } = deferredLoader();
    const manager = new ArtworkTextureManager(WORKS, 'adaptive', 'https://example.test/', loader);
    const texture = manager.createTexture(0, 2360 / 1640);
    pending[0].resolve(fakeImage(pending[0].url));
    await flush();
    const kept = (texture.image as HTMLImageElement).src;
    const camera = new THREE.PerspectiveCamera(54, 1.5, 0.1, 800);
    camera.position.set(0, 1.65, 5);
    manager.update({
      camera, boards: [boardWith(texture, 0, 3.2)], selected: 0, viewportHeight: 720, pixelRatio: 1.5, now: 50,
    });
    const upgrade = pending[pending.length - 1];
    upgrade.reject(new Error('network'));
    await flush();
    expect((texture.image as HTMLImageElement).src).toBe(kept);
    const requestsAfterFail = manager.loads.requests;
    manager.update({
      camera, boards: [boardWith(texture, 0, 3.2)], selected: 0, viewportHeight: 720, pixelRatio: 1.5, now: 80,
    });
    expect(manager.loads.requests).toBe(requestsAfterFail);

    const late = new ArtworkTextureManager(WORKS, 'baseline', 'https://example.test/', loader);
    late.createTexture(1, 1);
    const inflight = pending[pending.length - 1];
    late.dispose();
    inflight.resolve(fakeImage(inflight.url));
    await flush();
    expect(late.snapshot([], -1).cacheEntries).toBe(0);
    manager.dispose();
  });

  it('drops unused cache entries over the byte cap and keeps the live image', async () => {
    const manager = new ArtworkTextureManager(WORKS, 'adaptive', 'https://example.test/', async url => ({
      src: url, naturalWidth: 4000, naturalHeight: 4000,
    }) as HTMLImageElement);
    const texture = manager.createTexture(0, 2360 / 1640);
    await flush();
    const camera = new THREE.PerspectiveCamera(54, 1.5, 0.1, 800);
    camera.position.set(0, 1.65, 5);
    const board = boardWith(texture, 0, 3.2);
    manager.update({ camera, boards: [board], selected: 0, viewportHeight: 720, pixelRatio: 1.5, now: 50 });
    await flush();
    const snap = manager.snapshot([board], 0);
    expect(snap.slots[0].lod).toBe('original');
    expect((texture.image as HTMLImageElement).src).toContain('img/rin01.jpg');
    expect(snap.cacheBytes).toBeLessThanOrEqual(96 * 1024 * 1024);
    expect(snap.cacheEntries).toBe(1);
    manager.dispose();
  });

  it('ignores a late original after the trial is switched to 512', async () => {
    const { loader, pending } = deferredLoader();
    const manager = new ArtworkTextureManager(WORKS, 'adaptive', 'https://example.test/', loader);
    const texture = manager.createTexture(0, 2360 / 1640);
    pending[0].resolve(fakeImage(pending[0].url));
    await flush();
    const camera = new THREE.PerspectiveCamera(54, 1.5, 0.1, 800);
    camera.position.set(0, 1.65, 5);
    manager.update({
      camera, boards: [boardWith(texture, 0, 3.2)], selected: 0, viewportHeight: 720, pixelRatio: 1.5, now: 50,
    });
    const original = pending.find(item => item.url.includes('img/rin01.jpg') && !item.url.includes('/lod/'));
    expect(original).toBeTruthy();
    manager.setTrial('512');
    const low = pending[pending.length - 1];
    expect(low.url).toContain('img/lod/512/rin01.jpg');
    low.resolve(fakeImage(low.url));
    await flush();
    original!.resolve(fakeImage(original!.url));
    await flush();
    expect((texture.image as HTMLImageElement).src).toContain('img/lod/512/rin01.jpg');
    manager.dispose();
  });

  it('keeps a stable lod allocation after a 72MiB overflow, including pending upgrades', async () => {
    const { loader, pending } = deferredLoader();
    const manager = new ArtworkTextureManager(WORKS, 'adaptive', 'https://example.test/', loader);
    const illust = WORKS.map((work, index) => ({ work, index })).filter(item => item.work.type === 'illust');
    const textures = illust.map(item => manager.createTexture(item.index, 1.4));
    pending.splice(0).forEach(item => item.resolve(fakeImage(item.url)));
    await flush();

    const camera = new THREE.PerspectiveCamera(54, 1.5, 0.1, 800);
    camera.position.set(0, 1.65, 1.1);
    const boards = textures.map(texture => boardWith(texture, 0, 0.2));
    const tick = async (now: number) => {
      manager.update({ camera, boards, selected: 0, viewportHeight: 720, pixelRatio: 1.5, now });
      await flush();
    };

    const overflowIfAllOriginal = illust.reduce((sum, item) => sum + estimateLodBytes(item.work, 'original'), 0);
    expect(overflowIfAllOriginal).toBeGreaterThan(72 * 1024 * 1024);
    manager.update({ camera, boards, selected: 0, viewportHeight: 720, pixelRatio: 1.5, now: 100 });
    const pendingSnap = manager.snapshot(boards, 0);
    expect(pendingSnap.slots[0].pending).toBe('original');
    expect(pendingSnap.slots.some((slot, index) => index > 0 && slot.pending === 512)).toBe(true);
    expect(manager.reservedBytes()).toBeLessThanOrEqual(72 * 1024 * 1024);
    await flush();
    for (let i = 0; i < 6; i++) await tick(140 + i * 40);
    const requestsWhilePending = manager.loads.requests;
    const pendingSignature = manager.snapshot(boards, 0).slots.map(slot => `${slot.lod}:${slot.pending}`).join('|');
    expect(manager.reservedBytes()).toBeLessThanOrEqual(72 * 1024 * 1024);
    for (let i = 0; i < 4; i++) await tick(400 + i * 40);
    expect(manager.loads.requests).toBe(requestsWhilePending);
    expect(manager.snapshot(boards, 0).slots.map(slot => `${slot.lod}:${slot.pending}`).join('|')).toBe(pendingSignature);

    pending.splice(0).forEach(item => item.resolve(fakeImage(item.url)));
    await flush();
    await tick(500);
    pending.splice(0).forEach(item => item.resolve(fakeImage(item.url)));
    await flush();

    const settled = manager.snapshot(boards, 0);
    expect(settled.slots[0].lod).toBe('original');
    expect(settled.estimatedBytes).toBeLessThanOrEqual(72 * 1024 * 1024);
    const signature = settled.slots.map(slot => `${slot.lod}:${slot.pending}`).join('|');
    const requestsAfterSettle = manager.loads.requests;
    for (let i = 0; i < 8; i++) await tick(800 + i * 50);
    const again = manager.snapshot(boards, 0);
    expect(again.slots.map(slot => `${slot.lod}:${slot.pending}`).join('|')).toBe(signature);
    expect(manager.loads.requests).toBe(requestsAfterSettle);
    manager.dispose();
  });

  it('trims unused cache after apply and disposeSlot, and reports when live images alone exceed the cap', async () => {
    const manager = new ArtworkTextureManager(WORKS, 'adaptive', 'https://example.test/', async url => ({
      src: url, naturalWidth: 4000, naturalHeight: 4000,
    }) as HTMLImageElement);
    const first = manager.createTexture(0, 1.4);
    const second = manager.createTexture(1, 1.4);
    await flush();
    const camera = new THREE.PerspectiveCamera(54, 1.5, 0.1, 800);
    camera.position.set(0, 1.65, 5);
    const boards = [boardWith(first, 0, 3.2), boardWith(second, 1.2, 3.2)];
    manager.update({ camera, boards, selected: 0, viewportHeight: 720, pixelRatio: 1.5, now: 40 });
    await flush();
    manager.update({ camera, boards, selected: 0, viewportHeight: 720, pixelRatio: 1.5, now: 80 });
    await flush();
    const afterApply = manager.snapshot(boards, 0);
    expect(afterApply.cacheLiveOverLimit).toBe(true);
    expect(afterApply.cacheBytes).toBeGreaterThan(96 * 1024 * 1024);

    manager.disposeSlot(second);
    const afterDispose = manager.snapshot([boards[0]], 0);
    expect(afterDispose.cacheEntries).toBeLessThan(afterApply.cacheEntries);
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

  it('upgrades a focused movie poster and falls back when the high candidate is a dummy', async () => {
    const urls: string[] = [];
    const movieIndex = WORKS.findIndex(work => work.type === 'movie');
    const manager = new ArtworkTextureManager(WORKS, 'baseline', 'https://example.test/', async url => {
      urls.push(url);
      if (url.includes('maxresdefault')) return { src: url, naturalWidth: 120, naturalHeight: 90 } as HTMLImageElement;
      return fakeImage(url);
    });
    const texture = manager.createTexture(movieIndex, 16 / 9);
    await flush();
    expect((texture.image as HTMLImageElement).src).toContain('mqdefault.jpg');

    const camera = new THREE.PerspectiveCamera(54, 1.5, 0.1, 800);
    camera.position.set(0, 1.65, 5);
    manager.update({
      camera, boards: [boardWith(texture, 0, 3.2)], selected: 0, viewportHeight: 720, pixelRatio: 1.5, now: 50,
    });
    await flush();
    expect(urls.some(url => url.includes('maxresdefault.jpg'))).toBe(true);
    expect(urls.some(url => url.includes('hq720.jpg'))).toBe(true);
    expect((texture.image as HTMLImageElement).src).toContain('hq720.jpg');
    expect((texture.image as HTMLImageElement).naturalWidth).toBe(1280);
    expect(urls.every(url => url.includes('i.ytimg.com'))).toBe(true);
    expect(urls.some(url => url.includes('youtube.com/watch') || url.includes('.mp4'))).toBe(false);
    manager.dispose();
  });
});
