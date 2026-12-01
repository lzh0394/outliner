/* 验证 Service Worker：在线安装 → 断网重载仍能打开。
   运行： node tools/offline-smoke.mjs */
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../serve.mjs';
import { launch } from './cdp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = await startServer(0, root);
const base = 'http://127.0.0.1:' + server.address().port + '/';
const page = await launch({ width: 390, height: 844, scale: 2 });

try {
  await page.goto(base);
  await page.waitFor(() => page.evaluate('!!window.__outline'), 8000, '页面启动');
  await page.evaluate('navigator.serviceWorker.ready.then(() => true)');
  await page.waitFor(
    () => page.evaluate('!!(navigator.serviceWorker && navigator.serviceWorker.controller)'),
    12000,
    'Service Worker 接管页面'
  );
  console.log('  ✓ Service Worker 已安装并接管');

  await page.send('Network.enable');
  await page.send('Network.emulateNetworkConditions', {
    offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0
  });
  await page.send('Page.reload');
  await page.waitFor(
    () => page.evaluate('document.readyState === "complete" && !!window.__outline'),
    10000,
    '断网后从缓存打开'
  );
  await sleep(200);
  assert.equal(await page.evaluate('typeof __outline.getText'), 'function');
  console.log('  ✓ 断网重载：页面仍可打开');

  await page.evaluate('__outline.setSelection({ i: 0, off: 0 }, { i: 0, off: 0 })');
  await page.insertText('离线也能写');
  await sleep(700);
  assert.equal(await page.evaluate('__outline.getText()'), '离线也能写');
  console.log('  ✓ 断网状态下可继续编辑并保存');
} finally {
  await page.stop();
  server.close();
}
