import { describe, expect, it } from 'vitest';
import { WORKS } from '../../../domain/works/works';
import {
  artworkAssetPath,
  artworkAssetUrl,
  chooseLod,
  chooseMovieLod,
  estimateLodBytes,
  isUsableMoviePoster,
  lodManifestWorks,
  moviePosterCandidates,
  neededLod,
  nextMoviePosterFallback,
  originalLongSide,
  parseLodTrial,
  posterUrl,
  projectedLongSidePx,
  rgbaMipBytes,
} from './artwork-lod';

describe('artwork lod', () => {
  it('keeps the product default when debug is off', () => {
    expect(parseLodTrial(false, 'adaptive')).toBe('adaptive');
    expect(parseLodTrial(false, '512')).toBe('adaptive');
    expect(parseLodTrial(false, 'baseline')).toBe('adaptive');
    expect(parseLodTrial(true, null)).toBe('adaptive');
    expect(parseLodTrial(true, 'baseline')).toBe('baseline');
    expect(parseLodTrial(true, 'adaptive')).toBe('adaptive');
    expect(parseLodTrial(true, '1024')).toBe('1024');
  });

  it('picks 512 / 1024 / original from projected size without undershooting focus quality targets', () => {
    expect(neededLod(400, 2360)).toBe(512);
    expect(neededLod(800, 2360)).toBe(1024);
    expect(neededLod(1400, 2360)).toBe('original');
    expect(neededLod(400, 1042)).toBe(512);
    expect(neededLod(800, 1042)).toBe(1024);
    expect(neededLod(1200, 1042)).toBe('original');
  });

  it('uses hysteresis and a short delay before downgrading', () => {
    expect(chooseLod({
      trial: 'adaptive', projectedPx: 530, originalLong: 2360, current: 512, focused: false, now: 1000, lastChangeAt: 0,
    })).toBe(512);
    expect(chooseLod({
      trial: 'adaptive', projectedPx: 560, originalLong: 2360, current: 512, focused: false, now: 1000, lastChangeAt: 0,
    })).toBe(1024);
    expect(chooseLod({
      trial: 'adaptive', projectedPx: 430, originalLong: 2360, current: 1024, focused: false, now: 1000, lastChangeAt: 900,
    })).toBe(1024);
    expect(chooseLod({
      trial: 'adaptive', projectedPx: 400, originalLong: 2360, current: 1024, focused: false, now: 2000, lastChangeAt: 900,
    })).toBe(512);
  });

  it('keeps the focused work on the original image', () => {
    expect(chooseLod({
      trial: 'adaptive', projectedPx: 200, originalLong: 2360, current: 512, focused: true, now: 0, lastChangeAt: 0,
    })).toBe('original');
    expect(chooseLod({
      trial: 'baseline', projectedPx: 200, originalLong: 2360, current: 512, focused: false, now: 0, lastChangeAt: 0,
    })).toBe('original');
  });

  it('maps derivatives from the manifest and leaves movies on the existing poster path', () => {
    const illust = WORKS.find(work => work.image === 'img/rin01.jpg')!;
    const movie = WORKS.find(work => work.type === 'movie')!;
    expect(artworkAssetPath(illust, 512)).toBe('img/lod/512/rin01.jpg');
    expect(artworkAssetPath(illust, 'original')).toBe('img/rin01.jpg');
    expect(artworkAssetPath(movie, 512)).toBeNull();
    expect(artworkAssetUrl(movie, 512, 'https://example.test/')).toContain('mqdefault.jpg');
    expect(artworkAssetUrl(movie, 'original', 'https://example.test/')).toContain('maxresdefault.jpg');
    expect(originalLongSide(movie)).toBe(1280);
    expect(posterUrl(movie.youtubeId!, 'high')).toContain('maxresdefault.jpg');
    expect(lodManifestWorks()).toHaveLength(WORKS.filter(work => work.image).length);
    lodManifestWorks().forEach(entry => {
      expect(entry.original.colorSpace).toBe('srgb');
      expect(entry.original.sha256).toHaveLength(64);
      const ratio = entry.original.width / entry.original.height;
      Object.values(entry.derivatives).forEach(derived => {
        expect(Math.abs(derived.width / derived.height - ratio) / ratio).toBeLessThan(0.01);
      });
    });
  });

  it('estimates RGBA8 mip size in the same range as the known 10-work totals', () => {
    const works = lodManifestWorks();
    const original = works.reduce((sum, work) => sum + rgbaMipBytes(work.original.width, work.original.height), 0);
    const low = works.reduce((sum, work) => sum + rgbaMipBytes(work.derivatives['512'].width, work.derivatives['512'].height), 0);
    const mid = works.reduce((sum, work) => sum + rgbaMipBytes(work.derivatives['1024'].width, work.derivatives['1024'].height), 0);
    expect(original / 1024 / 1024).toBeGreaterThan(150);
    expect(original / 1024 / 1024).toBeLessThan(165);
    expect(low / 1024 / 1024).toBeGreaterThan(9);
    expect(low / 1024 / 1024).toBeLessThan(12);
    expect(mid / 1024 / 1024).toBeGreaterThan(38);
    expect(mid / 1024 / 1024).toBeLessThan(43);
    expect(estimateLodBytes(WORKS[0], 512)).toBe(rgbaMipBytes(512, 356));
  });

  it('falls back to the original path and loaded size when a work is not in the manifest', () => {
    const extra = { type: 'illust' as const, image: 'img/new-work.jpg', caption: '追加' };
    expect(artworkAssetPath(extra, 512)).toBe('img/new-work.jpg');
    expect(estimateLodBytes(extra, 'original')).toBe(0);
    expect(estimateLodBytes(extra, 'original', { width: 800, height: 600 })).toBe(rgbaMipBytes(800, 600));
  });

  it('keeps distant movie posters light and upgrades focused or close posters', () => {
    expect(chooseMovieLod({
      trial: 'baseline', projectedPx: 80, current: 512, focused: false, now: 0, lastChangeAt: 0,
    })).toBe(512);
    expect(chooseMovieLod({
      trial: 'baseline', projectedPx: 80, current: 512, focused: true, now: 0, lastChangeAt: 0,
    })).toBe('original');
    expect(chooseMovieLod({
      trial: '512', projectedPx: 900, current: 512, focused: true, now: 0, lastChangeAt: 0,
    })).toBe(512);
    expect(moviePosterCandidates('abc123', 'high')).toEqual([
      'https://i.ytimg.com/vi/abc123/maxresdefault.jpg',
      'https://i.ytimg.com/vi/abc123/hq720.jpg',
      'https://i.ytimg.com/vi/abc123/mqdefault.jpg',
    ]);
    expect(isUsableMoviePoster(1280, 720, 'maxresdefault.jpg')).toBe(true);
    expect(isUsableMoviePoster(480, 360, 'hqdefault.jpg')).toBe(false);
    expect(isUsableMoviePoster(120, 90, 'maxresdefault.jpg')).toBe(false);
    expect(isUsableMoviePoster(320, 180, 'mqdefault.jpg')).toBe(true);
    expect(nextMoviePosterFallback('https://i.ytimg.com/vi/abc123/maxresdefault.jpg')).toBe('https://i.ytimg.com/vi/abc123/hq720.jpg');
    expect(nextMoviePosterFallback('https://i.ytimg.com/vi/abc123/hq720.jpg')).toBe('https://i.ytimg.com/vi/abc123/mqdefault.jpg');
  });

  it('grows projected size with viewport, DPR, and closeness', () => {
    const far = projectedLongSidePx(2.88, 2, 12, 54, 720, 1);
    const near = projectedLongSidePx(2.88, 2, 4, 54, 720, 1);
    const retina = projectedLongSidePx(2.88, 2, 4, 54, 720, 1.5);
    expect(near).toBeGreaterThan(far);
    expect(retina).toBeCloseTo(near * 1.5);
  });
});
