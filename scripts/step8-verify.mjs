import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const outDir = '/opt/cursor/artifacts/step8';
mkdirSync(outDir, { recursive: true });

const chrome = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: 'new',
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--window-size=1280,720',
  ],
});

const logs = [];
function log(line) {
  console.log(line);
  logs.push(line);
}

async function openPage(width, height, query) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  const requests = [];
  page.on('request', req => {
    const url = req.url();
    if (/\.(jpg|jpeg|png|webp)(\?|$)/i.test(url) || url.includes('ytimg.com')) requests.push(url);
  });
  page.on('pageerror', err => log(`PAGEERROR ${err.message}`));
  await page.goto(`http://127.0.0.1:4200/gallery3d${query}`, { waitUntil: 'networkidle0', timeout: 60000 });
  await page.waitForFunction(() => document.querySelector('canvas'), { timeout: 30000 });
  if (query.includes('debug=1')) {
    await page.waitForFunction(() => window.__galleryDebug, { timeout: 30000 });
  }
  await new Promise(r => setTimeout(r, 1500));
  return { page, requests };
}

async function shot(page, name) {
  const path = `${outDir}/${name}.png`;
  await page.screenshot({ path, type: 'png' });
  return path;
}

async function lodInfo(page) {
  return page.evaluate(() => window.__galleryDebug.lod());
}

async function waitForOriginalFocus(page) {
  await page.waitForFunction(() => {
    const snap = window.__galleryDebug.lod();
    const focused = snap.slots.find(slot => slot.focused);
    return focused && focused.lod === 'original' && !focused.pending;
  }, { timeout: 15000 }).catch(() => null);
}

const results = { env: {}, shots: [], measures: [], lod: [], network: [] };

results.env = await browser.pages().then(async () => {
  const page = await browser.newPage();
  const info = await page.evaluate(() => ({
    ua: navigator.userAgent,
    dpr: window.devicePixelRatio,
    cores: navigator.hardwareConcurrency,
  }));
  const gl = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('webgl2');
    if (!ctx) return { webgl2: false };
    const debug = ctx.getExtension('WEBGL_debug_renderer_info');
    return {
      webgl2: true,
      vendor: debug ? ctx.getParameter(debug.UNMASKED_VENDOR_WEBGL) : ctx.getParameter(ctx.VENDOR),
      renderer: debug ? ctx.getParameter(debug.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER),
    };
  });
  await page.close();
  return { ...info, ...gl };
});
log(`ENV ${JSON.stringify(results.env)}`);

// Product default: no debug UI, baseline loads
{
  const { page, requests } = await openPage(1265, 720, '');
  const debugUi = await page.$('.debug');
  const statsHidden = await page.$eval('.stats', el => el.hidden);
  log(`PRODUCT debugUi=${Boolean(debugUi)} statsHidden=${statsHidden} images=${requests.length}`);
  results.network.push({ case: 'product-pc-entrance', requests });
  await shot(page, 'product-pc-entrance');
  await page.close();
}

// Debug comparison screenshots: PC entrance/focus, baseline vs adaptive vs 512
for (const lod of ['baseline', 'adaptive', '512']) {
  const { page, requests } = await openPage(1265, 720, `?debug=1&space=arc&lod=${lod}&quality=standard`);
  await page.evaluate(() => {
    const select = [...document.querySelectorAll('.debug select')].find(el => el.previousSibling?.textContent?.includes('品質') || el.parentElement?.textContent?.includes('品質'));
  });
  // quality is initial; force Standard via debug select
  await page.evaluate(() => {
    const labels = [...document.querySelectorAll('.debug label')];
    const quality = labels.find(label => label.textContent.includes('品質'))?.querySelector('select');
    if (quality) { quality.value = 'standard'; quality.dispatchEvent(new Event('change')); }
  });
  await new Promise(r => setTimeout(r, 800));
  const entranceLod = await lodInfo(page);
  results.lod.push({ case: `pc-entrance-${lod}`, lod: entranceLod });
  log(`LOD pc-entrance-${lod} ${JSON.stringify(entranceLod.slots.map(s => s.lod))} est=${(entranceLod.estimatedBytes/1024/1024).toFixed(2)} req=${entranceLod.loads.requests}`);
  await shot(page, `pc-entrance-${lod}-standard`);
  await page.evaluate(() => window.__galleryDebug.focus(0));
  await new Promise(r => setTimeout(r, 2200));
  if (lod === 'adaptive') await waitForOriginalFocus(page);
  const focusLod = await lodInfo(page);
  results.lod.push({ case: `pc-focus-${lod}`, lod: focusLod });
  log(`LOD pc-focus-${lod} ${JSON.stringify(focusLod.slots.map(s => ({ lod: s.lod, focused: s.focused, px: Math.round(s.projectedPx) })))}`);
  await shot(page, `pc-focus-${lod}-standard`);
  results.network.push({ case: `pc-${lod}`, requests: [...requests] });
  await page.close();
}

// Phone width
for (const lod of ['baseline', 'adaptive', '512']) {
  const { page } = await openPage(390, 844, `?debug=1&space=arc&lod=${lod}`);
  await page.evaluate(() => {
    const labels = [...document.querySelectorAll('.debug label')];
    const quality = labels.find(label => label.textContent.includes('品質'))?.querySelector('select');
    if (quality) { quality.value = 'standard'; quality.dispatchEvent(new Event('change')); }
  });
  await new Promise(r => setTimeout(r, 800));
  results.lod.push({ case: `phone-entrance-${lod}`, lod: await lodInfo(page) });
  await shot(page, `phone-entrance-${lod}-standard`);
  await page.evaluate(() => window.__galleryDebug.focus(0));
  await new Promise(r => setTimeout(r, 2200));
  if (lod === 'adaptive') await waitForOriginalFocus(page);
  results.lod.push({ case: `phone-focus-${lod}`, lod: await lodInfo(page) });
  await shot(page, `phone-focus-${lod}-standard`);
  await page.close();
}

// Quality variants on adaptive PC
for (const quality of ['high', 'standard', 'low']) {
  const { page } = await openPage(1265, 720, `?debug=1&space=arc&lod=adaptive`);
  await page.evaluate(q => {
    const labels = [...document.querySelectorAll('.debug label')];
    const quality = labels.find(label => label.textContent.includes('品質'))?.querySelector('select');
    if (quality) { quality.value = q; quality.dispatchEvent(new Event('change')); }
  }, quality);
  await new Promise(r => setTimeout(r, 800));
  await shot(page, `pc-entrance-adaptive-${quality}`);
  await page.evaluate(() => window.__galleryDebug.focus(0));
  await new Promise(r => setTimeout(r, 2200));
  await waitForOriginalFocus(page);
  await shot(page, `pc-focus-adaptive-${quality}`);
  await page.close();
}

// Rapid NEXT/PREV/release/tour
{
  const { page } = await openPage(1265, 720, '?debug=1&space=arc&lod=adaptive');
  await page.evaluate(() => window.__galleryDebug.focus(0));
  await new Promise(r => setTimeout(r, 400));
  for (let i = 0; i < 6; i++) {
    await page.evaluate(() => {
      const buttons = [...document.querySelectorAll('button')];
      buttons.find(b => b.textContent.includes('NEXT') || b.getAttribute('aria-label') === '次の作品')?.click();
    });
    await new Promise(r => setTimeout(r, 180));
  }
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => {
      const buttons = [...document.querySelectorAll('button')];
      buttons.find(b => b.getAttribute('aria-label') === '前の作品')?.click();
    });
    await new Promise(r => setTimeout(r, 180));
  }
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('button')];
    buttons.find(b => b.textContent.includes('フォーカス解除'))?.click();
  });
  await new Promise(r => setTimeout(r, 500));
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('button')];
    buttons.find(b => b.textContent.includes('ツアー開始'))?.click();
  });
  await new Promise(r => setTimeout(r, 2500));
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('button')];
    buttons.find(b => b.textContent.includes('ツアー開始・停止'))?.click();
  });
  const snap = await lodInfo(page);
  results.lod.push({ case: 'rapid-nav', lod: snap });
  log(`RAPID ${JSON.stringify({ loads: snap.loads, lods: snap.slots.map(s => s.lod) })}`);
  await shot(page, 'pc-rapid-nav-adaptive');
  await page.close();
}

writeFileSync(`${outDir}/partial.json`, JSON.stringify(results, null, 2));
await browser.close();
console.log('screenshots done');
