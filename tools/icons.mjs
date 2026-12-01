/* 生成 PWA 图标（192 / 512 PNG），依赖 tools/cdp.mjs。
   运行： node tools/icons.mjs */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from './cdp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const svg = fs.readFileSync(path.join(root, 'icon.svg'), 'utf8');

const html = `<!doctype html><html><head><meta charset="utf-8">
<style>html,body{margin:0;padding:0;background:#faf9f6;overflow:hidden}
svg{display:block;width:100vw;height:100vh}</style></head>
<body>${svg}</body></html>`;

const url = 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
const page = await launch({ width: 512, height: 512, scale: 1 });
try {
  await page.goto(url);
  await new Promise((r) => setTimeout(r, 250));
  await page.screenshot(path.join(root, 'icon-512.png'));
  console.log('  ✓ icon-512.png');

  await page.send('Emulation.setDeviceMetricsOverride', {
    width: 192, height: 192, deviceScaleFactor: 1, mobile: false
  });
  await page.goto(url);
  await new Promise((r) => setTimeout(r, 250));
  await page.screenshot(path.join(root, 'icon-192.png'));
  console.log('  ✓ icon-192.png');
} finally {
  await page.stop();
}
