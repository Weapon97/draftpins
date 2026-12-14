import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { openBridge } from '../bridge.js';

test('DraftPins: 本机多个无密钥 stdio MCP 与真实插件的授权、双向批注和撤销', { timeout: 40000 }, async t => {
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<!doctype html><title>订单详情</title><style>body{font:16px system-ui;margin:70px}button{padding:10px 24px}</style><h1>订单详情</h1><p>订单状态：已结算</p><button id="refund">退款</button><dialog aria-label="退款审核"><button>确认退款</button></dialog>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/orders';
  const extension = await mkdtemp(join(tmpdir(), 'draftpins-agent-'));
  t.after(() => rm(extension, { recursive: true, force: true }));
  await cp(new URL('../../extension/', import.meta.url), extension, { recursive: true });
  // Isolate both endpoints from any real browser or MCP clients on this machine.
  const cli = await mkdtemp(fileURLToPath(new URL('./stdio-', import.meta.url)));
  t.after(() => rm(cli, { recursive: true, force: true }));
  const listeners = [0, 1].map(() => createServer((_req, res) => res.writeHead(404).end()));
  for (const listener of listeners) {
    await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
    t.after(() => listener.close());
  }
  const ports = listeners.map(listener => listener.address().port);
  for (const file of ['index.js', 'bridge.js']) await cp(new URL('../' + file, import.meta.url), join(cli, file));
  for (const file of [join(cli, 'bridge.js'), join(extension, 'agent-link.js')]) {
    const source = await readFile(file, 'utf8');
    assert.match(source, /const ports = \[39127, 39128\];/);
    await writeFile(file, source.replace('[39127, 39128]', JSON.stringify(ports)));
  }
  await Promise.all(listeners.map(listener => new Promise(resolve => listener.close(resolve))));
  const path = join(extension, 'manifest.json');
  const manifest = JSON.parse(await readFile(path, 'utf8'));
  // Pregrant screenshot access to the disposable copy; MCP access is separate.
  manifest.host_permissions = ['http://127.0.0.1/*', '<all_urls>'];
  manifest.permissions.push('clipboardRead');
  await writeFile(path, JSON.stringify(manifest));
  const browser = await chromium.launchPersistentContext('', {
    channel: 'chromium', viewport: { width: 960, height: 680 }, deviceScaleFactor: 2,
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension]
  });
  t.after(() => browser.close());
  const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker');
  const page = browser.pages()[0], popup = await browser.newPage();
  const settings = new URL('popup.html', worker.url()).href;
  await popup.goto(settings);
  const request = args => popup.evaluate(async args => {
    const result = await chrome.runtime.sendMessage(args);
    if (result.error) throw new Error(result.error);
    return result.data;
  }, args);
  await request({ type: 'track', url, projectId: 'personal', title: '订单详情' });
  await request({ type: 'track', url: url + '/other', projectId: 'personal', title: '其他页面' });
  await page.bringToFront();
  await page.goto(url);
  await popup.reload();
  await popup.locator('#tracked').waitFor();
  await popup.bringToFront();
  popup.setDefaultTimeout(4000);
  const shot = async (name, target = popup) => {
    const dir = fileURLToPath(new URL('../../test-results/', import.meta.url));
    await mkdir(dir, { recursive: true });
    if (target === popup) await popup.locator('body').screenshot({ path: join(dir, name + '.png') });
    else await target.screenshot({ path: join(dir, name + '.png'), clip: { x: 34, y: 44, width: 625, height: 560 } });
  };
  await popup.locator('#agent > summary').click();
  await popup.locator('#agent-form').waitFor();
  const permissions = popup.locator('#agent-form input[type=checkbox]');
  const checked = () => permissions.evaluateAll(inputs => inputs.map(input => input.checked));
  assert.deepEqual(await checked(), [true, true, true, true]);
  assert.equal(await popup.locator('#agent-scope').inputValue(), 'page');
  assert.equal(await popup.locator('#agent-memos').inputValue(), 'off');
  await shot('agent-setup');
  for (const option of await permissions.all()) await option.uncheck();
  await popup.locator('#agent-save').click();
  await popup.locator('#agent-connected').waitFor();
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const args = ['-y', '--prefer-online', pkg.name + '@latest'];
  const storedGrant = () => worker.evaluate(async () => (await chrome.storage.local.get('agentGrant')).agentGrant);
  const grant = await storedGrant();
  assert.equal(grant.local, true);
  assert.ok(!('key' in grant));
  const selector = popup.locator('#agent-client');
  const clipboard = () => popup.evaluate(() => navigator.clipboard.readText());
  assert.equal(await selector.inputValue(), 'codex');
  assert.ok(await popup.locator('#agent-merge').isHidden());
  await popup.locator('#agent-config').click();
  await popup.getByText('已复制 Codex 配置。').waitFor();
  const toml = await clipboard();
  assert.ok(toml.includes('command = "npx"') && toml.includes('args = ' + JSON.stringify(args)));
  assert.doesNotMatch(toml, /DRAFTPINS_KEY|draftpins\.env/);
  await selector.selectOption('magpie');
  assert.ok(await popup.locator('#agent-merge').isHidden());
  await popup.getByText('复制命令').click();
  await popup.getByText('已复制 Magpie 启动命令。').waitFor();
  assert.equal(await clipboard(), 'npx -y --prefer-online draftpins-mcp@latest');
  await shot('agent-magpie');
  const serverConfig = { command: 'npx', args };
  for (const [id, destination] of [['cursor', '.cursor/mcp.json'], ['copilot', '.copilot/mcp-config.json'],
    ['json', 'mcpServers'], ['claude', '.claude.json']]) {
    await selector.selectOption(id);
    assert.ok((await popup.locator('#agent-destination').innerText()).includes(destination));
    assert.equal(await popup.locator('#agent-feedback').textContent(), '');
    await popup.locator('#agent-config').click();
    await popup.getByText('已复制。仅新文件', { exact: false }).waitFor();
    const draftpins = id === 'copilot' ? { ...serverConfig, type: 'stdio', tools: ['*'] } : serverConfig;
    assert.deepEqual(JSON.parse(await clipboard()), { mcpServers: { draftpins } });
  }
  await page.bringToFront();
  await popup.reload();
  await popup.locator('#tracked').waitFor();
  await popup.bringToFront();
  await popup.locator('#agent > summary').click();
  await selector.waitFor();
  assert.equal(await selector.inputValue(), 'claude');
  await shot('agent-config');
  await popup.locator('#agent-merge > summary').click();
  await shot('agent-merge');
  const paste = async text => {
    await popup.evaluate(text => navigator.clipboard.writeText(text), text);
    await popup.locator('#agent-paste').press('ControlOrMeta+v');
  };
  const existing = { theme: 'dark', mcpServers: { local: { command: 'local' }, draftpins: { command: 'old', env: { DRAFTPINS_KEY: 'legacy' } } } };
  await paste(JSON.stringify(existing));
  await popup.getByText('已合并并复制', { exact: false }).waitFor();
  assert.deepEqual(JSON.parse(await clipboard()), { ...existing, mcpServers: { ...existing.mcpServers, draftpins: serverConfig } });
  assert.equal(await popup.locator('#agent-paste').inputValue(), '');
  const invalid = '{"key":"private-value",}';
  await paste(invalid);
  await popup.getByText('无法合并', { exact: false }).waitFor();
  assert.equal(await clipboard(), invalid);
  assert.ok(!(await popup.locator('body').innerText()).includes('private-value'));
  await paste('{"theme":"light"}');
  await popup.getByText('已合并并复制', { exact: false }).waitFor();
  assert.deepEqual(JSON.parse(await clipboard()), { theme: 'light', mcpServers: { draftpins: serverConfig } });
  await paste('{"mcpServers":[]}');
  await popup.getByText('配置和 mcpServers', { exact: false }).waitFor();
  assert.equal(await clipboard(), '{"mcpServers":[]}');
  assert.ok(!JSON.stringify(await request({ type: 'export' })).includes(grant.agentId));

  async function start() {
    const client = new Client({ name: 'draftpins-test', version: '1' });
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [join(cli, 'index.js')]
    }));
    t.after(() => client.close());
    return client;
  }
  // An upgrade preserves the old selections without giving every local program access.
  await request({ type: 'agent-disable' });
  await worker.evaluate(async grant => {
    delete grant.local;
    await chrome.storage.local.set({ agentGrant: { ...grant, key: 'legacy' } });
  }, grant);
  let client = await start();
  const call = (name, args = {}, via = client) => via.callTool({ name, arguments: args });
  const read = async (name, args, via) => {
    const result = await call(name, args, via);
    assert.ok(!result.isError, result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const denied = async (name, args, reason) => {
    const result = await call(name, args);
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, reason);
  };
  assert.ok((await request({ type: 'agent-reconnect' })).needsConfirmation);
  assert.deepEqual(await storedGrant(), { ...grant, local: false });
  await denied('list_pages', {}, /未连接/);
  await client.close();
  await popup.locator('#agent > summary').click();
  await popup.locator('#agent > summary').click();
  await popup.getByText('需重新授权').waitFor();
  assert.deepEqual(await checked(), [false, false, false, false]);
  await popup.locator('#agent-save').click();
  await popup.locator('#agent-connected').waitFor();
  assert.deepEqual(await storedGrant(), grant);
  // An existing non-sharing listener must stay alive. Joining the second
  // port should still work when the first one subsequently becomes free.
  const occupy = i => new Promise(resolve => listeners[i].listen(ports[i], '127.0.0.1', resolve));
  const release = i => new Promise(resolve => listeners[i].close(resolve));
  await occupy(0);
  const compatible = await start();
  // A gateway may make its first tool call before the extension reconnects.
  const firstCall = read('list_pages', {}, compatible);
  await request({ type: 'agent-reconnect' });
  await popup.locator('#agent-state.online').waitFor();
  assert.equal((await firstCall).items.length, 1);
  await release(0);
  const joined = await start();
  assert.equal((await read('list_pages', {}, joined)).items.length, 1);
  await joined.close();
  await compatible.close();
  await popup.locator('#agent-state.online').waitFor({ state: 'hidden' });

  client = await start();
  assert.equal((await client.listTools()).tools.length, 21);
  await popup.locator('#agent-retry').click();
  await popup.locator('#agent-state.online').waitFor();
  const pages = await read('list_pages');
  assert.equal(pages.items.length, 1);
  const { pageId, version } = pages.items[0];
  assert.equal(version, 1);
  const owner = client;
  const [second, third] = await Promise.all([start(), start()]);
  const concurrent = await Promise.all([
    read('list_pages'), read('get_versions', { pageId }, second), read('list_projects', {}, third)
  ]);
  assert.deepEqual(concurrent[0], pages);
  assert.equal(concurrent[1].versions.length, 1);
  assert.equal(concurrent[2].write, false);
  client = second;
  const other = (await request({ type: 'setup', url })).routes.find(route => route.id !== pageId);
  await denied('list_comments', { pageId: other.id }, /未授权/);
  assert.equal((await read('get_versions', { pageId })).versions.length, 1);
  assert.equal((await read('list_projects')).write, false);
  const targets = () => read('list_targets', { pageId, query: '退款' });
  assert.equal((await read('list_projects')).live, false);
  await denied('inspect_page', { pageId }, /允许查看当前页面/);
  await denied('list_targets', { pageId }, /允许查看当前页面/);
  await popup.locator('#agent-adjust').click();
  assert.deepEqual(await checked(), [false, false, false, false]);
  await popup.locator('#agent-live').check();
  await popup.locator('#agent-save').click();
  await popup.locator('#agent-state.online').waitFor();
  await denied('inspect_page', { pageId: other.id }, /未授权/);
  await page.bringToFront();
  const draft = { pageId, version, body: '已结算订单是否允许退款？', targetId: (await targets()).items[0].targetId };
  await denied('create_comment', draft, /仅允许读取/);
  await popup.bringToFront();
  await popup.locator('#agent-adjust').click();
  await popup.locator('#agent-write').check();
  await popup.locator('#agent-scope').selectOption('project');
  await popup.locator('#agent-save').click();
  await popup.getByText('分组：我的页面 · 读写').waitFor();
  await popup.locator('#agent-state.online').waitFor();
  await shot('agent-connected');
  assert.equal((await read('list_pages')).items.length, 2);
  await page.bringToFront();
  await page.evaluate(() => document.querySelector('dialog').showModal());
  await denied('create_comment', draft, /已变化/);
  assert.deepEqual((await targets()).items.map(item => item.label), ['确认退款']);
  await page.evaluate(() => document.querySelector('dialog').close());
  await page.waitForSelector('html > [popover]:popover-open', { state: 'attached' });
  draft.targetId = (await targets()).items[0].targetId;
  await denied('create_comment', { ...draft, version: 2 }, /版本/);
  const created = await read('create_comment', draft);
  const ref = { pageId, number: created.number };
  assert.equal(created.location, '退款');
  assert.equal((await read('get_comment', ref, owner)).messages[0].body, draft.body);
  assert.equal((await read('list_comments', { pageId }, third)).items.length, 1);
  await denied('create_comment', draft, /已变化/);
  const first = (await read('get_comment', ref)).messages[0];
  const png = 'data:image/png;base64,' + (await page.screenshot({ clip: { x: 48, y: 118, width: 255, height: 108 } })).toString('base64');
  const edit = { ...ref, version, at: first.at, revision: 0, body: '已结算订单还允许退款吗？', images: [png] };
  await read('update_comment', edit);
  await denied('update_comment', edit, /修改/);
  await denied('get_screenshot', ref, /单独允许/);
  const picture = { ...ref, at: first.at, revision: 1, index: 1 };
  await denied('get_comment_image', picture, /单独允许/);

  // The original stdio process goes away. Neither survivor needs a client restart
  // or a click on the extension's reconnect button.
  await owner.close();
  const afterHandoff = await Promise.all([read('get_comment', ref), read('list_comments', { pageId }, third)]);
  assert.equal(afterHandoff[0].messages[0].body, edit.body);
  assert.equal(afterHandoff[1].items.length, 1);

  const cdp = await browser.newCDPSession(page);
  const { root } = await cdp.send('DOM.getDocument', { depth: 2, pierce: true });
  const shadow = root.children.find(el => el.nodeName === 'HTML').children.find(el => el.shadowRoots?.length).shadowRoots[0];
  const { object } = await cdp.send('DOM.resolveNode', { nodeId: shadow.nodeId });
  async function ui(fn) {
    const result = await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId,
      functionDeclaration: String(fn), returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception.description);
    return result.result.value;
  }
  const pin = await ui(async function () {
    await new Promise(requestAnimationFrame);
    const p = this.querySelector('.pin:not([hidden])');
    return p.getBoundingClientRect().toJSON();
  });
  await page.mouse.click(pin.x + 10, pin.y + 8);
  await ui(function () { this.querySelector('.thread-card textarea').focus(); });
  await page.keyboard.insertText('不允许，按财务入账时间判断。');
  await ui(async function () {
    this.querySelector('.thread-card button[type=submit]').click();
    const until = performance.now() + 4000;
    while (!this.querySelector('.thread-card li:nth-child(2)') && performance.now() < until) {
      await new Promise(requestAnimationFrame);
    }
    if (!this.querySelector('.thread-card li:nth-child(2)')) throw new Error(this.querySelector('.thread-card').innerText);
  });
  const messages = async () => (await read('get_comment', ref)).messages;
  assert.deepEqual((await messages()).map(item => item.author), ['agent', 'user']);
  await ui(function () { this.querySelector('.thread-card textarea').focus(); });
  await page.keyboard.insertText('还没发的回复');
  await read('reply_comment', { ...ref, version, body: '明白，已结算时隐藏退款入口。' });
  assert.equal((await read('search_comments', { query: '财务入账' })).items.length, 1);
  assert.equal((await read('list_comments', { pageId })).items[0].replies, 2);
  assert.deepEqual(await ui(function () {
    return [this.querySelectorAll('.conversation li > .meta .agent-label').length,
      this.querySelectorAll('.edit-history .agent-label').length, this.activeElement.value];
  }), [2, 2, '还没发的回复']);
  await shot('agent-thread', page);
  assert.equal((await read('get_comment', ref)).resolved, false);
  await ui(function () { this.querySelector('.thread-card li:last-child .adopt').click(); });
  const partial = await read('get_comment', ref);
  assert.equal(partial.status, 'partial');
  assert.equal(partial.resolved, false);
  assert.equal(partial.solutions[0].reply.at, partial.messages.at(-1).at);
  await ui(function () { this.querySelector('.thread-card .finish').click(); });
  const resolved = await read('get_comment', ref);
  assert.ok(resolved.resolved);
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.resolution.body, resolved.messages.at(-1).body);
  assert.equal(resolved.resolution.version, version);
  assert.equal(resolved.resolution.reply.at, resolved.messages.at(-1).at);
  assert.equal((await read('list_comments', { pageId })).items[0].resolved, true);
  await ui(function () { this.querySelector('.thread-card .reopen').click(); });
  const reopened = await read('get_comment', ref);
  assert.equal(reopened.resolved, false);
  assert.equal(reopened.resolutionHistory[0].reopened.version, version);
  assert.equal(reopened.status, 'partial');
  assert.equal(reopened.solutions[0].body, resolved.resolution.body);
  assert.deepEqual(reopened.resolutionHistory[0].solutionIds, [reopened.solutions[0].id]);
  assert.equal(await ui(function () { return this.querySelector('.reply-form textarea').value; }), '还没发的回复');
  await page.keyboard.press('Escape');
  await ui(function () { this.querySelector('.launcher .primary').click(); });
  await page.locator('#refund').click();
  await page.keyboard.insertText('按钮入口需要置灰。');
  await ui(async function () {
    this.querySelector('.composer button[type=submit]').click();
    const until = performance.now() + 4000;
    while (!this.querySelector('.drawer .location-photo') && performance.now() < until) {
      await new Promise(requestAnimationFrame);
    }
  });
  const userRef = { pageId, number: 2 };
  const user = await read('get_comment', userRef);
  assert.ok(user.hasScreenshot);
  await denied('update_comment', { ...edit, ...userRef, at: user.messages[0].at }, /自己/);
  await denied('get_screenshot', userRef, /单独允许/);
  await popup.bringToFront();
  await popup.locator('#agent-adjust').click();
  await popup.locator('#agent-photos').check();
  await popup.locator('#agent-images').check();
  await popup.locator('#agent-save').click();
  await popup.getByText('分组：我的页面 · 读写 · 可看页面 · 含附图').waitFor();
  await popup.locator('#agent-state.online').waitFor();
  const image = (await call('get_screenshot', userRef)).content[1];
  assert.equal(image.mimeType, 'image/webp');
  assert.equal(Buffer.from(image.data, 'base64').toString('ascii', 8, 12), 'WEBP');
  const reference = (await call('get_comment_image', picture)).content[1];
  assert.equal(reference.mimeType, 'image/webp');
  await read('update_comment', { ...picture, version, images: [png] });
  await denied('get_comment_image', picture, /已变化/);
  assert.equal((await messages())[0].imageCount, 2);
  assert.equal((await messages())[0].body, edit.body);
  assert.equal((await call('get_comment_image', { ...picture, revision: 2 })).content[1].data, reference.data);
  await denied('update_comment', { ...picture, revision: 2, version, images: [png.slice(0, 32)] }, /无法打开/);
  await denied('update_comment', { ...picture, revision: 2, version, images: Array(8).fill(png) }, /最多/);
  await read('update_comment', { ...picture, revision: 2, version, body: '继续保留图片。' });
  assert.equal((await messages())[0].imageCount, 2);
  await denied('inspect_page', { pageId }, /当前标签页/);
  await page.bringToFront();
  await page.keyboard.press('Escape');
  assert.equal((await read('list_pages')).items.find(p => p.current)?.pageId, pageId);
  await page.evaluate(() => {
    document.querySelector('p').insertAdjacentHTML('afterend',
      '<p hidden>隐藏文案</p><button disabled>批量退款</button><input placeholder="退款原因" value="机密信息"><input type="password" value="隐藏密码">');
  });
  const live = await call('inspect_page', { pageId });
  assert.ok(!live.isError, live.content[0].text);
  const view = JSON.parse(live.content[0].text);
  for (const omitted of ['隐藏文案', '机密信息', '隐藏密码']) assert.ok(!live.content[0].text.includes(omitted));
  assert.equal(live.content[1]?.mimeType, 'image/png', view.screenshotError);
  const pixels = Buffer.from(live.content[1].data, 'base64');
  assert.equal(pixels.readUInt32BE(16), view.viewport.width);
  assert.equal(pixels.readUInt32BE(20), view.viewport.height);
  await writeFile(new URL('../../test-results/agent-inspect.png', import.meta.url), pixels);
  assert.equal(view.controls.find(item => item.label === '批量退款').disabled, true);
  const refund = view.controls.find(item => item.label === '退款');
  assert.ok(refund.rect.width && refund.targetId);
  const text = view.texts.find(item => item.text === '订单状态：已结算');
  const observed = { pageId, version, viewId: view.viewId, body: '请确认状态。' };
  const quote = { ...observed, textId: text.textId, exact: '已结算' };
  await denied('create_text_comment', { ...quote, exact: '不存在' }, /原文/);
  assert.equal((await read('create_text_comment', quote)).location, '已结算');
  const box = { ...observed, ...refund.rect, body: '确认退款按钮组的间距。' };
  await denied('create_area_comment', { ...box, x: 955 }, /bounds/);
  assert.equal((await read('create_area_comment', box)).location, '框选区域');
  const imageOnly = await read('create_comment', { pageId, version, targetId: refund.targetId, images: [png] });
  assert.equal(imageOnly.body, '');
  assert.equal(imageOnly.imageCount, 1);
  await page.evaluate(() => { document.querySelector('p').textContent = '订单状态：已退款'; });
  await denied('create_area_comment', box, /已变化/);
  const changed = await read('inspect_page', { pageId, includeScreenshot: false });
  assert.notEqual(view.viewId, changed.viewId);
  await page.evaluate(() => document.querySelector('dialog').showModal());
  await denied('create_area_comment', { ...box, viewId: changed.viewId }, /已变化/);
  const dialog = await read('inspect_page', { pageId, includeScreenshot: false });
  assert.equal(dialog.dialog, '退款审核');
  assert.deepEqual(dialog.texts.map(row => row.text), ['确认退款']);
  await denied('create_area_comment', { ...box, viewId: dialog.viewId }, /bounds/);
  await read('create_area_comment', { ...box, viewId: dialog.viewId, ...dialog.controls[0].rect });
  await page.evaluate(() => document.querySelector('dialog').close());
  const saved = (await read('list_comments', { pageId })).items;
  assert.equal(saved.at(-1).dialog, '退款审核');
  await popup.bringToFront();
  await popup.locator('#agent-adjust').click();
  await popup.locator('#agent-live').uncheck();
  await popup.locator('#agent-save').click();
  await popup.locator('#agent-state.online').waitFor();
  await denied('inspect_page', { pageId }, /允许查看当前页面/);
  await denied('create_text_comment', quote, /允许查看当前页面/);
  await read('reply_comment', { ...ref, version, body: '仅回复，不查看画面。' });
  await read('reply_comment', { ...ref, version, images: [png] });
  const photoReply = (await messages()).at(-1);
  assert.equal(photoReply.body, '');
  assert.equal(photoReply.imageCount, 1);
  // Existing comment grants do not cover memos, even with write and image access.
  await denied('list_memos', { pageId }, /未授权/);
  const access = async (level, scope = 'project', images = false) => {
    await popup.locator('#agent-adjust').click();
    await popup.locator('#agent-memos').selectOption(level);
    await popup.locator('#agent-scope').selectOption(scope);
    await popup.locator('#agent-images').setChecked(images);
    await popup.locator('#agent-write').uncheck();
    await popup.locator('#agent-save').click();
    await popup.locator('#agent-state.online').waitFor();
    assert.equal((await read('list_projects')).memos, level);
  };
  await access('read');
  await denied('create_memo', { pageId, title: '测试' }, /仅允许读取/);
  await access('write');
  await page.bringToFront();
  await ui(function () { this.querySelector('.launcher [aria-label="备忘录"]').click(); });
  const data = { pageId, title: '退款规则', body: '- [ ] 对齐口径', images: [png], commentNumbers: [ref.number] };
  const note = await read('create_memo', data);
  assert.deepEqual(note.commentNumbers, [ref.number]);
  assert.equal(note.imageCount, 1);
  await ui(async function () {
    const until = performance.now() + 3000;
    while (!this.querySelector('.memo-row') && performance.now() < until) await new Promise(requestAnimationFrame);
    if (this.querySelector('.memo-row strong')?.textContent !== '退款规则') throw new Error('备忘录未同步到侧栏');
    this.querySelector('.memo-row').click();
  });
  const memo = { pageId, memoId: note.memoId, revision: note.revision };
  assert.equal((await read('get_comment', ref)).memos[0].memoId, memo.memoId);
  assert.equal((await read('list_memos', { pageId, query: '口径' })).items.length, 1);
  await denied('get_memo_image', { ...memo, index: 1 }, /单独允许/);
  await denied('get_memo', { ...memo, pageId: other.id }, /不存在/);
  await denied('delete_memo', memo, /单独允许/);
  await denied('update_memo', { ...memo, commentNumbers: [999] }, /不存在/);
  const revised = await read('update_memo', { ...memo, pinned: true, images: [png], body: '- [x] 对齐口径' });
  assert.equal(revised.imageCount, 2);
  assert.equal(revised.title, note.title);
  assert.deepEqual(await read('get_memo', memo), revised);
  await denied('update_memo', { ...memo, body: '过期' }, /已变化/);
  await ui(async function () {
    const until = performance.now() + 3000;
    while (!this.querySelector('.memo-body input:checked') && performance.now() < until) await new Promise(requestAnimationFrame);
    if (!this.querySelector('.memo-body input:checked')) throw new Error('备忘录待办没有同步');
    this.querySelector('.drawer .close').click();
    const task = this.querySelector('.sticky .memo-body input');
    if (!task?.checked || !task.getClientRects().length) throw new Error('Agent 修改未显示在页面便签上');
    task.click();
  });
  const userMemo = await read('get_memo', memo);
  assert.equal(userMemo.author, 'user');
  assert.equal(userMemo.body, data.body);
  await popup.bringToFront();
  await request({ type: 'track-prototype', url, scope: url + '/', title: '订单' });
  const wide = { pageId, scope: 'prototype' };
  const shared = await read('create_memo', { ...wide, title: '通用规则' });
  assert.equal((await read('list_memos', { ...wide, pageId: other.id })).items[0].memoId, shared.memoId);
  await access('read', 'page');
  await denied('list_memos', wide, /未授权/);
  await denied('list_memos', { pageId: other.id }, /未授权/);
  assert.equal((await read('get_memo', memo)).pinned, true);
  await access('delete', 'project', true);
  await denied('delete_memo', memo, /已变化/);
  const latestMemo = { ...memo, revision: userMemo.revision };
  assert.equal((await call('get_memo_image', { ...latestMemo, index: 2 })).content[1].mimeType, 'image/webp');
  const trimmed = await read('update_memo', { ...latestMemo, keepImageIndexes: [2], commentNumbers: [] });
  assert.equal(trimmed.imageCount, 1);
  assert.deepEqual((await read('get_comment', ref)).memos, []);
  assert.ok((await read('delete_memo', { ...memo, revision: trimmed.revision })).deleted);
  await denied('get_memo', memo, /不存在/);
  assert.equal((await read('list_memos', { pageId })).items.length, 0);
  await request({ type: 'update-page', url: url + '/other', pageId: other.id, title: '其他页面', projectName: '单独分组' });
  await denied('list_memos', wide, /未授权/);
  await request({ type: 'agent-disable' });
  await denied('list_pages', {}, /未连接/);
  assert.ok((await call('list_pages', {}, third)).isError);
  await Promise.all([client.close(), third.close()]);
  await occupy(0);
  await occupy(1);
  await assert.rejects(openBridge(ports), /均被不支持共享的服务占用/);
  assert.equal(await storedGrant(), undefined);
});
