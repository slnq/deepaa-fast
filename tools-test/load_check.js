const puppeteer = require('puppeteer');
(async () => {
  const extraFlags = (process.env.EXTRA_FLAGS || '').split(',').filter(s => s);
  const browser = await puppeteer.launch({ headless: true, protocolTimeout: 600000,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', ...extraFlags] });
  const page = await browser.newPage();
  page.on('console', m => { const t = m.text(); if (t.includes('DeepAA')) console.log('[console]', t.slice(0, 160)); });
  await page.goto(process.argv[2], { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => {
    const el = document.querySelector('#app');
    return el && el.__vue__ && !el.__vue__.modelLoading && !el.__vue__.modelInitializing;
  }, { timeout: 300000 });
  const p = await page.evaluate(() => document.querySelector('#app').__vue__.activeProvider);
  console.log('activeProvider:', p);
  await browser.close();
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
