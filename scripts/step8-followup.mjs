import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const outDir = '/opt/cursor/artifacts/step8-fix';
mkdirSync(outDir, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  protocolTimeout: 180000,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
});

const report = { env: null, checks: [], measures: [] };

async function open(width, height, dpr, query) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: dpr });
  await page.goto(`http://127.0.0.1:4200/gallery3d${query}`, { waitUntil: 'networkidle0', timeout: 60000 });
  await page.waitForFunction(() => window.__galleryDebug);
  await new Promise(r => setTimeout(r, 1500));
  return page;
}

async function setQuality(page, quality) {
  await page.evaluate(q => {
    const labels = [...document.querySelectorAll('.debug label')];
    const select = labels.find(label => label.textContent.includes('品質'))?.querySelector('select');
    if (select) { select.value = q; select.dispatchEvent(new Event('change')); }
  }, quality);
}

const probe = await browser.newPage();
report.env = await probe.evaluate(() => {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('webgl2');
  const debug = ctx?.getExtension('WEBGL_debug_renderer_info');
  return {
    dpr: window.devicePixelRatio,
    renderer: debug && ctx ? ctx.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null,
  };
});
await probe.close();

{
  const page = await open(1265, 720, 1, '?debug=1&space=arc&lod=adaptive');
  await setQuality(page, 'standard');
  await page.screenshot({ path: `${outDir}/pc-adaptive-before-focus.png` });
  const before = await page.evaluate(() => window.__galleryDebug.lod());
  await page.evaluate(() => window.__galleryDebug.focus(0));
  await new Promise(r => setTimeout(r, 4000));
  await page.screenshot({ path: `${outDir}/pc-adaptive-after-focus.png` });
  const after = await page.evaluate(() => window.__galleryDebug.lod());
  const stats = await page.$eval('.stats', el => el.textContent);
  report.checks.push({
    case: 'pc-adaptive-focus',
    before: before.slots.map(s => s.lod),
    after: after.slots.map(s => ({ lod: s.lod, focused: s.focused })),
    stats,
    cacheBytes: after.cacheBytes,
    estimatedBytes: after.estimatedBytes,
  });
  await page.close();
}

for (const lod of ['512', 'original']) {
  const page = await open(1265, 720, 1, `?debug=1&space=arc&lod=${lod}`);
  await setQuality(page, 'standard');
  await page.evaluate(() => window.__galleryDebug.focus(2));
  await new Promise(r => setTimeout(r, 4000));
  await page.screenshot({ path: `${outDir}/pc-fine-work03-${lod}.png` });
  report.checks.push({ case: `pc-fine-03-${lod}`, lod: (await page.evaluate(() => window.__galleryDebug.lod())).slots[2] });
  await page.close();
}

{
  const page = await open(390, 844, 2, '?debug=1&space=arc&lod=adaptive');
  await setQuality(page, 'standard');
  const stats = await page.$eval('.stats', el => el.textContent);
  await page.screenshot({ path: `${outDir}/phone-adaptive-dpr2-entrance.png` });
  await page.evaluate(() => window.__galleryDebug.focus(6));
  await new Promise(r => setTimeout(r, 4000));
  await page.screenshot({ path: `${outDir}/phone-adaptive-dpr2-work07.png` });
  const lod = await page.evaluate(() => window.__galleryDebug.lod());
  report.checks.push({ case: 'phone-dpr2-work07', stats, lods: lod.slots.map(s => s.lod), focused: lod.slots.find(s => s.focused) });
  await page.close();
}

{
  const page = await open(1265, 720, 1, '?debug=1&space=arc&lod=adaptive&count=30');
  await setQuality(page, 'standard');
  await new Promise(r => setTimeout(r, 1500));
  const lod = await page.evaluate(() => window.__galleryDebug.lod());
  report.checks.push({
    case: 'count-30',
    slots: lod.slots.length,
    cacheEntries: lod.cacheEntries,
    cacheBytes: lod.cacheBytes,
    estimatedBytes: lod.estimatedBytes,
    pending: lod.slots.filter(s => s.pending).length,
  });
  await page.screenshot({ path: `${outDir}/pc-count30-adaptive.png` });
  await page.close();
}

{
  const page = await open(1265, 720, 1, '?debug=1&space=arc&lod=512');
  await page.evaluate(() => window.__galleryDebug.focus(0));
  await new Promise(r => setTimeout(r, 4000));
  await page.keyboard.press('Enter');
  await new Promise(r => setTimeout(r, 400));
  const zoomSrc = await page.$eval('.zoom-view img', el => el.getAttribute('src')).catch(() => null);
  report.checks.push({ case: 'zoom-original', zoomSrc });
  await page.screenshot({ path: `${outDir}/pc-zoom-512trial.png` });
  await page.close();
}

writeFileSync(`${outDir}/checks.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.checks, null, 2));

async function measure(label, width, height, query, quality, focus) {
  const page = await open(width, height, 1, query);
  await setQuality(page, quality);
  if (focus !== null) {
    await page.evaluate(index => window.__galleryDebug.focus(index), focus);
    await new Promise(r => setTimeout(r, 4000));
  }
  const lod = await page.evaluate(() => window.__galleryDebug.lod());
  try {
    const perf = await page.evaluate(() => window.__galleryDebug.measure(30000));
    report.measures.push({ label, ok: !perf.failed, perf, estimatedMiB: lod.estimatedBytes / 1024 / 1024, cacheBytes: lod.cacheBytes });
    console.log(JSON.stringify({
      label, failed: perf.failed, meanFps: perf.meanFps, medianFps: perf.medianFps, p95: perf.p95FrameMs,
      stallFrames: perf.stallFrames, foregroundMs: perf.foregroundMs, wallMs: perf.wallMs,
      draws: perf.drawCalls, textures: perf.textures,
    }));
  } catch (error) {
    report.measures.push({ label, ok: false, error: String(error) });
    console.log(JSON.stringify({ label, failed: true, error: String(error) }));
  }
  await page.close();
}

await measure('pc-standard-adaptive-explore', 1265, 720, '?debug=1&space=arc&lod=adaptive', 'standard', null);
await measure('phone-standard-adaptive-work07', 390, 844, '?debug=1&space=arc&lod=adaptive', 'standard', 6);

writeFileSync(`${outDir}/report.json`, JSON.stringify(report, null, 2));
await browser.close();
