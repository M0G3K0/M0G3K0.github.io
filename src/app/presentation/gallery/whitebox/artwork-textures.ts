import * as THREE from 'three';
import type { Work } from '../../../domain/works/works';
import {
  LOD_MEMORY,
  artworkAssetUrl,
  chooseLod,
  chooseMovieLod,
  estimateLodBytes,
  isUsableMoviePoster,
  lodRank,
  moviePosterCandidates,
  moviePosterQualityForLod,
  originalLongSide,
  projectedLongSidePx,
  type LodLevel,
  type LodTrial,
} from './artwork-lod';
import { boardDimensions } from './board-dimensions';

export interface ArtworkLoadStats {
  requests: number;
  completed: number;
  failed: number;
  ignored: number;
  lastLoadMs: number | null;
  totalLoadMs: number;
}

export interface ArtworkLodSnapshot {
  trial: LodTrial;
  slots: { workIndex: number; lod: LodLevel; pending: LodLevel | null; projectedPx: number; focused: boolean }[];
  estimatedBytes: number;
  cacheEntries: number;
  cacheBytes: number;
  cacheLiveOverLimit: boolean;
  loads: ArtworkLoadStats;
}

interface CacheEntry {
  image: HTMLImageElement | HTMLCanvasElement;
  bytes: number;
  usedAt: number;
}

interface Slot {
  workIndex: number;
  ratio: number;
  texture: THREE.Texture;
  lod: LodLevel;
  pending: LodLevel | null;
  generation: number;
  lastChangeAt: number;
  projectedPx: number;
  disposed: boolean;
  ready: boolean;
  loadedSize?: { width: number; height: number };
  appliedUrl?: string;
  failedLevel: LodLevel | null;
  retryAt: number;
  budgetHold: boolean;
}

export type ImageLoader = (url: string) => Promise<HTMLImageElement>;

function defaultLoader(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`load failed: ${url}`));
    image.src = url;
  });
}

function fallbackImage(work: Work, ratio: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.round(512 / ratio);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#d5e0e4';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#29383e';
    ctx.font = '24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(work.type === 'movie' ? 'VIDEO' : 'IMAGE', canvas.width / 2, canvas.height / 2);
  }
  return canvas;
}

function imageSize(image: HTMLImageElement | HTMLCanvasElement): { width: number; height: number } {
  if (image instanceof HTMLCanvasElement) return { width: image.width, height: image.height };
  return { width: image.naturalWidth || image.width, height: image.naturalHeight || image.height };
}

class UnusablePosterError extends Error {}

export class ArtworkTextureManager {
  private readonly slots: Slot[] = [];
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inflight = new Map<string, Promise<HTMLImageElement>>();
  private disposed = false;
  private clock = 0;
  onLoadFailure?: (workIndex: number, kind: Work['type'], level: LodLevel, reason: 'load-error' | 'unusable-poster') => void;
  readonly loads: ArtworkLoadStats = { requests: 0, completed: 0, failed: 0, ignored: 0, lastLoadMs: null, totalLoadMs: 0 };

  constructor(
    private readonly works: Work[],
    private trial: LodTrial,
    private readonly baseURI: string,
    private readonly loader: ImageLoader = defaultLoader,
  ) {}

  getTrial(): LodTrial { return this.trial; }

  setTrial(trial: LodTrial): void {
    this.trial = trial;
    this.slots.forEach(slot => {
      if (slot.disposed) return;
      slot.failedLevel = null;
      slot.retryAt = 0;
      slot.budgetHold = false;
      if (trial === 'adaptive') {
        this.cancelPending(slot);
        return;
      }
      this.request(slot, this.initialLodFor(this.works[slot.workIndex]));
    });
  }

  private initialLodFor(work: Work): LodLevel {
    if (work.type === 'movie') {
      if (this.trial === '1024' || this.trial === 'original') return 'original';
      return 512;
    }
    const initial = this.initialLod();
    if (initial === 'original') return 'original';
    return originalLongSide(work) <= initial ? 'original' : initial;
  }

  createTexture(workIndex: number, ratio: number): THREE.Texture {
    const texture = new THREE.Texture();
    texture.colorSpace = THREE.SRGBColorSpace;
    const slot: Slot = {
      workIndex,
      ratio,
      texture,
      lod: this.initialLodFor(this.works[workIndex]),
      pending: null,
      generation: 0,
      lastChangeAt: 0,
      projectedPx: 0,
      disposed: false,
      ready: false,
      failedLevel: null,
      retryAt: 0,
      budgetHold: false,
    };
    this.slots.push(slot);
    this.request(slot, slot.lod);
    return texture;
  }

  update(options: {
    camera: THREE.Camera;
    boards: THREE.Mesh[];
    selected: number;
    viewportHeight: number;
    pixelRatio: number;
    now: number;
  }): void {
    if (this.disposed) return;
    this.clock = options.now;
    const camera = options.camera as THREE.PerspectiveCamera;
    options.boards.forEach((board, index) => {
      const slot = this.slotForBoard(board);
      if (!slot || slot.disposed) return;
      const size = boardDimensions(board);
      const distance = camera.position.distanceTo(board.position);
      slot.projectedPx = projectedLongSidePx(size.width, size.height, distance, camera.fov, options.viewportHeight, options.pixelRatio);
      const work = this.works[slot.workIndex];
      const focused = index === options.selected;
      let wanted = work.type === 'movie'
        ? chooseMovieLod({
          trial: this.trial,
          projectedPx: slot.projectedPx,
          current: slot.lod,
          focused,
          now: options.now,
          lastChangeAt: slot.lastChangeAt,
        })
        : chooseLod({
          trial: this.trial,
          projectedPx: slot.projectedPx,
          originalLong: originalLongSide(work, slot.loadedSize),
          current: slot.lod,
          focused,
          now: options.now,
          lastChangeAt: slot.lastChangeAt,
        });
      if (focused) slot.budgetHold = false;
      if (slot.budgetHold && !focused && this.trial === 'adaptive') wanted = 512;
      this.syncWanted(slot, wanted, options.now);
    });
    this.enforceBudget(options.selected, options.boards);
  }

  snapshot(boards: THREE.Mesh[], selected: number): ArtworkLodSnapshot {
    return {
      trial: this.trial,
      slots: boards.map((board, index) => {
        const slot = this.slotForBoard(board);
        return {
          workIndex: slot?.workIndex ?? -1,
          lod: slot?.lod ?? 'original',
          pending: slot?.pending ?? null,
          projectedPx: slot?.projectedPx ?? 0,
          focused: index === selected,
        };
      }),
      estimatedBytes: this.estimatedBytes(),
      cacheEntries: this.cache.size,
      cacheBytes: this.cacheBytes(),
      cacheLiveOverLimit: this.liveCacheOverLimit(),
      loads: { ...this.loads },
    };
  }

  estimatedBytes(): number {
    return this.slots.reduce((sum, slot) => slot.disposed ? sum : sum + estimateLodBytes(this.works[slot.workIndex], slot.lod, slot.loadedSize), 0);
  }

  cacheBytes(): number {
    return [...this.cache.values()].reduce((sum, entry) => sum + entry.bytes, 0);
  }

  reservedBytes(): number {
    return this.slots.reduce((sum, slot) => {
      if (slot.disposed) return sum;
      return sum + estimateLodBytes(this.works[slot.workIndex], this.reservedLevel(slot), slot.loadedSize);
    }, 0);
  }

  disposeSlot(texture: THREE.Texture): void {
    const slot = this.slots.find(item => item.texture === texture);
    if (!slot) return;
    slot.disposed = true;
    slot.generation += 1;
    slot.pending = null;
    slot.texture.dispose();
    this.trimCache();
  }

  dispose(): void {
    this.disposed = true;
    this.slots.forEach(slot => {
      slot.disposed = true;
      slot.generation += 1;
      slot.pending = null;
      slot.texture.dispose();
    });
    this.cache.clear();
    this.inflight.clear();
  }

  private initialLod(): LodLevel {
    if (this.trial === '512') return 512;
    if (this.trial === '1024') return 1024;
    if (this.trial === 'adaptive') return 512;
    return 'original';
  }

  private slotForBoard(board: THREE.Mesh): Slot | undefined {
    const map = (board.material as THREE.MeshBasicMaterial).map;
    return this.slots.find(slot => slot.texture === map);
  }

  private syncWanted(slot: Slot, wanted: LodLevel, now: number): void {
    if (wanted === slot.lod) {
      if (slot.pending && slot.pending !== wanted) this.cancelPending(slot);
      return;
    }
    if (slot.pending === wanted) return;
    if (slot.failedLevel === wanted && now < slot.retryAt) return;
    this.request(slot, wanted);
  }

  private cancelPending(slot: Slot): void {
    slot.generation += 1;
    slot.pending = null;
  }

  private request(slot: Slot, level: LodLevel): void {
    const work = this.works[slot.workIndex];
    const url = artworkAssetUrl(work, level, this.baseURI);
    const generation = ++slot.generation;
    slot.pending = level;
    const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.loads.requests += 1;
    this.loadArtwork(work, level, url).then(image => {
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started;
      if (this.disposed || slot.disposed || generation !== slot.generation) {
        this.loads.ignored += 1;
        return;
      }
      this.applyImage(slot, image, level);
      this.trimCache();
      slot.failedLevel = null;
      slot.retryAt = 0;
      this.loads.completed += 1;
      this.loads.lastLoadMs = elapsed;
      this.loads.totalLoadMs += elapsed;
    }).catch(error => {
      if (this.disposed || slot.disposed || generation !== slot.generation) {
        this.loads.ignored += 1;
        return;
      }
      this.loads.failed += 1;
      this.onLoadFailure?.(slot.workIndex, work.type, level, error instanceof UnusablePosterError ? 'unusable-poster' : 'load-error');
      slot.failedLevel = level;
      slot.retryAt = this.clock + LOD_MEMORY.failBackoffMs;
      if (!slot.ready) this.applyImage(slot, fallbackImage(work, slot.ratio), slot.lod);
      slot.pending = null;
      this.trimCache();
    });
  }

  private async loadArtwork(work: Work, level: LodLevel, url: string): Promise<HTMLImageElement> {
    if (work.type !== 'movie' || !work.youtubeId) return this.loadImage(url);
    const quality = moviePosterQualityForLod(level);
    let lastError: unknown;
    for (const candidate of moviePosterCandidates(work.youtubeId, quality)) {
      try {
        const image = await this.loadImage(candidate);
        const size = imageSize(image);
        const file = candidate.slice(candidate.lastIndexOf('/') + 1);
        if (isUsableMoviePoster(size.width, size.height, file)) return image;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError ?? new UnusablePosterError();
  }

  private loadImage(url: string): Promise<HTMLImageElement> {
    const cached = this.cache.get(url);
    if (cached?.image instanceof HTMLImageElement) {
      cached.usedAt = this.clock;
      return Promise.resolve(cached.image);
    }
    const pending = this.inflight.get(url);
    if (pending) return pending;
    const task = this.loader(url).then(image => {
      this.inflight.delete(url);
      if (!this.disposed) this.remember(url, image);
      return image;
    }).catch(error => {
      this.inflight.delete(url);
      throw error;
    });
    this.inflight.set(url, task);
    return task;
  }

  private remember(url: string, image: HTMLImageElement): void {
    if (this.disposed) return;
    const size = imageSize(image);
    this.cache.set(url, { image, bytes: Math.max(1, size.width) * Math.max(1, size.height) * 4, usedAt: this.clock });
    this.trimCache(url);
  }

  private liveUrls(pendingUrl?: string): Set<string> {
    const urls = new Set<string>();
    if (pendingUrl) urls.add(pendingUrl);
    this.slots.forEach(slot => {
      if (slot.disposed) return;
      const work = this.works[slot.workIndex];
      urls.add(slot.appliedUrl ?? artworkAssetUrl(work, slot.lod, this.baseURI));
      if (slot.pending) {
        if (work.type === 'movie' && work.youtubeId) {
          moviePosterCandidates(work.youtubeId, moviePosterQualityForLod(slot.pending)).forEach(url => urls.add(url));
        } else {
          urls.add(artworkAssetUrl(work, slot.pending, this.baseURI));
        }
      }
    });
    return urls;
  }

  private liveCacheBytes(): number {
    const live = this.liveUrls();
    return [...this.cache.entries()].reduce((sum, [url, entry]) => live.has(url) ? sum + entry.bytes : sum, 0);
  }

  private liveCacheOverLimit(): boolean {
    const live = this.liveUrls();
    const liveEntries = [...this.cache.keys()].filter(url => live.has(url)).length;
    return liveEntries > LOD_MEMORY.cacheEntries || this.liveCacheBytes() > LOD_MEMORY.cacheBytes;
  }

  private trimCache(pendingUrl?: string): void {
    const live = this.liveUrls(pendingUrl);
    const unused = [...this.cache.entries()]
      .filter(([url]) => !live.has(url))
      .sort((a, b) => a[1].usedAt - b[1].usedAt);
    // 表示中と pending の URL は残す。live だけで件数または 96MiB を超える場合は上限超過のままにする。
    while (unused.length && (this.cache.size > LOD_MEMORY.cacheEntries || this.cacheBytes() > LOD_MEMORY.cacheBytes)) {
      const [url] = unused.shift()!;
      this.cache.delete(url);
    }
  }

  private applyImage(slot: Slot, image: HTMLImageElement | HTMLCanvasElement, level: LodLevel): void {
    slot.texture.image = image;
    slot.texture.needsUpdate = true;
    slot.texture.colorSpace = THREE.SRGBColorSpace;
    slot.lod = level;
    slot.pending = null;
    slot.ready = true;
    slot.lastChangeAt = this.clock;
    slot.loadedSize = imageSize(image);
    slot.appliedUrl = image instanceof HTMLImageElement ? image.src : undefined;
  }

  private reservedLevel(slot: Slot): LodLevel {
    if (slot.pending && lodRank(slot.pending) > lodRank(slot.lod)) return slot.pending;
    return slot.lod;
  }

  private enforceBudget(selected: number, boards: THREE.Mesh[]): void {
    if (this.trial !== 'adaptive') return;
    const items = boards.map((board, index) => ({
      slot: this.slotForBoard(board),
      index,
      projected: this.slotForBoard(board)?.projectedPx ?? 0,
    })).filter(item => item.slot && !item.slot.disposed);

    if (this.reservedBytes() > LOD_MEMORY.adaptiveBudgetBytes) {
      const ranked = items
        .filter(item => item.index !== selected && lodRank(this.reservedLevel(item.slot!)) > 0)
        .sort((a, b) => a.projected - b.projected);
      for (const item of ranked) {
        if (this.reservedBytes() <= LOD_MEMORY.adaptiveBudgetBytes) break;
        const slot = item.slot!;
        slot.budgetHold = true;
        if (slot.pending !== 512 && (lodRank(slot.lod) > 0 || (slot.pending && lodRank(slot.pending) > 0))) {
          this.request(slot, 512);
        }
      }
    }

    let reserved = this.reservedBytes();
    const held = items
      .filter(item => item.slot!.budgetHold && item.index !== selected)
      .sort((a, b) => b.projected - a.projected);
    for (const item of held) {
      if (reserved > LOD_MEMORY.adaptiveBudgetBytes) break;
      const slot = item.slot!;
      const work = this.works[slot.workIndex];
      const wanted = work.type === 'movie'
        ? chooseMovieLod({
          trial: this.trial,
          projectedPx: slot.projectedPx,
          current: slot.lod,
          focused: false,
          now: this.clock,
          lastChangeAt: slot.lastChangeAt,
        })
        : chooseLod({
          trial: this.trial,
          projectedPx: slot.projectedPx,
          originalLong: originalLongSide(work, slot.loadedSize),
          current: slot.lod,
          focused: false,
          now: this.clock,
          lastChangeAt: slot.lastChangeAt,
        });
      if (lodRank(wanted) <= lodRank(this.reservedLevel(slot))) {
        slot.budgetHold = false;
        continue;
      }
      const delta = estimateLodBytes(work, wanted, slot.loadedSize) - estimateLodBytes(work, this.reservedLevel(slot), slot.loadedSize);
      if (reserved + Math.max(0, delta) <= LOD_MEMORY.adaptiveBudgetBytes) {
        slot.budgetHold = false;
        reserved += Math.max(0, delta);
      }
    }
  }
}
