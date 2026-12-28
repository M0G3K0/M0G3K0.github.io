import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const outDir = '/opt/cursor/artifacts/step8';
mkdirSync(outDir, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  protocolTimeout: 180000,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
});

const cases = [];
for (const viewport of [
  { name: 'pc', width: 1265, height: 720 },
  { name: 'phone', width: 390, height: 844 },
]) {
  for (const quality of ['high', 'standard', 'low']) {
    for (const lod of ['baseline', 'adaptive']) {
      for (const scene of ['explore', 'focus']) {
        cases.push({ ...viewport, quality, lod, scene });
      }
    }
  }
}

const results = [];
for (const item of cases) {
  const page = await browser.newPage();
  await page.setViewport({ width: item.width, height: item.height, deviceScaleFactor: 1 });
  const requests = [];
  const started = Date.now();
  page.on('request', req => {
    const url = req.url();
    if (/\.(jpg|jpeg|png)(\?|$)/i.test(url) || url.includes('ytimg.com')) requests.push(url);
  });
  await page.goto(`http://127.0.0.1:4200/gallery3d?debug=1&space=arc&lod=${item.lod}`, { waitUntil: 'networkidle0', timeout: 60000 });
  await page.waitForFunction(() => window.__galleryDebug);
  await page.evaluate(quality => {
    const labels = [...document.querySelectorAll('.debug label')];
    const select = labels.find(label => label.textContent.includes('品質'))?.querySelector('select');
    if (select) { select.value = quality; select.dispatchEvent(new Event('change')); }
  }, item.quality);
  await new Promise(r => setTimeout(r, 1200));
  if (item.scene === 'focus') {
    await page.evaluate(() => window.__galleryDebug.focus(0));
    await new Promise(r => setTimeout(r, 4000));
  }
  const loadMs = Date.now() - started;
  const lod = await page.evaluate(() => window.__galleryDebug.lod());
  const hidden = await page.evaluate(() => document.hidden);
  const perf = await page.evaluate(() => window.__galleryDebug.measure(30000));
  const row = {
    ...item,
    hiddenDuringStart: hidden,
    imageRequests: requests.length,
    uniqueImages: [...new Set(requests)].length,
    pageReadyMs: loadMs,
    estimatedMiB: Number((lod.estimatedBytes / 1024 / 1024).toFixed(2)),
    lods: lod.slots.map(slot => slot.lod),
    loads: lod.loads,
    perf,
    renderer: 'SwiftShader software WebGL, not a physical PC/phone GPU',
  };
  results.push(row);
  console.log(JSON.stringify({
    case: `${item.name}-${item.quality}-${item.lod}-${item.scene}`,
    meanFps: perf.meanFps, medianFps: perf.medianFps, p95: perf.p95FrameMs,
    draws: perf.drawCalls, textures: perf.textures, frames: perf.frames,
    foregroundMs: perf.foregroundMs, estimatedMiB: row.estimatedMiB,
    requests: row.imageRequests, loadSumMs: lod.loads.totalLoadMs,
  }));
  await page.close();
}

writeFileSync(`${outDir}/measures.json`, JSON.stringify({
  note: 'Cloud VM HeadlessChrome + SwiftShader. FPS is not a physical-device result. Image MiB is RGBA8 mip estimate.',
  results,
}, null, 2));
await browser.close();
