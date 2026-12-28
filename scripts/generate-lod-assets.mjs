#!/usr/bin/env node
/**
 * 原本 JPEG を変更せず、長辺 512 / 1024 の派生を作る。
 * 作品数が増えても WORKS の image パスを足せば同じ手順で再生成できる。
 *
 * 手順:
 * 1. img/ の原本を読み、SHA-256 と実寸を記録する
 * 2. 長辺が目標以下なら派生を作らず原本を使う
 * 3. ffmpeg で縦横比を保ったまま縮小する（lanczos、偶数辺）
 * 4. JPEG は原本と同じ yuvj420p / q=2。色空間タグは原本に合わせる
 * 5. img/lod/manifest.json と TypeScript 用の lod-manifest.ts を書く
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const worksSource = readFileSync(join(root, 'src/app/domain/works/works.ts'), 'utf8');
const images = [...worksSource.matchAll(/image:\s*'([^']+)'/g)].map(match => match[1]);
const targets = [512, 1024];

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function jpegSize(buffer) {
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) throw new Error('JPEG ではありません');
  let offset = 2;
  while (offset < buffer.length - 8) {
    if (buffer[offset] !== 0xff) { offset += 1; continue; }
    const marker = buffer[offset + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    }
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    offset += 2 + buffer.readUInt16BE(offset + 2);
  }
  throw new Error('JPEG サイズを読めません');
}

function probeColor(path) {
  const result = spawnSync('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=pix_fmt,color_space,color_range,color_transfer,color_primaries',
    '-of', 'json', path,
  ], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || `ffprobe failed: ${path}`);
  return JSON.parse(result.stdout).streams[0];
}

function scaledSize(width, height, longSide) {
  const current = Math.max(width, height);
  if (current <= longSide) return { width, height, reusedOriginal: true };
  const scale = longSide / current;
  let nextW = Math.max(2, Math.round(width * scale));
  let nextH = Math.max(2, Math.round(height * scale));
  if (nextW % 2) nextW -= 1;
  if (nextH % 2) nextH -= 1;
  if (width >= height) {
    nextW = longSide - (longSide % 2);
    nextH = Math.max(2, Math.round(nextW * height / width));
    if (nextH % 2) nextH -= 1;
  } else {
    nextH = longSide - (longSide % 2);
    nextW = Math.max(2, Math.round(nextH * width / height));
    if (nextW % 2) nextW -= 1;
  }
  return { width: nextW, height: nextH, reusedOriginal: false };
}

function generate(input, output, width, height) {
  mkdirSync(dirname(output), { recursive: true });
  const result = spawnSync('ffmpeg', [
    '-y', '-i', input,
    '-vf', `scale=${width}:${height}:flags=lanczos`,
    '-q:v', '2',
    '-pix_fmt', 'yuvj420p',
    '-colorspace', 'bt470bg',
    output,
  ], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || `ffmpeg failed: ${output}`);
}

const works = images.map(image => {
  const originalPath = join(root, image);
  if (!existsSync(originalPath)) throw new Error(`原本がありません: ${image}`);
  const bytes = readFileSync(originalPath);
  const size = jpegSize(bytes);
  const color = probeColor(originalPath);
  const derivatives = {};
  for (const longSide of targets) {
    const next = scaledSize(size.width, size.height, longSide);
    const file = basename(image);
    const relative = next.reusedOriginal ? image : `img/lod/${longSide}/${file}`;
    if (!next.reusedOriginal) generate(originalPath, join(root, relative), next.width, next.height);
    const derivedBytes = readFileSync(join(root, relative));
    const derivedSize = jpegSize(derivedBytes);
    derivatives[String(longSide)] = {
      path: relative,
      width: derivedSize.width,
      height: derivedSize.height,
      bytes: derivedBytes.length,
      sha256: sha256(derivedBytes),
      reusedOriginal: next.reusedOriginal,
    };
  }
  return {
    image,
    original: {
      path: image,
      width: size.width,
      height: size.height,
      bytes: bytes.length,
      sha256: sha256(bytes),
      colorSpace: 'srgb',
      jpeg: {
        pixFmt: color.pix_fmt ?? null,
        colorSpace: color.color_space ?? null,
        colorRange: color.color_range ?? null,
      },
    },
    derivatives,
  };
});

const manifest = {
  generatedAt: 'step-08-trial',
  procedure: {
    tool: 'ffmpeg',
    scale: 'lanczos, keep aspect, even dimensions',
    jpegQuality: 2,
    pixFmt: 'yuvj420p',
    jpegColorSpaceTag: 'bt470bg',
    textureColorSpace: 'srgb',
    originalsUnchanged: true,
    longSides: targets,
    note: '長辺が目標以下の原本は派生を作らず原本を使う。動画は派生を作らず既存ポスターのみ。',
  },
  works,
};

mkdirSync(join(root, 'img/lod'), { recursive: true });
writeFileSync(join(root, 'img/lod/manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

const ts = `/* Generated by scripts/generate-lod-assets.mjs. Do not edit by hand. */
export const LOD_MANIFEST = ${JSON.stringify(manifest, null, 2)} as const;
`;
writeFileSync(join(root, 'src/app/presentation/gallery/whitebox/lod-manifest.ts'), ts);
console.log(`wrote ${works.length} works, ${targets.join('/')} derivatives`);
