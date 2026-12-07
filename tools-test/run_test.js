// E2E test with progress polling + perf stats readout.
// usage: node run_test.js <url> <outPrefix> [timeoutSec]
// env: BATCH=<n> sets batchSizeOverride, EXTRA_FLAGS=comma,separated chrome flags
const puppeteer = require('puppeteer');
const fs = require('fs');

(async () => {
  const url = process.argv[2];
  const outPrefix = process.argv[3] || 'result';
  const timeoutSec = parseInt(process.argv[4] || '1200', 10);
  const extraFlags = (process.env.EXTRA_FLAGS || '').split(',').filter(s => s);

  const browser = await puppeteer.launch({
    headless: true,
    protocolTimeout: 1800000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', ...extraFlags],
  });
  const page = await browser.newPage();
  page.on('console', msg => { const t = msg.text(); if (!t.includes('readback')) console.log('[console]', msg.type(), t.slice(0, 200)); });
  page.on('pageerror', err => console.log('[pageerror]', String(err).slice(0, 300)));

  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => {
    const el = document.querySelector('#app');
    if (!el || !el.__vue__) return false;
    const v = el.__vue__;
    return !v.modelLoading && !v.modelInitializing;
  }, { timeout: 180000 });
  console.log('model ready');

  const batch = process.env.BATCH ? parseInt(process.env.BATCH, 10) : 0;
  const t0 = Date.now();
  await page.evaluate((b) => {
    const v = document.querySelector('#app').__vue__;
    if (b) v.batchSizeOverride = b;
    v.onClickConvertAAStart();
  }, batch);

  const deadline = t0 + timeoutSec * 1000;
  let done = false;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 5000));
    try {
      const st = await page.evaluate(() => {
        const v = document.querySelector('#app').__vue__;
        return { running: v.modelRunning, pct: v.outputAA.totalPercentage, textLen: v.resultAA.text.length };
      });
      if (!st.running && st.pct === 100) { done = true; break; }
      if (!st.running && st.pct < 100) { console.log('stopped early:', JSON.stringify(st)); break; }
    } catch (e) {
      console.log('evaluate failed:', e.message.slice(0, 200));
      break;
    }
  }
  console.log('done:', done, 'conversion ms:', Date.now() - t0);
  if (done) {
    const text = await page.evaluate(() => document.querySelector('#app').__vue__.resultAA.text);
    fs.writeFileSync(outPrefix + '.txt', text);
    console.log('lines:', text.split('\n').length, 'chars:', text.length);
    const perf = await page.evaluate(() => {
      const v = document.querySelector('#app').__vue__;
      return { perfStats: v.perfStats || null, activeProvider: v.activeProvider || null };
    });
    console.log('perf:', JSON.stringify(perf));
  }
  await browser.close();
  process.exit(done ? 0 : 1);
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
