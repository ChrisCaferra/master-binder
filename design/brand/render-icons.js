const { chromium } = require('playwright');
const fs = require('fs');
const { fontCSS } = require('./lib');
const icons = require('./balls');
const out = process.argv[2] || '/tmp/brand/out'; fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
  for (const [k, f] of Object.entries(icons)) {
    for (const [suf, sc] of [['', 1], ['-maskable', .8]]) {
      await p.setContent(`<html><head><style>${fontCSS}body{margin:0;background:#000}</style></head><body>${f(sc)}</body></html>`);
      await p.screenshot({ path: `${out}/icon-${k}${suf}.png`, clip: { x: 0, y: 0, width: 1024, height: 1024 } });
    }
  }
  await b.close();
})();
