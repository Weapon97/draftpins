import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { exportBackup, restoreBackup } from '../extension/backup.js';
import { blankRegistry } from '../extension/model.js';
import { chooseProject } from '../extension/groups.js';
import { addGroupPages } from '../extension/group-management.js';
import { chatFixture, nativeSupported } from './fixtures/chat.js';

const extension = fileURLToPath(new URL('../extension', import.meta.url));
const preview = fileURLToPath(new URL('../test-results/preview.png', import.meta.url));
const composerPreview = fileURLToPath(new URL('../test-results/composer-preview.png', import.meta.url));
const launcherPreview = fileURLToPath(new URL('../test-results/launcher-preview.png', import.meta.url));
const pickerPreview = fileURLToPath(new URL('../test-results/picker-preview.png', import.meta.url));
const pinPreview = fileURLToPath(new URL('../test-results/pin-preview.png', import.meta.url));
const sidePinPreview = fileURLToPath(new URL('../test-results/pin-side.png', import.meta.url));
const darkLauncherPreview = fileURLToPath(new URL('../test-results/launcher-dark.png', import.meta.url));
const popupPreview = new URL('../test-results/popup-preview.png', import.meta.url);
const settingsPreview = new URL('../test-results/settings-preview.png', import.meta.url);
const modalPreview = fileURLToPath(new URL('../test-results/modal-preview.png', import.meta.url));
const fixture = (title, body) => `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${title}</title>
<style>body{font:16px system-ui;margin:60px;color:#253247;background:#f4f7fa}main{max-width:550px;background:white;padding:30px;border-radius:12px}button{padding:8px 12px}</style>
<main><h1>${title}</h1>${body}</main></html>`;
const original = fixture('订单原型', '<p>订单状态：已结算</p><button id="refund" onclick="document.querySelector(\'#result\').hidden=false">退款</button> <button id="details">查看订单</button><p hidden id="result">已打开退款操作。</p><button id="check" onclick="document.querySelector(\'dialog\').showModal()">查看明细</button><dialog><form method="dialog"><button>返回</button></form><button id="invoice">发票详情</button></dialog>');
const changed = fixture('订单原型', '<p>订单状态：已结算</p><button id="refund">退款</button><label>退款原因 <input name="reason"></label>');
const shell = fixture('费用审批原型', `
<nav>
  <button id="home" onclick="history.pushState({}, '', '/expenses/')">原型首页</button>
  <button id="orders" onclick="history.pushState({}, '', '/expenses/orders')">订单菜单</button>
  <button id="outside" onclick="history.pushState({}, '', '/expenses-other')">站点其他功能</button>
</nav>
<p><button id="action">确认提交</button></p>`);
const hashShell = fixture('对账原型', `
<a id="hash-orders" href="#/orders">订单</a> <a id="hash-settings" href="#/settings">设置</a>
<p><button id="action">确认提交</button></p>`);
const guide = fixture('帮助', `<p>这是目录中的独立 HTML 文件。</p>
  <style>#fees{border-collapse:collapse;width:420px}#fees :is(td,th){padding:11px 16px;text-align:left;border-bottom:1px solid #e3e8f0}</style>
  <table id="fees"><thead><tr><th>房产简称</th><th>建筑面积</th><th>分摊比例</th></tr></thead>
  <tbody><tr><td>1栋101</td><td>120 ㎡</td><td>40%</td></tr><tr><td>1栋102</td><td>90 ㎡</td><td>30%</td></tr>
  <tr><td>1栋103</td><td>90 ㎡</td><td>30%</td></tr></tbody></table>`);

async function workspace(t, { nativeChat = false } = {}) {
  const site = { source: original };
  site.requirements = fixture('需求说明', '<p id="rule">已结算订单以<strong>财务入账</strong>为准。</p>');
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (req.url === '/once') {
      if (req.headers['sec-fetch-dest'] !== 'document') return res.writeHead(403).end();
      return res.end(fixture('提交结果', '<input value="私密字段"><button id="refund">退款</button>'));
    }
    if (req.url === '/expenses/') return res.end(shell);
    if (req.url === '/expenses/guide.html') return res.end(guide);
    if (req.url === '/expenses/orders') {
      res.statusCode = 404;
      return res.end('前端虚拟路由没有独立 HTML');
    }
    if (req.url === '/reconcile.html') return res.end(hashShell);
    res.end(['/requirements', '/rules'].includes(req.url) ? site.requirements : site.source);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const base = `http://127.0.0.1:${server.address().port}`;
  // Use the shipped manifest without granting any site access in the fixture.
  const temp = await mkdtemp(join(tmpdir(), 'draftpins-test-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const unpacked = join(temp, 'extension');
  await cp(extension, unpacked, { recursive: true });
  // Never connect the disposable profile to a real DraftPins process.
  const linkPath = join(unpacked, 'agent-link.js');
  const linkSource = await readFile(linkPath, 'utf8');
  await writeFile(linkPath, linkSource.replace('[39127, 39128]', JSON.stringify([server.address().port])));
  const chat = nativeChat ? await chatFixture(temp) : null;
  const browser = await chromium.launchPersistentContext(chat?.profile ?? '', {
    channel: 'chromium', viewport: { width: 1120, height: 840 }, deviceScaleFactor: 2,
    env: chat ? { ...process.env, HOME: chat.home, XDG_CONFIG_HOME: chat.home, CODEX_HOME: chat.home, TMPDIR: chat.scratch } : undefined,
    args: ['--enable-unsafe-extension-debugging', `--disable-extensions-except=${unpacked}`, `--load-extension=${unpacked}`]
  });
  t.after(() => browser.close());
  const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker');
  const popupUrl = new URL('popup.html', worker.url()).href;
  const page = browser.pages()[0];
  const cdp = await browser.newCDPSession(page);
  const downloads = join(temp, 'downloads');
  await mkdir(downloads);
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });

  async function popup(clickToolbarIcon = false) {
    if (clickToolbarIcon) {
      const chromeSession = await browser.browser().newBrowserCDPSession();
      const { targetInfos } = await chromeSession.send('Target.getTargets', { filter: [{ type: 'tab' }] });
      const targetInfo = targetInfos.find(item => item.url === page.url());
      await chromeSession.send('Extensions.triggerAction', { id: new URL(popupUrl).host, targetId: targetInfo.targetId });
      await chromeSession.detach();
    } else await worker.evaluate(() => chrome.action.openPopup());
    const tool = await extensionView(popupUrl);
    await until(() => tool.evaluate(() => document.querySelector('#status')?.textContent === ''), '工具栏未识别当前标签');
    return tool;
  }

  async function extensionView(url) {
    if (new URL(url).pathname === '/side-chat.html') {
      const frame = await until(() => browser.pages().flatMap(page => page.frames()).find(frame =>
        frame.parentFrame() && frame.url() === url), '未打开页内对话：' + url);
      await frame.waitForLoadState();
      return {
        evaluate: (fn, arg) => frame.evaluate(fn, arg),
        type: (id, text) => frame.locator('#' + id).fill(text, { timeout: 3000 }),
        select: (id, value) => frame.locator('#' + id).selectOption(value, { timeout: 3000 }),
        press: selector => frame.locator(selector).first().click({ timeout: 3000 }),
        click: id => frame.evaluate(id => document.getElementById(id).click(), id),
        screenshot: output => frame.locator('body').screenshot({ path: fileURLToPath(output), scale: 'css', timeout: 3000 })
      };
    }
    const target = await until(async () =>
      (await cdp.send('Target.getTargets')).targetInfos.find(item => item.url === url), '未打开 ' + url);
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: false });
    let id = 0;
    async function command(method, params) {
      const request = ++id;
      const received = new Promise((resolve, reject) => {
        const onMessage = ({sessionId: incoming, message}) => {
          const payload = JSON.parse(message);
          if (incoming !== sessionId || payload.id !== request) return;
          clearTimeout(timer);
          cdp.off('Target.receivedMessageFromTarget', onMessage);
          if (payload.error) reject(new Error(payload.error.message));
          else resolve(payload.result);
        };
        const timer = setTimeout(() => {
          cdp.off('Target.receivedMessageFromTarget', onMessage);
          reject(new Error('扩展页面未响应'));
        }, 3000);
        cdp.on('Target.receivedMessageFromTarget', onMessage);
      });
      await cdp.send('Target.sendMessageToTarget', {
        sessionId, message: JSON.stringify({ id: request, method, params })
      });
      return received;
    }
    async function evaluate(fn, arg) {
      const { result, exceptionDetails } = await command('Runtime.evaluate', {
        expression: `(${fn})(${JSON.stringify(arg)})`, returnByValue: true, userGesture: true
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception.description);
      return result.value;
    }
    return {
      evaluate,
      async screenshot(output = popupPreview) {
        const clip = await evaluate(() => ({ x: 0, y: 0, width: document.body.offsetWidth, height: document.body.scrollHeight, scale: 1 }));
        const { data } = await command('Page.captureScreenshot', { clip, captureBeyondViewport: true });
        await mkdir(new URL('.', output), { recursive: true });
        await writeFile(output, Buffer.from(data, 'base64'));
      },
      type: (id, text) => evaluate(([id, text]) => {
        const node = document.getElementById(id);
        node.value = text;
        node.dispatchEvent(new Event('input'));
      }, [id, text]),
      select: (id, value) => evaluate(([id, value]) => {
        const node = document.getElementById(id);
        node.value = value;
        node.dispatchEvent(new Event('change'));
      }, [id, value]),
      async press(selector) {
        const point = await evaluate(selector => {
          const node = document.querySelector(selector);
          node.scrollIntoView({ block: 'nearest' });
          const rect = node.getBoundingClientRect();
          return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        }, selector);
        for (const type of ['mousePressed', 'mouseReleased']) {
          await command('Input.dispatchMouseEvent', { ...point, type, button: 'left', clickCount: 1 });
        }
      },
      click: id => evaluate(id => document.getElementById(id).click(), id)
    };
  }

  // Use CDP's DOM domain to inspect the extension's closed shadow root; interactions still go through the browser.
  async function ui(callback, arg, session = cdp) {
    const { root } = await session.send('DOM.getDocument', { depth: 2, pierce: true });
    const html = root.children.find(node => node.nodeName === 'HTML');
    const host = html?.children.find(node => node.shadowRoots?.some(root => root.shadowRootType === 'closed'));
    let shadow = host?.shadowRoots[0];
    if (!shadow) {
      const result = await session.send('DOM.getDocument', { depth: -1, pierce: true });
      function visit(node) {
        return node.shadowRoots?.find(root => root.shadowRootType === 'closed') ?? node.children?.map(visit).find(Boolean);
      }
      shadow = visit(result.root);
    }
    if (!shadow) return undefined;
    // Opening or closing a native dialog can move the host between these two CDP calls.
    const { object } = await session.send('DOM.resolveNode', { backendNodeId: shadow.backendNodeId });
    try {
      const result = await session.send('Runtime.callFunctionOn', {
        objectId: object.objectId, functionDeclaration: String(callback), arguments: [{ value: arg }], returnByValue: true, awaitPromise: true
      });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception.description);
      return result.result.value;
    } finally {
      await session.send('Runtime.releaseObject', { objectId: object.objectId });
    }
  }

  async function until(check, description) {
    for (let i = 0; i < 40; i++) {
      const result = await check();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail(description);
  }

  const show = text => until(() => ui(function (text) {
    return this.querySelector('.ui')?.innerText.includes(text);
  }, text), `未显示：${text}`);

  async function press(text, selector = 'button') {
    const coords = await until(() => ui(async function ({text, selector}) {
      const item = [...this.querySelectorAll(selector)].find(btn => btn.getClientRects().length &&
        !btn.disabled && (btn.textContent.trim() === text || btn.getAttribute('aria-label') === text));
      if (!item) return;
      item.scrollIntoView({ block: 'nearest' });
      await new Promise(requestAnimationFrame);
      if (!item.isConnected || !item.getClientRects().length) return;
      const rect = item.getBoundingClientRect();
      return [rect.left + rect.width / 2, rect.top + rect.height / 2];
    }, { text, selector }), `未找到可点选项：${text ?? selector}`);
    await page.mouse.click(...coords);
  }

  const showCard = number => until(() => ui(function (n) {
    return this.querySelector('.thread-card:not([hidden]) .card-header .num')?.textContent === String(n);
  }, number), '未打开批注 #' + number);

  async function copyPng(name, option) {
    await page.bringToFront();
    if (option) await press('选择复制方式');
    await press(option ?? '复制批注为图片');
    await show('图片已复制').catch(async error => {
      const state = await ui(async function () {
        const permission = await navigator.permissions.query({ name: 'clipboard-write' });
        return [this.querySelector('.copy-result')?.textContent, this.querySelector('.ui').innerText,
          document.hasFocus(), document.visibilityState, permission.state, navigator.userActivation.isActive];
      });
      assert.fail(error.message + ' ' + JSON.stringify(state));
    });
    // Only the test reader needs permission. The extension writes through the real click.
    await browser.grantPermissions(['clipboard-read'], { origin: base });
    const bytes = await page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      const blob = await item.getType('image/png');
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    const png = Buffer.from(bytes);
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.ok(png.readUInt32BE(16) > 0);
    if (option === '仅复制截图') assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [480, 240]);
    if (option === '复制整段对话') assert.equal(png.readUInt32BE(16), 1040);
    await writeFile(fileURLToPath(new URL('../test-results/' + name + '.png', import.meta.url)), png);
    await browser.clearPermissions();
    return png.readUInt32BE(20);
  }

  const pinHasColor = (number, color) => until(() => ui(function ({ number, color }) {
    const pin = this.querySelector(`.pin[aria-label="批注 ${number}"]`);
    return !pin?.hidden && pin?.style.getPropertyValue('--pin-color') === color;
  }, { number, color }), `标注 ${number} 未显示颜色 ${color}`);

  async function chooseMarkers(label) {
    await press('批注标记样式');
    await press(label, '.marker-options button');
    await until(() => ui(function (label) {
      return !this.querySelector('.marker-options:popover-open') &&
        this.querySelector('.marker-options [aria-pressed=true]')?.textContent === label;
    }, label), '未切换到' + label);
  }

  async function hoverPin(number) {
    const center = await until(() => ui(function (number) {
      const box = this.querySelector(`.pin[aria-label="批注 ${number}"]`)?.getBoundingClientRect();
      if (box?.width) return [box.left + box.width / 2, box.top + box.height / 2];
    }, number), '没有找到标记 #' + number);
    await page.mouse.move(...center);
    await until(() => ui(function (number) {
      return this.querySelector('.pin-preview:not([hidden]) .pin-number')?.textContent === '#' + number;
    }, number), '悬停没有显示编号 #' + number);
    return center;
  }

  const expectAnnotatedPage = (session = cdp) => until(() => ui(function () {
    return this.querySelector('.drawer').hidden && !this.querySelector('.launcher').hidden &&
      [...this.querySelectorAll('.launcher button')].some(btn => /^本页批注 \d+$/.test(btn.textContent) && btn.getClientRects().length) &&
      Boolean(this.querySelector('.pin:not([hidden])'));
  }, null, session), '进入已有批注的页面应显示工具栏和批注标记，右侧列表应收起');

  const readStorage = () => worker.evaluate(() => chrome.storage.local.get(null));
  const quickEntry = (session = cdp) => until(() => ui(function () {
    return Boolean(this.querySelector('.quick-write')) && !this.querySelector('.pin');
  }, null, session), '未显示网页内的写批注入口');
  async function enable(scope = 'page') {
    const tool = await popup();
    assert.ok(await tool.evaluate(() => !document.querySelector('#enable-actions').hidden));
    await tool.click('enable-' + scope);
    await until(() => tool.evaluate(() => !document.querySelector('#enabled-actions').hidden), '未启用批注');
    await tool.evaluate(() => window.close());
  }
  return { page, browser, worker, base, popup, popupUrl, extensionView, chat, cdp, downloads, site, ui, until, press, show, enable,
    showCard, copyPng, pinHasColor, chooseMarkers, hoverPin, expectAnnotatedPage, readStorage, quickEntry };
}

async function selectText(page, selector) {
  const [left, right, y] = await page.locator(selector).evaluate(node => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    return [rect.left + 1, rect.right - 1, rect.top + rect.height / 2];
  });
  await page.mouse.move(left, y);
  await page.mouse.down();
  await page.mouse.move(right, y, { steps: 10 });
  await page.mouse.up();
}

test('Side Chat 浮窗：快捷入口不挤压页面，收起重开保留草稿，网页自建的同址框架无权接管', { skip: !nativeSupported }, async t => {
  const { page, worker, base, site, chat, enable, quickEntry, ui, press, until, extensionView, popup } =
    await workspace(t, { nativeChat: true });
  chat.install(new URL(worker.url()).host);
  site.source = fixture('订单退款规则', '<p>已结算订单不允许退款。</p><p>结算以财务入账为准。</p>');
  await page.goto(base + '/orders');
  const box = await page.locator('main').boundingBox();
  await enable();
  await quickEntry();
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  const url = new URL('side-chat.html?tab=' + tabId, worker.url()).href;
  const closed = () => until(() => !page.frames().some(frame => frame.url() === url), '未收起浮窗');
  async function preview(name) {
    await ui(async function () {
      await Promise.all(this.querySelector('.chat-window').getAnimations().map(animation => animation.finished));
    });
    await page.screenshot({ path: 'test-results/side-chat-' + name + '.png', scale: 'css' });
  }
  assert.deepEqual(await ui(function () {
    return [...this.querySelectorAll('.quick-tools button')].map(button => button.textContent);
  }), ['写批注', '分组', '问 Agent']);
  await press('问 Agent');
  let panel = await extensionView(url);
  await until(() => panel.evaluate(() => !document.querySelector('#empty').hidden &&
    document.querySelector('#effort-name').textContent === '· 高'), '未显示本机的思考级别');
  assert.deepEqual(await page.locator('main').boundingBox(), box);
  assert.equal(await page.locator('iframe').count(), 0, '对话框应位于封闭的 shadow root');
  await preview('floating');
  await panel.type('question', '确认一下结算条件');
  await press('问 Agent');
  await closed();
  await press('问 Agent');
  panel = await extensionView(url);
  await until(() => panel.evaluate(() => document.querySelector('#question').value === '确认一下结算条件'), '丢失草稿');

  // The frame URL alone is public, but does not grant access to this tab.
  await page.evaluate(url => {
    const copy = document.createElement('iframe');
    copy.src = url;
    copy.onload = () => copy.contentWindow.postMessage({ key: 'not-the-owned-frame' }, '*');
    document.body.append(copy);
  }, url);
  const copy = page.frameLocator('body > iframe');
  await copy.locator('#error').filter({ hasText: '连接中断' }).waitFor({ timeout: 3000 });
  assert.equal(await copy.locator('#question').inputValue(), '');
  assert.equal(await copy.locator('#project option, .choice').count(), 0);
  await page.locator('body > iframe').evaluate(frame => frame.remove());
  await panel.press('#send');
  await until(() => panel.evaluate(() => !!document.querySelector('.assistant strong')), '网页自建框架挤掉了原对话');
  await page.setViewportSize({ width: 375, height: 667 });
  await preview('mobile');
  assert.ok(await ui(function () {
    const box = this.querySelector('.chat-window').getBoundingClientRect();
    const bar = this.querySelector('.quick-tools').getBoundingClientRect();
    return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom < bar.top;
  }), '窄屏对话应在可视区域内，且不遮挡快捷入口');
  await panel.press('#question');
  await page.keyboard.press('Escape');
  await closed();
  await page.setViewportSize({ width: 1120, height: 840 });
  await (await popup()).click('track');
  await press('问 Agent', '.launcher button');
  panel = await extensionView(url);
  await until(() => panel.evaluate(() => !!document.querySelector('.assistant strong')), '加入页面后原对话丢失');
  await preview('toolbar');
  await panel.press('#minimize');
  await closed();
});

test('Side Chat 浮窗：拖动标题、从边角调整大小、放大还原并保留草稿', { skip: !nativeSupported }, async t => {
  const { page, worker, base, chat, enable, press, extensionView, until, ui, popup } = await workspace(t, { nativeChat: true });
  chat.install(new URL(worker.url()).host);
  await page.goto(base + '/orders');
  await enable();
  const id = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  const url = new URL('side-chat.html?tab=' + id, worker.url()).href;
  let panel;
  async function open(selector) {
    await press('问 Agent', selector);
    panel = await extensionView(url);
    await until(() => panel.evaluate(() => document.querySelectorAll('.resize').length === 8), '未加载浮窗控件');
    await ui(async function () {
      await Promise.all(this.querySelector('.chat-window').getAnimations().map(animation => animation.finished));
    });
  }
  const box = () => ui(function () {
    const { x, y, width, height } = this.querySelector('.chat-window').getBoundingClientRect();
    return { x, y, width, height };
  });
  async function drag(selector, dx, dy) {
    const { x, y } = await box();
    const [cx, cy] = await panel.evaluate(selector => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return [rect.left + rect.width / 2, rect.top + rect.height / 2];
    }, selector);
    await page.mouse.move(x + 1 + cx, y + 1 + cy);
    await page.mouse.down();
    await page.mouse.move(x + 1 + cx + dx, y + 1 + cy + dy, { steps: 6 });
    await page.mouse.up();
  }
  await open();
  await panel.type('question', '保留这段草稿');
  const initial = await box();
  await drag('#title', -290, -60);
  const moved = await box();
  assert.deepEqual(moved, { ...initial, x: initial.x - 290, y: initial.y - 60 });
  assert.ok(!await panel.evaluate(() => document.querySelector('#menu').matches(':popover-open')));
  await panel.press('#switch');
  assert.ok(await panel.evaluate(() => document.querySelector('#menu').matches(':popover-open')));
  await panel.press('#switch');
  await drag('[data-edge=nw]', -70, -50);
  await drag('[data-edge=se]', 110, -80);
  const adjusted = await box();
  assert.deepEqual(adjusted, { x: moved.x - 70, y: moved.y - 50, width: moved.width + 180, height: moved.height - 30 });
  await panel.press('#maximize');
  await until(async () => (await box()).width > 1000, '未放大浮窗');
  assert.equal(await panel.evaluate(() => document.querySelector('#maximize').title), '还原窗口');
  await panel.screenshot(new URL('../test-results/side-chat-expanded.png', import.meta.url));
  await panel.press('#maximize');
  await until(async () => (await box()).width === adjusted.width, '未还原浮窗');
  assert.deepEqual(await box(), adjusted);
  await panel.press('#minimize');
  await until(() => !page.frames().some(f => f.url() === url), '未收起浮窗');
  await open();
  assert.deepEqual(await box(), adjusted);
  assert.equal(await panel.evaluate(() => document.querySelector('#question').value), '保留这段草稿');
  await page.setViewportSize({ width: 375, height: 480 });
  await until(async () => (await box()).width < 375, '窄屏浮窗超出窗口');
  const small = await box();
  assert.ok(small.x >= 0 && small.y >= 0 && small.x + small.width <= 375 && small.y + small.height <= 480);
  await page.setViewportSize({ width: 1120, height: 840 });
  await until(async () => (await box()).width === adjusted.width, '屏幕变宽后未恢复大小');
  await panel.press('#minimize');
  await (await popup()).click('track');
  await open('.launcher button');
  const tracked = await box();
  await drag('#move', 60, 75);
  assert.deepEqual(await box(), { ...tracked, x: tracked.x + 60, y: tracked.y + 75 });
  await drag('[data-edge=e]', -350, 0);
  assert.equal((await box()).width, 320, '右边缘缩小到最小宽度时应停止');
  await drag('[data-edge=s]', 0, -320);
  const compact = await box();
  assert.equal(compact.height, 360);
  await panel.screenshot(new URL('../test-results/side-chat-compact.png', import.meta.url));
  const handle = page.frames().find(frame => frame.url() === url).locator('#move');
  await handle.dblclick();
  await until(async () => (await box()).width > 1000, '双击未放大');
  await handle.dblclick();
  await until(async () => (await box()).width === compact.width, '双击未还原');
  assert.deepEqual(await box(), compact);
});

test('Side Chat 对话导航：悬停预览、定位问题、搜索回答，切换对话清空索引', { skip: !nativeSupported }, async t => {
  const { page, worker, base, chat, enable, press, until, extensionView } = await workspace(t, { nativeChat: true });
  chat.install(new URL(worker.url()).host);
  await page.goto(base + '/orders');
  await enable();
  await press('问 Agent');
  const id = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  const url = new URL('side-chat.html?tab=' + id, worker.url()).href;
  const panel = await extensionView(url);
  const frame = page.frames().find(f => f.url() === url);
  const wait = (check, reason) => until(() => panel.evaluate(check), reason);
  await selectText(page, 'h1');
  await press('询问 Agent');
  await wait(() => !!document.querySelector('#references .excerpt'), '没有添加引用');
  const questions = ['退款由谁审核？', '已入账订单还能退款吗？', '需要同步哪些状态？', '展示迁移流程',
    '如何避免重复扣款？', '按订单还是按支付单对账？', '哪些订单需要人工复核？', '给我一个验收清单',
    '列出退款失败的情形', '原路退款有时限吗？', '余额不足时怎么处理？', '能分批退款吗？', '如何处理并发？',
    '梳理一下流程', '怎样核对金额？', '跨月退款怎么记账？', '谁可以撤销申请？', '校验规则有哪些？',
    '待办会通知谁？', '多币种怎么处理？', '总结一下', '还有哪些风险？'];
  for (const [i, text] of questions.entries()) {
    await panel.type('question', text);
    await panel.press('#send');
    await until(() => panel.evaluate(n => document.querySelectorAll('.assistant').length === n &&
      document.querySelector('#progress').hidden, i + 1), '未完成问答');
  }
  await panel.type('question', '未发送的问题');
  await wait(() => !!document.querySelector('#turn-marks button:last-child[aria-current]'), '未跟随到最新一轮');
  assert.equal(await frame.locator('#turn-marks button').count(), questions.length);
  await panel.screenshot(new URL('../test-results/side-chat-timeline.png', import.meta.url));
  await wait(() => Number(document.querySelector('#turns-before').textContent) > 0, '长对话未显示前面的提问数');
  await panel.evaluate(() => { document.querySelector('#turn-marks').scrollTop = 16; });
  await wait(() => Number(document.querySelector('#turns-after').textContent) > 0, '未显示后面的提问数');
  const mark = frame.locator('#turn-marks button').nth(3);
  await mark.hover();
  await wait(() => !document.querySelector('#turn-popup').hidden, '悬停时没有显示预览');
  const preview = frame.locator('#turn-list .selected');
  assert.match(await preview.innerText(), /展示迁移流程.*DTS/s);
  await panel.screenshot(new URL('../test-results/side-chat-history.png', import.meta.url));
  await preview.click();
  await wait(() => document.querySelector('#turn-marks button:nth-child(4)').hasAttribute('aria-current'), '未定位到第四轮');
  assert.ok(await panel.evaluate(() => document.querySelector('#turn-popup').hidden));
  await panel.press('#find-turn');
  await panel.type('turn-query', 'ckAFka');
  assert.equal(await frame.locator('#turn-list button').count(), 1);
  assert.equal(await frame.locator('#turn-list mark').innerText(), 'CKafka');
  await panel.screenshot(new URL('../test-results/side-chat-find.png', import.meta.url));
  await page.keyboard.press('Enter');
  await wait(() => document.querySelector('#turn-popup').hidden, '选择搜索结果后未关闭');
  assert.ok(await panel.evaluate(() => {
    const box = document.querySelector('.assistant pre').getBoundingClientRect();
    const scroll = document.querySelector('#scroll').getBoundingClientRect();
    const [range] = CSS.highlights.get('turn-hit');
    return range.toString() === 'CKafka' && box.top >= scroll.top && box.top < scroll.top + 25;
  }));
  await panel.press('#find-turn');
  await panel.type('turn-query', '订单原型');
  assert.match(await preview.innerText(), /引用：订单原型/);
  await page.keyboard.press('Enter');
  assert.ok(await panel.evaluate(() => document.querySelector('.user details[open] .excerpt') &&
    [...CSS.highlights.get('turn-hit')][0].toString() === '订单原型'));
  await panel.press('#find-turn');
  await panel.type('turn-query', '无关的词');
  assert.match(await frame.locator('#turn-list').innerText(), /没有找到/);
  await panel.type('turn-query', '需要');
  await page.keyboard.press('ArrowDown');
  assert.equal(await preview.getAttribute('data-turn'), '6');
  await page.keyboard.press('Escape');
  assert.ok(await panel.evaluate(() => document.querySelector('#turn-popup').hidden &&
    document.querySelector('#question').value === '未发送的问题'));
  await page.setViewportSize({ width: 375, height: 465 });
  await frame.locator('#turn-marks button').last().click();
  await wait(() => !!document.querySelector('#turn-marks button:last-child[aria-current]'), '点击刻度未跳转');
  await panel.press('#find-turn');
  await panel.type('turn-query', '人工复核');
  await panel.screenshot(new URL('../test-results/side-chat-history-small.png', import.meta.url));
  await panel.press('#new');
  await wait(() => document.querySelector('#history').hidden && !document.querySelector('#turn-marks button'), '新对话残留旧导航');
});

test('Side Chat：划词打开标签页专属浮窗，跨段引用、切换对话、收起后恢复草稿', async t => {
  const { page, worker, base, site, enable, quickEntry, ui, press, show, until, extensionView, popup, readStorage } = await workspace(t);
  site.requirements = '<!doctype html><html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="frame-src \'none\'">' +
    `<title>订单规则</title><p id="first">已结算订单不允许退款。</p>
    <p id="second">退款到账后通知客户。</p><p id="third">结算以财务入账为准。</p>`;
  await page.goto(base + '/requirements');
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  await selectText(page, '#first');
  assert.ok(!await ui(function () { return this.querySelector('.quote-actions'); }));
  await page.evaluate(() => getSelection().removeAllRanges());
  await enable();
  await quickEntry();
  const url = new URL('side-chat.html?tab=' + tabId, worker.url()).href;
  await selectText(page, '#first');
  assert.equal(await page.evaluate(() => getSelection().toString()), '已结算订单不允许退款。');
  await press('询问 Agent');
  let panel = await extensionView(url);
  const quotes = () => panel.evaluate(() => [...document.querySelectorAll('#references .excerpt')].map(el => el.textContent));
  await until(async () => (await quotes()).length, '未显示第一次划词');
  assert.deepEqual(await quotes(), ['已结算订单不允许退款。']);
  assert.ok(await panel.evaluate(() => !document.querySelector('#setup').hidden && document.querySelector('#send').disabled));
  await panel.type('question', '这里有冲突吗？');
  await selectText(page, '#second');
  await press('询问 Agent');
  await until(async () => (await quotes()).length === 2, '第二处划词没有继续当前对话');
  await selectText(page, '#third');
  await press('选择对话');
  await press('＋ 新建对话', '.quote-menu button');
  await until(async () => (await quotes())[0] === '结算以财务入账为准。', '未新建独立对话');
  assert.equal(await panel.evaluate(() => document.querySelector('#question').value), '');
  await selectText(page, '#third');
  await press('选择对话');
  await press('已结算订单不允许退款。', '.quote-menu button');
  await until(async () => (await quotes()).length === 3, '未引用到指定对话');
  assert.equal(await panel.evaluate(() => document.querySelector('#question').value), '这里有冲突吗？');
  await panel.press('#minimize');
  await until(() => !page.frames().some(f => f.url().includes('side-chat.html')), '没有收起对话');
  await page.reload();
  await quickEntry();
  const tool = await popup();
  await tool.click('side-chat');
  panel = await extensionView(url);
  await until(async () => (await quotes()).length === 3, '收起面板、刷新后丢失引用');
  assert.ok(await panel.evaluate(() => document.querySelector('#question').value === '这里有冲突吗？' &&
    document.querySelectorAll('.choice').length === 2));
  assert.ok(!JSON.stringify(await readStorage()).includes('这里有冲突吗？'));
  assert.deepEqual(exportBackup(await readStorage()).pages, []);
  await selectText(page, '#first');
  await press('写批注', '.quote-actions button');
  await show('已结算订单不允许退款。');
  await show('新批注');
  await page.close();
  await until(() => worker.evaluate(async key => !(await chrome.storage.session.get(key))[key],
    'side-chat:' + tabId), '关闭标签页未清除草稿');
});

test('Side Chat：区分通信接口不可用和未安装，安装后自动连接并保留草稿', { skip: !nativeSupported }, async t => {
  const { page, worker, base, chat, enable, popup, extensionView, until } = await workspace(t, { nativeChat: true });
  await page.goto(base + '/orders');
  await enable();
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  const id = new URL(worker.url()).host;
  const native = await worker.evaluateHandle(() => chrome.runtime.connectNative);
  await worker.evaluate(() => { chrome.runtime.connectNative = undefined; });
  await (await popup()).click('side-chat');
  const panel = await extensionView(new URL('side-chat.html?tab=' + tabId, worker.url()).href);
  await until(() => panel.evaluate(() => document.querySelector('#connection')?.innerText.includes('重新加载')),
    '通信接口不可用时应提示重载扩展');
  assert.ok(await panel.evaluate(() => document.querySelector('#copy').hidden && !document.querySelector('#error').innerText));
  await panel.type('question', '你能连 MCP 吗？');
  await worker.evaluate(fn => { chrome.runtime.connectNative = fn; }, native);
  await panel.press('#connect');
  await until(() => panel.evaluate(() => !document.querySelector('#copy').hidden &&
    document.querySelector('#connection').innerText.includes('首次使用')), '缺少本机程序时应显示安装操作');
  await panel.screenshot(new URL('../test-results/side-chat-setup.png', import.meta.url));
  assert.equal(await panel.evaluate(() => document.querySelector('#install').textContent), 'node chat/install.mjs ' + id);
  await panel.press('#install-help summary');
  await panel.press('#chromium');
  // Don't overwrite the user's clipboard.
  await panel.evaluate(() => { navigator.clipboard.writeText = async text => { window.copied = text; }; });
  await panel.press('#copy');
  assert.equal(await panel.evaluate(() => window.copied), 'node chat/install.mjs --chromium ' + id);
  chat.install(id, []);
  await panel.evaluate(() => window.dispatchEvent(new Event('focus')));
  await until(() => panel.evaluate(() => document.querySelector('#setup').hidden && !document.querySelector('#send').disabled),
    '返回浮窗没有自动连接');
  assert.equal(await panel.evaluate(() => document.querySelector('#question').value), '你能连 MCP 吗？');
  assert.deepEqual(await chat.calls(), [], '连接成功不能代替用户发送草稿');
  assert.deepEqual(await chat.workspaces(), [], '只连接和编辑草稿不应创建临时目录');
  assert.deepEqual(await panel.evaluate(() => [...document.querySelector('#project').options].map(o => o.text)),
    ['无项目', '＋ 添加本地项目…']);
  await panel.screenshot(new URL('../test-results/side-chat-temporary.png', import.meta.url));
  await panel.press('#send');
  await until(() => panel.evaluate(() => !!document.querySelector('.assistant strong')), '未注册项目时无法问答');
  const [cwd] = await chat.workspaces();
  const calls = (await readFile(join(cwd, 'calls.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(calls.find(call => call.method === 'thread/start').params.cwd, cwd);
  await panel.press('#minimize');
  await until(() => !page.frames().some(f => f.url().includes('side-chat.html')), '没有收起对话');
  await page.reload();
  await (await popup()).click('side-chat');
  const reopened = await extensionView(new URL('side-chat.html?tab=' + tabId, worker.url()).href);
  await until(() => reopened.evaluate(() => !!document.querySelector('.assistant strong')), '刷新后无项目对话消失');
  assert.deepEqual(await chat.workspaces(), [cwd], '收起浮窗、刷新网页应保留原目录');
  await page.close();
  await until(async () => !(await chat.workspaces()).length, '关闭标签页未清理临时目录');
});

test('Side Chat 思考级别：模型菜单内选择、恢复默认、切换模型和对话', { skip: !nativeSupported }, async t => {
  const { page, worker, base, chat, enable, popup, extensionView, until } = await workspace(t, { nativeChat: true });
  chat.install(new URL(worker.url()).host);
  await page.goto(base + '/orders');
  await enable();
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  await (await popup()).click('side-chat');
  const panel = await extensionView(new URL('side-chat.html?tab=' + tabId, worker.url()).href);
  const wait = (check, reason) => until(() => panel.evaluate(check), reason);
  const open = async () => {
    await panel.press('#agent');
    await wait(() => !document.querySelector('#effort-row').hidden, '模型列表未显示思考级别');
  };
  await wait(() => document.querySelector('#model-name').textContent === 'Large · Other CLI' &&
    document.querySelector('#effort-name').textContent === '· 高', '打开后未显示本机模型和级别');
  assert.deepEqual(await chat.workspaces(), [], '只显示模型和级别不应创建工作目录');
  assert.equal(await panel.evaluate(() => document.querySelector('#agent').title), '选择模型：Large · Other CLI · 思考级别：高');
  await panel.select('project', '0');
  await open();
  assert.equal(await panel.evaluate(() => document.querySelector('#effort-value').innerText), '高');
  assert.doesNotMatch(await panel.evaluate(() => document.querySelector('#models').textContent), /默认/);
  await panel.press('#effort-toggle');
  assert.deepEqual(await panel.evaluate(() => [...document.querySelectorAll('[data-effort]')].map(b => b.dataset.effort)),
    ['low', 'high']);
  await panel.press('[data-effort=low]');
  await wait(() => document.querySelector('#effort-name').innerText === '· 低', '未设置默认模型的思考级别');
  await open();
  await panel.press('#model-options button');
  await wait(() => document.querySelector('#model-name').innerText === 'Fast' &&
    document.querySelector('#effort-name').innerText === '· 中', '换模型后没有显示新模型的思考级别');
  await open();
  await panel.screenshot(new URL('../test-results/side-chat-model-effort.png', import.meta.url));
  await panel.press('#effort-toggle');
  assert.equal(await panel.evaluate(() => document.querySelector('#effort-options [aria-pressed=true]').dataset.effort), 'medium');
  await panel.screenshot(new URL('../test-results/side-chat-efforts.png', import.meta.url));
  await panel.press('#back-models');
  await panel.press('#effort-toggle');
  await panel.press('[data-effort=xhigh]');
  await wait(() => document.querySelector('#effort-name').innerText === '· 超高', '没有显示选择的级别');
  await panel.type('question', '用所选级别回答');
  await panel.press('#send');
  await wait(() => !!document.querySelector('.assistant strong'), '选择思考级别后无法提问');
  const turn = (await chat.calls()).find(c => c.method === 'turn/start').params;
  assert.deepEqual([turn.model, turn.effort], ['fast', 'xhigh']);
  await panel.press('#new');
  await wait(() => document.querySelector('#effort-name').innerText === '· 高', '新对话没有恢复本机的思考级别');
  await panel.press('#switch');
  await panel.press('.choice button');
  await wait(() => document.querySelector('#effort-name').innerText === '· 超高', '切回对话后思考级别消失');
  await open();
  await panel.press('#effort-toggle');
  await panel.press('[data-effort=medium]');
  await wait(() => document.querySelector('#effort-name').innerText === '· 中', '切回模型原有级别后未显示具体档位');
});

test('Side Chat 图片：粘贴预览、移除、草稿恢复，Codex 图文和 Grok 纯图片', { skip: !nativeSupported }, async t => {
  const { page, worker, base, chat, enable, press, extensionView, until, readStorage } = await workspace(t, { nativeChat: true });
  await chat.addGrok();
  chat.install(new URL(worker.url()).host);
  await page.goto(base + '/orders');
  const screenshot = (await page.screenshot({ clip: { x: 76, y: 96, width: 260, height: 160 } })).toString('base64');
  await enable();
  await press('问 Agent');
  const id = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  const url = new URL('side-chat.html?tab=' + id, worker.url()).href;
  let panel = await extensionView(url);
  const wait = (check, reason) => until(() => panel.evaluate(check), reason);
  const paste = data => panel.evaluate(async data => {
    const clipboardData = new DataTransfer();
    const blob = await (await fetch(data)).blob();
    clipboardData.items.add(new File([blob], '截图.png', { type: 'image/png' }));
    const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData });
    return !document.querySelector('#question').dispatchEvent(paste);
  }, data);
  const shot = 'data:image/png;base64,' + screenshot;
  const ready = () => wait(() => document.querySelector('#draft-images img')?.naturalWidth &&
    !document.querySelector('#send').disabled, '未生成待发送图片');
  await panel.select('project', '0');
  await wait(() => !document.querySelector('#add-image').hidden, '本机连接未声明图片能力');
  assert.ok(await paste(shot));
  await ready();
  const first = await panel.evaluate(() => document.querySelector('#draft-images img').src);
  await panel.press('#draft-images .photo');
  await wait(() => document.querySelector('#image-view[open] img')?.naturalWidth, '未打开图片预览');
  await page.keyboard.press('Escape');
  await panel.press('#draft-images .remove-photo');
  await wait(() => !document.querySelector('#draft-images img') && document.querySelector('#send').disabled, '移除后仍可空发');
  await paste('data:image/png;base64,YmFk');
  await wait(() => document.querySelector('#error').textContent.includes('无法处理图片'), '未提示图片损坏');
  const file = { name: '截图.png', mimeType: 'image/png', buffer: Buffer.from(screenshot, 'base64') };
  const picker = page.frames().find(frame => frame.url() === url).locator('#image-files');
  await picker.setInputFiles(Array(5).fill(file));
  await wait(() => document.querySelector('#error').innerText.includes('最多发送 4 张'), '未限制图片数量');
  await paste(shot);
  await ready();
  await panel.type('question', '截图里的退款按钮什么时候可用？');
  await panel.press('#minimize');
  await until(() => !page.frames().some(frame => frame.url() === url), '未收起');
  await press('问 Agent');
  panel = await extensionView(url);
  await ready();
  await panel.screenshot(new URL('../test-results/side-chat-images.png', import.meta.url));
  assert.equal((await chat.calls()).filter(c => c.method === 'turn/start').length, 0);
  await panel.press('#agent');
  await panel.press('#model-options button[title=fast]');
  await wait(() => document.querySelector('#send').disabled && document.querySelector('#image-status').innerText.includes('不支持图片'),
    '文字模型未阻止提交图片');
  await panel.press('#agent');
  await panel.press('#default-model');
  await ready();
  await panel.press('#send');
  await wait(() => document.querySelector('.assistant strong') && document.querySelector('.user img')?.naturalWidth &&
    !document.querySelector('#draft-images img'), '图片未出现在已发送的问题中');
  const { input } = (await chat.calls()).find(c => c.method === 'turn/start').params;
  assert.equal(input[0].text, '截图里的退款按钮什么时候可用？');
  assert.ok(input.length === 2 && input[1].type === 'image' && input[1].url === first);
  await panel.screenshot(new URL('../test-results/side-chat-images-sent.png', import.meta.url));
  // Exceed the old 512 KiB native frame limit with real, non-compressible pixels.
  const noise = await panel.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 920;
    const ctx = canvas.getContext('2d');
    const pixels = ctx.createImageData(canvas.width, canvas.height);
    for (let i = 0; i < pixels.data.length; i += 65536) crypto.getRandomValues(pixels.data.subarray(i, i + 65536));
    ctx.putImageData(pixels, 0, 0);
    return canvas.toDataURL();
  });
  await paste(noise);
  await ready();
  await paste(shot);
  await wait(() => document.querySelectorAll('#draft-images img[src]').length === 2, '未保留两张图');
  await panel.press('#agent');
  await panel.press('[data-provider=grok]');
  await panel.press('#model-options button[title=grok]');
  await wait(() => document.querySelector('#model-name').innerText === 'Grok 4.7' &&
    document.querySelectorAll('#draft-images img[src]').length === 2, '切换 CLI 丢失图片');
  await panel.press('#send');
  await wait(() => document.querySelector('.assistant')?.innerText.includes('Grok：'), 'Grok 未收到纯图片');
  const prompt = (await chat.grokCalls()).find(c => c.method === 'session/prompt').params.prompt;
  assert.equal(prompt.length, 2);
  assert.ok(prompt[0].data.length > 512 * 1024 && prompt.every(item => item.type === 'image'));
  assert.equal(prompt[0].mimeType, 'image/jpeg');
  assert.equal(prompt[1].mimeType, 'image/png');
  assert.ok('data:image/png;base64,' + prompt[1].data === first);
  assert.ok(!JSON.stringify(await readStorage()).includes(first), '聊天图片不应进入本地长期存储');
});

test('Side Chat 当前页面：按需读取动态文字，按网址记住开关，关闭后仍能划词', { skip: !nativeSupported }, async t => {
  const { page, worker, base, site, chat, enable, press, extensionView, until, quickEntry } = await workspace(t, { nativeChat: true });
  chat.install(new URL(worker.url()).host);
  site.source = fixture('订单规则', `<p id="quote">退货流程</p><h2>费用</h2><p id="price">旧金额</p>
    <textarea>私密备注</textarea><input value="私密账号"><div contenteditable>私密草稿</div>
    <p hidden>私密字段</p><span style="display:none">私密标签</span><h2>例外</h2><p>特殊情况</p>`);
  const url = base + '/orders?private=not-for-agent';
  await page.goto(url + '&t=1798682624223');
  await enable('site');
  const id = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  let panel;
  const enabled = () => panel.evaluate(() => document.querySelector('#page-context').dataset.scope === 'current');
  async function open() {
    await quickEntry();
    await press('问 Agent');
    panel = await extensionView(new URL('side-chat.html?tab=' + id, worker.url()).href);
    await until(() => panel.evaluate(() => !document.querySelector('#page-context').hidden), '未显示页面开关');
  }
  async function ask(text) {
    const count = await panel.evaluate(() => document.querySelectorAll('.assistant').length);
    await panel.type('question', text);
    await panel.press('#send');
    await until(() => panel.evaluate(n => document.querySelectorAll('.assistant').length > n &&
      document.querySelector('#progress').hidden, count), '未完成问答');
    return (await chat.calls()).at(-1);
  }
  await open();
  assert.equal(await enabled(), true);
  assert.match(await panel.evaluate(() => document.querySelector('#page-context').title), /订单规则/);
  await panel.select('project', '0');
  await ask('普通问题');
  const calls = await chat.calls();
  assert.equal(calls.find(c => c.method === 'thread/start').params.dynamicTools[0].name, 'read_current_page');
  assert.doesNotMatch(JSON.stringify(calls), /旧金额|退货流程|not-for-agent/);
  await page.locator('#price').evaluate(p => p.textContent = '运费为 123 元');
  const result = await ask('读取当前页面');
  assert.match(result.result.contentItems[0].text, /运费为 123 元/);
  assert.doesNotMatch(result.result.contentItems[0].text, /私密|not-for-agent|旧金额/);
  assert.match(await panel.evaluate(() => document.querySelector('.notice').innerText), /已读取当前页面/);
  const section = await ask('读取当前页面{"section":"费用","query":"运费"}');
  assert.match(section.result.contentItems[0].text, /运费为 123 元/);
  assert.doesNotMatch(section.result.contentItems[0].text, /特殊情况|退货流程/);
  await panel.press('#page-context');
  assert.ok(await panel.evaluate(() => document.querySelector('#scope-options [data-scope=group]').disabled &&
    document.querySelector('#scope-options [data-scope=selected]').disabled));
  await panel.press('#scope-options [data-scope=none]');
  await until(async () => !await enabled(), '未关闭页面读取');
  assert.equal((await ask('读取当前页面')).result.success, false);
  await page.goto(url + '#version-history');
  await open();
  assert.equal(await enabled(), false);
  await selectText(page, '#quote');
  await press('询问 Agent');
  await until(() => panel.evaluate(() => !!document.querySelector('#references .ref')), '关闭后不能引用');
  await ask('说明一下');
  const input = (await chat.calls()).findLast(c => c.method === 'turn/start').params.input[0].text;
  assert.match(input, /退货流程/);
  assert.doesNotMatch(input, /旧金额/);
  await panel.press('#page-context');
  await panel.press('#scope-options [data-scope=current]');
  await page.locator('main').evaluate(main => main.append('长文'.repeat(4500) + '全文末尾'));
  const first = JSON.parse((await ask('读取当前页面')).result.contentItems[0].text);
  assert.equal(first.text.length, 8000);
  const second = JSON.parse((await ask('读取当前页面' + JSON.stringify({ offset: first.nextOffset }))).result.contentItems[0].text);
  assert.equal(second.nextOffset, null);
  assert.match(second.text, /全文末尾$/);
  await panel.press('#page-context');
  await panel.press('#scope-options [data-scope=none]');
  await until(async () => !await enabled(), '未恢复关闭状态');
  await page.goto(base + '/other');
  await open();
  assert.equal(await enabled(), true);
});

test('Side Chat 本组页面：两种 CLI 按需读取，指定范围隔离同组页面和刷新后的文档', { skip: !nativeSupported }, async t => {
  const { page, worker, browser, base, chat, show, press, extensionView, until, ui } = await workspace(t, { nativeChat: true });
  await chat.addGrok();
  chat.install(new URL(worker.url()).host);
  const registry = blankRegistry();
  const records = { registry };
  const group = chooseProject(registry, { projectName: '退款改版' });
  const [orders, doc, closed] = addGroupPages(registry, group.id, [
    { url: base + '/orders?private=hidden', title: '订单详情' },
    { url: base + '/requirements', title: '退款需求说明', role: 'document' },
    { url: base + '/reconcile.html', title: '对账原型' }
  ], records);
  const other = chooseProject(registry, { projectName: '另一组' });
  const [outside] = addGroupPages(registry, other.id, [{ url: base + '/rules', title: '其他分组的机密' }], records);
  await worker.evaluate(records => chrome.storage.local.set(records), records);
  const target = await browser.newPage();
  await target.goto(doc.url);
  await page.bringToFront();
  await page.goto(orders.url);
  await show('退款改版');
  await press('问 Agent', '.chat-trigger');
  const id = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  const url = new URL('side-chat.html?tab=' + id, worker.url()).href;
  let panel = await extensionView(url);
  const wait = (check, reason) => until(() => panel.evaluate(check), reason);
  async function ask(args) {
    const before = await panel.evaluate(() => document.querySelectorAll('.assistant').length);
    await panel.type('question', '读取当前页面' + JSON.stringify(args));
    await panel.press('#send');
    await until(() => panel.evaluate(n => document.querySelectorAll('.assistant').length > n &&
      document.querySelector('#progress').hidden, before), '未收到页面工具结果');
    return panel.evaluate(() => document.querySelector('.assistant:last-child .note').innerText);
  }
  await panel.select('project', '0');
  await panel.type('question', '结合需求说明，退款前要核对哪些条件？');
  await panel.press('#page-context');
  await wait(() => !document.querySelector('#scope-options [data-scope=group]').disabled, '未发现同组的后台文档');
  assert.equal(await panel.evaluate(() => document.querySelector('#group-count').textContent), '可读 2 / 3 页');
  await panel.screenshot(new URL('../test-results/side-chat-scope.png', import.meta.url));
  await panel.press('#scope-options [data-scope=selected]');
  await panel.press('#page-options input[value="' + doc.pageId + '"]');
  await panel.screenshot(new URL('../test-results/side-chat-select.png', import.meta.url));
  await page.keyboard.press('Escape');
  assert.equal(await panel.evaluate(() => document.querySelector('#question').value), '结合需求说明，退款前要核对哪些条件？');
  assert.match(await ask({ pageId: doc.pageId }), /只允许读取当前页面/);
  await panel.press('#page-context');
  await panel.press('#scope-options [data-scope=group]');
  const directory = await ask({ listPages: true });
  assert.match(directory, /退款需求说明/);
  assert.match(directory, /订单详情/);
  assert.doesNotMatch(directory, /财务入账|机密|对账原型|private|http:/);
  assert.equal(JSON.parse((await chat.calls()).at(-1).result.contentItems[0].text).pages[1].document, true);
  assert.match(await ask({ pageId: outside.pageId }), /不在本轮授权/);
  assert.match(await ask({ pageId: closed.pageId }), /不在本轮授权/);
  assert.equal(browser.pages().length, 2);
  await target.locator('main').evaluate(main => main.append('审核前须复核金额'));
  assert.match(await ask({ pageId: doc.pageId, query: '复核' }), /审核前须复核金额/);
  assert.ok(await panel.evaluate(() => document.querySelector('#messages').innerText.includes('已读取《退款需求说明》')));
  await panel.press('#page-context');
  await panel.press('#scope-options [data-scope=selected]');
  await panel.press('#page-options input');
  await panel.press('#apply-pages');
  assert.doesNotMatch(await ask({ listPages: true }), /订单详情/);
  assert.match(await ask({}), /不在本轮授权/);
  assert.match(await ask({ pageId: orders.pageId }), /不在本轮授权/);
  await panel.press('#agent');
  await panel.press('[data-provider=grok]');
  await wait(() => document.querySelector('#model-options button[title=fast]')?.textContent === 'Grok Fast', '未显示 Grok');
  await panel.press('#model-options button[title=fast]');
  await wait(() => document.querySelector('#model-name').textContent === 'Grok Fast', '未选择 Grok');
  assert.match(await ask({ listPages: true }), /退款需求说明/);
  assert.match(await ask({ pageId: doc.pageId }), /财务入账/);
  await worker.evaluate(url => chrome.storage.local.set({ ['chat-page:' + url]: false }), doc.url);
  assert.match(await ask({ pageId: doc.pageId }), /已关闭读取/);
  await worker.evaluate(url => chrome.storage.local.remove('chat-page:' + url), doc.url);
  await target.reload();
  assert.match(await ask({ pageId: doc.pageId }), /页面已关闭、刷新或切换分组|页面未就绪/);
  await panel.press('#page-context');
  await panel.press('#scope-options [data-scope=selected]');
  const opened = browser.waitForEvent('page');
  await panel.press('#page-options button');
  const extra = await opened;
  await extra.waitForURL(closed.url);
  const session = await browser.newCDPSession(extra);
  await until(() => ui(function () {
    return this.querySelector('.group-trigger')?.textContent === '退款改版';
  }, null, session), '新开的标签页未切到本组');
  await page.bringToFront();
  await panel.press('#refresh-pages');
  await wait(() => !document.querySelector('#refresh-pages').disabled, '页面列表未更新');
  assert.equal(await panel.evaluate(() => document.querySelectorAll('#page-options input:enabled').length), 3,
    await panel.evaluate(() => document.querySelector('#page-options').innerText));
  await panel.press('#page-options input[value="' + closed.pageId + '"]');
  await panel.press('#apply-pages');
  assert.match(await ask({ pageId: closed.pageId }), /对账原型/);
  await page.reload();
  await show('退款改版');
  await press('问 Agent', '.chat-trigger');
  panel = await extensionView(url);
  await wait(() => document.querySelector('#page-context').dataset.scope === 'current', '刷新后继承了扩大范围的授权');
});

test('Side Chat 代码块：迁移流程保留缩进，长行只在块内滚动', { skip: !nativeSupported }, async t => {
  const { page, worker, base, chat, enable, press, extensionView, until } = await workspace(t, { nativeChat: true });
  chat.install(new URL(worker.url()).host);
  await page.goto(base + '/orders');
  await enable();
  await press('问 Agent');
  const id = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  const panel = await extensionView(new URL('side-chat.html?tab=' + id, worker.url()).href);
  await panel.type('question', '展示迁移流程');
  await panel.press('#send');
  await until(() => panel.evaluate(() => !!document.querySelector('.assistant strong')), '未收到完整流程');
  const flow = await panel.evaluate(() => document.querySelector('.assistant pre > code')?.textContent);
  assert.equal(flow, '订单系统 V1（旧系统）\n    ↓\nDTS（采集数据库变更）\n    ↓\nCKafka（暂存、传递数据）\n    ↓\n迁移服务（清洗、转换数据）\n    ↓\n订单系统 V2（新系统）');
  assert.doesNotMatch(await panel.evaluate(() => document.querySelector('.assistant').textContent), /```/);
  await panel.screenshot(new URL('../test-results/side-chat-code.png', import.meta.url));
  assert.ok(await panel.evaluate(() => {
    const pre = document.querySelector('.assistant pre');
    const code = pre.querySelector('code');
    if (getComputedStyle(code).whiteSpace !== 'pre') return false;
    code.append('x'.repeat(100));
    const scroll = document.querySelector('#scroll');
    return pre.scrollWidth > pre.clientWidth && scroll.scrollWidth === scroll.clientWidth;
  }));
});

test('Side Chat 仅 Grok：不沿用失效的 Codex 授权，单 CLI 可直接提问', { skip: !nativeSupported }, async t => {
  const { page, worker, base, chat, enable, popup, extensionView, until } = await workspace(t, { nativeChat: true });
  await chat.addGrok({ only: true });
  chat.install(new URL(worker.url()).host, []);
  const url = base + '/orders';
  await worker.evaluate(data => chrome.storage.local.set(data), {
    ['chat-settings:' + url]: { model: 'fast', permission: 'auto' }
  });
  await page.goto(url);
  await enable('site');
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  async function open() {
    await (await popup()).click('side-chat');
    return extensionView(new URL('side-chat.html?tab=' + tabId, worker.url()).href);
  }
  let panel = await open();
  await until(() => panel.evaluate(() => document.querySelector('#settings-note').innerText.includes('CLI 不可用')), '没有提示旧 CLI 缺失');
  await panel.type('question', '旧问题');
  assert.ok(await panel.evaluate(() => document.querySelector('#send').disabled &&
    document.querySelector('[data-mode=read-only]').getAttribute('aria-pressed') === 'true'));
  await panel.press('#agent');
  await panel.press('#default-model');
  await until(() => panel.evaluate(() => !document.querySelector('#send').disabled), '明确选择 Grok 后仍然无法发送');
  await page.goto(base + '/other');
  panel = await open();
  await until(() => panel.evaluate(() => document.querySelector('#model-name').textContent === 'Grok 4.7'), '没有读取 Grok 配置');
  await panel.press('#agent');
  assert.ok(await panel.evaluate(() => document.querySelector('#providers').hidden &&
    !document.querySelector('#models').innerText.includes('Codex')));
  await panel.press('#default-model');
  await panel.type('question', '直接提问');
  await panel.press('#send');
  await until(() => panel.evaluate(() => document.querySelector('.assistant')?.innerText.includes('grok · high')), '仅 Grok 环境未回答');
  assert.equal((await chat.grokCalls()).filter(c => c.method === 'session/prompt').length, 1);
  await panel.type('question', '读取当前页面');
  await panel.press('#send');
  await until(() => panel.evaluate(() => document.querySelector('.assistant:last-child')?.innerText.includes('订单原型')),
    'Grok 未能在只读模式下读取页面目录');
  assert.doesNotMatch(await panel.evaluate(() => document.querySelector('.assistant:last-child').innerText), /已结算/);
  await panel.press('#page-context');
  await panel.press('#scope-options [data-scope=none]');
  await panel.type('question', '读取当前页面');
  await panel.press('#send');
  await until(() => panel.evaluate(() => document.querySelector('.assistant:last-child')?.innerText.includes('未授权')),
    'Grok 未遵守本轮读取开关');
});

test('Side Chat Grok：权限拒绝后中断时保留具体原因，手动停止仍单独提示', { skip: !nativeSupported }, async t => {
  const { page, worker, base, chat, enable, press, extensionView, until } = await workspace(t, { nativeChat: true });
  await chat.addGrok({ only: true });
  chat.install(new URL(worker.url()).host);
  await page.goto(base + '/orders');
  await enable();
  await press('问 Agent');
  const id = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  const url = new URL('side-chat.html?tab=' + id, worker.url()).href;
  let panel = await extensionView(url);
  await panel.type('question', '查询项目');
  await panel.press('#send');
  const denied = () => panel.evaluate(() => document.querySelector('#progress').hidden &&
    document.querySelector('.denial')?.textContent);
  await until(denied, '权限拒绝后未显示原因');
  assert.match(await denied(), /只读模式.*python3.*额外授权.*新建对话.*请求批准/s);
  assert.doesNotMatch(await panel.evaluate(() => document.querySelector('#messages').innerText), /已停止生成|private-arg/);
  await panel.screenshot(new URL('../test-results/side-chat-denial.png', import.meta.url));
  await panel.press('#minimize');
  await until(() => !page.frames().some(frame => frame.url() === url), '未收起对话');
  await press('问 Agent');
  panel = await extensionView(url);
  await until(denied, '收起再打开后丢失拒绝原因');
  await panel.type('question', '等待');
  await panel.press('#send');
  await panel.press('#send.stop');
  await until(() => panel.evaluate(() => document.querySelector('#messages > :last-child').textContent === '已停止生成'),
    '手动停止不应沿用上次的权限拒绝');
});

test('Side Chat Grok 代理：恢复模型卡住时可切换，跨页面记住，已开始的对话不中断', { skip: !nativeSupported }, async t => {
  const { browser, page, worker, base, chat, enable, popup, extensionView, until } = await workspace(t, { nativeChat: true });
  await chat.addGrok();
  chat.install(new URL(worker.url()).host);
  const url = base + '/orders';
  const marker = join(chat.home, 'require-proxy');
  await writeFile(marker, '');
  await worker.evaluate(data => chrome.storage.local.set(data), {
    ['chat-settings:' + url]: { provider: 'grok', model: 'fast', effort: 'low', project: chat.projects[0] }
  });
  await page.goto(url);
  await enable('site');
  async function open() {
    await (await popup()).click('side-chat');
    const id = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
    return extensionView(new URL('side-chat.html?tab=' + id, worker.url()).href);
  }
  const panel = await open();
  await until(() => panel.evaluate(() => document.querySelector('#settings-note').textContent.includes('正在恢复')), '未开始恢复');
  await panel.press('#agent');
  assert.ok(await panel.evaluate(() => document.querySelector('#grok-proxy').getAttribute('aria-checked') === 'false' &&
    document.querySelector('#proxy-address').textContent === '127.0.0.1:7890'));
  await panel.press('#grok-proxy');
  await until(() => panel.evaluate(() => document.querySelector('#model-name').textContent === 'Grok Fast' &&
    document.querySelector('#effort-name').textContent === '· 低'), '代理未重试恢复原模型');
  await panel.screenshot(new URL('../test-results/side-chat-grok-proxy.png', import.meta.url));
  await panel.press('#model-options [aria-pressed=true]');
  async function ask(text) {
    await panel.type('question', text);
    await panel.press('#send');
    await until(() => panel.evaluate(() => document.querySelector('.assistant') &&
      !document.querySelector('#agent').disabled), '代理对话未完成');
  }
  await ask('开始对话');
  const next = await browser.newPage();
  await next.goto(base + '/another');
  const other = await open();
  await other.press('#agent');
  assert.ok(await other.evaluate(() => document.querySelector('#grok-proxy').hidden));
  await other.press('[data-provider=grok]');
  await until(() => other.evaluate(() => document.querySelector('#grok-proxy').getAttribute('aria-checked') === 'true' &&
    document.querySelector('#model-options button')), '新标签页未沿用本机代理');
  await other.press('#grok-proxy');
  await until(() => other.evaluate(() => document.querySelector('#grok-proxy').getAttribute('aria-checked') === 'false' &&
    document.querySelector('#model-status').textContent.includes('正在读取')), '关闭代理后未重新读取模型');
  await next.close();
  await ask('继续原对话');
  await rm(marker);
  await panel.press('#new');
  await ask('不使用代理');
  const calls = await chat.grokCalls();
  const turns = calls.filter(c => c.method === 'session/prompt');
  assert.deepEqual(turns.map(c => c.proxy), [true, true, false]);
  assert.equal(turns[0].sessionId, turns[1].sessionId);
  assert.equal(calls[0].proxy, false);
});

test('Side Chat 多 CLI：模型分组、切换保留原对话、按网址恢复 Grok 和权限', { skip: !nativeSupported }, async t => {
  const { browser, page, worker, base, chat, enable, popup, extensionView, until, readStorage } =
    await workspace(t, { nativeChat: true });
  await chat.addGrok();
  const id = new URL(worker.url()).host;
  chat.install(id);
  const url = base + '/orders';
  const first = await browser.newPage();
  async function open(target) {
    await target.goto(url);
    if (target === first) await enable();
    await (await popup()).click('side-chat');
    const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
    return extensionView(new URL('side-chat.html?tab=' + tabId, worker.url()).href);
  }
  let panel = await open(first);
  const wait = (check, reason) => until(() => panel.evaluate(check), reason);
  await panel.select('project', '0');
  await panel.press('#agent');
  await panel.press('#model-options button[title=fast]');
  await panel.press('#permission');
  await panel.press('[data-mode=auto]');
  await panel.type('question', '仅发给 Codex');
  await panel.press('#send');
  await wait(() => !!document.querySelector('.assistant strong'), 'Codex 未完成回答');
  await panel.type('question', '下一条草稿');
  assert.equal((await readStorage())['chat-settings:' + url].provider, 'codex');
  await panel.press('#agent');
  await panel.press('[data-provider=grok]');
  await wait(() => document.querySelector('#model-options button[title=fast]')?.textContent === 'Grok Fast', '列表未按 CLI 隔离');
  await panel.screenshot(new URL('../test-results/side-chat-providers.png', import.meta.url));
  await panel.press('#model-options button[title=fast]');
  await wait(() => document.querySelector('#model-name').textContent === 'Grok Fast', '未切到 Grok');
  assert.ok(await panel.evaluate(() => document.querySelector('#question').value === '下一条草稿' &&
    !document.querySelector('#messages').childElementCount && document.querySelector('#project').value === '0' &&
    document.querySelector('[data-mode=read-only]').getAttribute('aria-pressed') === 'true' &&
    document.querySelector('[data-mode=full]').hidden));
  await panel.press('#agent');
  await panel.press('#effort-toggle');
  await panel.press('[data-effort=low]');
  await panel.press('#permission');
  await panel.press('[data-mode=ask]');
  await panel.press('#send');
  await wait(() => document.querySelector('.assistant')?.textContent.includes('fast · low'), 'Grok 未使用所选模型和级别');
  assert.ok(await panel.evaluate(() => document.querySelector('.assistant h2').textContent === 'Grok Build' &&
    document.querySelector('[data-mode=auto]').disabled && document.querySelector('#retention').textContent.includes('输入历史')));
  await panel.screenshot(new URL('../test-results/side-chat-grok.png', import.meta.url));
  const prompts = (await chat.grokCalls()).filter(c => c.method === 'session/prompt');
  assert.deepEqual(prompts.map(c => c.params.prompt[0].text), ['下一条草稿']);
  assert.deepEqual((await readStorage())['chat-settings:' + url],
    { provider: 'grok', project: chat.projects[0], model: 'fast', effort: 'low', permission: 'ask' });
  await panel.press('#switch');
  await panel.press('.choice button');
  await wait(() => document.querySelector('.assistant h2')?.textContent === 'Codex', '原对话丢失');
  assert.ok(await panel.evaluate(() => document.querySelector('#messages').textContent.includes('仅发给 Codex') &&
    document.querySelector('[data-mode=auto]').getAttribute('aria-pressed') === 'true'));
  await first.close();
  panel = await open(page);
  await wait(() => document.querySelector('#model-name').textContent === 'Grok Fast' &&
    document.querySelector('#effort-name').textContent === '· 低', '未按网址恢复 Grok');
  assert.ok(await panel.evaluate(() => document.querySelector('#project').value === '0' &&
    document.querySelector('[data-mode=ask]').getAttribute('aria-pressed') === 'true' &&
    !document.querySelector('#messages').childElementCount));
});

test('Side Chat 页面偏好：按网址恢复项目、模型、思考级别和自动审核，不恢复对话', { skip: !nativeSupported }, async t => {
  const { browser, page, worker, base, chat, enable, popup, extensionView, until, readStorage } =
    await workspace(t, { nativeChat: true });
  const id = new URL(worker.url()).host;
  chat.install(id);
  const url = base + '/orders?team=1#/detail';
  const first = await browser.newPage();
  await first.goto(url);
  await enable('site');
  async function open() {
    await (await popup()).click('side-chat');
    const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
    const panel = await extensionView(new URL('side-chat.html?tab=' + tabId, worker.url()).href);
    await until(() => panel.evaluate(() => !document.querySelector('#agent').disabled &&
      document.querySelector('#model-name').textContent !== 'Codex'), '未恢复页面设置');
    return panel;
  }
  const settings = panel => panel.evaluate(() => [
    document.querySelector('#project').selectedOptions[0].textContent,
    document.querySelector('#model-name').textContent, document.querySelector('#effort-name').textContent,
    document.querySelector('#permissions [aria-pressed=true]').dataset.mode
  ]);
  let panel = await open();
  await panel.select('project', '0');
  await panel.press('#agent');
  await panel.press('#model-options button[title=fast]');
  await panel.press('#agent');
  await panel.press('#effort-toggle');
  await panel.press('[data-effort=xhigh]');
  await panel.press('#permission');
  await panel.press('[data-mode=auto]');
  await panel.type('question', '仅保留在此标签页的草稿');
  assert.deepEqual(await settings(panel), ['订单服务', 'Fast', '· 超高', 'auto']);
  const storage = await readStorage();
  assert.deepEqual(storage['chat-settings:' + url], {
    project: chat.projects[0], model: 'fast', effort: 'xhigh', permission: 'auto'
  });
  assert.ok(!JSON.stringify(exportBackup(storage)).includes(chat.projects[0]));
  await first.close();
  chat.install(id, [chat.projects[1], chat.projects[0]]);
  await page.goto(url);
  panel = await open();
  assert.deepEqual(await settings(panel), ['订单服务', 'Fast', '· 超高', 'auto']);
  assert.equal(await panel.evaluate(() => document.querySelector('#question').value), '');
  await panel.type('question', '直接使用记住的参数');
  await panel.press('#send');
  await until(() => panel.evaluate(() => !!document.querySelector('.assistant strong')), '恢复后未打开菜单就无法发送');
  const log = await chat.calls();
  const thread = log.find(c => c.method === 'thread/start').params;
  const turn = log.find(c => c.method === 'turn/start').params;
  assert.deepEqual([thread.cwd, thread.sandbox, thread.approvalsReviewer, turn.model, turn.effort],
    [chat.projects[0], 'workspace-write', 'auto_review', 'fast', 'xhigh']);
  for (const address of [base + '/orders?team=2#/detail', base + '/orders?team=1#/other']) {
    await page.goto(address);
    assert.deepEqual(await settings(await open()), ['无项目', 'Large · Other CLI', '· 高', 'read-only']);
  }
  for (const [route, saved, model, effort, note] of [
    ['default', { effort: 'low', permission: 'full' }, 'Large · Other CLI', '· 低', ''],
    ['retired', { model: 'retired', effort: 'high' }, 'Large · Other CLI', '· 高', '模型不可用'],
    ['removed-level', { model: 'fast', effort: 'retired' }, 'Fast', '· 中', '不再支持']
  ]) {
    const address = base + '/orders#/' + route;
    await worker.evaluate(data => chrome.storage.local.set(data), { ['chat-settings:' + address]: saved });
    await page.goto(address);
    panel = await open();
    assert.deepEqual(await settings(panel), ['无项目', model, effort, 'read-only']);
    assert.ok((await panel.evaluate(() => document.querySelector('#settings-note').textContent)).includes(note));
  }
});

test('Side Chat 页面偏好：无项目时可单独记住权限，改回只读或开启完全访问后不再沿用', { skip: !nativeSupported }, async t => {
  const { browser, page, worker, base, chat, enable, popup, extensionView, until, readStorage } =
    await workspace(t, { nativeChat: true });
  chat.install(new URL(worker.url()).host);
  const url = base + '/orders';
  const key = 'chat-settings:' + url;
  const first = await browser.newPage();
  const mode = panel => panel.evaluate(() => document.querySelector('#permissions [aria-pressed=true]').dataset.mode);
  async function open(target) {
    await target.goto(url);
    if (target === first) await enable();
    await (await popup()).click('side-chat');
    const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
    const panel = await extensionView(new URL('side-chat.html?tab=' + tabId, worker.url()).href);
    await until(() => panel.evaluate(() => !document.querySelector('#permission').hidden &&
      !document.querySelector('#permission').disabled), '未完成权限恢复');
    return panel;
  }
  async function choose(panel, name) {
    await panel.press('#permission');
    await panel.press('[data-mode="' + name + '"]');
    if (name === 'full') await panel.press('#enable-full');
    await until(async () => await mode(panel) === name, '未切换权限：' + name);
  }
  let panel = await open(first);
  await choose(panel, 'ask');
  assert.deepEqual((await readStorage())[key], { permission: 'ask' });
  await first.close();
  const next = await browser.newPage();
  panel = await open(next);
  assert.equal(await mode(panel), 'ask');
  await choose(panel, 'read-only');
  assert.ok(!(key in await readStorage()));
  await choose(panel, 'auto');
  await choose(panel, 'full');
  assert.ok(!(key in await readStorage()));
  await panel.press('#agent');
  await panel.press('#model-options button[title=fast]');
  await until(async () => (await readStorage())[key]?.model === 'fast', '未保存模型');
  assert.deepEqual((await readStorage())[key], { model: 'fast' });
  await next.close();
  panel = await open(page);
  assert.equal(await mode(panel), 'read-only');
  await panel.press('#permission');
  await panel.press('[data-mode=full]');
  assert.ok(await panel.evaluate(() => document.querySelector('#full-access').open));
});

test('Side Chat 页面偏好：系统选择的目录仅凭本机授权恢复，失效后提示重选', { skip: !nativeSupported }, async t => {
  const { browser, page, worker, base, chat, enable, popup, extensionView, until, readStorage } =
    await workspace(t, { nativeChat: true });
  const id = new URL(worker.url()).host;
  chat.install(id, []);
  await chat.simulatePicker(chat.projects[0]);
  const url = base + '/orders';
  const first = await browser.newPage();
  async function open(target) {
    await target.goto(url);
    if (target === first) await enable();
    await (await popup()).click('side-chat');
    const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
    const panel = await extensionView(new URL('side-chat.html?tab=' + tabId, worker.url()).href);
    await until(() => panel.evaluate(() => !document.querySelector('#project-label').hidden &&
      !document.querySelector('#project').disabled), '未完成目录恢复');
    return panel;
  }
  const key = 'chat-settings:' + url;
  let panel = await open(first);
  // The OS chooser only opens on a trusted change event.
  await panel.evaluate(() => {
    const project = document.querySelector('#project');
    project.size = 2;
    project.focus();
  });
  await first.keyboard.press('ArrowDown');
  await until(() => panel.evaluate(() => {
    const error = document.querySelector('#error').textContent;
    if (error) throw new Error(error);
    return document.querySelector('#project').value === '0';
  }), '未选中本地项目');
  await panel.press('#permission');
  await panel.press('[data-mode=ask]');
  await until(async () => (await readStorage())[key]?.permission === 'ask', '未保存目录的权限设置');
  const saved = (await readStorage())[key];
  assert.deepEqual(Object.keys(saved).sort(), ['grant', 'permission']);
  const next = await browser.newPage();
  await first.close();
  panel = await open(next);
  assert.equal(await panel.evaluate(() => document.querySelector('#project').selectedOptions[0].title), chat.projects[0]);
  assert.equal(await panel.evaluate(() => document.querySelector('#permissions [aria-pressed=true]').dataset.mode), 'ask');
  await next.close();
  await rm(chat.projects[0], { recursive: true });
  panel = await open(page);
  await panel.type('question', '先确认项目');
  assert.equal(await panel.evaluate(() => document.querySelector('#permissions [aria-pressed=true]').dataset.mode), 'read-only');
  assert.match(await panel.evaluate(() => document.querySelector('#settings-note').innerText), /重新选择项目/);
  assert.ok(await panel.evaluate(() => document.querySelector('#send').disabled));
  await panel.screenshot(new URL('../test-results/side-chat-missing-project.png', import.meta.url));
  await panel.select('project', '-1');
  await until(() => panel.evaluate(() => !document.querySelector('#send').disabled), '未恢复发送');
  assert.ok(!(key in await readStorage()));
});

test('Side Chat 权限：按对话切换、人工确认、自动审核和完全访问二次确认', { skip: !nativeSupported }, async t => {
  const { page, worker, base, chat, enable, popup, extensionView, until } = await workspace(t, { nativeChat: true });
  chat.install(new URL(worker.url()).host);
  await page.goto(base + '/orders');
  await enable();
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  await (await popup()).click('side-chat');
  const panel = await extensionView(new URL('side-chat.html?tab=' + tabId, worker.url()).href);
  const wait = (check, reason) => until(() => panel.evaluate(check), reason);
  const mode = () => panel.evaluate(() => document.querySelector('#permissions [aria-pressed=true]')?.dataset.mode);
  const choose = async name => {
    await panel.press('#permission');
    await panel.press('[data-mode="' + name + '"]');
  };
  async function ask(text) {
    await panel.type('question', text);
    await panel.press('#send');
  }
  await wait(() => document.querySelector('#permission')?.hidden === false, '没有显示权限入口');
  assert.equal(await mode(), 'read-only');
  await panel.press('#permission');
  await panel.screenshot(new URL('../test-results/side-chat-permissions.png', import.meta.url));
  await panel.press('[data-mode="full"]');
  await wait(() => document.querySelector('#full-access').open, '完全访问没有二次确认');
  await panel.click('enable-full');
  assert.equal(await mode(), 'read-only', '模拟点击不能授权');
  await panel.press('#full-access [value=cancel]');
  assert.equal(await mode(), 'read-only');
  await choose('full');
  await panel.screenshot(new URL('../test-results/side-chat-full.png', import.meta.url));
  await panel.press('#enable-full');
  await wait(() => document.querySelector('#permission').classList.contains('full'), '没有完全访问警示');
  await panel.press('#new');
  await wait(() => document.querySelectorAll('.choice').length === 2, '复用了已授权的空对话');
  assert.equal(await mode(), 'read-only');
  await panel.select('project', '0');
  await choose('ask');
  await until(async () => await mode() === 'ask', '未选择请求批准');
  await ask('执行命令');
  await wait(() => !document.querySelector('#approval').hidden, '没有显示命令审批');
  assert.match(await panel.evaluate(() => document.querySelector('#details').textContent), /npm run check.*订单服务.*检查项目/s);
  await panel.screenshot(new URL('../test-results/side-chat-approval.png', import.meta.url));
  await choose('auto');
  await wait(() => !document.querySelector('#permission-note').hidden, '未提示本轮仍需人工审批');
  await panel.press('#allow');
  await wait(() => document.querySelector('#messages').innerText.includes('操作已批准。'), '命令审批未生效');
  await ask('写批注');
  await wait(() => document.querySelector('#messages').innerText.includes('已创建批注。'), '自动审核通过后未执行');
  assert.match(await panel.evaluate(() => document.querySelector('.notice').innerText), /Codex 已批准.*draftpins/);
  assert.equal(await panel.evaluate(() => document.querySelector('#approval').hidden), true);
  await panel.press('#switch');
  await panel.press('.choice button');
  await until(async () => await mode() === 'full', '切换对话时权限丢失');
  await panel.select('project', '0');
  await until(async () => await mode() === 'read-only', '改变工作目录时沿用了完全访问');
  await ask('执行命令');
  await wait(() => document.querySelector('#messages').innerText.includes('操作已拒绝。'), '同一项目的其他对话不应沿用授权');
  const starts = (await chat.calls()).filter(c => c.method === 'thread/start');
  assert.deepEqual(starts.map(c => c.params.sandbox), ['workspace-write', 'read-only']);
});

test('Side Chat：原生连接、临时线程、写入审批、并行对话、停止和关闭标签页', { skip: !nativeSupported }, async t => {
  const { page, browser, worker, base, site, chat, extensionView, until, enable, press, popup, readStorage } =
    await workspace(t, { nativeChat: true });
  chat.install(new URL(worker.url()).host);
  site.source = fixture('订单退款规则', `<p id="settle">已结算订单不允许退款。</p>
    <p id="refund">订单支付后 24 小时内可以申请退款。</p><p>这段内容不应发送。</p>`);
  await page.goto(base + '/orders?private=not-for-codex');
  await enable();
  await (await popup()).click('track');
  const current = () => worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  const tabId = await current();
  const panelFor = id => extensionView(new URL(`side-chat.html?tab=${id}`, worker.url()).href);
  await selectText(page, '#settle');
  await press('询问 Agent');
  let panel = await panelFor(tabId);
  const wait = (check, reason) => until(() => panel.evaluate(check), reason);
  await wait(() => document.querySelector('#agent')?.classList.contains('connected'), '未连接临时 Native Host');
  await selectText(page, '#refund');
  await press('询问 Agent');
  await wait(() => document.querySelectorAll('#references .ref').length === 2, '未显示两段原文');
  assert.equal(await panel.evaluate(() => document.querySelector('#project').value), '-1');
  assert.deepEqual(await chat.calls(), [], '划词不应自动启动 Codex');
  await panel.select('project', '1');
  await wait(() => document.querySelector('#project').value === '1' &&
    document.querySelector('#model-name').textContent === 'configured' &&
    document.querySelector('#effort-name').textContent === '· 高', '未显示项目配置中未列入菜单的模型和级别');
  await panel.press('#agent');
  await wait(() => document.querySelectorAll('#model-options button').length === 2, '模型列表未按项目分页读取');
  assert.deepEqual(await panel.evaluate(() => [...document.querySelectorAll('#model-options button')].map(b => b.textContent)),
    ['Fast', 'Large · Other CLI']);
  assert.match(await panel.evaluate(() => document.querySelector('#effort-value').textContent), /^高/);
  assert.ok(!(await chat.calls(1)).some(call => call.method === 'thread/start'), '查看模型不能创建对话');
  await panel.screenshot(new URL('../test-results/side-chat-models.png', import.meta.url));
  await panel.press('#model-options button:last-child');
  await wait(() => document.querySelector('#model-name').textContent === 'Large · Other CLI', '没有选中模型');
  async function ask(text) {
    await panel.type('question', text);
    await panel.press('#send');
  }
  await ask('这两条退款规则有冲突吗？');
  await wait(() => document.querySelector('.assistant strong')?.textContent === '不一定冲突。', '未渲染最终 Markdown');
  const calls = await chat.calls(1);
  const start = calls.find(call => call.method === 'thread/start').params;
  assert.equal(start.ephemeral, true);
  assert.equal(start.sandbox, 'read-only');
  assert.equal(start.config['mcp_servers.draftpins.default_tools_approval_mode'], 'writes');
  assert.equal(start.config['mcp_servers.draftpins.tools.create_text_comment.approval_mode'], 'prompt');
  const input = calls.find(call => call.method === 'turn/start').params.input[0].text;
  assert.match(input, /已结算订单不允许退款。.*24 小时内可以申请退款。/);
  assert.ok(input.includes(`"tabId":${tabId}`) && input.includes('"groupId":"personal"') && input.includes('"pageId"'));
  assert.doesNotMatch(input, /not-for-codex|这段内容不应发送/);
  await panel.screenshot(new URL('../test-results/side-chat.png', import.meta.url));
  await panel.press('#agent');
  await panel.press('#default-model');
  await wait(() => document.querySelector('#model-name').textContent === 'configured' &&
    document.querySelector('#effort-name').textContent === '· 中', '没有恢复对话实际使用的模型和思考级别');
  await ask('帮我写批注');
  await wait(() => !document.querySelector('#approval').hidden, '未显示写入审批');
  assert.match(await panel.evaluate(() => document.querySelector('#approval').innerText), /create_text_comment.*请确认结算的时间点/s);
  await panel.click('allow'); // A synthetic event must not grant permission.
  await panel.press('#decline');
  await wait(() => document.querySelector('#messages').innerText.includes('没有写入。'), '拒绝未生效');
  assert.match(await panel.evaluate(() => document.querySelector('.denial').innerText), /你已拒绝.*create_text_comment/);
  await ask('确认写批注');
  await wait(() => !document.querySelector('#approval').hidden, '授权没有逐次确认');
  await panel.press('#allow');
  await wait(() => document.querySelector('#messages').innerText.includes('已创建批注。'), '批准未生效');
  await panel.press('#agent');
  await wait(() => document.querySelector('#model-options button')?.textContent === 'Fast', '追问时无法换模型');
  await panel.press('#model-options button');
  await wait(() => document.querySelector('#model-name').textContent === 'Fast', '追问时模型没有切换');
  await ask('等一下');
  await wait(() => document.querySelector('#messages').innerText.includes('正在查证…'), '未收到增量输出');
  assert.ok(await panel.evaluate(() => document.querySelector('#agent').disabled), '回答中不应切换模型');
  await panel.click('new');
  await wait(() => !document.querySelector('#messages').children.length, '新对话继承了其他对话的记录');
  assert.equal(await panel.evaluate(() => document.querySelector('#project').value), '-1');
  await panel.select('project', '1');
  await ask('再问一个问题');
  await wait(() => !!document.querySelector('.assistant strong'), '另一个线程未独立回复');
  await panel.click('switch');
  await panel.press('.choice button');
  await wait(() => document.querySelector('#send').classList.contains('stop'), '未返回回答中的对话');
  await panel.press('#send');
  await wait(() => document.querySelector('.notice')?.textContent === '已停止生成', '中止任务失败');
  const turns = (await chat.calls(1)).filter(call => call.method === 'turn/start');
  assert.equal(turns.length, 5);
  assert.deepEqual(turns.map(call => call.params.model), ['other/large', 'configured', 'configured', 'fast', undefined],
    '切换模型应在当前线程生效，恢复项目默认值且不影响其他对话');
  assert.equal(turns[1].params.effort, 'medium', '切回 Codex 配置后，实际请求应与显示的级别一致');
  assert.equal(new Set(turns.slice(0, 4).map(call => call.params.threadId)).size, 1);
  assert.notEqual(turns[0].params.threadId, turns.at(-1).params.threadId);
  await panel.press('#minimize');
  await until(() => !page.frames().some(f => f.url().includes('side-chat.html')), '没有收起对话');
  const other = await browser.newPage();
  await other.goto(new URL(`side-chat.html?tab=${tabId}`, worker.url()).href);
  await other.waitForFunction(() => !!document.querySelector('#error').textContent, null, { timeout: 3000 });
  assert.equal(await other.locator('.choice, #project option, #messages > *').count(), 0, '普通标签页不能接管对话');
  await other.goto(page.url());
  await (await popup()).click('side-chat');
  const another = await panelFor(await current());
  await until(() => another.evaluate(() => document.querySelector('#empty')?.hidden === false), '同一网址的新标签页未独立');
  assert.equal(await another.evaluate(() => document.querySelectorAll('.choice').length), 1);
  await page.bringToFront();
  await page.reload();
  await (await popup()).click('side-chat');
  panel = await panelFor(tabId);
  await wait(() => document.querySelector('.notice')?.textContent === '已停止生成', '重开面板未保留对话');
  assert.equal(await panel.evaluate(() => document.querySelector('#model-name').textContent), 'Fast');
  await panel.click('switch');
  await panel.press('.choice.current .icon');
  await panel.click('end');
  await wait(() => document.querySelectorAll('.choice').length === 1, '没有结束选定对话');
  await until(async () => (await chat.calls(1)).some(call => call.method === 'thread/unsubscribe'), '未释放线程');
  assert.ok(!JSON.stringify(await readStorage()).includes('再问一个问题'));
  await page.close();
  await until(async () => (await chat.calls(1)).at(-1)?.method === 'exit', '关标签页后 Codex 未退出');
  assert.deepEqual(await chat.workspaces(), [], '仅使用本地项目不应创建临时目录');
});

test('文件网址未授权时，弹窗引导打开扩展详情', async t => {
  const { page, browser, popupUrl, downloads, popup } = await workspace(t);
  const file = join(downloads, 'orders.html');
  await writeFile(file, original);
  await page.goto(pathToFileURL(file).href);
  const settings = await browser.newPage();
  const details = 'chrome://extensions/?id=' + new URL(popupUrl).host;
  await settings.goto(details);
  await settings.locator('#allow-on-file-urls').click();
  await settings.close();
  await page.bringToFront();
  const tool = await popup(true);
  await tool.screenshot(new URL('../test-results/file-access.png', import.meta.url));
  assert.ok(await tool.evaluate(() => !document.querySelector('#file-access').hidden && document.querySelector('#page').hidden));
  const opened = browser.waitForEvent('page', { timeout: 3000 });
  await tool.click('file-settings');
  await (await opened).waitForURL(details, { timeout: 3000 });
});

test('本地 HTML：按文件启用，刷新恢复批注，修改后记录新版本', async t => {
  const { page, downloads, popup, quickEntry, press, show, expectAnnotatedPage, readStorage, until } = await workspace(t);
  const file = join(downloads, '订单 原型.html');
  const url = pathToFileURL(file).href;
  await writeFile(file, original);
  await page.goto(url + '#refund');
  const tool = await popup(true);
  await tool.screenshot(new URL('../test-results/local-file.png', import.meta.url));
  assert.equal(await tool.evaluate(() => document.querySelector('#page-meta').textContent), '本地 HTML · 订单 原型.html');
  assert.ok(await tool.evaluate(() => document.querySelector('#enable-site').hidden));
  await tool.click('enable-page');
  await quickEntry();
  await tool.evaluate(() => window.close());
  assert.deepEqual(exportBackup(await readStorage()).pages, []);
  await press('问 Agent');
  const chat = await until(() => page.frames().find(f => f.url().includes('side-chat.html')), '本地 HTML 未打开对话');
  await chat.locator('#setup-title').filter({ hasText: '连接本地 CLI' }).waitFor({ timeout: 3000 });
  await chat.locator('#minimize').click();
  await press('写批注');
  await show('点一下要批注的位置');
  await page.locator('#refund').click();
  await show('新批注');
  await page.keyboard.insertText('本地退款规则');
  await press('保存批注');
  await show('本地退款规则');
  await page.goto('about:blank');
  await page.goto(url);
  await expectAnnotatedPage();
  const scope = await popup();
  assert.ok(await scope.evaluate(() => document.querySelector('#pause-site').hidden &&
    document.querySelector('#expand-site').hidden));
  await scope.click('pause-options');
  await scope.click('pause-page');
  await until(() => scope.evaluate(() => !document.querySelector('#paused').hidden), '本地文件未停用');
  await scope.click('resume');
  await expectAnnotatedPage();
  await scope.evaluate(() => window.close());
  await writeFile(file, changed);
  await page.reload();
  await expectAnnotatedPage();
  await show('页面已更新');
  const backup = exportBackup(await readStorage());
  const [saved] = exportBackup(restoreBackup(backup)).pages;
  assert.equal(saved.url, url);
  assert.equal(saved.threads[0].records[0].body, '本地退款规则');
  assert.ok(saved.threads[0].attachmentId);
  assert.equal(saved.versions.length, 2);
  assert.match(saved.versions[1].html, /退款原因/);

  const other = join(downloads, '另一页.htm');
  await writeFile(other, original);
  await page.goto(pathToFileURL(other).href);
  const fresh = await popup();
  assert.ok(await fresh.evaluate(() => !document.querySelector('#enable-actions').hidden));
  assert.equal((await readStorage()).registry.routes.length, 1);
});

test('默认隐藏入口：启用本页只匹配当前路由，启用本站不自动建档', async t => {
  const { page, base, worker, popup, until, quickEntry, press, show, readStorage } = await workspace(t);
  async function inactive() {
    await until(() => worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const result = await chrome.tabs.sendMessage(tab.id, { type: 'workspace:agent-status', url: tab.url })
        .catch(() => null);
      return result?.inactive;
    }), '页面没有进入未启用状态');
    assert.equal(await page.locator('html > [popover]').count(), 0);
  }
  await page.goto(base + '/orders');
  await inactive();
  const tool = await popup();
  await tool.screenshot(new URL('../test-results/enable-entry.png', import.meta.url));
  assert.ok(await tool.evaluate(() => document.querySelector('#enabled-actions').hidden &&
    !document.querySelector('#enable-actions').hidden));
  await tool.click('enable-page');
  await quickEntry();
  await tool.evaluate(() => window.close());
  await page.reload();
  await quickEntry();
  await press('写批注');
  await show('点一下要批注的位置');
  await page.keyboard.press('Escape');
  await quickEntry();
  await page.evaluate(() => history.pushState({}, '', '#intro'));
  await quickEntry();
  await page.evaluate(() => history.pushState({}, '', '#/other'));
  await inactive();
  await page.evaluate(() => history.pushState({}, '', '?view=other'));
  await inactive();
  await page.goBack();
  await page.goBack();
  await quickEntry();
  const scope = await popup();
  await scope.click('pause-options');
  await scope.click('expand-site');
  await until(() => scope.evaluate(() => document.querySelector('#tracked').innerText.trim() === '本站已启用'), '未扩大到本站');
  await scope.evaluate(() => window.close());
  await page.goto(base + '/orders?view=other');
  await quickEntry();
  await page.goto(base.replace('127.0.0.1', 'localhost') + '/orders');
  await inactive();
  assert.deepEqual(exportBackup(await readStorage()).pages, []);
});

test('时间戳和目录锚点共用已有批注、截图和版本，兼容旧网址且不改写备份', async t => {
  const { page, base, worker, enable, press, show, readStorage, expectAnnotatedPage } = await workspace(t);
  const url = base + '/orders';
  const stamped = url + '?t=1798682624223';
  await page.goto(url + '#version-history');
  await enable();
  await press('写批注');
  await show('点一下要批注的位置');
  await page.locator('#refund').click();
  await show('新批注');
  await page.keyboard.insertText('保留原来的批注');
  await page.evaluate(() => history.replaceState({}, '', '?t=1798682624222'));
  await press('保存批注');
  await show('保留原来的批注');
  const before = exportBackup(await readStorage());
  assert.equal(before.pages[0].url, url);
  await page.goto(stamped);
  await expectAnnotatedPage();
  await press('本页批注 1', '.launcher button');
  await press('1', '.thread .num');
  await show('保留原来的批注');
  const saved = await readStorage();
  assert.deepEqual(exportBackup(saved).pages, before.pages);

  // Simulate an installation that originally enrolled the timestamped URL.
  saved.registry.routes[0].url = stamped;
  await worker.evaluate(registry => chrome.storage.local.set({ registry }), saved.registry);
  await page.goto(url + '#version-history');
  await expectAnnotatedPage();
  await page.goto(url + '?t=1798682624224');
  await expectAnnotatedPage();
  const restored = exportBackup(restoreBackup(exportBackup(await readStorage())));
  assert.deepEqual(restored.pages, [{ ...before.pages[0], url: stamped, lastThreadNumber: 1 }]);
  assert.deepEqual(restored.attachments, before.attachments);
});

test('停用批注：页面与网站独立生效，跨标签同步，恢复后保留批注和版本', async t => {
  const { page, browser, worker, base, site, popup, until, quickEntry, enable, press, show,
    readStorage, expectAnnotatedPage } = await workspace(t);
  const url = base + '/orders';
  const other = await browser.newPage();
  const unrelated = await browser.newPage();
  await unrelated.goto(base.replace('127.0.0.1', 'localhost') + '/orders');
  await enable();
  await unrelated.waitForSelector('html > [popover]:popover-open', { state: 'attached' });
  await other.goto(base + '/other');
  await page.bringToFront();
  await page.goto(url + '#intro');
  await enable('site');
  await other.waitForSelector('html > [popover]:popover-open', { state: 'attached' });
  await quickEntry();
  const paused = async target => {
    const address = target.url().split('#')[0];
    await until(() => worker.evaluate(async address => {
      const tab = (await chrome.tabs.query({})).find(item => item.url.split('#')[0] === address);
      const status = await chrome.tabs.sendMessage(tab.id, { type: 'workspace:agent-status', url: address })
        .catch(() => null);
      return status?.paused;
    }, address), '未停用：' + address);
    assert.equal(await target.locator('html > [popover]').count(), 0);
  };
  let tool = await popup();
  const pause = async scope => {
    await tool.click('pause-options');
    await tool.click('pause-' + scope);
    await until(() => tool.evaluate(() => !document.querySelector('#paused').hidden), '未显示停用状态');
  };
  const resume = async () => {
    await tool.click('resume');
    await until(() => tool.evaluate(() => !document.querySelector('#pause-options').hidden), '未恢复批注入口');
  };
  await pause('page');
  await paused(page);
  assert.ok(!(await readStorage()).registry?.routes.length, '停用不能自动保存页面');
  await tool.evaluate(() => window.close());
  await page.evaluate(() => history.pushState({}, '', '#/another'));
  await quickEntry();
  await page.goBack();
  await paused(page);
  await other.bringToFront();
  tool = await popup();
  await pause('site');
  await paused(other);
  await tool.screenshot(new URL('../test-results/paused-site.png', import.meta.url));
  assert.equal(await unrelated.locator('html > [popover]:popover-open').count(), 1);
  await resume();
  await other.waitForSelector('html > [popover]:popover-open', { state: 'attached' });
  await tool.evaluate(() => window.close());
  await page.bringToFront();
  await page.reload();
  await paused(page);
  tool = await popup();
  assert.equal(await tool.evaluate(() => document.querySelector('#paused').innerText.trim()), '本页已停用');
  await resume();
  await quickEntry();
  await tool.evaluate(() => window.close());
  await press('写批注');
  await show('点一下要批注的位置');
  await page.locator('#refund').click();
  await show('新批注');
  await page.keyboard.insertText('停用后保留此条。');
  await press('保存批注');
  await show('停用后保留此条。');
  const before = exportBackup(await readStorage());
  tool = await popup();
  await tool.click('pause-options');
  await tool.screenshot(new URL('../test-results/pause-menu.png', import.meta.url));
  await tool.click('pause-site');
  await paused(page);
  await paused(other);
  await tool.evaluate(() => window.close());
  await page.locator('#refund').click();
  assert.ok(await page.locator('#result').isVisible());
  site.source = changed;
  await page.reload();
  await paused(page);
  assert.deepEqual(exportBackup(await readStorage()).pages, before.pages);
  tool = await popup();
  await resume();
  await expectAnnotatedPage();
  await show('页面已更新');
  await until(() => tool.evaluate(() => document.querySelector('#page-version').innerText === '当前 V2'),
    '重新启用后未显示当前版本');
  await tool.click('open');
  await press('1', '.thread .num');
  await show('停用后保留此条。');
});

test('批注详情：已解决的跨版本对话、收起的操作菜单与窄屏回复', async t => {
  const { page, enable, base, site, worker, popup, press, show, ui, until } = await workspace(t);
  site.source = fixture('仪表管理 PRD', '<button id="split">按分摊明细逐户生成应收</button>');
  await page.goto(base + '/meter');
  await enable();
  const tool = await popup();
  await tool.evaluate(() => document.querySelector('#settings summary').click());
  await tool.select('project', '');
  await tool.type('project-name', '智能抄表及员工端小程序');
  await tool.type('title', '仪表管理 PRD');
  await tool.click('track');
  await press('写批注', '.launcher button');
  await show('点一下要批注的位置');
  await page.locator('#split').click();
  await press('Markdown 排版', '.composer button');
  await page.keyboard.insertText([
    '先充后用的公摊表，本期主费分摊后，两户应收和表上余额如下：', '',
    '| 项目 | 金额 |', '| --- | ---: |', '| 甲户应收 | 60 元 |', '| 乙户应收 | 40 元 |',
    '| **表上当前余额** | **50 元** |', '',
    '**需要确认：**这 50 元按什么规则冲抵两户应收？冲抵后，甲、乙各欠多少？'
  ].join('\n'));
  await press('保存批注');
  await show('表上当前余额');
  await press('引用回复');
  await page.keyboard.insertText('没有先充后用的公摊表，问题不成立');
  await press('发送');
  await show('问题不成立');
  await press('标记全部已解决');
  await show('重新打开');
  // Recreate a prior Agent review in this test's disposable Chromium profile.
  await worker.evaluate(async () => {
    const { registry } = await chrome.storage.local.get('registry');
    const key = 'page:' + registry.routes[0].id;
    const saved = (await chrome.storage.local.get(key))[key];
    const thread = saved.threads[0];
    const [first, reply] = thread.records;
    const time = minute => new Date(2026, 11, 15, 15, minute).toISOString();
    thread.number = registry.projects.find(p => p.id === thread.groupId).lastThreadNumber = 126;
    thread.pinColor = 'red';
    first.agentId = 'reviewer';
    first.at = reply.quote.at = time(30);
    reply.at = time(37);
    thread.resolution.at = time(39);
    await chrome.storage.local.set({ [key]: saved, registry });
  });
  site.source += '<p>分摊说明</p>';
  await page.reload();
  await show('页面已更新');
  await press('关闭版本提醒');
  await press('本页批注 1', '.launcher button');
  await show('没有未解决的批注。');
  await press('已解决', '.state-option');
  await press('126', '.thread .num');
  await show('当前 V2');
  await page.mouse.move(0, 0);
  const shot = async name => page.screenshot({
    path: 'test-results/' + name + '.png', scale: 'css',
    clip: await ui(function () { return this.querySelector('.drawer').getBoundingClientRect().toJSON(); })
  });
  await shot('thread-detail');
  assert.deepEqual(await ui(function () {
    const rows = [...this.querySelectorAll('.conversation>li')];
    return rows.map(row => [row.firstElementChild.querySelector('strong').textContent,
      row.firstElementChild.querySelector('button.link').textContent]);
  }), [['Agent', 'V1'], ['我', 'V1']]);
  assert.ok(await ui(function () {
    return !this.querySelector('.detail-menu:popover-open') && !!this.querySelector('.target-heading .reopen') &&
      this.querySelector('.conversation').nextElementSibling.querySelector('.resolved-log').innerText.includes('V1');
  }));
  await press('更多操作');
  await show('关联其他页面');
  await shot('thread-options');
  await page.keyboard.press('Escape');
  await press('重新打开');
  await show('标记全部已解决');
  await page.setViewportSize({ width: 360, height: 720 });
  await press('回复操作');
  await press('设为解决方案');
  await show('部分解决 · 1 条方案');
  await press('引用回复');
  await page.keyboard.insertText('复查草稿');
  await press('修改标注颜色');
  await press('紫色', '.pin-swatch');
  await until(() => ui(function () {
    return !!this.querySelector('.pin-swatch[data-color=purple][aria-pressed=true]');
  }), '未保存紫色');
  await shot('thread-narrow');
  assert.ok(await ui(function () {
    const content = this.querySelector('.thread-detail .content');
    return content.scrollWidth === content.clientWidth && !!this.querySelector('.quote-draft') &&
      this.querySelector('.reply-form textarea').value === '复查草稿';
  }));
});

test('Markdown 批注：预览、浮卡、方案、备份和离线评审单共用原文', async t => {
  const { page, enable, browser, site, base, ui, press, until, show, showCard, quickEntry, readStorage, copyPng, downloads } = await workspace(t);
  site.source = fixture('预付费设置', '<button id="balance">短信模版（只读）</button>');
  await page.goto(base + '/settings');
  await enable();
  await quickEntry();
  await press('写批注');
  await show('点一下要批注的位置');
  await page.locator('#balance').click();
  const shot = async (selector, name) => page.screenshot({
    path: fileURLToPath(new URL('../test-results/markdown-' + name + '.png', import.meta.url)), scale: 'css',
    clip: await ui(async function (s) {
      // The ResizeObserver schedules positioning on the following frame.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return this.querySelector(s).getBoundingClientRect().toJSON();
    }, selector)
  });
  await press('Markdown 排版', '.composer button');
  await press('插入表格', '.composer button');
  assert.match(await ui(function () { return this.querySelector('.composer textarea').value; }), /---:/);
  const body = [
    '### 短信里的「当前余额」取哪个值？', '',
    '> {当前余额} 取仪表当前余额，透支时显示为负数（如 -25.00）。', '',
    '假设某仪表当前存在以下账户数据：', '',
    '| 余额类型 | 金额 |', '| --- | ---: |', '| 账面当前余额 | 10.00 元 |',
    '| 待收款预扣金额 | 35.00 元 |', '| **可用余额** | **−25.00 元** |', '',
    '预扣款只扣减可用余额，因此在正式冲抵前，可能出现**账面当前余额仍为正数，但可用余额已为负数**的情况。', '',
    '**需要确认：** 余额预警及计划停表通知中的 `{当前余额}`，应统一采用哪种取值方式？', '',
    '- **可用余额：** 显示 −25.00 元。', '- **账面当前余额：** 显示 10.00 元。'
  ].join('\n');
  await page.keyboard.insertText(body);
  await shot('.composer', 'editor');
  await press('预览', '.composer button');
  assert.equal(await ui(function () { return this.querySelector('.format-preview td.right').textContent; }), '10.00 元');
  await press('保存批注');
  await until(() => ui(function () { return !!this.querySelector('.drawer .prose code'); }), '未显示格式化正文');
  assert.ok(await ui(function () {
    const variable = this.querySelector('.drawer .prose code');
    return variable.getClientRects().length === 1 && variable.getBoundingClientRect().height < 30;
  }), '余额变量不应拆成两行');
  await shot('.drawer', 'drawer');
  await press('关闭', '.drawer button');
  await press('批注 1', '.pin');
  await showCard(1);
  await shot('.thread-card', 'card');
  await press('展开全文');
  await until(() => ui(function () {
    return this.querySelector('.thread-card').offsetWidth === 760;
  }), '未展开宽版正文');
  await shot('.thread-card', 'expanded');
  await press('收起全文');
  await copyPng('markdown-share');
  await page.setViewportSize({ width: 360, height: 720 });
  await page.mouse.move(0, 0);
  await until(() => ui(function () {
    const card = this.querySelector('.thread-card');
    const amount = card.querySelector('td .amount');
    return card.clientWidth <= 336 && card.scrollWidth === card.clientWidth &&
      card.getBoundingClientRect().bottom < this.querySelector('.launcher').getBoundingClientRect().top &&
      amount.getClientRects().length === 1 && getComputedStyle(amount.parentElement).textAlign === 'right';
  }), '窄屏批注溢出或金额未对齐');
  await shot('.thread-card', 'narrow');
  await page.setViewportSize({ width: 1120, height: 840 });
  await until(() => ui(function () {
    return this.querySelector('.thread-card').getBoundingClientRect().left > this.querySelector('.pin').getBoundingClientRect().right;
  }), '浮卡未恢复到标记旁');
  await press('编辑批注', '.thread-card button');
  await page.keyboard.insertText('\n\n两者相差 **35.00 元**。');
  await shot('.thread-card', 'edit');
  await press('保存修改');
  await until(() => ui(function () { return this.querySelector('.thread-card .prose p:last-child strong')?.textContent === '35.00 元'; }), '未沿用 Markdown 格式');
  await press('Markdown 排版', '.thread-card .reply-form button');
  const example = '账面余额\n    ↓\n**可用余额** <img src=x>';
  await page.keyboard.insertText('**口径**尚未确定，保留 <img src=x> 字样。\n\n```text\n' + example + '\n```');
  await press('发送', '.thread-card .reply-form button');
  await press('设为解决方案', '.thread-card button');
  await show('已采纳');
  assert.equal(await ui(function () { return this.querySelector('.solutions .prose strong').textContent; }), '口径');
  assert.equal(await ui(function () { return this.querySelector('.solutions pre code').textContent; }), example);
  await copyPng('markdown-code', '复制整段对话');
  await press('＋ 添加解决方案', '.thread-card button');
  await press('Markdown 排版', '.resolution-form button');
  await page.keyboard.insertText('1. 保留 `{当前余额}` 变量。\n2. ~~删除变量~~');
  await press('保存方案', '.resolution-form button');
  await until(() => ui(function () { return !!this.querySelector('.solutions ol li del'); }), '未保存方案的排版');
  const plain = '# 旧格式 **原样** | 单位';
  await ui(function () { this.querySelector('.thread-card .reply-form textarea').focus(); });
  await page.keyboard.insertText(plain);
  await press('发送', '.thread-card .reply-form button');
  await show(plain);
  await press('关闭', '.thread-card button');
  const backup = exportBackup(restoreBackup(exportBackup(await readStorage())));
  const thread = backup.pages[0].threads[0];
  assert.equal(thread.records[0].body, body);
  assert.equal(thread.records[0].format, 'markdown');
  assert.equal(thread.records[0].edits[0].format, 'markdown');
  assert.equal(thread.solutions[0].format, 'markdown');
  assert.equal(thread.solutions[1].format, 'markdown');
  assert.equal(thread.records.at(-1).format, undefined);
  await press('本页批注 1');
  await press('全部', '.state-option');
  await shot('.drawer', 'export-menu');
  await press('选择模板并预览', '.report-actions button');
  assert.equal(await ui(function () {
    return this.querySelector('.report-preview > div').shadowRoot.querySelector('[aria-pressed=true]').innerText;
  }), '需求确认');
  await shot('.report-preview', 'templates');
  await page.keyboard.press('Escape');
  await press('导出评审单');
  const file = await until(async () => (await readdir(downloads)).find(name => name.endsWith('.html')), '未导出评审单');
  const report = await browser.newPage();
  await report.setContent(await readFile(join(downloads, file), 'utf8'));
  assert.equal(await report.locator('td.right strong').innerText(), '−25.00 元');
  assert.equal(await report.locator('article .prose img').count(), 0);
  assert.equal(await report.locator('article section > p.note').innerText(), plain);
  assert.equal(await report.locator('.solutions .prose ol li del').innerText(), '删除变量');
  assert.equal(await report.locator('.solutions pre code').textContent(), example);
  assert.match(await report.locator('.solutions').innerText(), /<img src=x>/);
  assert.equal(await report.locator('.subject span').first().innerText(), '短信里的「当前余额」取哪个值？');
  await report.locator('article > .prose').screenshot({ path: fileURLToPath(new URL('../test-results/markdown-report.png', import.meta.url)), scale: 'css' });
  await report.emulateMedia({ media: 'print' });
  await report.setViewportSize({ width: 780, height: 1100 });
  await report.screenshot({ path: fileURLToPath(new URL('../test-results/markdown-print.png', import.meta.url)), scale: 'css' });
  assert.equal(await report.locator('thead').evaluate(node => getComputedStyle(node).display), 'table-header-group');
  assert.equal(await report.locator('.prose .table-wrap').evaluate(node => node.scrollWidth > node.clientWidth), false);
});

test('导出模板：切换布局、选项和网址，预览与离线 HTML 保持相同范围', async t => {
  const { page, base, browser, worker, downloads, until } = await workspace(t);
  const at = '2026-12-14T08:00:00.000Z';
  const groupId = 'meters';
  const content = [
    ['关闭开关后，余额为 0 还会停表吗？', '否则余额为 0 直接停表', '```text\n实际结果：停表\n预期结果：不停表\n```'],
    ['0 天后 08:00 停表，22:00 触发时怎么办？', 'N=0 为当天'],
    ['22:00 触发的短信次日补发吗？', '默认开、08:00-20:00', '如果发前已充值，是否取消？'],
    ['短信里的「当前余额」取哪个值？', '{当前余额} 取仪表当前余额', '| 余额类型 | 金额 |\n| --- | ---: |\n| 账面当前余额 | 10.00 元 |\n| 待收款预扣金额 | 35.00 元 |\n| **可用余额** | **−25.00 元** |']
  ];
  const quote = (exact, section) => ({ kind: 'quote', exact, description: exact, documentContext: { section } });
  const stamp = { at, version: 1 };
  const threads = content.map(([heading, exact, body], i) => ({
    id: 'pin' + i, groupId, number: 128 + i, pinColor: 'purple',
    records: [{ ...stamp, kind: 'create', anchor: quote(exact, i < 2 ? '3.6 规则汇总' : '3.3 预付费设置'),
      format: 'markdown', body: '### ' + heading + (body ? '\n\n' + body : '') }]
  }));
  const linked = {
    groupId, id: 'linked', number: 132, locations: ['prd', 'form'].map(pageId => ({ ...stamp, pageId })),
    records: [{ ...stamp, kind: 'create', format: 'markdown', body: '## 停表整点范围\n### 复现步骤\n1. 打开选择器\n### 实际结果\n可选 24 点\n### 预期结果\n只提供 0～23 点' },
      { ...stamp, kind: 'add', body: '旧版纯文本 **原样** <script>', imageIds: ['reply'] }],
    solutions: [{ ...stamp, id: 'solution', body: '保存时校验整点范围' }], resolution: stamp
  };
  const pages = ['prd', 'form'].map((id, i) => ({
    id, title: i ? '设置原型' : '智能仪表预付费 PRD', url: base + '/' + id, groupIds: [groupId],
    versions: [{ number: 1, html: original, digest: 'original' }], visits: [{ at, to: 1 }],
    threads: [{ ...linked, attachmentId: id, positions: [{ ...stamp, anchor: quote(i ? '指定整点' : '停表时间', '延迟停表') }] },
      ...(i ? [] : threads)]
  }));
  const attachments = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    return Object.fromEntries(['prd', 'form', 'reply'].map((id, i) => {
      ctx.fillStyle = ['red', 'green', 'blue'][i];
      ctx.fillRect(0, 0, 100, 100);
      return [id, canvas.toDataURL('image/webp')];
    }));
  });
  const records = restoreBackup({ format: 'prototype-notes', schemaVersion: 2, pages, attachments,
    projects: [{ id: groupId, name: '智能抄表' }] });
  await worker.evaluate(data => chrome.storage.local.set(data), records);
  await page.goto(new URL('report-pages.html#prd:meters', worker.url()).href);
  await page.click('#preview');
  const preview = page.locator('.report-preview');
  await preview.waitFor({ timeout: 3000 });
  assert.equal(await preview.locator('.record').count(), 5);
  assert.doesNotMatch(await preview.locator('.report').textContent(), /设置原型/);
  await preview.locator('.close').click();
  await page.check('#all');
  await page.click('#preview');
  await preview.waitFor({ timeout: 3000 });
  const offline = await browser.newPage();
  await preview.locator('.directory summary').click();
  await preview.locator('nav a').last().click();
  assert.equal(await preview.locator('.record[open]').last().locator('.number').innerText(), '#132');
  assert.equal(new URL(page.url()).hash, '#prd:meters');
  await preview.locator('.directory summary').click();
  for (const name of ['完整批注', '需求确认', '问题清单', '缺陷报告', '评审结论']) {
    await preview.getByRole('button', { name, exact: true }).click();
    const ids = await preview.locator('.number').allTextContents();
    assert.equal(new Set(ids).size, 5);
    await preview.locator('.download').click();
    const html = await until(async () => {
      const file = (await readdir(downloads)).find(f => f.endsWith(name + '.html'));
      if (!file) return;
      const text = await readFile(join(downloads, file), 'utf8');
      if (text.endsWith('</html>')) return text;
    }, '没有导出' + name);
    await offline.setContent(html);
    assert.deepEqual(await offline.locator('.number').allTextContents(), ids);
    assert.equal(await offline.locator('.info').textContent(), await preview.locator('.info').textContent());
    assert.equal(await offline.locator('script').count(), 0);
    assert.doesNotMatch(await offline.locator('nav').textContent(), /###|\*\*|---:/);
    assert.equal(await offline.locator('.photo img').count(), ['完整批注', '缺陷报告'].includes(name) ? 2 : 0);
    assert.equal(await offline.locator('.comparison').count(), name === '缺陷报告' ? 1 : 0);
    if (name === '缺陷报告') assert.equal(await offline.locator('pre code').textContent(), '实际结果：停表\n预期结果：不停表');
    if (name === '完整批注') {
      for (const image of Object.values(attachments)) assert.ok(html.includes(image));
      assert.equal(await offline.locator('.pin-context').count(), 6);
      assert.equal(await offline.locator('.reply .note').innerText(), linked.records[1].body);
    } else assert.ok(!html.includes(attachments.reply));
    if (name === '需求确认') {
      assert.equal(await offline.locator('td.right strong').innerText(), '−25.00 元');
      assert.match(await offline.locator('main').innerText(), /如果发前已充值，是否取消/);
    }
    if (name === '评审结论') {
      assert.equal(ids[0], '#132');
      assert.equal(await offline.locator('.solutions .note').innerText(), '保存时校验整点范围');
    }
  }
  await preview.locator('[data-template=list]').click();
  await preview.locator('.more').click();
  await preview.locator('input[name=body]').check();
  assert.ok(await preview.locator('td.right strong').isVisible());
  assert.equal(await preview.locator('td.right strong').innerText(), '−25.00 元');
  await page.setViewportSize({ width: 360, height: 760 });
  assert.ok(await preview.locator('.scroll').evaluate(el => el.scrollWidth === el.clientWidth));
  await preview.locator('[data-template=full]').click();
  await preview.locator('input[name=photos]').uncheck();
  await preview.locator('input[name=replies]').uncheck();
  await preview.locator('input[name=quotes]').uncheck();
  await preview.locator('[data-template=list]').click();
  assert.equal(await preview.locator('input[name=body]').isChecked(), true);
  await preview.locator('[data-template=full]').click();
  assert.equal(await preview.locator('.photo,.reply,.pin-quote').count(), 0);
  assert.equal(await preview.locator('.solutions').count(), 1);
});

test('同网址两组：切换、版本复查、整组与选网址导出、移出后恢复', { timeout: 30000 }, async t => {
  const { page, enable, browser, worker, base, popup, ui, show, press, until, downloads, readStorage, site } = await workspace(t);
  await page.goto(base + '/orders');
  const save = await popup();
  await save.evaluate(() => document.querySelector('#settings summary').click());
  await save.click('save');
  await show('当前 V1');
  const url = base + '/shared';
  await page.goto(url);
  await enable();
  const tool = await popup();
  await tool.evaluate(() => document.querySelector('#settings summary').click());
  await tool.select('project', '');
  await tool.type('project-name', '预付费');
  await tool.type('title', '退款流程说明');
  await tool.click('track');
  await press('写批注', '.launcher button');

  async function annotate(text) {
    await show('点一下要批注的位置');
    await page.locator('#refund').click();
    await show('新批注');
    await page.keyboard.insertText(text);
    await press('保存批注');
    await show(text);
    await press('关闭', '.drawer button');
  }

  await annotate('余额扣减顺序');
  await press('预付费', '.group-trigger');
  await press('＋ 新建分组', '.group-menu button');
  await page.keyboard.insertText('退款改版');
  await press('创建', '.group-form button');
  await show('退款改版');
  await press('本页批注 0', '.launcher button');
  await show('这页还没有批注');
  await press('关闭', '.drawer button');
  await page.locator('#refund').evaluate(node => { node.style.backgroundColor = '#ffcc00'; });
  await press('写批注', '.launcher button');
  await annotate('退款审核人');
  await press('退款改版', '.group-trigger');
  await show('＋ 新建分组');
  assert.deepEqual(await ui(function () {
    return [...this.querySelectorAll('.group-menu button')].map(item => item.textContent);
  }), ['退款改版', '预付费', '＋ 新建分组']);
  await page.screenshot({ path: 'test-results/groups-preview.png', clip: { x: 160, y: 564, width: 800, height: 276 } });
  await press('退款改版', '.group-menu button');
  await press('本组页面', '.launcher > button');
  await show('管理当前页');
  const selectTabs = () => press('＋ 从已打开的标签页添加');
  await selectTabs();
  await show('当前窗口没有可添加的标签页');
  const open = async path => {
    const tab = await browser.newPage();
    await tab.goto(base + path);
    return tab;
  };
  const prior = await open('/orders');
  const priorSession = await browser.newCDPSession(prior);
  const groupLabel = function () { return this.querySelector('.group-trigger')?.textContent; };
  await until(async () => await ui(groupLabel, null, priorSession) === '未分组', '原页面应显示未分组');
  const fresh = await open('/requirements');
  const duplicate = await open('/requirements#heading');
  const untouched = await open('/reconcile.html#/orders');
  const otherWindow = await worker.evaluate(async url => (await chrome.windows.create({ url })).id, base + '/another-window');
  await page.bringToFront();
  await selectTabs();
  await show('选择当前窗口的标签页');
  assert.deepEqual(await ui(function () {
    return [...this.querySelectorAll('.group-choices label')].map(row =>
      [row.querySelector('small').textContent, row.querySelector('input').checked]);
  }), ['/orders', '/requirements', '/reconcile.html#/orders'].map(path => [base + path, false]));
  assert.ok(await ui(function () { return this.querySelector('.group-panel .primary').disabled; }));
  const pick = path => ui(function (url) {
    const row = [...this.querySelectorAll('.group-choices label')].find(item => item.title === url);
    row.click();
  }, base + path);
  await pick('/orders');
  await press('取消', '.group-panel button');
  await show('共 1 个页面');
  await selectTabs();
  await show('选择当前窗口的标签页');
  await pick('/orders');
  await pick('/reconcile.html#/orders');
  await untouched.goto(base + '/changed');
  await press('加入分组 (2)');
  await show('所选标签页已变化');
  const before = (await readStorage()).registry.routes;
  assert.equal(before.length, 2);
  assert.deepEqual(before.find(route => route.url === base + '/orders').groupIds, ['personal']);
  await untouched.goBack();
  await press('取消', '.group-panel button');
  await selectTabs();
  await show('选择当前窗口的标签页');
  await pick('/orders');
  await pick('/requirements');
  await page.mouse.move(300, 200);
  await page.screenshot({ path: 'test-results/group-tabs.png',
    clip: await ui(function () { return this.querySelector('.drawer').getBoundingClientRect().toJSON(); }) });
  await press('加入分组 (2)');
  await show('共 3 个页面');
  assert.equal(await ui(groupLabel, null, priorSession), '未分组', '批量加入不能抢走已打开的评审');
  await prior.reload();
  for (const tab of [prior, fresh, duplicate]) {
    const session = await browser.newCDPSession(tab);
    await until(async () => await ui(groupLabel, null, session) === '退款改版', '新加入的网页没有显示本组工具栏');
  }
  await worker.evaluate(id => chrome.windows.remove(id), otherWindow);
  for (const tab of [prior, fresh, duplicate, untouched]) await tab.close();
  await page.bringToFront();
  await press('管理当前页', 'summary');
  await press('设为需求文档');
  await show('需求文档');
  await page.screenshot({ path: 'test-results/group-pages.png',
    clip: await ui(function () { return this.querySelector('.drawer').getBoundingClientRect().toJSON(); }) });
  const backup = exportBackup(await readStorage());
  assert.equal(backup.pages.length, 3);
  const shared = backup.pages.find(item => item.url === url);
  assert.ok(!Object.hasOwn(shared, 'preferredGroupId'), '本机分组偏好不应进入评审备份');
  assert.equal(shared.versions.length, 1);
  assert.deepEqual(shared.threads.map(t => t.number), [1, 1]);
  const [a, b] = shared.groupIds;
  assert.deepEqual(shared.documentGroupIds, [b]);
  const photo = id => backup.attachments[shared.threads.find(t => t.groupId === id).attachmentId];
  assert.ok(photo(a) && photo(b) && photo(a) !== photo(b));

  async function checkReport() {
    const path = await until(async () => (await readdir(downloads)).find(path =>
      path.endsWith('.html')), '没有下载评审单');
    const html = await readFile(join(downloads, path), 'utf8');
    assert.match(html, /退款审核人/);
    assert.doesNotMatch(html, /余额扣减顺序/);
    assert.ok(html.includes(photo(b)) && !html.includes(photo(a)));
    await rm(join(downloads, path));
  }
  await press('选择模板并预览', '.group-reports button');
  await until(() => ui(function () {
    return this.querySelector('.report-preview > div')?.shadowRoot.querySelectorAll('.record').length === 1;
  }), '整组预览数量错误');
  await page.keyboard.press('Escape');
  await press('导出本组评审单');
  await checkReport();
  await press('批注', '.tabs button');
  await press('导出评审单');
  await checkReport();
  const opened = browser.waitForEvent('page');
  await press('选网址');
  const picker = await opened;
  await picker.locator('#download:enabled').waitFor();
  assert.equal(await picker.locator('#pages b').innerText(), '1');
  await picker.locator('#download').click();
  await checkReport();
  await picker.close();
  await page.bringToFront();

  site.source = original.replace('>退款<', '>申请退款<');
  await page.reload();
  await press('1 条待复查', '.launcher button');
  await show('退款审核人');
  await press('确认已复查');
  await show('已全部复查');
  await press('关闭', '.drawer button');
  await press('退款改版', '.group-trigger');
  await press('预付费', '.group-menu button');
  await press('1 条待复查', '.launcher button');
  await show('余额扣减顺序');
  const restored = restoreBackup(exportBackup(await readStorage()));
  const record = restored['page:' + shared.id];
  assert.equal(record.versions.length, 2);
  assert.ok(record.visits[1].reviews[b][0].confirmed);
  assert.ok(!record.visits[1].reviews[a][0].confirmed);
  assert.deepEqual(restored.registry.routes.find(route => route.id === shared.id).documentGroupIds, [b]);
  await press('本组', '.tabs button');
  await press('管理当前页', 'summary');
  await press('从本组移出');
  await press('确认移出');
  await press('退款改版', '.group-trigger');
  await show('将当前页面加入');
  await press('预付费', '.group-menu button');
  await press('1 条待复查', '.launcher button');
  await show('余额扣减顺序');
  await page.goto(base + '/new-page');
  await enable();
  await press('分组', '.quick-group');
  await show('将当前页面加入');
  await page.mouse.move(400, 350);
  await page.screenshot({ path: 'test-results/group-join.png', clip: { x: 800, y: 550, width: 320, height: 290 } });
  await page.keyboard.press('Escape');
  assert.ok(!(await readStorage()).registry.routes.some(item => item.url.endsWith('/new-page')));
  await press('分组', '.quick-group');
  await press('退款改版', '.group-menu button');
  await until(() => ui(function () {
    return this.querySelector('.group-trigger')?.textContent === '退款改版';
  }), '直接加入页面没有切换到所选分组');
});

test('默认分组按页面记忆，切回未分组和打开同页副本互不干扰', async t => {
  const { page, enable, browser, base, popup, ui, press, show, until } = await workspace(t);
  const url = base + '/meter';
  await page.goto(url);
  await enable();
  await (await popup()).click('track');
  const expectGroup = async (name, session) => until(() => ui(function (name) {
    return this.querySelector('.group-trigger')?.textContent === name;
  }, name, session), '工具栏未显示' + name);
  async function create(from, name) {
    await press(from, '.group-trigger');
    await press('＋ 新建分组', '.group-menu button');
    await page.keyboard.insertText(name);
    await press('创建', '.group-form button');
    await expectGroup(name);
  }
  await create('未分组', '仪表一期');
  await create('仪表一期', '仪表二期');
  const copy = await browser.newPage();
  const other = await browser.newCDPSession(copy);
  await copy.goto(url);
  await expectGroup('仪表二期', other);
  await page.bringToFront();
  await press('仪表二期', '.group-trigger');
  await show('＋ 新建分组');
  assert.deepEqual(await ui(function () {
    return [...this.querySelectorAll('.group-menu [aria-pressed]')].map(item =>
      [item.textContent, item.getAttribute('aria-pressed')]);
  }), [['仪表二期', 'true'], ['仪表一期', 'false'], ['未分组', 'false']]);
  await press('仪表一期', '.group-menu button');
  await press('仪表一期', '.group-trigger');
  await press('未分组', '.group-menu button');
  await expectGroup('未分组');
  assert.ok(await ui(function () { return !this.querySelector('.launcher').innerText.includes('本组页面'); }));
  await page.reload();
  await expectGroup('未分组');
  await copy.reload();
  await expectGroup('仪表二期', other);
  await copy.close();
  const fresh = await browser.newPage();
  await fresh.goto(url);
  await expectGroup('仪表一期', await browser.newCDPSession(fresh));
  const settings = await popup();
  assert.deepEqual(await settings.evaluate(() => [...document.querySelector('#project').options].map(item => item.text)),
    ['仪表一期', '仪表二期', '未分组', '新建分组…']);
  await settings.evaluate(() => { setTimeout(() => window.close()); });
  await fresh.close();
  await page.bringToFront();
  await press('未分组', '.group-trigger');
  await press('仪表一期', '.group-menu button');
  await expectGroup('仪表一期');
  await page.setViewportSize({ width: 375, height: 640 });
  await page.screenshot({ path: 'test-results/group-toolbar-narrow.png', clip: { x: 0, y: 480, width: 375, height: 160 } });
  await press('本组页面', '.launcher > button');
  await press('管理当前页', 'summary');
  await press('从本组移出');
  await press('确认移出');
  await expectGroup('仪表二期');
  await press('本组页面', '.launcher button');
  await press('删除分组');
  await press('确认删除');
  await expectGroup('未分组');
});

test('删除分组：有记录需再次确认，空组也可从插件弹窗删除', async t => {
  const { page, enable, browser, base, popup, press, show, ui, until, readStorage } = await workspace(t);
  await page.goto(base + '/orders');
  await enable();
  await press('分组', '.quick-group');
  await press('＋ 新建分组', '.group-menu button');
  await page.keyboard.insertText('退款改版');
  await press('创建', '.group-form button');
  await press('写批注', '.launcher button');
  await show('点一下要批注的位置');
  await page.locator('#refund').click();
  await show('新批注');
  await page.keyboard.insertText('需要产品确认的规则');
  await press('保存批注');
  await show('需要产品确认的规则');
  await press('关闭', '.drawer button');
  const copy = await browser.newPage();
  const other = await browser.newCDPSession(copy);
  await copy.goto(page.url());
  const groupName = function () { return this.querySelector('.group-trigger')?.textContent; };
  await until(async () => await ui(groupName, null, other) === '退款改版', '另一个标签页未显示此分组');
  await page.bringToFront();
  const before = exportBackup(await readStorage());
  const [saved] = before.pages;
  assert.ok(saved.threads[0].attachmentId);
  await press('本组页面', '.launcher button');
  await press('删除分组');
  await show('删除分组「退款改版」？');
  await press('确认删除');
  await show('1 条批注');
  await show('删除分组及记录');
  await page.screenshot({ path: 'test-results/group-deletion.png', clip: await ui(function () {
    const rect = this.querySelector('.drawer').getBoundingClientRect();
    return { x: rect.left, y: rect.top, width: rect.width, height: 330 };
  }) });
  await press('取消', '.group-confirm button');
  await show('管理当前页');
  assert.deepEqual(exportBackup(await readStorage()).pages, before.pages);
  await press('删除分组');
  await press('确认删除');
  await press('删除分组及记录');
  await until(async () => await ui(groupName) === '未分组' && await ui(groupName, null, other) === '未分组',
    '删除后两个标签页应自动切回未分组');
  const after = exportBackup(restoreBackup(exportBackup(await readStorage())));
  assert.deepEqual(after.pages[0].groupIds, ['personal']);
  assert.deepEqual(after.pages[0].versions, saved.versions);
  assert.deepEqual(after.pages[0].threads, []);
  assert.deepEqual(after.attachments, {});
  await copy.close();

  await press('未分组', '.group-trigger');
  await press('＋ 新建分组', '.group-menu button');
  await page.keyboard.insertText('临时组');
  await press('创建', '.group-form button');
  await press('本组页面', '.launcher button');
  await press('管理当前页', 'summary');
  await press('从本组移出');
  await press('确认移出');
  await until(async () => await ui(groupName) === '未分组', '移出后应回到未分组');
  const tool = await popup();
  await tool.evaluate(() => document.querySelector('#settings summary').click());
  assert.ok(await tool.evaluate(() => document.querySelector('#delete-group').hidden));
  const empty = (await readStorage()).registry.projects.find(item => item.name === '临时组');
  await tool.select('project', empty.id);
  await tool.screenshot(new URL('../test-results/group-delete-popup.png', import.meta.url));
  await tool.click('delete-group');
  assert.match(await tool.evaluate(() => document.querySelector('#group-confirm').innerText), /当前组内没有页面/);
  await tool.evaluate(() => document.querySelector('#group-confirm .danger').click());
  await until(() => tool.evaluate(() => document.querySelector('#status').textContent === '已删除分组「临时组」'), '未删除空分组');
  assert.deepEqual((await readStorage()).registry.projects.map(item => item.id), ['personal']);
  assert.deepEqual(await tool.evaluate(() => [...document.querySelector('#project').options].map(item => item.text)),
    ['未分组', '新建分组…']);
});

test('弹窗删除指定组：核对最新记录，清理跨页讨论和移出页的草稿，保留同页其他组', async t => {
  const { page, base, worker, popup, until, readStorage } = await workspace(t);
  await page.goto(base + '/unrelated');
  const at = '2026-12-14T08:00:00.000Z';
  const anchor = { kind: 'element', description: '退款' };
  const message = { at, kind: 'create', version: 1, body: '是否退款？' };
  const locations = ['order', 'details'].map(pageId => ({ pageId, at, version: 1 }));
  const linked = { groupId: 'old', id: 'linked', number: 1, locations, positions: [{ anchor, at, version: 1 }],
    records: [message, { ...message, kind: 'add', imageIds: ['reply'], edits: [{ ...message, imageIds: ['edit'] }] }] };
  const keep = { groupId: 'next', id: 'kept', number: 1, records: [{ ...message, anchor }], attachmentId: 'stay' };
  const pages = ['order', 'details', 'removed'].map((id, i) => ({
    id, url: base + '/' + id, title: id, groupIds: i === 2 ? ['next'] : ['old', 'next'],
    detachedGroupIds: i === 2 ? ['old'] : [], documentGroupIds: ['old'],
    versions: [{ number: 1, html: original, digest: 'original' }, { number: 2, html: changed, digest: 'changed' }],
    visits: [{ at, to: 1 }],
    threads: i === 2 ? [] : [{ ...linked, attachmentId: id }]
  }));
  pages[0].threads.push(keep);
  pages[0].visits.push({ at, from: 1, to: 2, reviews: { old: [{ id: 'linked' }], next: [{ id: 'kept' }] } });
  pages[1].visits.push({ at, from: 1, to: 2, reviews: { old: [] }, pendingReviewIds: ['linked'] });
  const entries = [{ at, title: '说明', body: '', pinned: false, threadIds: [], imageIds: ['memo'], author: 'user' }];
  const records = restoreBackup({ format: 'prototype-notes', schemaVersion: 2, pages,
    projects: [{ id: 'old', name: '一期' }, { id: 'next', name: '二期' }],
    memos: [{ scope: 'group', ownerId: 'old', groupId: 'old', id: 'group-note', entries },
      { scope: 'page', ownerId: 'removed', groupId: 'old', id: 'note', entries: [{ ...entries[0], imageIds: [] }] }],
    attachments: Object.fromEntries(['order', 'details', 'stay', 'reply', 'edit', 'memo']
      .map(id => [id, 'data:image/webp;base64,AA=='])) });
  const draft = 'draft:memos:page:removed:old:note';
  records[draft] = { body: '尚未确认' };
  records['images:' + draft] = ['附图'];
  records['draft:memos:group:old:new'] = { body: '组草稿' };
  records['draft:memos:page:order:next:new'] = { body: '保留草稿' };
  await worker.evaluate(data => chrome.storage.local.set(data), records);
  const tool = await popup();
  await tool.evaluate(() => document.querySelector('#settings summary').click());
  await tool.select('project', 'old');
  await tool.click('delete-group');
  const confirm = () => tool.evaluate(() => document.querySelector('#group-confirm .danger').click());
  const notice = () => tool.evaluate(() => document.querySelector('#group-confirm').innerText);
  await confirm();
  await until(async () => (await notice()).includes('1 条批注、2 条备忘录、2 份草稿、1 条复查记录'), '未统计全部组内记录');
  assert.match(await notice(), /已移出页面/);
  await tool.screenshot(new URL('../test-results/group-delete-records.png', import.meta.url));
  await worker.evaluate(key => chrome.storage.local.set({ [key]: { body: '刚改过的草稿' } }), draft);
  await confirm();
  await until(async () => (await notice()).includes('记录已变化'), '内容变化后未重新确认');
  assert.equal((await readStorage())[draft].body, '刚改过的草稿');
  await confirm();
  await until(() => tool.evaluate(() => document.querySelector('#status').textContent === '已删除分组「一期」'), '删除未完成');
  const saved = await readStorage();
  for (const key of ['discussion:linked', draft, 'images:' + draft, 'draft:memos:group:old:new',
    'memos:group:old', 'memos:page:removed:old']) assert.ok(!(key in saved), key);
  assert.equal(saved['draft:memos:page:order:next:new'].body, '保留草稿');
  const archive = exportBackup(restoreBackup(exportBackup(saved)));
  assert.deepEqual(archive.projects.map(item => item.id), ['next']);
  assert.deepEqual(archive.pages.map(item => item.groupIds), [['next'], ['next'], ['next']]);
  assert.deepEqual(archive.pages[0].threads, [keep]);
  assert.deepEqual(archive.pages[0].visits[1].reviews, { next: [{ id: 'kept' }] });
  assert.equal(archive.pages[1].visits[1].pendingReviewIds, undefined);
  assert.deepEqual(Object.keys(archive.attachments), ['stay']);
});

test('备忘录里直接贴便签，沿用所选分组，取下后仍可从列表查看', async t => {
  const { page, enable, base, popup, press, show, ui, until, readStorage } = await workspace(t);
  await page.goto(base + '/orders');
  await enable();
  const tool = await popup();
  await tool.evaluate(() => document.querySelector('#settings summary').click());
  await tool.select('project', '');
  await tool.type('project-name', '费用审批');
  await tool.click('track');
  await press('备忘录', '.launcher button');
  await press('整个分组', '.memo-panel button');
  await press('贴便签', '.memo-panel button');
  await page.mouse.click(280, 260);
  await until(() => ui(function () { return this.activeElement?.matches('.sticky-editor textarea'); }), '未打开分组便签');
  await page.keyboard.insertText('退款前先核对入账状态');
  await press('保存便签');
  await show('退款前先核对入账状态');
  await press('备忘录 1', '.launcher button');
  await show('已贴本页');
  await page.mouse.move(0, 0);
  await page.screenshot({ path: 'test-results/memo-list.png',
    clip: await ui(function () { return this.querySelector('.drawer').getBoundingClientRect().toJSON(); }) });
  await page.setViewportSize({ width: 360, height: 720 });
  await press('本页', '.memo-panel button');
  await show('还没有备忘录');
  await press('整个分组', '.memo-panel button');
  await press('退款前先核对入账状态', '.memo-row strong');
  await press('从本页取下');
  await show('贴到本页');
  await press('‹ 整个分组备忘录');
  await show('退款前先核对入账状态');
  assert.ok(await ui(function () { return !this.querySelector('.memo-list').innerText.includes('已贴本页'); }));
  const { memos } = exportBackup(await readStorage());
  assert.equal(memos.length, 1);
  assert.equal(memos[0].scope, 'group');
  assert.equal(memos[0].entries.length, 1);
  assert.equal(memos[0].placements[0].hidden, true);
});

test('加入只建关联，确认迁移才合并同页两组的批注、截图和复查记录', async t => {
  const { page, enable, base, worker, site, ui, until, press, show, readStorage, downloads } = await workspace(t);
  await page.goto(base + '/orders');
  await enable();
  async function annotate(body) {
    await press('写批注');
    await show('点一下要批注的位置');
    await page.locator('#refund').click();
    await show('新批注');
    await page.keyboard.insertText(body);
    await press('保存批注');
    await show(body);
    await press('关闭', '.drawer button');
  }
  await annotate('历史退款规则');
  await press('备忘录', '.launcher button');
  await press('贴便签', '.memo-panel button');
  await page.mouse.click(520, 240);
  await until(() => ui(function () { return this.activeElement?.matches('.sticky-editor textarea'); }), '便签未打开');
  await page.keyboard.insertText('历史便签');
  await press('薄荷绿', '.sticky-editor button');
  await press('保存便签');
  await show('历史便签');
  await press('未分组', '.group-trigger');
  await press('迁移至分组…', '.group-menu button');
  await show('1 条批注');
  await press('取消', '.group-migration button');
  await press('＋ 新建分组', '.group-menu button');
  await page.keyboard.insertText('退款改版');
  await press('创建', '.group-form button');
  await press('本页批注 0', '.launcher button');
  await show('这页还没有批注');
  await press('关闭', '.drawer button');
  await annotate('本期退款规则');
  site.source = original.replace('>退款<', '>申请退款<');
  await page.reload();
  await press('1 条待复查', '.launcher button');
  await press('确认已复查');
  await show('已全部复查');
  await press('关闭', '.drawer button');
  await press('退款改版', '.group-trigger');
  await press('未分组', '.group-menu button');
  await press('1 条待复查', '.launcher button');
  await show('历史退款规则');
  await press('关闭', '.drawer button');
  // Only the source has seen this next change at the time of migration.
  site.source = original;
  await page.reload();
  await show('页面回到 V1');
  await press('关闭版本提醒');
  await show('1 条待复查');
  const before = exportBackup(await readStorage());
  const [old, current] = ['personal', before.pages[0].groupIds[1]].map(id =>
    before.pages[0].threads.find(item => item.groupId === id));
  assert.equal(old.number, current.number);
  const draft = id => 'draft:memos:page:' + before.pages[0].id + ':' + id + ':new';
  const from = draft('personal'), to = draft(current.groupId);
  await worker.evaluate(data => chrome.storage.local.set(data), {
    [from]: { body: '历史草稿' }, ['images:' + from]: ['历史附图'], [to]: { body: '新草稿' }
  });
  await press('未分组', '.group-trigger');
  await press('迁移至分组…', '.group-menu button');
  await show('确认迁移');
  await page.mouse.move(80, 80);
  await page.screenshot({ path: 'test-results/group-migration.png', clip: await ui(function () {
    const rect = this.querySelector('.group-menu').getBoundingClientRect();
    return { x: rect.left - 26, y: rect.top - 26, width: rect.width + 52, height: rect.height + 32 };
  }) });
  await press('确认迁移');
  await show('两边都有未保存的备忘录草稿');
  const unchanged = await readStorage();
  assert.equal(unchanged[from].body, '历史草稿');
  assert.equal(unchanged[to].body, '新草稿');
  assert.deepEqual(exportBackup(unchanged).pages, before.pages);
  await worker.evaluate(key => chrome.storage.local.remove(key), to);
  await press('确认迁移');
  await show('历史便签');
  await press('本页批注 2', '.launcher button');
  await show('历史退款规则');
  await show('本期退款规则');
  const records = await until(async () => {
    const data = await readStorage();
    if (!data['page:' + before.pages[0].id].visits.at(-1).pendingReviewIds) return data;
  }, '合并后没有补齐目标组未计算的复查');
  assert.equal(records[to].body, '历史草稿');
  assert.deepEqual(records['images:' + to], ['历史附图']);
  assert.ok(!records[from] && !records['images:' + from]);
  const archive = exportBackup(records);
  const restored = exportBackup(restoreBackup(archive));
  const [saved] = restored.pages;
  assert.deepEqual(saved.groupIds, [current.groupId]);
  assert.deepEqual(saved.threads.map(row => row.number), [1, 2]);
  assert.equal(saved.threads[1].id, old.id);
  assert.equal(saved.threads[1].previousNumber, 1);
  assert.deepEqual(restored.memos, [{ ...before.memos[0], groupId: current.groupId }]);
  assert.deepEqual(restored.attachments, before.attachments);
  assert.deepEqual(saved.versions, before.pages[0].versions);
  assert.deepEqual(saved.visits[1].reviews[current.groupId].map(item => [item.id, Boolean(item.confirmed)]),
    [[current.id, true], [old.id, false]]);
  assert.deepEqual(saved.visits[2].reviews[current.groupId].map(item => item.id), [old.id, current.id]);
  await ui(function () { this.querySelector('.thread-search input').focus(); });
  await page.keyboard.insertText('本期退款规则');
  await press('模板', '.report-actions button');
  assert.deepEqual(await ui(function () {
    const report = this.querySelector('.report-preview > div').shadowRoot;
    return [...report.querySelectorAll('.record .note')].map(node => node.textContent);
  }), ['本期退款规则']);
  await page.keyboard.press('Escape');
  await press('清除搜索');
  await press('导出评审单');
  const report = await until(async () => (await readdir(downloads)).find(file => file.endsWith('.html')), '没有导出评审单');
  const html = await readFile(join(downloads, report), 'utf8');
  for (const item of [old, current]) {
    assert.ok(html.includes(item.records[0].body) && html.includes(before.attachments[item.attachmentId]));
  }
});

test('跟踪在线 HTML、评论时间线、差异、回退和备份', { timeout: 60000 }, async t => {
  const { page, enable, browser, worker, base, popup, popupUrl, cdp, downloads, site, ui, until, press, show,
    showCard, copyPng, pinHasColor, chooseMarkers, hoverPin, expectAnnotatedPage, readStorage, quickEntry } = await workspace(t);
  const otherSite = base.replace('127.0.0.1', 'localhost') + '/direct';
  await page.goto(otherSite);
  await enable('site');
  await quickEntry();
  await page.locator('#refund').click();
  assert.ok(await page.locator('#result').isVisible(), '普通浏览应正常响应点击');
  await page.locator('#result').evaluate(node => { node.hidden = true; });
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/direct-preview.png', import.meta.url)), scale: 'css' });
  const quickBox = () => ui(function () { return this.querySelector('.quick-write')?.getBoundingClientRect().toJSON(); });
  const initial = await quickBox();
  await page.mouse.move(initial.x + 15, initial.y + 10);
  await page.mouse.down();
  await page.mouse.move(700, 450, { steps: 4 });
  await page.mouse.up();
  assert.equal(Math.round((await quickBox()).x), 685);
  await press('写批注');
  await show('点一下要批注的位置，或拖选一段文字');
  await page.locator('#refund').click();
  await show('新批注');
  await page.keyboard.press('Escape');
  await quickEntry();
  const untouched = await readStorage();
  assert.ok(!untouched.registry?.routes.length);
  assert.ok(!Object.keys(untouched).some(key => /^(page|snapshot|attachment):/.test(key)));
  for (const suffix of ['', '/next', '/next#/detail']) {
    if (suffix) {
      await page.evaluate(url => history.pushState({}, '', url), otherSite + suffix);
      await quickEntry();
    }
    await press('写批注');
    await show('点一下要批注的位置，或拖选一段文字');
    await page.locator('#refund').click();
    await show('新批注');
    await page.keyboard.insertText('核对退款规则' + suffix);
    await press('保存批注');
    await show('核对退款规则' + suffix);
    const photo = await until(() => ui(function () {
      return this.querySelector('.location-photo') ? '已附图' : this.querySelector('.status')?.textContent;
    }), '新网页没有自动附图：' + suffix);
    assert.equal(photo, '已附图', suffix + '：' + photo);
    const saved = await readStorage();
    const route = saved.registry.routes.find(row => row.url === otherSite + suffix);
    assert.equal(saved['page:' + route.id].threads.length, 1);
    assert.ok(saved['snapshot:' + route.id + ':1']);
  }
  await page.goBack();
  await expectAnnotatedPage();
  await press('批注 1', '.pin');
  await show('核对退款规则/next');
  assert.equal((await readStorage()).registry.routes.length, 3);
  const url = base + '/prototype';
  await page.goto(url);
  await enable('site');
  await quickEntry();
  await press('写批注');
  await show('点一下要批注的位置，或拖选一段文字');
  await page.locator('#refund').click();
  await show('新批注');
  await show('当前 V1');
  assert.equal(await ui(function () {
    const target = document.querySelector('#refund').getBoundingClientRect();
    const editor = this.querySelector('.composer').getBoundingClientRect();
    return this.querySelector('.drawer').hidden && editor.top === target.bottom + 10 && editor.left === target.left;
  }), true, '输入框出现在选中位置旁，不展开侧栏');
  await page.keyboard.insertText('已结算订单不能退款。');
  await page.screenshot({ path: composerPreview, clip: { x: 40, y: 40, width: 650, height: 500 } });
  await press('保存批注');
  await show('已结算订单不能退款。');
  await show('未分组');
  await pinHasColor(1, '#1456f0');
  assert.equal(await page.locator('#result').isVisible(), false, '批注模式不触发原型点击');
  assert.ok(await ui(function () { return Boolean(this.querySelector('.location-photo')); }),
    await ui(function () { return this.querySelector('.status').textContent; }));
  await press('查看原图 · V1', 'summary');
  await until(() => ui(function () {
    const img = this.querySelector('.location-photo img');
    return img?.naturalWidth === 480 && img.naturalHeight === 240;
  }), '本机附件不能作为局部图片打开');
  const originalImage = await ui(function () { return this.querySelector('.location-photo img').src; });
  assert.ok(originalImage.length <= 50000);
  const pixels = Buffer.from(originalImage.split(',')[1], 'base64');
  assert.equal(pixels.toString('ascii', 8, 12), 'WEBP');
  assert.ok(pixels.length <= 50000);
  await writeFile(fileURLToPath(new URL('../test-results/location-preview.webp', import.meta.url)), pixels);
  await press('查看原图 · V1', 'summary');
  assert.equal(await ui(function () {
    const form = this.querySelector('.drawer .reply-form');
    return !form.querySelector('select') && form.querySelector('button[type=submit]').disabled;
  }), true, '回复不需要选择类型，空回复不能发送');
  await press('回复内容', 'textarea');
  await page.keyboard.insertText('以财务入账时间为准。');
  await press('修改标注颜色', '.target-heading button');
  await press('绿色', '.pin-swatch');
  await pinHasColor(1, '#16734c');
  assert.equal(await ui(function () {
    return this.querySelector('.pin-swatch[aria-pressed=true]')?.getAttribute('aria-label');
  }), '绿色');
  assert.equal(await ui(function () { return this.querySelector('textarea').value; }), '以财务入账时间为准。');
  await press('发送');
  await show('以财务入账时间为准。');

  await page.locator('#refund').click({ position: { x: 35, y: 18 } });
  assert.equal(await page.locator('#result').isVisible(), true, '收起侧栏的同一次点击仍触发原型按钮');
  assert.equal(await ui(function () {
    return this.querySelector('.drawer').hidden && this.querySelector('.focus-mark').hidden &&
      !this.querySelector('.launcher').hidden && !this.querySelector('.pin').hidden;
  }), true, '点到原型应收起侧栏和高亮，保留批注入口和标记');
  await page.locator('#result').evaluate(node => { node.hidden = true; });

  // The default dot keeps the pin's color and click target without displaying its number.
  await page.locator('#details').evaluate(node => { node.style.marginLeft = '60px'; });
  await until(() => ui(function () {
    const marker = this.querySelector('.pin');
    const pin = marker.getBoundingClientRect();
    const target = document.querySelector('#refund').getBoundingClientRect();
    const dot = getComputedStyle(marker, '::before');
    return pin.left > target.right && dot.backgroundColor === 'rgb(22, 115, 76)' && dot.borderRadius === '50%' &&
      !marker.querySelector('span').getClientRects().length && !marker.querySelector('svg').getClientRects().length &&
      marker.getAttribute('aria-label') === '批注 1' && this.querySelector('.pin-preview').hidden;
  }), '默认只显示与批注同色的圆点');
  const pinCenter = await hoverPin(1);
  assert.ok(await ui(function () {
    return this.querySelector('.pin-summary').textContent === '已结算订单不能退款。' && this.querySelector('.drawer').hidden;
  }));
  await page.screenshot({ path: join(fileURLToPath(new URL('../test-results', import.meta.url)), 'hover-preview.png'),
    clip: { x: 50, y: 90, width: 540, height: 225 } });
  await page.mouse.move(30, 30);
  assert.ok(await ui(function () { return this.querySelector('.pin-preview').hidden; }));
  await ui(function () { this.querySelector('.pin').focus(); });
  await show('#1');
  await page.keyboard.press('Escape');
  assert.ok(await ui(function () { return this.querySelector('.pin-preview').hidden; }));
  await page.mouse.click(...pinCenter);
  await show('以财务入账时间为准。');
  assert.ok(await ui(function () {
    return this.querySelector('.pin-preview').hidden && this.querySelector('.drawer').hidden &&
      !this.querySelector('.thread-card').hidden;
  }));
  await press('关闭', '.thread-card button');

  // With room beside a short target, place its numbered bubble on the right at the text line.
  await chooseMarkers('数字编号');
  await until(() => ui(function () {
    const marker = this.querySelector('.pin');
    const pin = marker.getBoundingClientRect();
    const target = document.querySelector('#refund').getBoundingClientRect();
    const path = marker.querySelector('path');
    if (marker.hidden || !path?.hasAttribute('d') || !marker.querySelector('span').getClientRects().length) return false;
    const outline = path.getAttribute('d');
    return path.getBBox().x < 0 && pin.left > target.right && /^M [^Mm]+ Z$/.test(outline) &&
      Math.abs((pin.top + pin.bottom) / 2 - (target.top + target.bottom) / 2) < 1;
  }), '右侧气泡和短控件居中对齐，左尖角与主体共用一条封闭轮廓');
  await page.screenshot({ path: sidePinPreview, clip: { x: 80, y: 199, width: 180, height: 62 } });
  await page.locator('#details').evaluate(node => node.removeAttribute('style'));

  // Fill the usual left slot with real text, as in a busy table row.
  await page.locator('#refund').evaluate(node => {
    node.style.marginLeft = '68px';
    const rect = node.getBoundingClientRect();
    const label = document.createElement('span');
    label.id = 'nearby-label';
    label.textContent = '订单操作';
    Object.assign(label.style, { position: 'fixed', top: `${rect.top}px`, left: `${rect.left - 68}px` });
    node.before(label);
  });
  await until(() => ui(function () {
    const refund = document.querySelector('#refund').getBoundingClientRect();
    const marker = this.querySelector('.pin');
    const pin = marker.getBoundingClientRect();
    const label = document.querySelector('#nearby-label');
    const range = document.createRange();
    range.selectNodeContents(label);
    const text = range.getBoundingClientRect();
    const clearOf = rect => pin.right <= rect.left || pin.left >= rect.right ||
      pin.bottom <= rect.top || pin.top >= rect.bottom;
    return !marker.hidden && pin.right > refund.left && clearOf(refund) && clearOf(text) &&
      marker.querySelector('path')?.getBBox().y < 0 && pin.top > refund.bottom &&
      getComputedStyle(marker).color === 'rgb(22, 115, 76)';
  }), '避开邻近文字换到下侧后，气泡尖角指回原控件，颜色不变');
  await page.screenshot({ path: pinPreview, clip: { x: 0, y: 40, width: 690, height: 270 } });
  await page.locator('#nearby-label').evaluate(node => node.remove());

  await page.locator('#refund').evaluate(node => {
    node.style.cssText = 'position:fixed; left:400px; top:320px; width:330px; height:180px';
  });
  await until(() => ui(function () {
    const marker = this.querySelector('.pin');
    const pin = marker.getBoundingClientRect();
    const target = document.querySelector('#refund').getBoundingClientRect();
    const shape = marker.querySelector('path')?.getBBox();
    return !marker.hidden && shape && shape.x + shape.width > pin.width && pin.right < target.left && pin.top === target.top;
  }), '大区域的标记贴在角上，不沿长边漂到中间');

  await page.locator('#refund').evaluate(node => {
    node.style.cssText = 'position:fixed; inset:4px; width:calc(100vw - 8px); height:calc(100vh - 8px)';
  });
  await until(() => ui(function () { return this.querySelector('.pin').hidden; }), '没有边缘空位时隐藏标记');
  await press('本页批注 1', '.launcher button');
  await show('已结算订单不能退款。');
  assert.equal(await ui(function () {
    return !this.querySelector('.drawer').hidden && !!this.querySelector('.thread') &&
      this.querySelector('.launcher').hidden && this.querySelector('.pick').hidden;
  }), true, '本页批注直接打开列表，不进入选位');
  await page.locator('#refund').evaluate(node => node.removeAttribute('style'));
  await press('关闭', '.drawer button');
  await page.mouse.click(680, 170);
  await page.setViewportSize({ width: 720, height: 420 });
  const dockState = () => ui(function () {
    const launcher = this.querySelector('.launcher');
    const rect = launcher.getBoundingClientRect();
    const labels = [...launcher.querySelectorAll('button')].filter(button => button.getClientRects().length)
      .map(button => button.textContent || button.getAttribute('aria-label'));
    return { center: Math.round(rect.left + rect.width / 2), bottom: Math.round(innerHeight - rect.bottom),
      height: rect.height, labels };
  });
  const normalDock = await dockState();
  assert.deepEqual([normalDock.center, normalDock.bottom, normalDock.labels],
    [360, 22, ['移动工具栏', '未分组', '写批注', '本页批注 1', '备忘录', '问 Agent', '隐藏批注标记', '批注标记样式', '收起工具栏']], '本页批注按对话计数，回复不单独计数');
  await press('收起工具栏');
  assert.deepEqual((await dockState()).labels, ['展开工具栏']);
  await page.reload();
  await pinHasColor(1, '#16734c');
  assert.deepEqual((await dockState()).labels, ['展开工具栏'], '刷新后工具栏应保持收起');
  assert.ok(await ui(function () {
    return this.querySelector('.launcher').offsetWidth < 80 && this.querySelector('.pin:not([hidden])');
  }), '收起后只保留小按钮，页面标记仍可见');
  await page.mouse.move(680, 170);
  await page.screenshot({ path: 'test-results/launcher-collapsed.png' });
  await press('展开工具栏');
  await page.reload();
  await expectAnnotatedPage();
  assert.deepEqual(await dockState(), normalDock);
  await chooseMarkers('隐藏标记');
  assert.ok(await ui(function () {
    return !this.querySelector('.pin:not([hidden])') && this.querySelector('.pin-preview').hidden &&
      this.querySelector('.drawer').hidden;
  }));
  await press('本页批注 1', '.launcher button');
  await show('已结算订单不能退款。');
  await press('关闭', '.drawer button');
  assert.ok(await ui(function () { return !this.querySelector('.pin:not([hidden])'); }));
  await press('显示批注标记', '.launcher button');
  await pinHasColor(1, '#16734c');
  assert.ok(await ui(function () { return this.querySelector('.pin span').getClientRects().length; }), '临时隐藏应保留数字样式');
  await press('写批注', '.launcher button');
  await show('点一下要批注的位置，或拖选一段文字');
  assert.deepEqual(await dockState(), { ...normalDock, labels: ['框选区域', '取消'] }, '选位时原工具栏切换为提示、框选和取消');
  await page.locator('#refund').hover();
  await page.screenshot({ path: pickerPreview });
  await press('取消', '.launcher button');
  assert.deepEqual(await dockState(), normalDock, '取消选位后恢复同一个工具栏');
  const gripPoint = () => ui(function () {
    const box = this.querySelector('.toolbar-grip').getBoundingClientRect();
    return [box.left + box.width / 2, box.top + box.height / 2];
  });
  await page.mouse.move(...await gripPoint());
  await page.mouse.down();
  await page.mouse.move(1, 1, { steps: 5 });
  await page.mouse.up();
  await until(async () => (await gripPoint())[0] < 40 && (await gripPoint())[1] < 44, '工具栏未跟随拖动');
  const moved = await gripPoint();
  assert.ok(moved.every(value => value >= 12), '手柄不能移出屏幕');
  await press('收起工具栏');
  await page.keyboard.press('Enter');
  assert.deepEqual(await gripPoint(), moved, '键盘展开后应保留拖动位置');
  await page.reload();
  await expectAnnotatedPage();
  assert.ok(await ui(function () { return this.querySelector('.pin span').getClientRects().length; }), '刷新后应保留数字样式');
  assert.deepEqual(await gripPoint(), moved, '刷新后应保留工具栏的位置');
  await chooseMarkers('彩色圆点');
  await page.mouse.dblclick(...moved);
  assert.deepEqual(await dockState(), normalDock, '双击手柄应回到底部中央');
  await page.mouse.move(680, 170);
  await page.screenshot({ path: launcherPreview });
  await press('批注标记样式');
  await show('彩色圆点');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/marker-options.png', import.meta.url)) });
  await page.keyboard.press('Escape');
  assert.deepEqual(await dockState(), normalDock, 'Esc 应只收起样式菜单');
  // The launcher has to stand apart from dark prototypes as well as white ones.
  const darkPage = await page.addStyleTag({ content: 'body{background:#1d1c1b;color:#fefefe}main{background:#2b2927}' });
  await page.screenshot({ path: darkLauncherPreview });
  await press('写批注', '.launcher button');
  await darkPage.evaluate(node => node.remove());
  await page.setViewportSize({ width: 1120, height: 840 });
  await page.locator('#details').click();
  await show('新批注');
  await page.keyboard.insertText('这条不保存。');
  await page.keyboard.press('Escape');
  await show('写批注');
  assert.equal(await ui(function () {
    return this.querySelector('.composer').hidden && this.querySelector('.drawer').hidden;
  }), true, '取消草稿后回到原型，不展开侧栏');
  await page.locator('#refund').click({ position: { x: 35, y: 18 } });
  assert.equal(await page.locator('#result').isVisible(), true, '退出批注模式后原型可交互');
  await page.locator('#check').click();
  await until(() => ui(function () { return this.host.parentElement.matches('dialog:modal'); }), '弹窗内未显示批注入口');
  assert.equal(await ui(function () { return this.querySelector('.pin').hidden; }), true, '打开原生弹窗后背景标记应消失');
  await press('这里的批注 0', '.launcher button');
  await show('这个弹窗还没有批注');
  await press('备忘录', '.tabs button');
  await show('本页备忘录');
  assert.ok(await ui(function () { return !this.querySelector('.memo-place'); }), '弹窗里不应允许贴便签');
  await press('关闭', '.drawer button');
  // Disabled controls can receive pointer events without a click. Read-only search
  // fields can open a second picker on press or focus, before the click arrives.
  await page.locator('dialog').evaluate(dialog => {
    dialog.insertAdjacentHTML('beforeend', `
      <p><label for="rate">收费标准</label> <input id="rate" type="search" value="公区水费标准"></p>
      <dialog id="rates" aria-label="选择收费标准">公区水费标准</dialog>`);
    const field = dialog.querySelector('#rate');
    const rates = dialog.querySelector('#rates');
    window.fieldEvents = [];
    for (const type of ['pointerdown', 'mousedown', 'focus', 'pointerup', 'mouseup', 'click']) {
      field.addEventListener(type, () => {
        window.fieldEvents.push(type);
        if (type === field.dataset.trigger) rates.showModal();
      });
    }
  });
  const rate = page.locator('#rate');
  for (const trigger of ['focus', 'pointerdown', 'mousedown', 'click', 'disabled']) {
    await rate.evaluate((field, trigger) => {
      field.dataset.trigger = trigger;
      field.disabled = trigger === 'disabled';
      field.readOnly = trigger === 'mousedown';
    }, trigger);
    await press('写批注', '.launcher button');
    const box = await rate.boundingBox();
    await page.mouse.click(box.x + 30, box.y + box.height / 2);
    assert.equal(await page.locator('#rates').isVisible(), false, trigger + ' 触发了原型弹窗');
    await until(() => ui(function () {
      const editor = this.querySelector('.composer:not([hidden])');
      return editor?.querySelector('.quote')?.textContent === '收费标准' &&
        this.activeElement === editor.querySelector('textarea');
    }), trigger + ' 输入框未进入批注编辑');
    assert.deepEqual(await page.evaluate(() => window.fieldEvents), [], '选位不应触发原型控件');
    await page.keyboard.press('Escape');
  }
  await rate.evaluate(field => {
    field.disabled = false;
    field.dataset.trigger = 'focus';
  });
  await rate.click();
  assert.ok(await page.locator('#rates').isVisible(), '退出选位后应能打开收费标准弹窗');
  await page.locator('#rates').evaluate(dialog => { dialog.close(); dialog.remove(); });
  await rate.evaluate(field => field.parentElement.remove());
  await press('写批注', '.launcher button');
  await show('点弹窗内的位置，或拖选文字');
  await page.mouse.click(22, 22);
  await show('只能在当前弹窗里选位置');
  await page.locator('#invoice').click();
  await show('新批注');
  await page.keyboard.insertText('发票一律以原订单金额开具。');
  await press('附上位置截图（仅本机）', '.capture-option');
  await press('保存批注');
  await show('发票一律以原订单金额开具。');
  await press('关闭', '.drawer button');
  await page.locator('dialog form button').click();
  assert.equal(await page.locator('dialog').isVisible(), false);
  await pinHasColor(1, '#16734c');
  await page.locator('#check').click();
  await press('这里的批注 1', '.launcher button');
  await show('发票一律以原订单金额开具。');
  assert.equal(await ui(function () { return this.querySelectorAll('.thread').length; }), 1, '重开弹窗只列出其中的批注');
  await press('关闭', '.drawer button');
  await page.locator('dialog form button').click();

  await page.evaluate(() => {
    const mask = document.createElement('div');
    mask.id = 'scope-mask';
    mask.style.cssText = 'position:fixed;inset:0;background:#24304775;z-index:100';
    const sheet = document.createElement('aside');
    sheet.id = 'scope-drawer';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.style.cssText = 'position:fixed;inset:0 0 0 48%;padding:32px;background:white;z-index:101';
    sheet.innerHTML = '<h2>退款审核</h2><p id="review-rule">只有管理员可以审核退款。</p>';
    document.body.append(mask, sheet);
  });
  await press('写批注', '.launcher button');
  await show('点弹窗内的位置，或拖选文字');
  await page.mouse.click(250, 270);
  await show('只能在当前弹窗里选位置');
  const backgroundSelection = await page.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('main > p'));
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return selection.toString();
  });
  assert.equal(backgroundSelection, '订单状态：已结算');
  await page.keyboard.press('Enter');
  await show('只能选中弹窗内的文字');
  // A click near the bottom of a tall tree must retain the heading at the top.
  await page.locator('#review-rule').evaluate(node => {
    node.style.cssText = 'width:215px;height:580px;background:linear-gradient(#d8efe1 0 32px,white 32px 548px,#ede2fb 548px)';
  });
  await page.locator('#review-rule').click({ position: { x: 100, y: 540 } });
  await show('新批注');
  await page.keyboard.insertText('退款审核由管理员处理。');
  await press('保存批注');
  await show('退款审核由管理员处理。');
  await press('查看原图 · V1', 'summary');
  await press('查看大图');
  await until(() => ui(function () {
    const img = this.querySelector('.photo-viewer:modal img');
    if (img?.naturalHeight !== 612 || img.naturalWidth !== 247 || img.offsetHeight < 580) return false;
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const top = ctx.getImageData(210, 25, 1, 1).data, bottom = ctx.getImageData(210, 586, 1, 1).data;
    return top[1] > top[0] + 12 && bottom[2] > bottom[1] + 12;
  }), '大图应该同时保留高面板顶部和底部');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/photo-viewer-preview.png', import.meta.url)) });
  await page.keyboard.press('Escape');
  await until(() => ui(function () {
    return !this.querySelector('.photo-viewer') && !this.querySelector('.drawer').hidden;
  }), '关闭大图后应返回批注');
  await page.locator('#review-rule').evaluate(node => node.removeAttribute('style'));
  await press('关闭', '.drawer button');
  await pinHasColor(3, '#1456f0');
  assert.equal(await ui(function () {
    return [...this.querySelectorAll('.pin:not([hidden])')].map(pin => pin.textContent).join(',');
  }), '3', '抽屉打开时不显示背景气泡');
  await page.screenshot({ path: modalPreview });

  // The underlying form fills the same coordinates as the drawer's table header.
  await page.evaluate(() => {
    const field = document.createElement('textarea');
    field.id = 'under-sheet';
    field.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:99';
    document.body.append(field);
    document.querySelector('#scope-drawer').insertAdjacentHTML('beforeend',
      '<table style="width:100%;text-align:left"><tr><th style="height:44px"><div><span>房产简称</span></div></th></tr></table>');
  });
  await press('写批注', '.launcher button');
  await page.locator('th span').click();
  await show('新批注');
  await page.keyboard.insertText('简称要和房产资料一致。');
  await press('保存批注');
  await press('‹ 这里的批注');
  await show('简称要和房产资料一致。');
  await until(() => ui(function () {
    const marker = this.querySelector('.pin[aria-label="批注 4"]');
    const box = marker.getBoundingClientRect();
    const text = document.querySelector('th span').getBoundingClientRect();
    return !marker.hidden && box.left >= text.right && box.left - text.right <= 10 &&
      box.top < text.bottom && box.bottom > text.top && box.right < this.querySelector('.drawer').getBoundingClientRect().left;
  }), '列表打开时，抽屉表头旁的标记应可见，不应被遮罩后面的输入框挤走');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/header-pin.png', import.meta.url)) });
  await press('批注 4', '.pin');
  await press('在侧栏打开');
  await show('在页面上定位');
  await press('关闭', '.drawer button');
  await page.locator('#under-sheet').evaluate(node => node.remove());

  // The background and drawer deliberately have the very same header text and markup.
  await page.evaluate(() => document.querySelector('main').append(document.querySelector('#scope-drawer table').cloneNode(true)));
  await press('写批注', '.launcher button');
  await page.locator('#scope-drawer th span').evaluate(node => {
    const range = document.createRange();
    range.selectNodeContents(node);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  await page.keyboard.press('Enter');
  await show('新批注');
  await page.keyboard.insertText('只标在退款审核的表头。');
  await press('保存批注');
  await show('只标在退款审核的表头。');
  await press('关闭', '.drawer button');
  await press('下一条批注', '.launcher button');
  await showCard(3);
  await show('1 / 3');
  await press('回复内容', 'textarea');
  await page.keyboard.insertText('审核草稿');
  await press('上一条批注', '.launcher button');
  await showCard(5);
  await show('3 / 3');
  await press('上一条批注', '.launcher button');
  await showCard(4);
  await show('2 / 3');
  await until(() => ui(function () {
    const card = this.querySelector('.thread-card').getBoundingClientRect();
    const other = this.querySelector('.pin[aria-label="批注 5"]').getBoundingClientRect();
    return other.width && (card.right <= other.left || card.left >= other.right ||
      card.bottom <= other.top || card.top >= other.bottom);
  }), '打开控件的浮卡不应挡住同一表头的划词标记');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/step-preview.png', import.meta.url)) });
  await page.locator('#scope-drawer').evaluate(sheet => {
    sheet.style.overflow = 'auto';
    sheet.querySelector('table').style.marginTop = '1000px';
  });
  await press('下一条批注', '.launcher button');
  await showCard(5);
  assert.ok(await page.locator('#scope-drawer').evaluate(sheet =>
    sheet.scrollTop > 0 && sheet.querySelector('th').getBoundingClientRect().bottom <= innerHeight),
  '应滚动弹窗内部，让原本屏幕外的批注目标可见');
  await press('下一条批注', '.launcher button');
  await showCard(3);
  assert.equal(await page.locator('#scope-drawer').evaluate(sheet => {
    sheet.style.removeProperty('overflow');
    sheet.querySelector('table').style.removeProperty('margin-top');
    return sheet.scrollTop;
  }), 0);
  assert.equal(await ui(function () { return this.querySelector('.thread-card textarea').value; }), '审核草稿');
  await page.keyboard.press('Escape');
  const sheetHTML = await page.locator('#scope-drawer').evaluate(node => node.outerHTML);

  // The same header carries an element pin and a text pin. Its coordinates
  // remain inside the dialog even after it leaves the table's scrollport.
  await page.locator('#scope-drawer table').evaluate(table => {
    const viewport = document.createElement('div');
    viewport.className = 'table-viewport';
    viewport.style.cssText = 'margin-left:160px;width:340px;overflow:auto';
    table.before(viewport);
    viewport.append(table);
    table.style.cssText = 'width:800px;table-layout:fixed;border-spacing:0;text-align:left';
    table.querySelector('th div').style.width = '110px';
    table.querySelector('tr').insertAdjacentHTML('afterbegin',
      '<th style="width:120px;position:sticky;left:0;background:white;z-index:1">固定列</th>');
  });
  const tableViewport = page.locator('.table-viewport');
  const headerHidden = hidden => ui(function (hidden) {
    return ['4', '5'].every(n => this.querySelector(`.pin[aria-label="批注 ${n}"]`).hidden === hidden) &&
      this.querySelector('.focus-mark').hidden === hidden;
  }, hidden);
  await pinHasColor(4, '#1456f0');
  await pinHasColor(5, '#1456f0');
  await press('批注 5', '.pin');
  await showCard(5);
  await tableViewport.evaluate(node => node.scrollLeft = 240);
  await until(() => headerHidden(true), '控件、划词标记和高亮不应跟着表头滚到表格外');
  await tableViewport.evaluate(node => node.scrollLeft = 0);
  await until(() => headerHidden(false), '滚回原处后标记和高亮应自动恢复');
  await tableViewport.evaluate(node => node.scrollLeft = 120);
  await until(() => headerHidden(true), '被固定列遮住的表头不应显示标记和高亮');
  await press('上一条批注', '.launcher button');
  await showCard(4);
  await until(() => headerHidden(false), '切换批注应把表头滚回可见位置');
  await page.keyboard.press('Escape');

  await page.locator('#scope-drawer').evaluate(node => node.remove());
  await press('本页批注 5', '.launcher button');
  await show('打开「退款审核」后可定位');
  assert.deepEqual(await ui(function () {
    return ['4','5'].map(n => this.querySelector(`.pin[aria-label="批注 ${n}"]`).hidden);
  }), [true, true], '抽屉关闭时控件和文字批注都不能挂到底层同名表头');
  await press('关闭', '.drawer button');
  await page.evaluate(html => document.body.insertAdjacentHTML('beforeend', html), sheetHTML);
  await pinHasColor(4, '#1456f0');
  await pinHasColor(5, '#1456f0');
  await press('批注 5', '.pin');
  await show('只标在退款审核的表头。');
  // A reused drawer shell (same DOM node and ID) can serve a different screen.
  await page.locator('#scope-drawer h2').evaluate(node => { node.textContent = '房源管理'; });
  await press('这里的批注 0', '.launcher button');
  await show('这个弹窗还没有批注');
  await page.locator('#scope-drawer h2').evaluate(node => { node.textContent = '退款审核'; });
  await pinHasColor(5, '#1456f0');

  // A later layer in paint order wins even if it is earlier in DOM order.
  await page.evaluate(() => {
    const top = document.createElement('section');
    top.id = 'top-modal';
    top.setAttribute('role', 'alertdialog');
    top.setAttribute('aria-modal', 'true');
    top.style.cssText = 'position:fixed;inset:18% 15%;padding:25px;background:#fff;z-index:102';
    top.textContent = '确认退款';
    document.body.prepend(top);
  });
  await until(() => ui(function () {
    return !this.querySelector('.pin:not([hidden])');
  }), '更上层的弹窗应隐藏抽屉的标记');
  await press('这里的批注 0', '.launcher button');
  await show('这个弹窗还没有批注');
  await page.evaluate(() => document.querySelector('#top-modal').remove());
  await pinHasColor(3, '#1456f0');
  await page.evaluate(() => {
    document.querySelector('#scope-drawer').remove();
    document.querySelector('#scope-mask').remove();
  });
  await pinHasColor(1, '#16734c');
  await show('本页批注');

  // Model an existing unscoped quote whose original surrounding text no longer matches.
  await worker.evaluate(async url => {
    const { registry } = await chrome.storage.local.get('registry');
    const key = 'page:' + registry.routes.find(route => route.url === url).id;
    const page = (await chrome.storage.local.get(key))[key];
    const anchor = page.threads.find(thread => thread.number === 5).records[0].anchor;
    delete anchor.layer;
    anchor.prefix = '旧版表头';
    await chrome.storage.local.set({ [key]: page });
  }, url);
  await page.reload();
  await pinHasColor(1, '#16734c');
  await expectAnnotatedPage();
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/revisit-preview.png', import.meta.url)) });
  await page.evaluate(html => {
    document.body.insertAdjacentHTML('beforeend', html);
    document.querySelector('main').append(document.querySelector('#scope-drawer table').cloneNode(true));
  }, sheetHTML);
  await pinHasColor(4, '#1456f0');
  await press('这里的批注 3', '.launcher button');
  await show('旧批注未记录弹窗，请确认位置');
  assert.ok(await ui(function () { return this.querySelector('.pin[aria-label="批注 5"]').hidden; }));
  await press('重新选位置', '.thread-status button');
  await page.locator('#scope-drawer th span').click();
  await show('只标在退款审核的表头。');
  await press('关闭', '.drawer button');
  await pinHasColor(5, '#1456f0');
  await page.locator('#scope-drawer').evaluate(node => node.remove());
  await pinHasColor(1, '#16734c');
  await press('本页批注 5', '.launcher button');
  await show('已结算订单不能退款。');
  await press('关闭', '.drawer button');
  await page.locator('#refund').evaluate(node => node.setAttribute('title', '已结算订单不能退款。'));
  await show('本页批注');
  assert.ok(await ui(function () { return this.querySelector('.drawer').hidden; }), '收起后不因页面变化反复展开');
  assert.equal(await ui(function () { return this.querySelector('.banner').hidden; }), true);

  site.source = changed;
  await page.reload();
  await show('页面已更新：V1 → V2');
  await expectAnnotatedPage();
  await press('查看变化');
  await show('退款原因');
  await press('批注');
  await press('批注 1', '.pin');
  await press('在侧栏打开');
  await show('当前 V2');
  await show('以财务入账时间为准。');
  await pinHasColor(1, '#16734c');
  await press('修改标注颜色', '.target-heading button');
  await press('紫色', '.pin-swatch');
  await pinHasColor(1, '#7547bd');
  await press('回复内容', 'textarea');
  await page.keyboard.insertText('V2 中继续适用。');
  await press('发送');
  await show('V2 中继续适用。');
  assert.deepEqual(await ui(function () {
    return [...this.querySelectorAll('.conversation li')].map(row =>
      [row.querySelector('button').textContent, row.querySelector('p').textContent,
        /\d{2}:\d{2}:\d{2}/.test(row.querySelector('time').title), row.getClientRects().length > 0]);
  }), [['V1', '已结算订单不能退款。', true, true], ['V1', '以财务入账时间为准。', true, true],
    ['V2', 'V2 中继续适用。', true, true]]);
  await page.screenshot({ path: preview });
  const orderHeight = await copyPng('share-order', '复制当前批注');
  assert.ok(await copyPng('share-order-full', '复制整段对话') > orderHeight);
  await copyPng('share-photo', '仅复制截图');

  await press('‹ 本页批注');
  assert.deepEqual(await ui(function () {
    const row = [...this.querySelectorAll('.thread')].find(item => item.querySelector('.num').textContent === '1');
    const copy = row.querySelector('.thread-copy'), meta = copy.lastElementChild;
    const tabs = this.querySelector('.tabs').getBoundingClientRect();
    const write = this.querySelector('.pick-entry').getBoundingClientRect();
    return [copy.firstElementChild.textContent, meta.textContent.replace(/\d\d:\d\d$/, 'HH:mm'),
      write.left > tabs.right && Math.abs((write.top + write.bottom) - (tabs.top + tabs.bottom)) < 2];
  }), ['已结算订单不能退款。', '退款 · V1 · 今天 HH:mm', true]);
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/list-preview.png', import.meta.url)),
    clip: await ui(function () { return this.querySelector('.drawer').getBoundingClientRect().toJSON(); }) });
  await press('只看紫色');
  assert.deepEqual(await ui(function () {
    return [...this.querySelectorAll('.list li:not([hidden]) .num')].map(node => node.textContent);
  }), ['1']);
  await press('搜索批注、回复或位置', '.thread-search input');
  await page.keyboard.insertText('入账时间');
  await show('找到 1 条批注');
  await show('回复：以财务入账时间为准。');
  await press('只看蓝色');
  await show('没找到匹配的批注');
  await until(() => ui(function () {
    return this.querySelector('.pin[aria-label="批注 1"]').hidden;
  }), '筛选后仍显示其他颜色的标记');
  await press('只看紫色');
  await press('1', '.thread .num');
  await show('V2 中继续适用。');
  await press('‹ 本页批注');
  await show('找到 1 条批注');
  assert.equal(await ui(function () {
    return this.querySelector('.color-filter [aria-pressed=true]').dataset.color;
  }), 'purple');
  await press('全部颜色');
  await press('清除搜索', '.search-clear');
  await page.keyboard.insertText('#999');
  await show('没找到匹配的批注');
  await press('清除搜索', '.search-clear');
  await page.keyboard.insertText('#2');
  assert.deepEqual(await ui(function () {
    return [...this.querySelectorAll('.list li:not([hidden]) .num')].map(node => node.textContent);
  }), ['2']);
  await press('清除搜索', '.search-clear');
  await press('1', '.thread .num');
  assert.deepEqual(await ui(function () {
    return [...this.querySelectorAll('.target-card h2, .conversation .note')].map(node => node.innerText);
  }), ['退款', '已结算订单不能退款。', '以财务入账时间为准。', 'V2 中继续适用。']);
  assert.ok(await ui(function () { return this.activeElement === this.querySelector('.reply-form textarea'); }));
  await page.keyboard.insertText('切回批注后仍保留这段草稿。');
  await page.mouse.click(680, 170);
  assert.equal(await ui(function () { return this.querySelector('.drawer').hidden; }), true);
  await press('批注 1', '.pin');
  assert.equal(await ui(function () { return this.querySelector('.thread-card textarea').value; }), '切回批注后仍保留这段草稿。');
  await press('在侧栏打开');
  await page.locator('#refund').evaluate(node => {
    Object.assign(node.style, { position: 'absolute', top: '1400px', left: '860px' });
  });
  await press('在页面上定位');
  await until(() => ui(function () {
    const node = document.querySelector('#refund');
    const rect = node.getBoundingClientRect();
    return this.querySelector('.drawer').hidden && !this.querySelector('.focus-mark').hidden &&
      document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === node;
  }), '定位没有滚动到目标，或者目标仍被侧栏挡住');
  await press('返回批注', '.launcher button');
  assert.equal(await ui(function () { return this.querySelector('.drawer textarea').value; }), '切回批注后仍保留这段草稿。');
  await page.locator('#refund').evaluate(node => {
    node.removeAttribute('style');
    window.scrollTo(0, 0);
  });
  await press('V1', '.conversation button');
  await show('版本 V1');
  await show('这个版本的批注');
  assert.ok(await ui(function () {
    return !this.querySelector('.version-source').open && this.querySelector('.thread-body').getClientRects().length;
  }));
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/version-preview.png', import.meta.url)),
    clip: await ui(function () { return this.querySelector('.drawer').getBoundingClientRect().toJSON(); }) });
  await press('HTML 源码', 'summary');
  await until(() => ui(function (html) {
    return this.querySelector('.version-source').open && this.querySelector('.version-source pre').textContent === html;
  }, original), '展开后应显示该版本的原始 HTML');
  await press('‹ 返回批注');
  await show('V2 中继续适用。');

  async function expectToolbar(groupName) {
    await until(() => ui(function (name) {
      const group = this.querySelector('.launcher .group-trigger');
      return group?.getClientRects().length && group.textContent === name &&
        this.querySelector('.launcher [aria-label="本页批注 0"]')?.getClientRects().length &&
        this.querySelector('.drawer').hidden && this.querySelector('.pick').hidden;
    }, groupName), '应只显示「' + groupName + '」的底部工具栏，不进入选点或展开侧栏');
  }

  // Exercise same-document navigation without changing the DOM under the old pin.
  await page.evaluate(() => history.pushState({}, '', '?view=other'));
  await quickEntry();
  let tool = await popup();
  assert.equal(await tool.evaluate(() => document.querySelector('#track').innerText), '加入并显示工具栏');
  assert.ok(await tool.evaluate(() => document.querySelector('#page-version').hidden &&
    document.querySelector('#open').hidden && document.querySelector('#enabled-actions .primary:not([hidden])').id === 'track'));
  await tool.click('track');
  await expectToolbar('未分组');
  tool = await popup();
  await tool.click('open');
  await show('当前 V1');
  await show('这页还没有批注');
  await page.goBack();
  await press('批注 1', '.pin');
  await press('在侧栏打开');
  await show('当前 V2');
  await page.evaluate(() => history.replaceState({}, '', '#退款'));
  await show('当前 V2');

  await press('＋ 添加解决方案');
  await page.keyboard.insertText('财务入账后，管理员也不能退款。');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/resolution-form.png', import.meta.url)),
    clip: await ui(function () { return this.querySelector('.drawer').getBoundingClientRect().toJSON(); }) });
  await press('保存方案');
  await show('部分解决 · 1 条方案');
  await press('关闭', '.drawer button');
  await pinHasColor(1, '#7547bd');
  await press('本页批注 5', '.launcher button');
  assert.deepEqual(await ui(function () {
    return [this.querySelector('.state-option[aria-pressed=true]').dataset.state,
      this.querySelectorAll('.list li:not([hidden]) .thread').length,
      this.querySelector('.list li:not([hidden]) .num')?.textContent];
  }), ['open', 4, '5']);
  await press('部分解决', '.state-option');
  await press('搜索批注、回复或位置', '.thread-search input');
  await page.keyboard.insertText('管理员');
  await show('找到 1 条批注');
  await show('解决方案：财务入账后，管理员也不能退款。');
  await press('全部', '.state-option');
  await press('1', '.thread .num');
  await show('部分解决 · 1 条方案');
  await press('关闭', '.drawer button');
  await press('批注 1', '.pin');
  await press('＋ 添加解决方案');
  await page.keyboard.press('Escape');
  await press('设为解决方案', '.thread-card button');
  await show('部分解决 · 2 条方案');
  await show('已采纳');
  await show('采纳回复');
  assert.equal(await ui(function () { return this.querySelector('.resolution .note').innerText; }), '以财务入账时间为准。');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/resolution-preview.png', import.meta.url)),
    clip: await ui(function () { return this.querySelector('.thread-card').getBoundingClientRect().toJSON(); }) });
  await press('设为解决方案', '.thread-card button');
  await show('部分解决 · 3 条方案');
  await press('撤销', '.solutions button');
  await show('部分解决 · 2 条方案');
  assert.deepEqual(await ui(function () {
    return [...this.querySelectorAll('.solutions .note')].map(note => note.innerText);
  }), ['以财务入账时间为准。', '财务入账后，管理员也不能退款。']);
  await press('标记全部已解决');
  await show('✓ 已解决');
  await press('关闭', '.thread-card button');
  await until(() => ui(function () {
    return this.querySelector('.pin[aria-label="批注 1"]').hidden;
  }), '已解决批注仍显示标记');

  site.source = fixture('订单原型', '<p>退款入口已调整。</p><button id="refund">申请退款</button><button id="case">创建售后工单</button>');
  await page.reload();
  await show('页面已更新：V2 → V3');
  await show('条批注值得复查');
  assert.ok(await ui(function () { return this.querySelector('.drawer').hidden; }));
  await press('查看批注', '.banner button');
  await show('文字变了：「退款」→「申请退款」');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/review-preview.png', import.meta.url)),
    clip: await ui(function () { return this.querySelector('.drawer').getBoundingClientRect().toJSON(); }) });
  await page.reload();
  await show('1 条待复查');
  assert.ok(await ui(function () {
    return this.querySelector('.drawer').hidden && this.querySelector('.banner').hidden &&
      !this.querySelector('.pin:not([hidden])');
  }), '原位置已失效，只保留待复查入口，不显示错位的标记或自动展开侧栏');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/pending-preview.png', import.meta.url)) });
  await press('1 条待复查', '.launcher button');
  await show('待复查 · 1 条批注');
  await press('#1　已结算订单不能退款。', '.review-item button');
  await show('V2 中继续适用。');
  await show('采纳回复');
  await press('解决记录 · 1', 'summary');
  await show('撤销方案');
  await show('财务入账后，管理员也不能退款。');
  await press('重新打开');
  await show('部分解决 · 2 条方案');
  await show('解决记录 · 2');
  await press('‹ 返回复查');
  await press('确认已复查');
  await show('已全部复查');
  await press('关闭', '.drawer button');
  await page.reload();
  await show('本页批注');
  assert.equal(await ui(function () { return this.querySelector('.pending-button').hidden; }), true);
  await press('本页批注 5', '.launcher button');
  await press('版本历史');
  await press('批注复查');
  await show('✓ 已复查');
  await show('文字变了：「退款」→「申请退款」');
  assert.ok(await ui(function () { return this.querySelector('.banner').hidden && !this.querySelector('.version-notice'); }));
  await press('批注');
  await press('部分解决', '.state-option');
  await show('未找到原位置');
  await press('1', '.thread .num');
  await until(() => ui(function () {
    return this.querySelector('.target-card .locate').disabled &&
      this.querySelector('.target-card .uncertain').textContent === '当前页面没找到原位置';
  }), '找不到的位置仍显示为可定位');
  await press('‹ 本页批注');
  const moveRefund = await until(() => ui(function () {
    const row = [...this.querySelectorAll('.list li')].find(row => row.querySelector('.num').textContent === '1');
    const button = row.querySelector('.thread-status button');
    if (!button.getClientRects().length) return;
    const box = button.getBoundingClientRect();
    return [box.left + box.width / 2, box.top + box.height / 2];
  }), '列表未提供重新选位置');
  await page.mouse.click(...moveRefund);
  await page.locator('#case').click();
  await until(() => ui(function () {
    return this.querySelector('.target-card h2')?.textContent === '创建售后工单' &&
      this.querySelector('.location-history')?.open === false &&
      this.querySelectorAll('.conversation li').length === 3;
  }), '批注详情没有区分新旧位置');
  await press('位置变更记录', 'summary');
  await show('原位置：退款');
  await show('移至：创建售后工单');

  site.source = original;
  await page.reload();
  await show('页面回到 V1');
  await show('1 条待复查');
  await press('关闭版本提醒');
  await show('1 条待复查');
  await page.reload();
  await show('1 条待复查');
  await until(() => ui(function () { return this.querySelector('.banner').hidden; }), '同版不重复显示回退');

  await page.goto(base + '/requirements');
  tool = await popup();
  await tool.click('track');
  await press('写批注', '.launcher button');
  await show('点一下要批注的位置，或拖选一段文字');
  const [left, right, y] = await page.locator('#rule').evaluate(node => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    return [rect.left + 1, rect.right - 1, rect.top + rect.height / 2];
  });
  await page.mouse.move(left, y);
  await page.mouse.down();
  await page.mouse.move(right, y, { steps: 10 });
  await page.mouse.up();
  await show('已结算订单以财务入账为准。');
  await page.keyboard.insertText('口头规则：财务入账后不可退款。');
  await press('保存批注');
  await show('口头规则：财务入账后不可退款。');
  site.requirements = fixture('需求说明', '<h2>退款规则</h2><p>已结算订单以财务入账为准。</p>');
  await page.reload();
  await show('页面已更新：V1 → V2');
  await until(() => ui(function () {
    const pin = this.querySelector('.pin');
    if (!pin || pin.hidden) return false;
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('main > p'));
    const quote = range.getBoundingClientRect(), box = pin.getBoundingClientRect();
    return box.right <= quote.left || box.left >= quote.right || box.bottom <= quote.top || box.top >= quote.bottom;
  }), '划词批注的标记不盖住所选文字');
  await press('批注 1', '.pin');

  const oldRequirements = (await readStorage()).registry.routes.find(item => item.title === '需求说明');
  const oldTab = await browser.newPage();
  const oldSession = await browser.newCDPSession(oldTab);
  await oldTab.goto(base + '/requirements');
  await expectAnnotatedPage(oldSession);
  await page.bringToFront();
  await press('标记全部已解决');
  await show('✓ 已解决');
  assert.equal(await ui(function () { return this.querySelector('.resolution .note'); }), null);
  await oldTab.bringToFront();
  await until(() => ui(function () { return this.querySelector('.pin').hidden; }, null, oldSession),
    '其他标签页没有隐藏已解决的标记');
  await page.bringToFront();
  await press('重新打开');
  await show('解决记录 · 1');
  await oldTab.bringToFront();
  await expectAnnotatedPage(oldSession);
  await page.bringToFront();
  await page.goto(base + '/rules');
  tool = await popup();
  await tool.evaluate(() => document.querySelector('#replacement summary').click());
  await tool.select('previous', oldRequirements.id);
  await tool.click('replace');
  await show('当前 V2');
  await show('口头规则：财务入账后不可退款。');
  await quickEntry(oldSession);
  await oldTab.close();

  await page.goto(base + '/example');
  tool = await popup();
  await tool.evaluate(() => document.querySelector('#settings summary').click());
  await tool.select('project', '');
  await tool.type('project-name', '订单迭代');
  await tool.type('title', '交互评审');
  await tool.click('track');
  await expectToolbar('订单迭代');
  await press('收起工具栏');
  tool = await popup();
  await tool.click('open');
  await show('当前 V1');
  await show('交互评审');
  await show('订单迭代');

  const { registry: beforeEdit } = await readStorage();
  const originalRoute = beforeEdit.routes.find(item => item.url === url);
  const destination = beforeEdit.projects.find(item => item.name === '订单迭代');
  tool = await popup();
  assert.equal(await tool.evaluate(() => document.querySelector('#enabled-actions .primary').id), 'open');
  assert.equal(await tool.evaluate(() => document.querySelector('#page-version').innerText), '当前 V1');
  await tool.screenshot();
  await tool.click('track');
  await expectToolbar('订单迭代');
  await page.reload();
  await expectToolbar('订单迭代');
  await page.locator('#refund').click();
  assert.ok(await page.locator('#result').isVisible(), '显示工具栏后网页按钮应能正常点击');

  await page.goto(url);
  await press('本页批注 5', '.launcher button');
  await show('当前 V1');
  tool = await popup();
  assert.equal(await tool.evaluate(() => document.querySelector('#page-version').innerText), '当前 V1', '回退后显示当前版本而非最大版本号');
  await tool.evaluate(() => document.querySelector('#settings summary').click());
  assert.equal(await tool.evaluate(() => document.getElementById('title').value), '订单原型');
  await tool.screenshot(settingsPreview);
  await tool.type('title', '订单原型 · 开发');
  await tool.select('project', destination.id);
  await tool.click('save');
  await until(() => tool.evaluate(() => document.getElementById('status').textContent === '已保存页面设置'), '工具栏未确认保存');
  await show('订单原型 · 开发');
  await show('订单迭代');
  await tool.evaluate(() => { setTimeout(() => window.close()); });

  async function saveActionComment(text) {
    await page.locator('#action').click();
    await show('新批注');
    await page.keyboard.insertText(text);
    await press('保存批注');
    await show(text);
  }

  // Explicitly add virtual routes. Never infer membership from the URL or a legacy rule.
  await page.goto(base + '/expenses/');
  tool = await popup();
  await tool.evaluate(() => document.querySelector('#settings summary').click());
  await tool.select('project', '');
  await tool.type('project-name', '费用审批原型');
  await tool.click('track');
  await press('写批注', '.launcher button');
  await show('点一下要批注的位置，或拖选一段文字');
  await saveActionComment('入口上的确认规则。');
  const existingEntry = (await readStorage()).registry.routes.find(item => item.url === base + '/expenses/');
  await worker.evaluate(async ({ scope, projectId }) => {
    const { registry } = await chrome.storage.local.get('registry');
    registry.prototypes = [{ id: 'old', scope, projectId, title: '旧目录规则' }];
    await chrome.storage.local.set({ registry });
  }, { scope: base + '/expenses/', projectId: existingEntry.groupIds[0] });
  await press('关闭', '.drawer button');
  await page.locator('#orders').click();
  await quickEntry();
  await page.evaluate(() => { document.title = '费用订单'; });
  await press('分组', '.quick-group');
  await show('将当前页面加入');
  assert.ok(!(await readStorage()).registry.routes.some(item => item.url === base + '/expenses/orders'));
  await press('费用审批原型', '.group-menu button');
  await press('本页批注 0', '.launcher button');
  await show('这页还没有批注');
  await press('关闭', '.drawer button');
  await press('写批注', '.launcher button');
  await saveActionComment('仅订单菜单里的确认规则。');
  await show('费用订单');
  await show('当前 V1');
  await page.locator('#home').click();
  await expectAnnotatedPage();
  await press('批注 1', '.pin');
  await press('在侧栏打开');
  await show('费用审批原型');
  await show('入口上的确认规则。');

  await page.locator('#outside').click();
  await quickEntry();
  assert.ok(!(await readStorage()).registry.routes.some(item => item.url.endsWith('/expenses-other')));

  await page.goto(base + '/expenses/guide.html');
  await quickEntry();
  tool = await popup(true);
  assert.ok(await tool.evaluate(() => document.querySelector('#tracked').innerText.trim() === '本站已启用' && !document.querySelector('#prototype-settings')));
  await tool.evaluate(() => { setTimeout(() => window.close()); });
  await press('分组', '.quick-group');
  await press('费用审批原型', '.group-menu button');
  await press('本页批注 0', '.launcher button');
  await show('当前 V1');

  await page.goto(base + '/reconcile.html#/orders');
  await quickEntry();
  await press('分组', '.quick-group');
  await press('＋ 新建分组', '.group-menu button');
  await page.keyboard.insertText('对账原型');
  await press('创建', '.group-form button');
  await press('写批注', '.launcher button');
  await show('点一下要批注的位置');
  await saveActionComment('仅订单路由的规则。');
  await page.locator('#hash-settings').click();
  await quickEntry();
  await page.evaluate(() => { document.title = '对账设置'; });
  await press('分组', '.quick-group');
  await press('对账原型', '.group-menu button');
  await until(() => ui(function () {
    return this.querySelector('.launcher [aria-label="本页批注 0"]') && this.querySelector('.group-trigger').textContent === '对账原型';
  }), '新路由没有切换到目标组');
  await page.evaluate(() => {
    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-label', '公摊范围');
    dialog.innerHTML = '<button id="share-type">计费方式</button>';
    document.body.append(dialog);
    dialog.showModal();
  });
  await press('这里的批注 0', '.launcher button');
  await press('搜索批注、回复或位置', '.thread-search input');
  await page.keyboard.insertText('规则');
  await show('没找到匹配的批注');
  await press('整个分组', '.search-scopes button');
  await show('仅订单路由的规则。');
  await press('关闭', '.drawer button');
  await press('写批注', '.launcher button');
  await page.locator('#share-type').click();
  await show('新批注');
  await page.keyboard.insertText('仅设置路由的规则。');
  await press('保存批注');
  await show('仅设置路由的规则。');
  await press('回复内容', 'textarea');
  await page.keyboard.insertText('公摊比例按建筑面积算。');
  await press('发送');
  await show('公摊比例按建筑面积算。');
  await show('对账设置');
  await show('当前 V1');
  await page.locator('dialog[aria-label="公摊范围"]').evaluate(dialog => dialog.close());
  await page.goBack();
  await expectAnnotatedPage();
  await press('批注 1', '.pin');
  await show('仅订单路由的规则。');
  await press('在侧栏打开');

  await press('‹ 本页批注');
  await press('搜索批注、回复或位置', '.thread-search input');
  await page.keyboard.insertText('公摊比例');
  await show('没找到匹配的批注');
  await press('整个分组', '.search-scopes button');
  await show('找到 1 条批注');
  await show('匹配到回复');
  await press('只看紫色');
  await show('整个分组里没有匹配的批注。');
  await press('只看蓝色');
  await show('找到 1 条批注');
  await press('全部颜色');
  await show('匹配到回复');
  assert.equal(await ui(function () { return this.querySelector('.prototype-results .result-path').textContent; }), '对账设置 › 公摊范围');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/prototype-search.png', import.meta.url)),
    clip: await ui(function () { return this.querySelector('.drawer').getBoundingClientRect().toJSON(); }) });
  await press('2', '.prototype-results .num');
  await show('仅设置路由的规则。');
  await show('公摊比例按建筑面积算。');
  await show('请打开「公摊范围」弹窗');
  await press('看当时的位置 · V1', '.search-target summary');
  await until(() => ui(function () { return this.querySelector('.search-target img')?.naturalWidth > 0; }), '跨页面批注未载入其附图');
  await copyPng('share-search');
  assert.equal(page.url(), base + '/reconcile.html#/orders');
  const destinationTab = browser.waitForEvent('page');
  await press('去所在页面');
  const opened = await destinationTab;
  await opened.waitForURL(base + '/reconcile.html#/settings');
  await opened.close();
  await page.bringToFront();
  await press('‹ 搜索结果');
  await show('找到 1 条批注');
  assert.equal(await ui(function () { return this.querySelector('.thread-search input').value; }), '公摊比例');
  await press('清除搜索', '.search-clear');
  await page.keyboard.insertText('入口上的确认规则');
  await press('整个分组', '.search-scopes button');
  await show('整个分组里没有匹配的批注');
  await press('清除搜索', '.search-clear');
  await press('1', '.thread .num');

  tool = await popup();
  await tool.click('export');
  const download = await until(async () => (await readdir(downloads)).find(path => path.endsWith('.json')), '导出未生成 JSON 文件');
  assert.match(download, /^draftpins-\d{4}-\d{2}-\d{2}\.json$/);
  const backup = JSON.parse(await readFile(join(downloads, download), 'utf-8'));
  assert.equal(backup.format, 'prototype-notes');
  const { registry } = await readStorage();
  assert.equal(backup.pages.length, 12);
  assert.deepEqual(registry.projects.map(item => item.name), ['未分组', '订单迭代', '费用审批原型', '对账原型']);
  const prototype = backup.pages.find(item => item.url === url);
  assert.equal(prototype.id, originalRoute.id);
  assert.equal(prototype.title, '订单原型 · 开发');
  assert.deepEqual(prototype.groupIds, ['personal', destination.id]);
  assert.ok(prototype.threads.every(t => t.groupId === 'personal'));
  assert.deepEqual(prototype.visits.map(item => [item.from, item.to, item.kind]), [
    [null, 1, 'new'], [1, 2, 'new'], [2, 3, 'new'], [3, 1, 'return']
  ]);
  assert.equal(prototype.versions[0].html, original);
  assert.deepEqual(prototype.threads[0].records.map(item => item.version), [1, 1, 2, 3]);
  assert.equal(prototype.threads[0].pinColor, 'purple');
  assert.equal(backup.attachments[prototype.threads[0].attachmentId], originalImage);
  const outline = prototype.threads[0].attachmentBounds;
  assert.ok(outline.left < outline.right && outline.top < outline.bottom);
  assert.equal(prototype.threads[0].records.some(r => r.attachmentId || r.image), false);
  assert.equal(prototype.threads[1].pinColor, undefined);
  assert.equal(prototype.threads[1].attachmentId, undefined);
  assert.ok(prototype.threads[0].records.every(item => !Number.isNaN(Date.parse(item.at))));
  assert.equal(prototype.threads[1].records[0].anchor.description, '发票详情');
  const queryPage = backup.pages.find(item => item.url === url + '?view=other');
  assert.notEqual(queryPage.id, prototype.id);
  assert.equal(queryPage.versions.length, 1);
  assert.equal(queryPage.threads.length, 0);
  const doc = backup.pages.find(item => item.title === '需求说明');
  assert.equal(doc.url, base + '/rules');
  assert.deepEqual(doc.groupIds, originalRoute.groupIds);
  assert.equal(doc.threads[0].records[0].anchor.exact, '已结算订单以财务入账为准。');
  assert.deepEqual(backup.prototypes.map(item => item.scope), [base + '/expenses/']);
  const byPath = path => backup.pages.find(item => item.url === base + path);
  assert.equal(byPath('/expenses/').id, existingEntry.id);
  assert.equal(byPath('/expenses/').threads[0].records[0].body, '入口上的确认规则。');
  assert.equal(byPath('/expenses/orders').threads[0].records[0].body, '仅订单菜单里的确认规则。');
  assert.equal(byPath('/expenses/orders').versions[0].html, shell);
  assert.equal(byPath('/expenses/orders').entryUrl, base + '/expenses/');
  assert.equal(byPath('/expenses/guide.html').versions[0].html, guide);
  assert.equal(byPath('/reconcile.html#/orders').threads[0].records[0].body, '仅订单路由的规则。');
  assert.equal(byPath('/reconcile.html#/settings').threads[0].records[0].body, '仅设置路由的规则。');

  // Reload the unpacked extension just as a developer would after installing an update.
  await press('回复内容', 'textarea');
  await page.keyboard.insertText('还没发送的草稿');
  const manager = await browser.newPage();
  await manager.goto('chrome://extensions');
  const restarted = browser.waitForEvent('serviceworker');
  await manager.evaluate(async id => {
    await chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });
    await chrome.developerPrivate.reload(id, { failQuietly: true });
  }, new URL(popupUrl).host);
  const updatedWorker = await restarted;
  assert.deepEqual(await updatedWorker.evaluate(() => chrome.scripting.getRegisteredContentScripts()), []);
  await manager.close();
  await press('修改标注颜色', '.target-heading button');
  await press('橙色', '.pin-swatch');
  await show('当前页面已和 DraftPins 断开');
  await show('刷新前请先复制未发送的回复');
  assert.deepEqual(await ui(function () {
    return [this.querySelector('.pin-swatch[aria-pressed=true]').getAttribute('aria-label'),
      this.querySelector('.reply-form textarea').value];
  }), ['蓝色', '还没发送的草稿']);
  await press('刷新原型页', '.pin-feedback button');
  await expectAnnotatedPage();
  await pinHasColor(1, '#1456f0');
  await press('批注 1', '.pin');
  await press('在侧栏打开');
  await press('修改标注颜色', '.target-heading button');
  await press('橙色', '.pin-swatch');
  await pinHasColor(1, '#aa4a12');
  await page.reload();
  await pinHasColor(1, '#aa4a12');
  // A comment without an attachment still supports text-only sharing.
  await page.goto('about:blank');
  await page.goto(base + '/reconcile.html#/orders');
  await expectAnnotatedPage();
  await press('写批注', '.launcher button');
  await page.locator('#action').click();
  await page.keyboard.insertText('不附位置截图也能保存文字。');
  await press('附上位置截图（仅本机）', '.capture-option');
  await press('保存批注');
  await show('不附位置截图也能保存文字。');
  assert.ok(await ui(function () {
    return !this.querySelector('.location-photo') && this.querySelector('.conversation').textContent.includes('不附位置截图也能保存文字。');
  }));
  await press('选择复制方式');
  assert.ok(await ui(function () { return this.querySelector('.copy-options:popover-open button:disabled')?.textContent.includes('无截图'); }));
  await page.keyboard.press('Escape');
  const textHeight = await copyPng('share-text', '复制当前批注');
  await browser.grantPermissions([], { origin: base });
  await press('选择复制方式');
  await press('复制当前批注');
  await press('下载 PNG');
  await until(async () => (await readdir(downloads)).includes('DraftPins-3.png'), '未能下载批注图片');
  await browser.clearPermissions();
  await press('更多操作', '.thread-nav button');
  await press('删除整段对话');
  await show('删除批注 #3？');
  await press('取消', '.delete-confirm button');
  assert.ok(await ui(function () { return this.querySelector('.delete-confirm').hidden; }));
  await press('更多操作', '.thread-nav button');
  await press('删除整段对话');
  await press('确认删除');
  await show('仅订单路由的规则。');
  await press('＋ 写批注', '.pick-entry');
  await saveActionComment('删除后继续批注。');
  await show('删除后继续批注。');
  assert.equal(await ui(function () { return this.querySelector('.target-card .num').textContent; }), '#4');

  // Existing attachments predate stored outline coordinates.
  await updatedWorker.evaluate(async key => {
    const saved = (await chrome.storage.local.get(key))[key];
    delete saved.threads[0].attachmentBounds;
    await chrome.storage.local.set({ [key]: saved });
  }, 'page:' + prototype.id);
  await page.goto(url);
  await expectToolbar('订单迭代');
  await press('订单迭代', '.group-trigger');
  await press('未分组', '.group-menu button');
  await press('本页批注 5', '.launcher button');
  await press('部分解决', '.state-option');
  await press('1', '.thread .num');
  await show('以财务入账时间为准。');
  assert.ok(await copyPng('share-legacy', '复制当前批注') > 480);
  await press('更多操作', '.thread-nav button');
  await press('删除整段对话');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/delete-preview.png', import.meta.url)),
    clip: await ui(function () { return this.querySelector('.drawer').getBoundingClientRect().toJSON(); }) });
  await press('确认删除');
  await page.reload();
  await press('本页批注 4', '.launcher button');
  assert.ok(await ui(function () { return !this.querySelector('.pin[aria-label="批注 1"]'); }));
  assert.ok(await ui(function () { return this.querySelector('.pending-button').hidden; }), '删除批注应清掉对应待复查项');
  const remaining = await updatedWorker.evaluate(() => chrome.storage.local.get(null));
  assert.equal(remaining['attachment:' + prototype.threads[0].attachmentId], undefined);
  const saved = remaining['page:' + prototype.id];
  assert.ok(saved.visits.every(visit => !visit.reviews?.personal?.some(item => item.id === prototype.threads[0].id)));
  assert.deepEqual(saved.threads.map(thread => thread.number), [2, 3, 4, 5]);
  assert.deepEqual(saved.versions.map(item => item.number), [1, 2, 3]);

  await page.goto(base + '/expenses/guide.html');
  await show('写批注');
  tool = await popup(true);
  await tool.click('open');
  await press('＋ 写批注', '.pick-entry');
  await press('框选区域');
  const fees = await page.locator('#fees tbody').boundingBox();
  const drag = async (x, y, endX, endY) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 5 });
    await page.mouse.up();
  };
  await drag(fees.x + 2, fees.y + 2, fees.x + fees.width - 40, fees.y + fees.height - 25);
  await show('附上截图');
  const originalBody = '这三户按建筑面积分摊。';
  const editedBody = '这三户按建筑面积分摊，空置房也计入。';
  await page.keyboard.insertText(originalBody);
  async function resize(corner, x, y) {
    const handle = await ui(function (corner) {
      const node = this.querySelector('.resizable .handle.' + corner);
      const r = node.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return this.elementFromPoint(x, y) === node ? [x, y] : null;
    }, corner);
    assert.ok(handle, corner + ' 拖点被遮挡');
    await drag(...handle, x, y);
    const rect = await ui(function () { return this.querySelector('.focus-mark').getBoundingClientRect().toJSON(); });
    assert.ok(Math.abs((corner.includes('w') ? rect.left + 2 : rect.right - 2) - x) <= 1 &&
      Math.abs((corner.includes('n') ? rect.top + 2 : rect.bottom - 2) - y) <= 1, corner + ' 拖动后蓝框未更新');
    return rect;
  }
  await resize('se', fees.x + fees.width - 2, fees.y + fees.height - 2);
  const shot = name => page.screenshot({ path: fileURLToPath(new URL('../test-results/' + name + '.png', import.meta.url)),
    clip: { x: 60, y: fees.y - 90, width: 880, height: 440 } });
  await shot('area-compose');
  await press('保存批注');
  await showCard(3);
  await press('引用回复', '.thread-card button');
  await page.keyboard.insertText('空置房也计入。');
  await press('取消引用');
  assert.equal(await ui(function () { return this.querySelector('.reply-form textarea').value; }), '空置房也计入。');
  await press('引用回复');
  await press('发送');
  await show('空置房也计入。');
  await shot('area-thread');
  await press('选择复制方式');
  await show('复制整段对话');
  await shot('copy-menu');
  await page.keyboard.press('Escape');
  assert.ok(await ui(function () { return !this.querySelector('.copy-options:popover-open') && !this.querySelector('.thread-card').hidden; }));
  await press(originalBody, '.conversation button.quote-text');
  await copyPng('share-area', '复制当前批注');
  assert.ok(await copyPng('share-thread', '复制整段对话') > textHeight + 180);
  await press('编辑批注');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(editedBody);
  await shot('area-edit');
  await press('保存修改');
  await show('已编辑');
  await press('已编辑 · 查看修改记录', 'summary');
  await show(originalBody);
  await page.keyboard.press('Escape');
  await page.reload();
  await pinHasColor(3, '#1456f0');
  await page.locator('#fees').evaluate(table => { table.style.marginTop = '85px'; });
  await press('批注 3', '.pin');
  await show(editedBody);
  await until(() => ui(function () {
    const area = this.querySelector('.focus-mark').getBoundingClientRect();
    const box = document.querySelector('#fees tbody').getBoundingClientRect();
    return ['left', 'right', 'top', 'bottom'].every(key => Math.abs(area[key] - box[key]) <= 1);
  }), '刷新及表格移动后仍应标出框选的三行');
  assert.deepEqual(await ui(function () {
    return [...this.querySelectorAll('.thread-card .conversation > li > .note')].map(node => node.textContent);
  }), [editedBody, '空置房也计入。']);
  assert.equal(await ui(function () { return this.querySelector('.conversation .quote-text').textContent; }), originalBody);
  await press(originalBody, '.conversation button.quote-text');
  assert.ok(await ui(function () { return this.querySelector('.edit-history').open; }));
  await press('在侧栏打开');
  await press('查看原图 · V1', 'summary');
  await until(() => ui(function () { return this.querySelector('.location-photo img')?.naturalWidth; }), '框选截图未保存');
  // The blue outline encloses the three body rows, not the header and two rows.
  assert.deepEqual(await ui(function () {
    const img = this.querySelector('.location-photo img');
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return [75, 120, 165].map(y => {
      const pixels = ctx.getImageData(42, y - 6, 80, 12).data;
      return pixels.some((value, index) => index % 4 === 0 && value < 110);
    });
  }), [true, true, true], '图片里的框选位置与表格行不一致');
  await press('编辑批注');
  await page.keyboard.insertText('放弃修改');
  await press('取消', '.edit-form button');
  await show(editedBody);
  await press('‹ 本页批注');
  await press('搜索批注、回复或位置', '.thread-search input');
  await page.keyboard.insertText('分摊，空置');
  await show('找到 1 条批注');
  await press('整个分组', '.search-scopes button');
  await show('匹配到批注');
  await press('关闭', '.drawer button');
  await page.evaluate(() => {
    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-label', '公摊费用明细');
    dialog.style.cssText = 'width:520px;height:300px;overflow:auto';
    dialog.innerHTML = '<div style="height:900px"><p>分摊方式</p><button>按面积分摊</button></div>';
    document.body.append(dialog);
    dialog.showModal();
  });
  await press('这里的批注 0', '.launcher button');
  await show('这个弹窗还没有批注');
  await press('只看蓝色');
  await press('整个分组', '.search-scopes button');
  await show(editedBody);
  assert.equal(await ui(function () {
    return this.querySelector('.prototype-results .thread-body').textContent;
  }), editedBody);
  await press('关闭', '.drawer button');
  await press('写批注');
  await press('框选区域');
  const dialog = page.locator('dialog');
  const bounds = await dialog.boundingBox();
  await drag(bounds.x + 320, bounds.y + 150, bounds.x + 35, bounds.y + 40);
  await show('附上截图');
  await page.keyboard.insertText('只在公摊明细内显示。');
  await press('附上截图', '.capture-option');
  await press('保存批注');
  await showCard(4);
  await page.keyboard.press('Escape');
  await pinHasColor(4, '#1456f0');
  await dialog.evaluate(node => node.scrollTop = 410);
  await until(() => ui(function () { return !this.querySelector('.pin:not([hidden])'); }), '滚出弹窗的区域不应保留标记');
  await press('这里的批注 1', '.launcher button');
  await press('4', '.thread .num');
  await press('在页面上定位');
  await pinHasColor(4, '#1456f0');
  await dialog.evaluate(node => node.close());
  await pinHasColor(3, '#1456f0');
  assert.ok(await ui(function () { return this.querySelector('.pin[aria-label="批注 4"]').hidden; }));

  // An old reply can be removed independently, even after a reload and a later edit.
  await press('批注 3', '.pin');
  await press('引用回复', '.thread-card button');
  await press('在侧栏打开');
  assert.equal(await ui(function () { return this.querySelector('.quote-draft span').textContent; }), editedBody);
  await press('回复内容', 'textarea');
  await page.keyboard.insertText('以最新面积为准。');
  await press('发送');
  await show('以最新面积为准。');
  await page.keyboard.press('Escape');
  await press('批注 3', '.pin');
  await press('删除回复', '.thread-card button');
  await show('只删除这条回复？');
  await press('取消', '.reply-confirm button');
  await show('空置房也计入。');
  await press('在侧栏打开');
  await press('回复操作');
  await press('删除回复', '.conversation button');
  await press('确认删除', '.reply-confirm button');
  await until(() => ui(function () { return this.querySelectorAll('.conversation > li').length === 2; }), '没有只删除目标回复');
  await page.reload();
  await press('批注 3', '.pin');
  await show('以最新面积为准。');
  assert.deepEqual(await ui(function () {
    return [...this.querySelectorAll('.conversation > li > .note')].map(node => node.textContent);
  }), [editedBody, '以最新面积为准。']);
  await press('调整范围', '.thread-card button');
  const adjusted = await resize('nw', fees.x + 25, fees.y + 25);
  await press('保存范围');
  await show('以最新面积为准。');
  await press('在侧栏打开');
  await show('位置变更记录');
  await press('更多操作', '.thread-nav button');
  await press('调整范围', '.thread-nav button');
  await resize('sw', fees.x + 45, fees.y + 96);
  await press('取消', '.composer button');
  await press('关闭', '.drawer button');
  await page.reload();
  await press('批注 3', '.pin');
  await show(editedBody);
  const restored = await until(() => ui(function () {
    const box = this.querySelector('.focus-mark').getBoundingClientRect();
    return box.width && box.height && box.toJSON();
  }), '没有恢复框选高亮');
  for (const edge of ['left', 'right', 'top', 'bottom']) {
    assert.equal(Math.round(restored[edge]), Math.round(adjusted[edge]), '保存后取消调整不应改变 ' + edge);
  }
  await press('在侧栏打开');
  await press('查看原图 · V1', 'summary');
  await until(() => ui(function () { return this.querySelector('.location-photo img')?.naturalWidth; }), '调整范围或删除回复丢失了原图');
  await press('关闭', '.drawer button');

  // Clicking a tall panel (not explicitly drawing a marquee) must expose all four grips.
  await page.evaluate(() => {
    const tree = document.createElement('div');
    tree.id = 'property-tree';
    tree.style.cssText = 'position:fixed;left:20px;top:115px;width:220px;bottom:12px;padding:16px;background:white';
    tree.textContent = 'khb项目 · 宁安新区第一花园';
    document.body.append(tree);
  });
  await press('写批注', '.launcher button');
  await page.locator('#property-tree').click();
  await show('新批注');
  await page.keyboard.insertText('只针对这个楼栋。');
  await press('附上位置截图（仅本机）', '.capture-option');
  assert.ok(await ui(function () {
    const rect = this.querySelector('.focus-mark').getBoundingClientRect();
    return this.querySelector('.composer').getBoundingClientRect().left > rect.right;
  }), '高面板的输入框不应遮住上方拖点');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/tree-resize.png', import.meta.url)),
    clip: { x: 0, y: 90, width: 630, height: 750 } });
  await resize('ne', 226, 142);
  await resize('nw', 39, 157);
  await resize('se', 216, 620);
  await resize('sw', 53, 589);
  assert.deepEqual(await ui(function () {
    return [this.querySelector('.composer textarea').value, this.querySelector('.composer input').checked];
  }), ['只针对这个楼栋。', false]);
  await press('保存批注');
  await showCard(5);
  const state = await updatedWorker.evaluate(() => chrome.storage.local.get(null));
  const route = state.registry.routes.find(item => item.url.endsWith('/expenses/guide.html'));
  const [area, , tree] = state['page:' + route.id].threads;
  assert.deepEqual(area.records.map(item => item.kind), ['create', 'add', 'move']);
  assert.equal(area.records[0].edits[0].body, editedBody);
  assert.deepEqual(area.records[1].quote, { at: area.records[0].at, revision: 1 });
  assert.equal(tree.records[0].anchor.kind, 'area');
  assert.equal(tree.attachmentId, undefined);

  // Deleting the first message must not discard its anchor, image or later replies.
  await page.reload();
  await press('批注 3', '.pin');
  await press('删除首条', '.thread-card button');
  await show('删除首条及其修改记录？');
  await press('取消', '.reply-confirm button');
  await show(editedBody);
  await press('在侧栏打开');
  await press('首条批注操作');
  await press('删除首条', '.conversation button');
  await show('回复、标记和附图会保留。');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/delete-first.png', import.meta.url)),
    clip: await ui(function () { return this.querySelector('.drawer').getBoundingClientRect().toJSON(); }) });
  await press('确认删除', '.reply-confirm button');
  await until(() => ui(function () {
    const list = this.querySelector('.drawer .conversation');
    return list?.children.length === 1 && !list.querySelector('.edit-history') &&
      list.querySelector('.note').textContent === '以最新面积为准。';
  }), '首条及其编辑记录未删除，或回复被误删');
  await show('引用的消息已删除');
  const afterDelete = await updatedWorker.evaluate(() => chrome.storage.local.get(null));
  const kept = afterDelete['page:' + route.id].threads[0];
  assert.equal(kept.id, area.id);
  assert.equal(kept.number, area.number);
  assert.deepEqual(kept.records[0].anchor, area.records[0].anchor);
  assert.deepEqual(kept.attachmentBounds, area.attachmentBounds);
  await copyPng('share-moved', '复制当前批注');
  assert.equal(kept.records[0].body, undefined);
  assert.equal(kept.records[0].edits, undefined);
  assert.deepEqual(kept.records.slice(1), area.records.slice(1));
  assert.equal(afterDelete['attachment:' + kept.attachmentId], state['attachment:' + area.attachmentId]);
  await page.reload();
  await press('本页批注 3', '.launcher button');
  await show('以最新面积为准。');
  await press('搜索批注、回复或位置', '.thread-search input');
  await page.keyboard.insertText('按建筑面积分摊');
  await show('没找到匹配的批注');
  await press('整个分组', '.search-scopes button');
  await show('整个分组里没有匹配的批注。');
  await press('关闭', '.drawer button');
  await press('批注 3', '.pin');
  await press('编辑批注');
  await page.keyboard.insertText('含公区。');
  await press('保存修改');
  await show('以最新面积为准。含公区。');
  await press('删除批注', '.conversation button');
  await show('这是最后一条');
  await press('确认删除', '.reply-confirm button');
  await press('本页批注 2', '.launcher button');
  const finalState = await updatedWorker.evaluate(() => chrome.storage.local.get(null));
  assert.equal(finalState['attachment:' + area.attachmentId], undefined);
  assert.deepEqual(finalState['page:' + route.id].threads.map(item => item.number), [4, 5]);

  async function attachImage(type, selector = '.composer form, .edit-form') {
    await ui(function ({ type, selector, image }) {
      const form = this.querySelector(selector);
      const transfer = new DataTransfer();
      const bytes = Uint8Array.from(atob(image.split(',')[1]), c => c.charCodeAt(0));
      transfer.items.add(new File([bytes], '参考图.webp', { type: 'image/webp' }));
      const event = type === 'paste' ? new ClipboardEvent(type, { clipboardData: transfer, bubbles: true })
        : new DragEvent(type, { dataTransfer: transfer, bubbles: true });
      form.querySelector('textarea').dispatchEvent(event);
    }, { type, selector, image: originalImage });
  }

  // Link through a same-document menu, then across a full document navigation.
  await page.goto(base + '/expenses/');
  await press('批注 1', '.pin');
  await press('关联其他页面');
  await show('请在此标签页切换到其他页面');
  await page.locator('#orders').click();
  await pinHasColor(2, '#1456f0');
  await press('选择位置', '.link-bar button');
  await page.locator('#home').click();
  await press('附上截图', '.composer .capture-option');
  await press('确认关联');
  await show('关联 2 个页面');
  await showCard(1);
  assert.ok(await ui(function () { return Boolean(this.querySelector('.pin[aria-label="批注 1"] .chain')); }));
  await press('回复内容', '.thread-card textarea');
  await page.keyboard.insertText('订单页面也要校验。');
  await attachImage('paste', '.thread-card .reply-form');
  await press('发送');
  await show('订单页面也要校验。');
  await press('在侧栏打开');
  await until(() => ui(function () {
    return this.querySelector('.drawer .conversation li:last-child img')?.naturalWidth;
  }), '侧栏未显示关联回复的图片');
  await press('修改标注颜色', '.target-heading button');
  await press('绿色', '.pin-swatch');
  await pinHasColor(1, '#16734c');
  await press('更多操作', '.thread-nav button');
  await press('关联其他页面');
  await show('请在此标签页切换到其他页面');
  await page.goto(base + '/expenses/guide.html');
  await press('选择位置', '.link-bar button');
  await page.locator('th').first().click();
  await press('附上截图', '.composer .capture-option');
  await press('确认关联');
  await show('关联 3 个页面');
  await show('订单页面也要校验。');
  await until(() => ui(function () {
    return this.querySelector('.thread-card .conversation li:last-child img')?.naturalWidth;
  }), '关联页未显示共享消息图片');
  const linkedBackup = exportBackup(await updatedWorker.evaluate(() => chrome.storage.local.get(null)));
  const linkedRestore = restoreBackup(linkedBackup);
  assert.ok(Object.keys(linkedRestore).some(key => key.startsWith('discussion:')));
  await pinHasColor(1, '#16734c');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/linked-pages.png', import.meta.url)),
    clip: await ui(function () { return this.querySelector('.thread-card').getBoundingClientRect().toJSON(); }) });
  const jumping = browser.waitForEvent('page');
  await press('费用审批原型 › 确认提交', '.location-name');
  const linkedTab = await jumping;
  const linkedSession = await browser.newCDPSession(linkedTab);
  await until(() => ui(function () {
    return this.querySelector('.thread-card:not([hidden]) .linked-pages')?.innerText.includes('关联 3 个页面');
  }, null, linkedSession), '跨页跳转没有打开对应的批注');
  await page.bringToFront();
  await chooseMarkers('数字编号');
  await until(() => ui(function () {
    return this.querySelector('.pin[aria-label="批注 1"] .chain')?.getClientRects().length;
  }, null, linkedSession), '数字样式和关联图标没有同步到已打开的页面');
  await chooseMarkers('彩色圆点');
  await until(() => ui(function () {
    const pin = this.querySelector('.pin[aria-label="批注 1"]');
    return pin.getClientRects().length && !pin.querySelector('.chain').getClientRects().length;
  }, null, linkedSession), '切回圆点后关联图标应隐藏');
  await press('取消关联');
  await press('确认取消关联');
  await until(() => ui(function () {
    return this.querySelector('.thread-card .linked-pages')?.innerText.includes('关联 2 个页面');
  }, null, linkedSession), '移除本页后，其他页面的关联数未刷新');
  await linkedTab.close();
  await press('本页批注 2', '.launcher button');
  await press('搜索批注、回复或位置', '.thread-search input');
  await page.keyboard.insertText('#1');
  await press('整个分组', '.search-scopes button');
  await show('找到 1 条批注');
  await show('关联 2 个页面');
  await page.goto(base + '/expenses/');
  await pinHasColor(1, '#16734c');
  await hoverPin(1);
  await show('关联 2 个页面');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/linked-pin.png', import.meta.url)),
    clip: { x: 60, y: 60, width: 600, height: 290 } });
  await press('批注 1', '.pin');
  await show('订单页面也要校验。');
  await press('设为解决方案');
  await show('部分解决 · 1 条方案');
  await page.locator('#orders').click();
  await press('批注 1', '.pin');
  await show('部分解决 · 1 条方案');
  await press('在侧栏打开');
  await press('更多操作', '.thread-nav button');
  await press('删除整段对话');
  await show('从 2 个页面删除');
  await press('确认删除');
  await show('仅订单菜单里的确认规则。');
  await page.locator('#home').click();
  await press('本页批注 0', '.launcher button');
  await press('＋ 写批注', '.pick-entry');
  await saveActionComment('编号不复用。');
  await show('编号不复用。');
  assert.equal(await ui(function () { return this.querySelector('.target-card .num').textContent; }), '#6');
  await press('关闭', '.drawer button');
  await hoverPin(6);
  await show('编号不复用。');

  // Attachments belong to the message revision, not the pin's location photo.
  await press('写批注', '.launcher button');
  await page.locator('#action').click();
  await show('新批注');
  await press('附上位置截图（仅本机）', '.capture-option');
  await attachImage('paste');
  await press('保存批注');
  await until(() => ui(function () {
    return this.querySelector('.drawer .conversation .image-thumb img')?.naturalWidth;
  }), '未保存纯图片批注');
  await press('查看图片 1');
  await page.keyboard.press('Escape');
  await press('编辑批注');
  await page.keyboard.insertText('确认按钮样式参考这两张图。');
  await attachImage('drop');
  await until(() => ui(function () {
    const images = this.querySelectorAll('.edit-form .image-thumb img');
    return images.length === 2 && [...images].every(image => image.naturalWidth);
  }), '编辑时未显示原图和新增图片');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/message-edit.png', import.meta.url)),
    clip: await ui(function () { return this.querySelector('.edit-form').getBoundingClientRect().toJSON(); }) });
  await press('保存修改');
  await show('确认按钮样式参考这两张图。');
  await press('编辑批注');
  await press('移除图片 1', '.edit-form button');
  await press('保存修改');
  await show('已编辑 · 查看修改记录');
  await press('已编辑 · 查看修改记录', 'summary');
  await until(() => ui(function () {
    const images = this.querySelectorAll('.drawer .edit-history img');
    return images.length === 4 && [...images].every(image => image.naturalWidth > 0);
  }), '历史图片应按版本保留');
  await attachImage('paste', '.drawer .reply-form');
  await press('关闭', '.drawer button');
  await press('批注 7', '.pin');
  await showCard(7);
  await press('发送');
  await until(() => ui(function () {
    const images = this.querySelectorAll('.thread-card .conversation li > .message-images img');
    return images.length === 2 && [...images].every(image => image.naturalWidth > 0);
  }), '切换浮卡后图片草稿丢失');
  await copyPng('share-images', '复制整段对话');
  const archived = exportBackup(await updatedWorker.evaluate(() => chrome.storage.local.get(null)));
  const imageRestore = restoreBackup(archived);
  const savedPhotos = imageRestore['page:' + existingEntry.id].threads.find(thread => thread.number === 7);
  const [created, reply] = savedPhotos.records;
  assert.equal(created.body, '');
  assert.equal(created.edits[0].imageIds.length, 2);
  assert.deepEqual(created.edits[1].imageIds, created.edits[0].imageIds.slice(1));
  const ids = [...created.edits[0].imageIds, ...reply.imageIds];
  for (const id of ids) assert.match(imageRestore['attachment:' + id], /^data:image\/webp;base64,/);
  await press('删除首条', '.thread-card button');
  await press('确认删除', '.reply-confirm button');
  await showCard(7);
  await press('删除批注', '.thread-card button');
  await press('确认删除', '.reply-confirm button');
  await until(async () => {
    const data = await updatedWorker.evaluate(() => chrome.storage.local.get(null));
    return ids.every(id => !data['attachment:' + id]);
  }, '删除对话后不应残留图片或历史版本附件');

  await press('备忘录', '.launcher button');
  await press('＋ 新建');
  await until(() => ui(function () { return this.activeElement?.matches('.memo-title'); }), '未打开新建备忘录');
  await page.keyboard.insertText('提交前检查');
  await page.keyboard.press('Tab');
  await page.keyboard.insertText('确认后显示**审批结果**，不可重复提交。\n- [ ] 校对按钮文案');
  await attachImage('paste', '.memo-form');
  await press('关联批注', '.memo-choices summary');
  await ui(function () { this.querySelector('.memo-choices input').click(); });
  await show('草稿已保存');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/memo-edit.png', import.meta.url)),
    clip: await ui(function () { return this.querySelector('.drawer').getBoundingClientRect().toJSON(); }) });
  const draftBackup = exportBackup(await updatedWorker.evaluate(() => chrome.storage.local.get(null)));
  assert.deepEqual(draftBackup.memos, []);
  assert.ok(!JSON.stringify(draftBackup).includes('提交前检查'));
  await page.reload();
  await press('备忘录', '.launcher button');
  await press('＋ 新建');
  await show('已恢复草稿');
  await press('保存备忘录');
  await show('提交前检查');
  await until(() => ui(function () { return this.querySelector('.memo-entry img')?.naturalWidth; }), '图片草稿未恢复');
  assert.equal(await ui(function () { return this.querySelector('.memo-body strong').textContent; }), '审批结果');
  await press('置顶');
  await show('取消置顶');
  await ui(function () { this.querySelector('.memo-body input').click(); });
  await show('修改记录 · 2');
  assert.ok(await ui(function () { return this.querySelector('.memo-body input').checked; }));
  await press('#6  编号不复用。', '.memo-links button');
  await showCard(6);
  await press('备忘录 · 提交前检查', '.memo-backlinks button');
  await press('编辑', '.memo-main button');
  await show('编辑 · 本页');
  await press('移除图片 1', '.memo-form button');
  await press('保存备忘录');
  await show('修改记录 · 3');
  await press('修改记录 · 3', '.memo-history summary');
  await until(() => ui(function () {
    return !this.querySelector('.memo-main > .memo-entry img') && this.querySelector('.memo-history img')?.naturalWidth;
  }), '历史图片未保留');
  await press('‹ 本页备忘录');
  await press('搜索标题或正文', '.memo-panel input[type=search]');
  await page.keyboard.insertText('不存在的关键词');
  await show('没有匹配的备忘录');
  await press('清空搜索', '.memo-panel button');
  await show('已完成 1/1');
  await press('整个分组', '.memo-panel button');
  await press('＋ 新建');
  await until(() => ui(function () { return this.activeElement?.matches('.memo-title'); }), '未打开原型备忘录');
  await page.keyboard.insertText('费用审批 · 评审结论');
  await page.keyboard.press('Tab');
  await page.keyboard.insertText('订单和首页沿用**同一套审批规则**。\n\n## 上线前确认\n- [x] 统一提交入口的文案\n- [ ] 补充重复提交时的提示\n- [ ] 和财务确认退款权限');
  await press('关联批注', '.memo-choices summary');
  await ui(function () {
    for (const box of [...this.querySelectorAll('.memo-choices input')].slice(0, 2)) box.click();
  });
  await press('保存备忘录');
  await show('费用审批 · 评审结论');
  assert.equal(await ui(function () { return this.querySelectorAll('.memo-links button').length; }), 2);
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/memo-preview.png', import.meta.url)),
    clip: await ui(function () { return this.querySelector('.drawer').getBoundingClientRect().toJSON(); }) });
  const memoBackup = exportBackup(await updatedWorker.evaluate(() => chrome.storage.local.get(null)));
  const restoredMemos = restoreBackup(memoBackup);
  assert.deepEqual(exportBackup(restoredMemos).memos, memoBackup.memos);
  const savedMemo = memoBackup.memos.find(item => item.scope === 'page');
  const historic = savedMemo.entries[0].imageIds[0];
  assert.ok(restoredMemos['attachment:' + historic]);
  assert.throws(() => restoreBackup({ ...memoBackup, memos: [{ ...savedMemo, ownerId: 'invalid' }] }), /备份/);
  await page.locator('#orders').click();
  await press('备忘录 1', '.launcher button');
  await show('还没有备忘录');
  await press('整个分组', '.memo-panel button');
  await show('费用审批 · 评审结论');
  await page.locator('#home').click();
  await press('备忘录 2', '.launcher button');
  await show('提交前检查');
  await ui(function () { this.querySelector('.memo-row').click(); });
  await press('删除', '.memo-main button');
  await press('确认删除', '.memo-main button');
  await show('还没有备忘录');
  const afterMemoDelete = await updatedWorker.evaluate(() => chrome.storage.local.get(null));
  assert.ok(!afterMemoDelete['attachment:' + historic]);
  assert.equal(afterMemoDelete['page:' + existingEntry.id].threads[0].number, 6);

  // Positioning a memo is a view change, not a revision to its contents.
  await press('关闭', '.drawer button');
  await press('备忘录', '.launcher button');
  await press('贴便签', '.memo-panel button');
  await page.keyboard.press('Escape');
  await press('贴便签', '.memo-panel button');
  const menu = await page.locator('#orders').boundingBox();
  await page.mouse.click(menu.x + 6, menu.y + 6);
  await until(() => ui(function () { return this.activeElement?.matches('.sticky-editor textarea'); }), '没有在点击位置打开便签');
  assert.equal(page.url(), base + '/expenses/', '贴便签不能触发原页面的菜单');
  await page.keyboard.insertText('提交后要显示**审批结果**。\n- [ ] 增加审批进度入口');
  await press('薄荷绿', '.sticky-editor button');
  await press('保存便签');
  const green = '.sticky[data-color=green]';
  const stickyBox = () => ui(function (selector) {
    const note = this.querySelector(selector + ':not(.sticky-editor)');
    // New papers are inserted before their saved position is applied on the next frame.
    if (note?.style.left && note.getClientRects().length) return note.getBoundingClientRect().toJSON();
  }, green);
  const startNote = await until(stickyBox, '未在原型上显示便签');
  const grip = await ui(function (selector) {
    return this.querySelector(selector + ' .sticky-grip').getBoundingClientRect().toJSON();
  }, green);
  await page.mouse.move(grip.x + 8, grip.y + 12);
  await page.mouse.down();
  await page.mouse.move(368 + 8 + grip.x - startNote.x, 234 + 12 + grip.y - startNote.y, { steps: 6 });
  await page.mouse.up();
  await until(async () => {
    const box = await stickyBox();
    return box && Math.abs(box.x - 368) < 2 && Math.abs(box.y - 234) < 2;
  }, '拖动便签后位置不正确');
  await press('收起便签', green + ' button');
  await until(async () => (await stickyBox())?.height < 50, '未收起便签');
  await page.reload();
  const restoredPaper = await until(stickyBox, '刷新后便签丢失');
  assert.ok(restoredPaper.height < 50 && Math.abs(restoredPaper.x - 368) < 2 && Math.abs(restoredPaper.y - 234) < 2);
  await press('展开便签', green + ' button');
  await press('编辑便签', green + ' button');
  await until(() => ui(function () { return this.activeElement?.matches('.sticky-editor textarea'); }), '不能就地编辑便签');
  await ui(function () { this.querySelector('.sticky-editor .memo-title').focus(); });
  await page.keyboard.insertText('提交反馈');
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/sticky-edit.png', import.meta.url)),
    clip: await ui(function () { return this.querySelector('.sticky-editor').getBoundingClientRect().toJSON(); }) });
  await press('保存便签');
  await show('提交反馈');
  await page.mouse.move(25, 25);
  await page.screenshot({ path: fileURLToPath(new URL('../test-results/sticky-preview.png', import.meta.url)), scale: 'css' });
  await page.evaluate(() => { document.body.style.height = '2000px'; window.scrollTo(0, 160); });
  await until(async () => Math.abs((await stickyBox())?.y - 74) < 2, '便签没有跟随页面滚动');
  await press('隐藏批注标记和便签', '.launcher button');
  assert.ok(!(await stickyBox()));
  await press('显示批注标记和便签', '.launcher button');
  await press('在备忘录中查看', green + ' button');
  await show('修改记录 · 1');
  await press('从本页取下');
  await press('贴到本页');
  await page.mouse.click(300, 240);
  await until(async () => Math.abs((await stickyBox())?.y - 240) < 2, '重新贴上后位置不正确');
  const stickyBackup = exportBackup(await updatedWorker.evaluate(() => chrome.storage.local.get(null)));
  const stickyMemo = stickyBackup.memos.find(item => item.scope === 'page');
  assert.equal(stickyMemo.entries.length, 2);
  assert.equal(stickyMemo.placements[0].y, 400);
  assert.deepEqual(exportBackup(restoreBackup(stickyBackup)).memos, stickyBackup.memos);
  assert.throws(() => restoreBackup({ ...stickyBackup, memos: [{ ...stickyMemo, placements: [{ pageId: 'invalid' }] }] }), /备份/);

  // A prototype can scroll its content independently of the browser window.
  await page.evaluate(() => {
    const sheet = document.createElement('div');
    sheet.id = 'scrolling-form';
    sheet.style.cssText = 'position:fixed;top:120px;left:150px;width:550px;height:440px;overflow:auto';
    sheet.innerHTML = '<div style="height:1800px">费用明细</div>';
    document.body.append(sheet);
  });
  await press('在备忘录中查看', green + ' button');
  await press('换个位置');
  await page.mouse.click(260, 280);
  await until(async () => Math.abs((await stickyBox())?.y - 280) < 2, '便签未贴到独立滚动区域');
  await page.locator('#scrolling-form').evaluate(node => node.scrollTop = 100);
  await until(async () => Math.abs((await stickyBox())?.y - 180) < 2, '未跟随独立区域滚动');
  await page.locator('#scrolling-form').evaluate(node => node.scrollTop = 650);
  await until(() => ui(function (selector) {
    return getComputedStyle(this.querySelector(selector)).visibility === 'hidden';
  }, green), '滚出容器后便签仍然悬浮');
  await press('备忘录', '.launcher button');
  await press('定位便签', '.sticky-tools button');
  await until(() => ui(function (selector) {
    return this.querySelector(selector).checkVisibility({ checkVisibilityCSS: true });
  }, green), '定位便签时未恢复滚动区域');
  await press('编辑便签', green + ' button');
  await press('雾蓝', '.sticky-editor button');
  await press('保存便签');
  await until(() => ui(function () {
    return this.querySelector('.sticky[data-color=blue]:not(.sticky-editor) h2')?.textContent === '提交反馈';
  }), '只更换颜色也应能保存');
  const styledMemo = exportBackup(await updatedWorker.evaluate(() => chrome.storage.local.get(null))).memos
    .find(item => item.scope === 'page');
  assert.equal(styledMemo.entries.length, 2);
  assert.ok(styledMemo.placements[0].scroll.selector);

  // A page that rejects re-fetching still supports a first save and a revisit.
  await page.goto(base + '/once');
  await quickEntry();
  await press('写批注');
  await show('点一下要批注的位置，或拖选一段文字');
  await page.locator('#refund').click();
  await show('新批注');
  await page.keyboard.insertText('请确认退款状态');
  await press('保存批注');
  await show('请确认退款状态');
  await page.reload();
  await expectAnnotatedPage();
  await press('批注 1', '.pin');
  await show('请确认退款状态');
  const pages = exportBackup(await updatedWorker.evaluate(() => chrome.storage.local.get(null))).pages;
  const oncePage = pages.find(row => row.url === base + '/once');
  assert.equal(oncePage.versions.length, 1);
  assert.match(oncePage.versions[0].html, /退款/);
  assert.doesNotMatch(oncePage.versions[0].html, /私密字段|popover/);
});
