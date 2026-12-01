/* 验证 GitHub Pages 线上的真实可用性：编辑、Service Worker、断网重载。
   运行： node tools/pages-smoke.mjs [url] */
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './cdp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = process.argv[2] || 'https://lzh0394.github.io/outliner/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const page = await launch({ width: 390, height: 844, scale: 2 });
try {
  await page.goto(url);
  await page.waitFor(() => page.evaluate('!!window.__outline'), 20000, '页面启动');
  console.log('  ✓ 线上页面可打开：' + url);

  const assets = await page.evaluate(`Promise.all(
    ['./manifest.webmanifest', './sw.js', './icon-192.png'].map((u) =>
      fetch(u).then((r) => r.status).catch(() => 0))
  )`);
  assert.deepEqual(assets, [200, 200, 200], '静态资源状态：' + JSON.stringify(assets));
  console.log('  ✓ manifest / sw.js / 图标均返回 200');

  await page.evaluate('__outline.setSelection({ i: 0, off: 0 }, { i: 0, off: 0 })');
  await page.insertText('线上测试');
  await page.pressEnter();
  await page.insertText('子项');
  await page.pressTab();
  await sleep(600);
  assert.equal(await page.evaluate('__outline.getText()'), '线上测试\n  子项');
  assert.equal(await page.evaluate('__outline.title()'), '线上测试');
  console.log('  ✓ 线上可正常输入、缩进、保存');

  /* 回归：删掉首行后回车仍可用 */
  await page.evaluate('__outline.setText("第一\\n第二")');
  await page.evaluate('__outline.setSelection({ i: 0, off: 0 }, { i: 1, off: 0 })');
  await page.pressBackspace();
  await sleep(150);
  await page.pressEnter();
  await sleep(150);
  assert.equal(
    await page.evaluate("document.querySelectorAll('#editor > .ln').length"),
    2,
    '删除首行后回车应新建一行'
  );
  /* 回归：占位符在输入后立即消失 */
  await page.evaluate('__outline.setText("")');
  await page.evaluate('__outline.setSelection({ i: 0, off: 0 }, { i: 0, off: 0 })');
  await page.insertText('a');
  await sleep(100);
  assert.equal(
    await page.evaluate("document.getElementById('editor').dataset.empty"),
    'false',
    '输入后占位符应消失'
  );
  console.log('  ✓ 删除首行回车、占位符消失两项回归通过');

  assert.equal(
    await page.evaluate('document.documentElement.dataset.build'),
    '2026-12-01 11:20',
    '线上应为最新构建'
  );
  await page.evaluate('__outline.openMore()');
  await sleep(250);
  assert.equal(
    await page.evaluate("document.querySelector('#sheetBody .versionrow .setvalue').textContent"),
    '2026-12-01 11:20',
    '更多面板最后一行应显示版本号'
  );
  await page.evaluate('__outline.closeSheet()');
  await sleep(300);
  /* 回归：行容器被原生删除吃掉时，空格应恢复空 bullet */
  await page.evaluate(`(() => {
    const ed = document.getElementById('editor');
    ed.innerHTML = '';
    ed.focus();
  })()`);
  await page.key(' ', { code: 'Space', vk: 32, text: ' ' });
  await sleep(150);
  assert.equal(
    await page.evaluate("document.querySelectorAll('#editor > .ln').length"),
    1,
    '空格应恢复空 bullet'
  );
  console.log('  ✓ 版本号与空 bullet 自愈通过');

  await page.waitFor(
    () => page.evaluate('!!(navigator.serviceWorker && navigator.serviceWorker.controller)'),
    20000,
    'Service Worker 接管'
  );
  console.log('  ✓ Service Worker 已接管');

  await page.send('Network.enable');
  await page.send('Network.emulateNetworkConditions', {
    offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0
  });
  await page.send('Page.reload');
  await page.waitFor(
    () => page.evaluate('document.readyState === "complete" && !!window.__outline'),
    15000,
    '断网重载'
  );
  console.log('  ✓ 断网重载仍可打开');

  await page.evaluate('__outline.setTheme("light")');
  await page.evaluate('__outline.setText("GitHub Pages\\n  手机端大纲\\n    纯文本\\n    点圆点折叠")');
  await sleep(150);
  await page.screenshot(path.join(root, 'shots', '07-pages.png'));

  assert.deepEqual(page.errors, [], '页面报错：' + page.errors.join('\n'));
  console.log('  ✓ 无控制台异常');
} finally {
  await page.stop();
}
