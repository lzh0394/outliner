/* 极简 Chrome DevTools Protocol 驱动：无需第三方依赖。
   仅用于本地自动化测试（tools/test.mjs）。 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium'
].filter(Boolean);

function findChrome() {
  for (const p of CHROME_CANDIDATES) {
    try { if (fs.existsSync(p)) return p; } catch { /* ignore */ }
  }
  throw new Error('未找到 Chrome/Edge，可设置 CHROME_PATH 环境变量');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Connection {
  #ws;
  #nextId = 1;
  #pending = new Map();
  #listeners = new Map();

  constructor(ws) {
    this.#ws = ws;
    ws.onmessage = (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (msg.id) {
        const p = this.#pending.get(msg.id);
        if (!p) return;
        this.#pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message + ' (' + (msg.error.code || '') + ')'));
        else p.resolve(msg.result);
        return;
      }
      if (msg.method) {
        for (const fn of this.#listeners.get(msg.method) || []) {
          try { fn(msg.params, msg.sessionId); } catch { /* ignore */ }
        }
      }
    };
  }

  on(method, fn) {
    if (!this.#listeners.has(method)) this.#listeners.set(method, []);
    this.#listeners.get(method).push(fn);
  }

  send(method, params = {}, sessionId) {
    const id = this.#nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      try { this.#ws.send(JSON.stringify(payload)); }
      catch (err) { this.#pending.delete(id); reject(err); }
      setTimeout(() => {
        if (this.#pending.has(id)) {
          this.#pending.delete(id);
          reject(new Error('CDP 超时：' + method));
        }
      }, 20000);
    });
  }
}

export class Page {
  constructor(conn, sessionId) {
    this.conn = conn;
    this.sessionId = sessionId;
  }

  send(method, params) { return this.conn.send(method, params, this.sessionId); }

  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true
    });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error('页面脚本异常：' + (d.exception ? d.exception.description : d.text));
    }
    return r.result.value;
  }

  async waitFor(fn, timeout = 5000, label = '条件') {
    const start = Date.now();
    for (;;) {
      let ok = false;
      try { ok = await fn(); } catch { ok = false; }
      if (ok) return true;
      if (Date.now() - start > timeout) throw new Error('等待超时：' + label);
      await sleep(60);
    }
  }

  async goto(url) {
    await this.send('Page.navigate', { url });
    await this.waitFor(async () => (await this.evaluate('document.readyState')) === 'complete', 10000, '页面加载');
  }

  async insertText(text) {
    await this.send('Input.insertText', { text });
  }

  async key(key, { code, vk, modifiers = 0, text } = {}) {
    const base = {
      key,
      code: code || key,
      windowsVirtualKeyCode: vk || 0,
      nativeVirtualKeyCode: vk || 0,
      modifiers
    };
    const down = { type: 'keyDown', ...base };
    if (text != null) { down.text = text; down.unmodifiedText = text; }
    await this.send('Input.dispatchKeyEvent', down);
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base, windowsVirtualKeyCode: vk || 0 });
  }

  async pressEnter() { await this.key('Enter', { code: 'Enter', vk: 13 }); }
  async pressTab(shift = false) { await this.key('Tab', { code: 'Tab', vk: 9, modifiers: shift ? 8 : 0 }); }
  async pressBackspace() { await this.key('Backspace', { code: 'Backspace', vk: 8 }); }

  async click(x, y) {
    const base = { x, y, button: 'left', clickCount: 1, pointerType: 'mouse' };
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...base });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base });
  }

  async clickSelector(selector) {
    const box = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!box) throw new Error('找不到元素：' + selector);
    await this.click(box.x, box.y);
    return box;
  }

  async screenshot(file) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
  }

  async close() {
    try { await this.send('Page.close'); } catch { /* ignore */ }
  }
}

export async function launch({ width = 390, height = 844, scale = 2 } = {}) {
  const chrome = findChrome();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outline-cdp-'));
  const proc = spawn(chrome, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--mute-audio',
    '--hide-scrollbars',
    '--force-device-scale-factor=' + scale,
    '--remote-debugging-port=0',
    '--user-data-dir=' + dir,
    '--window-size=' + width + ',' + height,
    'about:blank'
  ], { stdio: 'ignore' });

  const portFile = path.join(dir, 'DevToolsActivePort');
  await (async () => {
    const start = Date.now();
    while (!fs.existsSync(portFile)) {
      if (Date.now() - start > 15000) throw new Error('Chrome 启动超时');
      await sleep(100);
    }
    await sleep(120);
  })();

  const [port, wsPath] = fs.readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket('ws://127.0.0.1:' + port + wsPath);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('无法连接 Chrome DevTools'));
  });
  const conn = new Connection(ws);

  const { targetId } = await conn.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await conn.send('Target.attachToTarget', { targetId, flatten: true });
  const page = new Page(conn, sessionId);

  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: scale, mobile: true
  });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.send('Emulation.setEmitTouchEventsForMouse', { enabled: false });

  const errors = [];
  conn.on('Runtime.exceptionThrown', (params, sid) => {
    if (sid !== sessionId) return;
    const d = params.exceptionDetails;
    errors.push(d.exception ? d.exception.description : d.text);
  });
  conn.on('Runtime.consoleAPICalled', (params, sid) => {
    if (sid !== sessionId) return;
    if (params.type === 'error') {
      errors.push(params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
  });
  conn.on('Page.javascriptDialogOpening', (params, sid) => {
    if (sid !== sessionId) return;
    conn.send('Page.handleJavaScriptDialog', { accept: true }, sessionId).catch(() => {});
  });

  page.errors = errors;
  page.proc = proc;
  page.tmpDir = dir;

  page.stop = async () => {
    try { ws.close(); } catch { /* ignore */ }
    try { proc.kill(); } catch { /* ignore */ }
  };

  return page;
}
