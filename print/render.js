// Renders print/print.html → PDF and each chip SVG → transparent PNG (2000 px).
// Usage: node print/render.js   (requires Playwright)
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const dir = __dirname;

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto('file://' + path.join(dir, 'print.html'), { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  await p.pdf({ path: path.join(dir, '007-awards-qr-print.pdf'), format: 'A4', printBackground: true });

  for (const v of ['burgundy', 'black', 'gold']) {
    const svg = fs.readFileSync(path.join(dir, `qr-chip-${v}.svg`), 'utf8');
    const page = await b.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 2 });
    await page.setContent(`<!doctype html><html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Jost:wght@600&display=block"><style>html,body{margin:0;background:transparent}svg{display:block}</style></head><body>${svg}</body></html>`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(dir, `qr-chip-${v}.png`), omitBackground: true });
    await page.close();
  }
  // Poster page as PNG too (handy for screens / sharing)
  const pp = await b.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 2.5 });
  await pp.goto('file://' + path.join(dir, 'print.html'), { waitUntil: 'networkidle' });
  await pp.evaluate(() => document.fonts.ready);
  await pp.locator('.poster').screenshot({ path: path.join(dir, '007-awards-qr-poster.png') });
  await b.close();
})();
