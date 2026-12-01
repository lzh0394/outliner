/* 手机视口下的端到端测试。
   运行： node tools/test.mjs
   产出： shots/*.png */
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startServer } from '../serve.mjs';
import { launch } from './cdp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = await startServer(0, root);
const base = 'http://127.0.0.1:' + server.address().port + '/';
const page = await launch({ width: 390, height: 844, scale: 2 });

let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    console.log('  \x1b[32m✓\x1b[0m ' + name);
  } catch (err) {
    failed++;
    failures.push({ name, err });
    console.log('  \x1b[31m✗\x1b[0m ' + name);
    console.log('    ' + String(err.message).split('\n').join('\n    '));
  }
}

const text = () => page.evaluate('__outline.getText()');
const title = () => page.evaluate('__outline.title()');
const visibleLines = () => page.evaluate("document.querySelectorAll('.ln:not(.is-hidden)').length");

try {
  await page.goto(base);
  await page.waitFor(() => page.evaluate('!!window.__outline'), 8000, '__outline 就绪');
  await sleep(150);

  await test('空文档：一篇笔记、一行空行、标题为「无标题」', async () => {
    assert.equal(await title(), '无标题');
    assert.equal(await page.evaluate('__outline.docCount()'), 1);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln').length"), 1);
  });

  await page.screenshot(path.join(shots, '00-empty.png'));

  await test('点击正文获得焦点', async () => {
    const box = await page.evaluate(`(() => {
      const r = document.querySelector('#editor > .ln').getBoundingClientRect();
      return { x: r.left + 70, y: r.top + r.height / 2 };
    })()`);
    await page.click(box.x, box.y);
    await sleep(80);
    assert.equal(await page.evaluate('document.activeElement && document.activeElement.id'), 'editor');
  });

  await test('真实按键：回车新建、Tab 缩进', async () => {
    await page.insertText('项目');
    await page.pressEnter();
    await page.insertText('目标');
    await page.pressEnter();
    await page.insertText('指标');
    await page.pressTab();
    await sleep(100);
    assert.equal(await text(), '项目\n目标\n  指标');
    assert.equal(await title(), '项目');
  });

  await test('Shift+Tab 减少缩进', async () => {
    await page.pressTab(true);
    await sleep(100);
    assert.equal(await text(), '项目\n目标\n指标');
  });

  await test('Ctrl+Z 撤销缩进', async () => {
    await page.key('z', { code: 'KeyZ', vk: 90, modifiers: 2 });
    await sleep(120);
    assert.equal(await text(), '项目\n目标\n  指标');
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln')[2].dataset.d"), '1');
  });

  await test('点圆点折叠 / 展开', async () => {
    await page.clickSelector('.ln[data-i="1"] .fold');
    await sleep(120);
    assert.equal(await visibleLines(), 2);
    assert.equal(await page.evaluate("document.querySelector('.ln[data-i=\"1\"]').classList.contains('is-folded')"), true);
    await page.clickSelector('.ln[data-i="1"] .fold');
    await sleep(120);
    assert.equal(await visibleLines(), 3);
  });

  await test('刷新后内容与标题持久化', async () => {
    await page.send('Page.reload');
    await page.waitFor(() => page.evaluate('document.readyState === "complete" && !!window.__outline'), 10000, '刷新完成');
    await sleep(200);
    assert.equal(await text(), '项目\n目标\n  指标');
    assert.equal(await title(), '项目');
  });

  await test('行首退格：先减少缩进，再合并上一行', async () => {
    await page.evaluate('__outline.setCaret(2, 0)');
    await sleep(60);
    await page.pressBackspace();
    await sleep(100);
    assert.equal(await text(), '项目\n目标\n指标');
    await page.evaluate('__outline.setCaret(2, 0)');
    await sleep(60);
    await page.pressBackspace();
    await sleep(100);
    assert.equal(await text(), '项目\n目标指标');
  });

  await test('查找：匹配计数与定位', async () => {
    await page.evaluate('__outline.find("目")');
    await sleep(120);
    assert.equal(await page.evaluate("document.querySelectorAll('#findbar .findcount')[0].textContent"), '1/2');
    assert.equal(await page.evaluate("document.querySelectorAll('.ln.hit').length"), 1);
    await page.evaluate("document.getElementById('findClose').click()");
    await sleep(80);
  });

  await test('纯文本导出：Markdown 与解析、缩进换算', async () => {
    const core = await page.evaluate(`(() => {
      const c = __outline.core;
      return {
        mdDepths: c.fromMarkdown('- 一\\n    - 二\\n        - 三\\n- 四').map(x => x.depth),
        parse4: c.parseText('a\\n    b').map(x => x.depth),
        mdOut: c.toMarkdown([{ depth: 0, text: '一' }, { depth: 1, text: '二' }]),
        round: c.parseText(c.serialize(c.parseText('a\\n  b\\n    c'))).map(x => x.depth)
      };
    })()`);
    assert.deepEqual(core.mdDepths, [0, 1, 2, 0]);
    assert.deepEqual(core.parse4, [0, 1]);
    assert.equal(core.mdOut, '- 一\n  - 二');
    assert.deepEqual(core.round, [0, 1, 2]);
  });

  await page.screenshot(path.join(shots, '01-light.png'));

  await test('多笔记：新建并切回', async () => {
    await page.evaluate('__outline.openDocs()');
    await sleep(250);
    assert.equal(await page.evaluate("document.getElementById('sheet').classList.contains('show')"), true);
    await page.screenshot(path.join(shots, '02-docs.png'));
    await page.clickSelector('[data-cmd="new"]');
    await sleep(250);
    assert.equal(await page.evaluate('__outline.docCount()'), 2);
    assert.equal(await text(), '');
    await page.evaluate('__outline.openDocs()');
    await sleep(250);
    await page.clickSelector('.docrow:not(.on)');
    await sleep(250);
    assert.equal(await text(), '项目\n目标指标');
    assert.equal(await title(), '项目');
  });

  await test('删除非当前笔记', async () => {
    await page.evaluate('__outline.openDocs()');
    await sleep(250);
    await page.clickSelector('.docrow:not(.on) .mini');
    await sleep(300);
    assert.equal(await page.evaluate('__outline.docCount()'), 1);
    await page.evaluate('__outline.closeSheet()');
    await sleep(300);
  });

  await test('整理格式：去空行、统一缩进', async () => {
    await page.evaluate('__outline.setText("一\\n\\n    二")');
    await sleep(100);
    await page.evaluate('__outline.openMore()');
    await sleep(250);
    await page.clickSelector('[data-cmd="tidy"]');
    await sleep(250);
    assert.equal(await text(), '一\n  二');
  });

  await test('跨行选择删除：结构不错乱', async () => {
    await page.evaluate('__outline.setText("一\\n二\\n三")');
    await page.evaluate('__outline.setSelection({ i: 0, off: 1 }, { i: 2, off: 0 })');
    await sleep(80);
    await page.pressBackspace();
    await sleep(120);
    assert.equal(await text(), '一三');
  });

  await test('跨行选择后输入：替换选区', async () => {
    await page.evaluate('__outline.setText("甲\\n乙")');
    await page.evaluate('__outline.setSelection({ i: 0, off: 0 }, { i: 1, off: 1 })');
    await sleep(80);
    await page.insertText('新');
    await sleep(120);
    assert.equal(await text(), '新');
  });

  await test('输入法送入换行：拆成两个大纲项', async () => {
    await page.evaluate('__outline.setText("A")');
    await page.evaluate('__outline.setSelection({ i: 0, off: 1 }, { i: 0, off: 1 })');
    await sleep(60);
    await page.insertText('\nB');
    await sleep(120);
    assert.equal(await text(), 'A\nB');
  });

  await test('行首按空格逐级缩进，直到结构上限', async () => {
    await page.evaluate('__outline.setText("L1\\n  L2\\n    L3\\nL1")');
    await page.evaluate('__outline.setSelection({ i: 3, off: 0 }, { i: 3, off: 0 })');
    await sleep(60);
    await page.insertText(' ');
    await sleep(100);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln')[3].dataset.d"), '1');
    await page.insertText(' ');
    await sleep(100);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln')[3].dataset.d"), '2');
    await page.insertText(' ');
    await sleep(100);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln')[3].dataset.d"), '3', '应能连续升到 L4');
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln')[3].textContent"), 'L1', '空格不应写入正文');
    await page.insertText(' ');
    await sleep(100);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln')[3].dataset.d"), '3', '到结构上限后不再升');
    assert.equal(await text(), 'L1\n  L2\n    L3\n      L1');
  });

  await test('行首不能输入空格', async () => {
    await page.evaluate('__outline.setText("文字")');
    await page.evaluate('__outline.setSelection({ i: 0, off: 0 }, { i: 0, off: 0 })');
    await sleep(60);
    await page.insertText(' ');
    await sleep(100);
    assert.equal(await page.evaluate("document.querySelector('#editor > .ln').textContent"), '文字');
    assert.equal(await page.evaluate("document.querySelector('#editor > .ln').dataset.d"), '0');
  });

  await test('行首空格被忽略后输入文字，不带前导空格', async () => {
    await page.evaluate('__outline.setText("")');
    await page.evaluate('__outline.setSelection({ i: 0, off: 0 }, { i: 0, off: 0 })');
    await sleep(60);
    await page.insertText(' ');
    await page.insertText('a');
    await sleep(120);
    assert.equal(await text(), 'a');
  });

  await test('非空行行首连按两次空格也缩进', async () => {
    await page.evaluate('__outline.setText("父\\n子")');
    await page.evaluate('__outline.setSelection({ i: 1, off: 0 }, { i: 1, off: 0 })');
    await sleep(60);
    await page.insertText(' ');
    await sleep(60);
    await page.insertText(' ');
    await sleep(150);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln')[1].dataset.d"), '1');
    assert.equal(await text(), '父\n  子');
  });

  await test('有文字的行按空格保持普通输入', async () => {
    await page.evaluate('__outline.setText("文字")');
    await page.evaluate('__outline.setSelection({ i: 0, off: 2 }, { i: 0, off: 2 })');
    await sleep(60);
    await page.insertText(' ');
    await page.insertText(' ');
    await sleep(120);
    assert.equal(await page.evaluate("document.querySelector('#editor > .ln').dataset.d"), '0');
    assert.equal(await page.evaluate("document.querySelector('#editor > .ln').textContent"), '文字  ');
  });

  await test('真实空格键路径：首下空格缩进，到限后吞掉', async () => {
    await page.evaluate('__outline.setText("父")');
    await page.evaluate('__outline.setSelection({ i: 0, off: 1 }, { i: 0, off: 1 })');
    await page.pressEnter();
    await sleep(80);
    await page.key(' ', { code: 'Space', vk: 32, text: ' ' });
    await sleep(100);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln')[1].dataset.d"), '1');
    await page.key(' ', { code: 'Space', vk: 32, text: ' ' });
    await sleep(150);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln')[1].dataset.d"), '1');
    await page.insertText('子');
    await sleep(120);
    assert.equal(await text(), '父\n  子');
  });

  await test('删除首行内容后回车不新建，仍可直接输入', async () => {
    await page.evaluate('__outline.setText("第一\\n第二\\n第三")');
    await page.evaluate('__outline.setSelection({ i: 0, off: 0 }, { i: 0, off: 2 })');
    await page.pressBackspace();
    await sleep(100);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln').length"), 3);
    await page.pressEnter();
    await sleep(120);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln').length"), 3);
    await page.insertText('X');
    await sleep(100);
    assert.equal(await text(), 'X\n第二\n第三');
  });

  await test('删除整行后光标在行首，回车在上方新建', async () => {
    await page.evaluate('__outline.setText("第一\\n第二")');
    await page.evaluate('__outline.setSelection({ i: 0, off: 0 }, { i: 1, off: 0 })');
    await page.pressBackspace();
    await sleep(120);
    assert.equal(await text(), '第二');
    await page.pressEnter();
    await sleep(120);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln').length"), 2);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln')[0].textContent"), '');
    await page.insertText('X');
    await sleep(100);
    assert.equal(await text(), 'X\n第二');
  });

  await test('空文档回车不新建，仍可继续输入', async () => {
    await page.evaluate('__outline.setText("")');
    await page.evaluate('__outline.setSelection({ i: 0, off: 0 }, { i: 0, off: 0 })');
    await page.pressEnter();
    await sleep(100);
    await page.insertText('a');
    await sleep(100);
    assert.equal(await text(), 'a');
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln').length"), 1);
  });

  await test('嵌套空行回车只退级，不新增行', async () => {
    await page.evaluate('__outline.setText("父\\n  子")');
    await page.evaluate('__outline.setSelection({ i: 1, off: 1 }, { i: 1, off: 1 })');
    await page.pressEnter();
    await sleep(100);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln').length"), 3);
    await page.pressEnter();
    await sleep(120);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln').length"), 3);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln')[2].dataset.d"), '0');
  });

  await test('有子项时回车，新行排在子树之后', async () => {
    await page.evaluate('__outline.setText("父\\n  子")');
    await page.evaluate('__outline.setSelection({ i: 0, off: 1 }, { i: 0, off: 1 })');
    await page.pressEnter();
    await sleep(120);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln').length"), 3);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln')[1].textContent"), '子');
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln')[1].dataset.d"), '1');
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln')[2].dataset.d"), '0');
    await page.insertText('X');
    await sleep(100);
    assert.equal(await text(), '父\n  子\nX');
  });

  await test('占位符随输入即时消失与恢复', async () => {
    await page.evaluate('__outline.setText("")');
    await page.evaluate('__outline.setSelection({ i: 0, off: 0 }, { i: 0, off: 0 })');
    await sleep(60);
    assert.equal(await page.evaluate("document.getElementById('editor').dataset.empty"), 'true');
    await page.insertText('a');
    await sleep(60);
    assert.equal(await page.evaluate("document.getElementById('editor').dataset.empty"), 'false');
    await page.evaluate('__outline.setSelection({ i: 0, off: 0 }, { i: 0, off: 1 })');
    await page.pressBackspace();
    await sleep(100);
    assert.equal(await page.evaluate("document.getElementById('editor').dataset.empty"), 'true');
  });

  await test('行容器被原生删除吃掉时，按空格恢复空 bullet', async () => {
    await page.evaluate(`(() => {
      const ed = document.getElementById('editor');
      ed.innerHTML = '';
      ed.focus();
    })()`);
    await sleep(60);
    await page.key(' ', { code: 'Space', vk: 32, text: ' ' });
    await sleep(150);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln').length"), 1);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln')[0].textContent"), '');
    assert.equal(await page.evaluate("document.getElementById('editor').dataset.empty"), 'true');
  });

  await test('行容器丢失但文字还在时，按文字重建', async () => {
    await page.evaluate(`(() => {
      const ed = document.getElementById('editor');
      ed.textContent = 'abc';
      ed.focus();
      const r = document.createRange();
      r.selectNodeContents(ed);
      r.collapse(false);
      const s = getSelection();
      s.removeAllRanges();
      s.addRange(r);
    })()`);
    await page.key(' ', { code: 'Space', vk: 32, text: ' ' });
    await sleep(150);
    assert.equal(await text(), 'abc');
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln').length"), 1);
  });

  await test('行容器丢失后点击正文也能恢复', async () => {
    await page.evaluate(`(() => {
      const ed = document.getElementById('editor');
      ed.innerHTML = '';
    })()`);
    const box = await page.evaluate(`(() => {
      const r = document.getElementById('editor').getBoundingClientRect();
      return { x: r.left + 90, y: r.top + 24 };
    })()`);
    await page.click(box.x, box.y);
    await sleep(150);
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln').length"), 1);
  });

  await test('行容器丢失后回车可恢复并继续输入', async () => {
    await page.evaluate(`(() => {
      const ed = document.getElementById('editor');
      ed.innerHTML = '';
      ed.focus();
    })()`);
    await sleep(60);
    await page.pressEnter();
    await sleep(120);
    await page.insertText('a');
    await sleep(100);
    assert.equal(await text(), 'a');
    assert.equal(await page.evaluate("document.querySelectorAll('#editor > .ln').length"), 1);
  });

  await test('保存完成后不再显示「保存中」', async () => {
    await page.evaluate('__outline.setSelection({ i: 0, off: 1 }, { i: 0, off: 1 })');
    await page.insertText('字');
    await sleep(700);
    const sub = await page.evaluate("document.getElementById('sub').textContent");
    assert.ok(!/保存中/.test(sub), '仍显示保存中：' + sub);
  });

  await test('最深十级 + 长文本不产生横向滚动', async () => {
    await page.evaluate('__outline.setText("一级\\n  二级\\n    三级\\n      四级\\n        五级\\n          六级\\n            七级\\n              八级\\n                九级\\n                  十级内容稍长一些，用来检查换行与缩进是否正常")');
    await sleep(150);
    const sizes = await page.evaluate('({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })');
    assert.ok(sizes.sw <= sizes.cw, '出现横向滚动：' + JSON.stringify(sizes));
    const depth = await page.evaluate("document.querySelectorAll('#editor > .ln')[9].dataset.d");
    assert.equal(depth, '9');
    const capped = await page.evaluate('__outline.core.parseText("a\\n  a\\n    a\\n      a\\n        a\\n          a\\n            a\\n              a\\n                a\\n                  a\\n                    a").pop().depth');
    assert.equal(capped, 9, '超过 10 级应截到 L10');
    await page.screenshot(path.join(shots, '06-deep.png'));
  });

  await test('深色主题与设置面板', async () => {
    await page.evaluate('__outline.setTheme("dark")');
    await page.evaluate('__outline.openSettings()');
    await sleep(300);
    assert.equal(await page.evaluate('document.documentElement.dataset.theme'), 'dark');
    await page.screenshot(path.join(shots, '03-dark-settings.png'));
    await page.evaluate('__outline.closeSheet()');
    await sleep(300);
    await page.evaluate('__outline.setText("读书笔记\\n  一、注意力\\n    深度工作\\n      每天 2 小时\\n  二、信息饮食\\n    少看信息流\\n产品想法\\n  手机端大纲\\n    纯文本存储\\n    点击圆点折叠")');
    await sleep(120);
    await page.screenshot(path.join(shots, '04-dark.png'));
  });

  await test('浅色主题截图 + 折叠态', async () => {
    await page.evaluate('__outline.setTheme("light")');
    await page.evaluate('__outline.openDocs()');
    await sleep(200);
    await page.evaluate('__outline.closeSheet()');
    await sleep(200);
    await page.evaluate("__outline.setText('周计划\\n  工作\\n    完成大纲笔记\\n    评审设计稿\\n  生活\\n    跑步三次\\n    读书')");
    await sleep(150);
    await page.clickSelector('.ln[data-i="1"] .fold');
    await sleep(200);
    await page.screenshot(path.join(shots, '05-light-folded.png'));
  });

  await test('无控制台异常', async () => {
    assert.deepEqual(page.errors, [], '页面报错：\n' + page.errors.join('\n'));
  });
} finally {
  console.log('');
  if (failed) {
    console.log('\x1b[31m' + failed + ' 项失败\x1b[0m');
    for (const f of failures) {
      console.log('\n--- ' + f.name + ' ---\n' + (f.err.stack || f.err.message));
    }
  } else {
    console.log('\x1b[32m全部通过\x1b[0m');
  }
  await page.stop();
  server.close();
  process.exitCode = failed ? 1 : 0;
}
