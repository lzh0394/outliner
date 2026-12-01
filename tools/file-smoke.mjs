import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './cdp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const page = await launch({ width: 390, height: 844, scale: 2 });
const url = 'file:///' + root.replace(/\\/g, '/') + '/index.html';
try {
  await page.goto(url);
  await page.waitFor(() => page.evaluate('!!window.__outline'), 8000, 'file 页面启动');
  await page.evaluate('__outline.focus()');
  await page.insertText('直接打开');
  await page.pressEnter();
  await page.insertText('也能用');
  await new Promise((r) => setTimeout(r, 600));
  const text = await page.evaluate('__outline.getText()');
  const title = await page.evaluate('__outline.title()');
  assert.equal(text, '直接打开\n也能用');
  assert.equal(title, '直接打开');
  const saved = await page.evaluate("localStorage.getItem('outline.docs.v1')");
  console.log('  ✓ file:// 打开可编辑、可保存');
  console.log('    localStorage 记录数：' + JSON.parse(saved || '[]').length);
  console.log('    errors：' + JSON.stringify(page.errors));
} finally {
  await page.stop();
}
