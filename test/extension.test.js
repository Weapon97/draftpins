import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { chromium } from 'playwright';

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
const prototypePreview = new URL('../test-results/prototype-preview.png', import.meta.url);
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
const guide = fixture('帮助', '<p>这是目录中的独立 HTML 文件。</p>');

test('跟踪在线 HTML、评论时间线、差异、回退和备份', { timeout: 60000 }, async t => {
  let source = original;
  let requirements = fixture('需求说明', '<p id="rule">已结算订单以<strong>财务入账</strong>为准。</p>');
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (req.url === '/expenses/') return res.end(shell);
    if (req.url === '/expenses/guide.html') return res.end(guide);
    if (req.url === '/expenses/orders') {
      res.statusCode = 404;
      return res.end('前端虚拟路由没有独立 HTML');
    }
    if (req.url === '/reconcile.html') return res.end(hashShell);
    res.end(['/requirements', '/rules'].includes(req.url) ? requirements : source);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const base = `http://127.0.0.1:${server.address().port}`;
  // A disposable copy gives Chromium permission to the loopback fixture without a native prompt.
  const temp = await mkdtemp(join(tmpdir(), 'draftpins-test-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const unpacked = join(temp, 'extension');
  await cp(extension, unpacked, { recursive: true });
  const manifestPath = join(unpacked, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf-8'));
  manifest.host_permissions = ['http://127.0.0.1/*'];
  await writeFile(manifestPath, JSON.stringify(manifest));
  const browser = await chromium.launchPersistentContext('', {
    channel: 'chromium', viewport: { width: 1120, height: 840 }, deviceScaleFactor: 2,
    args: [`--disable-extensions-except=${unpacked}`, `--load-extension=${unpacked}`]
  });
  t.after(() => browser.close());
  const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker');
  const popupUrl = new URL('popup.html', worker.url()).href;
  const page = browser.pages()[0];
  const cdp = await browser.newCDPSession(page);
  const downloads = join(temp, 'downloads');
  await mkdir(downloads);
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });

  async function popup() {
    await worker.evaluate(() => chrome.action.openPopup());
    const target = await until(async () =>
      (await cdp.send('Target.getTargets')).targetInfos.find(item => item.url === popupUrl), '未打开工具栏弹窗');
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
          reject(new Error('工具栏弹窗未响应'));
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
    await until(() => evaluate(() => !document.querySelector('#status').textContent), '工具栏未识别当前标签');
    return {
      evaluate,
      async screenshot(output = popupPreview) {
        const clip = await evaluate(() => ({ x: 0, y: 0, width: document.body.offsetWidth, height: document.body.scrollHeight, scale: 1 }));
        const { data } = await command('Page.captureScreenshot', { clip });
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
    const { object } = await session.send('DOM.resolveNode', { nodeId: shadow.nodeId });
    try {
      const result = await session.send('Runtime.callFunctionOn', {
        objectId: object.objectId, functionDeclaration: String(callback), arguments: [{ value: arg }], returnByValue: true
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
    return this.querySelector('.ui').innerText.includes(text);
  }, text), `未显示：${text}`);

  async function press(text, selector = 'button') {
    const coords = await until(() => ui(function ({text, selector}) {
      const item = [...this.querySelectorAll(selector)].find(btn => btn.getClientRects().length &&
        !btn.disabled && (btn.textContent.trim() === text || btn.getAttribute('aria-label') === text));
      if (!item) return;
      item.scrollIntoView({ block: 'nearest' });
      const rect = item.getBoundingClientRect();
      return [rect.left + rect.width / 2, rect.top + rect.height / 2];
    }, { text, selector }), `未找到可点选项：${text ?? selector}`);
    await page.mouse.click(...coords);
  }

  const pinHasColor = (number, color) => until(() => ui(function ({ number, color }) {
    const pin = this.querySelector(`.pin[aria-label="批注 ${number}"]`);
    return !pin?.hidden && pin?.style.getPropertyValue('--pin-color') === color;
  }, { number, color }), `标注 ${number} 未显示颜色 ${color}`);

  const readStorage = () => worker.evaluate(() => chrome.storage.local.get(null));
  const url = base + '/prototype';
  await page.goto(url);
  assert.equal(await ui(function () { return Boolean(this.querySelector('.launcher:not([hidden])')); }), undefined);
  let tool = await popup();
  assert.deepEqual(await tool.evaluate(() => ({
    settingsOpen: document.querySelector('#settings').open,
    replacementHidden: document.querySelector('#replacement').hidden,
    destination: document.querySelector('#destination').textContent
  })), { settingsOpen: false, replacementHidden: true, destination: '我的页面' });
  await tool.screenshot();
  await tool.click('track');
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
  await show('我的页面');
  await pinHasColor(1, '#1456f0');
  assert.equal(await page.locator('#result').isVisible(), false, '批注模式不触发原型点击');
  await press('补充内容', 'textarea');
  await page.keyboard.insertText('以财务入账时间为准。');
  await press('绿色', '.pin-swatch');
  await pinHasColor(1, '#16734c');
  assert.equal(await ui(function () {
    return this.querySelector('.pin-swatch[aria-pressed=true]')?.getAttribute('aria-label');
  }), '绿色');
  assert.equal(await ui(function () { return this.querySelector('textarea').value; }), '以财务入账时间为准。');
  await press('保存补充');
  await show('这条批注的记录 · 2 条');

  await page.locator('#refund').click({ position: { x: 35, y: 18 } });
  assert.equal(await page.locator('#result').isVisible(), true, '收起侧栏的同一次点击仍触发原型按钮');
  assert.equal(await ui(function () {
    return this.querySelector('.drawer').hidden && this.querySelector('.focus-mark').hidden &&
      !this.querySelector('.launcher').hidden && !this.querySelector('.pin').hidden;
  }), true, '点到原型应收起侧栏和高亮，保留批注入口和标记');
  await page.locator('#result').evaluate(node => { node.hidden = true; });

  // With room beside a short target, place its bubble on the right at the text line.
  await page.locator('#details').evaluate(node => { node.style.marginLeft = '60px'; });
  await until(() => ui(function () {
    const marker = this.querySelector('.pin');
    const pin = marker.getBoundingClientRect();
    const target = document.querySelector('#refund').getBoundingClientRect();
    const path = marker.querySelector('path');
    if (marker.hidden || !path?.hasAttribute('d')) return false;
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
  await press('本页批注', '.launcher button');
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
      .map(button => button.textContent);
    return { center: Math.round(rect.left + rect.width / 2), bottom: Math.round(innerHeight - rect.bottom),
      height: rect.height, labels };
  });
  const normalDock = await dockState();
  assert.deepEqual([normalDock.center, normalDock.bottom, normalDock.labels],
    [360, 22, ['写批注', '本页批注']], '工具栏底部居中，仅显示两个入口');
  await page.screenshot({ path: launcherPreview });
  await press('写批注', '.launcher button');
  await show('点一下要批注的位置，或拖选一段文字');
  assert.deepEqual(await dockState(), { ...normalDock, labels: ['取消'] }, '选位时原工具栏在同一位置切换为提示和取消');
  await page.locator('#refund').hover();
  await page.screenshot({ path: pickerPreview });
  await press('取消', '.launcher button');
  assert.deepEqual(await dockState(), normalDock, '取消选位后恢复同一个工具栏');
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
  await press('写批注', '.launcher button');
  await page.locator('#invoice').click();
  await show('新批注');
  await page.keyboard.insertText('发票一律以原订单金额开具。');
  await press('保存批注');
  await show('发票一律以原订单金额开具。');
  await press('关闭', '.drawer button');
  await page.locator('dialog form button').click();
  assert.equal(await page.locator('dialog').isVisible(), false);
  await page.reload();
  await pinHasColor(1, '#16734c');
  assert.equal(await ui(function () { return this.querySelector('.banner').hidden; }), true);

  source = changed;
  await page.reload();
  await show('页面已更新：V1 → V2');
  await press('查看变化');
  await show('退款原因');
  await press('批注');
  await press('批注 1', '.pin');
  await show('当前 V2');
  await show('写于');
  await pinHasColor(1, '#16734c');
  await press('紫色', '.pin-swatch');
  await pinHasColor(1, '#7547bd');
  await press('补充内容', 'textarea');
  await page.keyboard.insertText('V2 中继续适用。');
  await press('保存补充');
  await show('这条批注的记录 · 3 条');
  await page.screenshot({ path: preview });

  await press('‹ 本页批注');
  assert.deepEqual(await ui(function () {
    const row = [...this.querySelectorAll('.thread')].find(item => item.querySelector('.num').textContent === '1');
    return [row.querySelector('.thread-target').textContent, row.querySelector('.note').textContent];
  }), ['退款', '已结算订单不能退款。']);
  await press('1', '.thread .num');
  assert.deepEqual(await ui(function () {
    return ['.target-card h2', '.original-note', '.note-update .note'].map(name => this.querySelector(name).textContent);
  }), ['退款', '已结算订单不能退款。', 'V2 中继续适用。']);
  await press('补充内容', 'textarea');
  await page.keyboard.insertText('切回批注后仍保留这段草稿。');
  await page.mouse.click(680, 170);
  assert.equal(await ui(function () { return this.querySelector('.drawer').hidden; }), true);
  await press('批注 1', '.pin');
  assert.equal(await ui(function () { return this.querySelector('.drawer textarea').value; }), '切回批注后仍保留这段草稿。');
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
  await press('V1', '.thread-notes button');
  await show('V1 · HTML 快照');
  await show('发票详情');

  // Exercise same-document navigation without changing the DOM under the old pin.
  await page.evaluate(() => history.pushState({}, '', '?view=other'));
  await until(() => ui(function () {
    return this.querySelector('.drawer').hidden && this.querySelector('.launcher').hidden && !this.querySelector('.pin');
  }), '切到未启用的查询地址后仍显示批注入口或旧批注');
  tool = await popup();
  assert.equal(await tool.evaluate(() => document.querySelector('#track').hidden), false);
  await tool.click('track');
  await show('点一下要批注的位置，或拖选一段文字');
  await page.keyboard.press('Escape');
  tool = await popup();
  await tool.click('open');
  await show('当前 V1');
  await show('这页还没有批注');
  await page.goBack();
  await press('批注 1', '.pin');
  await show('当前 V2');
  await page.evaluate(() => history.replaceState({}, '', '#退款'));
  await show('当前 V2');

  source = fixture('订单原型', '<p>退款入口已取消。</p><button id="case">创建售后工单</button>');
  await page.reload();
  await show('页面已更新：V2 → V3');
  await press('查看变化');
  await press('批注');
  await show('当前页面没找到原位置');
  await press('1', '.thread .num');
  await until(() => ui(function () {
    return this.querySelector('.target-card button.primary').disabled &&
      this.querySelector('.target-card .uncertain').textContent === '当前页面没找到原位置';
  }), '找不到的位置仍显示为可定位');
  await press('重新选位置');
  await page.locator('#case').click();
  await until(() => ui(function () {
    return this.querySelector('.target-card h2').textContent === '创建售后工单' &&
      this.querySelector('.timeline').textContent.includes('原位置：退款');
  }), '批注详情没有区分新旧位置');

  source = original;
  await page.reload();
  await show('页面回到 V1');
  await page.reload();
  await until(() => ui(function () { return this.querySelector('.banner').hidden; }), '同版不重复显示回退');

  await page.goto(base + '/requirements');
  tool = await popup();
  await tool.click('track');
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
  requirements = fixture('需求说明', '<h2>退款规则</h2><p>已结算订单以财务入账为准。</p>');
  await page.reload();
  await show('页面已更新：V1 → V2');
  await until(() => ui(function () {
    const pin = this.querySelector('.pin');
    if (!pin || pin.hidden) return false;
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('main > p'));
    const quote = range.getBoundingClientRect(), box = pin.getBoundingClientRect();
    return box.right <= quote.left || box.left >= quote.right || box.bottom <= quote.top || box.top >= quote.bottom;
  }), '划词批注的数字标记不盖住所选文字');
  await press('批注 1', '.pin');

  const oldRequirements = (await readStorage()).registry.routes.find(item => item.title === '需求说明');
  const oldTab = await browser.newPage();
  const oldSession = await browser.newCDPSession(oldTab);
  await oldTab.goto(base + '/requirements');
  await until(() => ui(function () {
    return !this.querySelector('.launcher').hidden;
  }, null, oldSession), '旧链接还没有显示批注入口');
  await page.bringToFront();
  await page.goto(base + '/rules');
  tool = await popup();
  await tool.evaluate(() => document.querySelector('#replacement summary').click());
  await tool.select('previous', oldRequirements.id);
  await tool.click('replace');
  await show('当前 V2');
  await show('口头规则：财务入账后不可退款。');
  await until(() => ui(function () {
    return this.querySelector('.launcher').hidden && !this.querySelector('.pin');
  }, null, oldSession), '换链接后旧标签仍显示批注入口');
  await oldTab.close();

  await page.goto(base + '/example');
  tool = await popup();
  await tool.evaluate(() => document.querySelector('#settings summary').click());
  await tool.select('project', '');
  await tool.type('project-name', '订单迭代');
  await tool.type('title', '交互评审');
  await tool.click('track');
  await show('点一下要批注的位置，或拖选一段文字');
  await page.keyboard.press('Escape');
  tool = await popup();
  await tool.click('open');
  await show('当前 V1');
  await show('交互评审');
  await show('订单迭代');

  const { registry: beforeEdit } = await readStorage();
  const originalRoute = beforeEdit.routes.find(item => item.url === url);
  const destination = beforeEdit.projects.find(item => item.name === '订单迭代');
  await page.goto(url);
  tool = await popup();
  await tool.click('open');
  await show('当前 V1');
  tool = await popup();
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

  // Upgrade an already followed entry. Keep its comment, and don't require a server URL for virtual routes.
  await page.goto(base + '/expenses/');
  tool = await popup();
  await tool.click('track');
  await show('点一下要批注的位置，或拖选一段文字');
  await saveActionComment('入口上的确认规则。');
  const existingEntry = (await readStorage()).registry.routes.find(item => item.url === base + '/expenses/');
  tool = await popup();
  await tool.evaluate(() => document.querySelector('#prototype-settings summary').click());
  assert.equal(await tool.evaluate(() => document.getElementById('prototype-scope').value), base + '/expenses/');
  await tool.screenshot(prototypePreview);
  await tool.click('track-prototype');
  await until(async () => !(await cdp.send('Target.getTargets')).targetInfos.some(item => item.url === popupUrl),
    '启用原型后工具栏没有关闭');
  await show('入口上的确认规则。');
  await press('关闭', '.drawer button');

  await page.locator('#orders').click();
  await press('本页批注', '.launcher button');
  await show('这页还没有批注');
  await press('关闭', '.drawer button');
  await press('写批注', '.launcher button');
  await saveActionComment('仅订单菜单里的确认规则。');
  await show('/orders');
  await show('当前 V1');
  await page.locator('#home').click();
  await press('批注 1', '.pin');
  await show('费用审批原型');
  await show('入口上的确认规则。');

  await page.locator('#outside').click();
  await until(() => ui(function () {
    return this.querySelector('.drawer').hidden && this.querySelector('.launcher').hidden && !this.querySelector('.pin');
  }), '离开范围后仍显示原型批注或入口');
  assert.ok(!(await readStorage()).registry.routes.some(item => item.url.endsWith('/expenses-other')));

  await page.goto(base + '/expenses/guide.html');
  await show('写批注');
  tool = await popup();
  assert.equal(await tool.evaluate(() => document.getElementById('tracked').textContent), '原型内');
  await tool.click('open');
  await show('当前 V1');

  await page.goto(base + '/reconcile.html#/orders');
  tool = await popup();
  await tool.evaluate(() => document.querySelector('#prototype-settings summary').click());
  assert.equal(await tool.evaluate(() => document.getElementById('prototype-scope').value), base + '/reconcile.html');
  await tool.click('track-prototype');
  await show('当前 V1');
  await press('＋ 写批注', '.pick-entry');
  await saveActionComment('仅订单路由的规则。');
  await page.locator('#hash-settings').click();
  await press('写批注', '.launcher button');
  await saveActionComment('仅设置路由的规则。');
  await show('/settings');
  await show('当前 V1');
  await page.locator('#hash-orders').click();
  await press('批注 1', '.pin');
  await show('仅订单路由的规则。');

  tool = await popup();
  await tool.click('export');
  const download = await until(async () => (await readdir(downloads)).find(path => path.endsWith('.json')), '导出未生成 JSON 文件');
  assert.match(download, /^draftpins-\d{4}-\d{2}-\d{2}\.json$/);
  const backup = JSON.parse(await readFile(join(downloads, download), 'utf-8'));
  assert.equal(backup.format, 'prototype-notes');
  const { registry } = await readStorage();
  assert.equal(backup.pages.length, 9);
  assert.deepEqual(registry.projects.map(item => item.name), ['我的页面', '订单迭代']);
  const prototype = backup.pages.find(item => item.url === url);
  assert.equal(prototype.id, originalRoute.id);
  assert.equal(prototype.title, '订单原型 · 开发');
  assert.equal(prototype.projectId, destination.id);
  assert.deepEqual(prototype.visits.map(item => [item.from, item.to, item.kind]), [
    [null, 1, 'new'], [1, 2, 'new'], [2, 3, 'new'], [3, 1, 'return']
  ]);
  assert.equal(prototype.versions[0].html, original);
  assert.deepEqual(prototype.threads[0].records.map(item => item.version), [1, 1, 2, 3]);
  assert.equal(prototype.threads[0].pinColor, 'purple');
  assert.equal(prototype.threads[1].pinColor, undefined);
  assert.ok(prototype.threads[0].records.every(item => !Number.isNaN(Date.parse(item.at))));
  assert.equal(prototype.threads[1].records[0].anchor.description, '发票详情');
  const queryPage = backup.pages.find(item => item.url === url + '?view=other');
  assert.notEqual(queryPage.id, prototype.id);
  assert.equal(queryPage.versions.length, 1);
  assert.equal(queryPage.threads.length, 0);
  const doc = backup.pages.find(item => item.title === '需求说明');
  assert.equal(doc.url, base + '/rules');
  assert.equal(doc.projectId, originalRoute.projectId);
  assert.equal(doc.threads[0].records[0].anchor.exact, '已结算订单以财务入账为准。');
  assert.deepEqual(backup.prototypes.map(item => item.scope), [base + '/expenses/', base + '/reconcile.html']);
  const byPath = path => backup.pages.find(item => item.url === base + path);
  assert.equal(byPath('/expenses/').id, existingEntry.id);
  assert.equal(byPath('/expenses/').threads[0].records[0].body, '入口上的确认规则。');
  assert.equal(byPath('/expenses/orders').threads[0].records[0].body, '仅订单菜单里的确认规则。');
  assert.equal(byPath('/expenses/orders').versions[0].html, shell);
  assert.equal(byPath('/expenses/guide.html').versions[0].html, guide);
  assert.equal(byPath('/reconcile.html#/orders').threads[0].records[0].body, '仅订单路由的规则。');
  assert.equal(byPath('/reconcile.html#/settings').threads[0].records[0].body, '仅设置路由的规则。');
});
