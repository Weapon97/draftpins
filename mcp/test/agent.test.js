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

const billing = `<!doctype html><meta charset="utf-8"><title>收费管理</title>
<style>body{font:16px system-ui;margin:36px}button,td,th{padding:6px 10px}
dialog{width:360px}#options{height:96px;overflow:auto}#options div{height:180px}</style>
<section><h2>收费管理</h2><article><h3>在住房间</h3>
<table><thead><tr><th>房间号</th><th>收费标准</th><th>操作</th></tr></thead>
<tbody><tr><td>101</td><td>水费</td><td><button>编辑</button></td></tr>
<tr><td>102</td><td>电费<span hidden>非公开</span></td><td><button>编辑</button></td></tr></tbody></table>
</article><article><h3>空置房间</h3><button>编辑</button></article></section>
<button disabled>停用</button><button>重名</button><button>重名</button>
<form aria-label="查询"><button type="submit">提交</button></form>
<dialog id="edit" aria-label="修改收费"><form aria-label="收费设置">
<fieldset><legend>费用规则</legend><button type="button" role="switch" aria-checked="false">是否计费</button>
<div class="form-item" hidden><label>收费标准</label><input readonly value="内部数据"><button type="button">选择标准</button></div>
</fieldset></form></dialog>
<dialog id="choose" aria-label="选择标准"><button>展开更多</button>
<div id="options" hidden><div>按费用分类</div><button role="option">公区电费</button></div></dialog>
<div style="height:900px"></div><button>页尾</button>
<script>
document.querySelector('tbody').onclick = e => {
  document.body.dataset.room = e.target.closest('tr').cells[0].textContent;
  document.querySelector('#edit').showModal();
};
document.querySelector('[role=switch]').onclick = e => {
  e.target.setAttribute('aria-checked','true');
  setTimeout(() => document.querySelector('.form-item').hidden = false, 250);
};
document.querySelector('.form-item button').onclick = () => document.querySelector('#choose').showModal();
document.querySelector('#choose button').onmouseenter = () => document.querySelector('#options').hidden = false;
</script>`;

const documentPath = '/docs/' + encodeURIComponent('智能仪表预付费PRD') + '.html';
const longDocument = `<!doctype html><meta charset="utf-8"><title>长文档审阅</title>
<style>body{margin:50px;font:16px/1.6 system-ui}td,th{padding:10px}table{width:100%}</style>
<h1 id="version-history">智能仪表预付费</h1>
<h3>3.3 预付费设置页签</h3><h4>新增 / 编辑预付费设置弹窗</h4>
<table><tr><th>变更类型</th><th>字段</th><th>关键说明</th></tr>
<tr><td>新增</td><td>推送余额预警（推送设置）</td><td>默认开、<b>08:00-20:00</b>；开关关闭时不显示时间段</td></tr>
<tr><td>新增</td><td>推送余额为0通知（推送设置）</td><td>默认开、08:00-20:00；开关关闭时不显示时间段</td></tr></table>
<h4>短信模版（只读）</h4>
<p><b>计划停表模板变量：</b>{当前余额} 取仪表当前余额，透支时显示为负数（如 -25.00）；校验计划时间。</p>
<h3 style="margin-top:2400px" id="change-rules">3.6 规则汇总</h3>
<table><tr><th>规则</th><th>说明</th></tr>
<tr><td>余额为0通知</td><td>仅「超支是否自动停表」开启且「允许透支金额」&gt; 0 时生效，否则余额为 0 直接停表并推送停表通知</td></tr>
<tr><td>超支延迟停表 / 自动开表</td><td>达到停表标准日期起第 N 天后（N=0 为当天）的指定整点 0～23 点</td></tr></table>
<h3 style="margin-bottom:900px">3.7 冲抵</h3>`;

test('DraftPins: 无密钥 stdio 自动连接、接管、双向批注和重载恢复', { timeout: 50000 }, async t => {
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.url === documentPath + '?raw') {
      res.setHeader('Content-Type', 'text/plain');
      return res.end('没有 HTML 工作区');
    }
    if (req.url === documentPath) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'");
      return res.end(longDocument);
    }
    if (req.url === '/orders/billing') return res.end(billing);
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
  await popup.waitForFunction(async url => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const live = await chrome.tabs.sendMessage(tab.id, { type: 'workspace:agent-status', url }, { frameId: 0 })
      .catch(() => null);
    return live?.version === 1 && !live.loading;
  }, url);
  await popup.reload();
  await popup.locator('#page-version').waitFor();
  await popup.bringToFront();
  popup.setDefaultTimeout(4000);
  const shot = async (name, target = popup) => {
    const dir = fileURLToPath(new URL('../../test-results/', import.meta.url));
    await mkdir(dir, { recursive: true });
    if (target === popup) await popup.locator('body').screenshot({ path: join(dir, name + '.png') });
    else await target.screenshot({ path: join(dir, name + '.png'), clip: { x: 34, y: 44, width: 625, height: 560 } });
  };
  await popup.locator('#agent > summary').click();
  await popup.getByText('等待客户端连接', { exact: true }).waitFor();
  assert.equal(await popup.locator('#agent input[type=checkbox]').count(), 0);
  assert.doesNotMatch(await popup.locator('#agent').innerText(), /授权|重新连接|开启本机协作/);
  assert.deepEqual(await request({ type: 'agent-status' }), { connected: false });
  await shot('agent-setup');
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const args = ['-y', '--prefer-online', pkg.name + '@latest'];
  const agentId = await worker.evaluate(async () => (await chrome.storage.local.get('agentId')).agentId);
  assert.ok(agentId);
  const selector = popup.locator('#agent-client');
  const clipboard = () => popup.evaluate(() => navigator.clipboard.readText());
  const skill = popup.getByRole('button', { name: '官方审阅 Skill' });
  const config = popup.getByRole('button', { name: 'MCP 配置', exact: true });
  const install = 'npx skills add Weapon97/draftpins --skill draftpins';
  async function checkSkill(agent) {
    const client = await selector.inputValue();
    await skill.click();
    assert.ok(await selector.isHidden());
    assert.equal(await popup.locator('#skill-client').inputValue(), agent);
    const command = install + (agent ? ' -a ' + agent : '') + ' -p';
    assert.equal(await popup.locator('#skill-command').textContent(), command);
    await popup.locator('#skill-copy').click();
    await popup.locator('#skill-feedback.copied').waitFor();
    assert.equal(await clipboard(), command);
    await config.click();
    assert.equal(await selector.inputValue(), client);
    assert.equal(await popup.locator('#agent-feedback').textContent(), '');
  }
  assert.equal(await selector.inputValue(), 'codex');
  assert.ok(await popup.locator('#agent-merge').isHidden());
  await popup.locator('#agent-config').click();
  await popup.getByText('已复制 Codex 配置。').waitFor();
  const toml = await clipboard();
  assert.ok(toml.includes('command = "npx"') && toml.includes('args = ' + JSON.stringify(args)));
  assert.doesNotMatch(toml, /DRAFTPINS_KEY|draftpins\.env/);
  await checkSkill('codex');
  await selector.selectOption('magpie');
  assert.ok(await popup.locator('#agent-merge').isHidden());
  await popup.getByText('复制命令').click();
  await popup.getByText('已复制 Magpie 启动命令。').waitFor();
  assert.equal(await clipboard(), 'npx -y --prefer-online draftpins-mcp@latest');
  await shot('agent-magpie');
  await checkSkill('');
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
    await checkSkill({ cursor: 'cursor', copilot: 'github-copilot', json: '', claude: 'claude-code' }[id]);
  }
  await page.bringToFront();
  await popup.reload();
  await popup.locator('#tracked').waitFor();
  await popup.bringToFront();
  await popup.locator('#agent > summary').click();
  await selector.waitFor();
  assert.equal(await selector.inputValue(), 'claude');
  await shot('agent-config');
  await skill.click();
  await shot('agent-skill');
  await popup.locator('#skill-client').selectOption('codex');
  await popup.locator('#skill-scope').selectOption('global');
  await popup.locator('#skill-copy').click();
  await popup.locator('#skill-feedback.copied').waitFor();
  assert.equal(await clipboard(), install + ' -a codex -g');
  await popup.locator('#skill-client').selectOption('github-copilot');
  assert.doesNotMatch(await popup.locator('#skill-feedback').textContent(), /已复制/);
  assert.ok(await popup.locator('body').evaluate(node => node.scrollWidth === node.clientWidth));
  await config.click();
  assert.equal(await selector.inputValue(), 'claude');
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
  assert.ok(!JSON.stringify(await request({ type: 'export' })).includes(agentId));

  async function start() {
    const client = new Client({ name: 'draftpins-test', version: '1' });
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [join(cli, 'index.js')]
    }));
    t.after(() => client.close());
    return client;
  }
  let client;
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
  // An existing non-sharing listener must stay alive. Joining the second
  // port should still work when the first one subsequently becomes free.
  const occupy = i => new Promise(resolve => listeners[i].listen(ports[i], '127.0.0.1', resolve));
  const release = i => new Promise(resolve => listeners[i].close(resolve));
  await occupy(0);
  const compatible = await start();
  // A gateway may make its first tool call before the extension reconnects.
  const firstCall = read('list_pages', {}, compatible);
  assert.equal((await firstCall).items.length, 2);
  await popup.locator('#agent-state.online').waitFor();
  await release(0);
  const joined = await start();
  assert.equal((await read('list_pages', {}, joined)).items.length, 2);
  await joined.close();
  await compatible.close();
  await popup.locator('#agent-state.online').waitFor({ state: 'hidden' });

  client = await start();
  const tools = (await client.listTools()).tools;
  assert.equal(tools.length, 38);
  for (const name of ['create_group', 'rename_group', 'add_group_pages', 'migrate_ungrouped_pages', 'remove_group_pages', 'delete_group']) {
    const { inputSchema, annotations } = tools.find(tool => tool.name === name);
    assert.equal(annotations.readOnlyHint, false);
    assert.equal(annotations.destructiveHint, ['migrate_ungrouped_pages', 'remove_group_pages', 'delete_group'].includes(name));
    assert.equal(inputSchema.required.includes('groupId'), name !== 'create_group');
  }
  const colors = ['blue', 'green', 'yellow', 'orange', 'red', 'purple'];
  for (const name of ['create_comment', 'create_text_comment', 'create_area_comment', 'update_comment']) {
    const schema = tools.find(tool => tool.name === name).inputSchema;
    assert.deepEqual(schema.properties.color.enum, colors);
    assert.ok(!schema.required.includes('color'));
  }
  const deletion = tools.find(tool => tool.name === 'delete_comment');
  assert.equal(deletion.annotations.readOnlyHint, false);
  assert.equal(deletion.annotations.destructiveHint, true);
  assert.ok(tools.find(tool => tool.name === 'open_tab').annotations.openWorldHint);
  assert.ok(tools.find(tool => tool.name === 'close_tab').annotations.destructiveHint);
  const pages = await read('list_pages');
  await popup.locator('#agent-state.online').waitFor();
  assert.equal(pages.items.length, 2);
  const { pageId, version } = pages.items.find(row => row.title === '订单详情');
  assert.equal(version, 1);
  const owner = client;
  const [second, third] = await Promise.all([start(), start()]);
  const concurrent = await Promise.all([
    read('list_pages'), read('get_versions', { pageId }, second), read('list_projects', {}, third)
  ]);
  assert.deepEqual(concurrent[0], pages);
  assert.equal(concurrent[1].versions.length, 1);
  assert.equal(concurrent[2].write, true);
  assert.equal(concurrent[2].groupManagement, true);
  assert.equal(concurrent[2].groupMigration, true);
  assert.equal(concurrent[2].deleteOwnComments, true);
  assert.deepEqual(concurrent[2].commentColors, colors);
  client = second;
  const other = (await request({ type: 'setup', url })).routes.find(route => route.id !== pageId);
  const activeTab = () => worker.evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0].id);
  async function openTab(address, groupId) {
    const original = await activeTab();
    const [opened, { tabId }] = await Promise.all([
      browser.waitForEvent('page'), read('open_tab', { url: address, groupId })
    ]);
    await opened.waitForURL(address);
    assert.equal(await activeTab(), original);
    return { opened, tabId };
  }
  // Navigation alone never enrolls a page or makes a user's tab disposable.
  for (const address of ['javascript:alert(1)', 'file:///tmp/test', 'chrome://settings', '/orders', 'https://u:p@example.org/']) {
    await denied('open_tab', { url: address }, /HTTP/);
  }
  const link = new URL('/untracked?src=prd#/details', url).href;
  async function expectInactive({ opened, tabId }, url) {
    await popup.waitForFunction(async ({ tabId, url }) => {
      const state = await chrome.tabs.sendMessage(tabId, { type: 'workspace:agent-status', url }).catch(() => null);
      return state?.inactive;
    }, { tabId, url });
    assert.equal(await opened.locator('html > [popover]').count(), 0);
  }
  // Enrollment of one hash route must not enable sibling routes.
  const sibling = await openTab(url + '#/private');
  await expectInactive(sibling, url + '#/private');
  assert.deepEqual((await read('list_pages', { tabId: sibling.tabId })).items, []);
  await denied('inspect_page', { pageId, tabId: sibling.tabId }, /不匹配/);
  assert.ok((await read('close_tab', { tabId: sibling.tabId })).closed);
  const external = await openTab(link);
  const untracked = await read('list_pages', { tabId: external.tabId, waitMs: 2000 });
  assert.deepEqual(untracked.items, []);
  assert.equal(untracked.tabStatus.state, 'url_mismatch');
  await denied('inspect_page', { pageId, tabId: external.tabId }, /不匹配/);
  assert.equal((await read('list_pages')).items.length, 2);
  assert.ok((await read('close_tab', { tabId: external.tabId })).closed);
  await denied('close_tab', { tabId: external.tabId }, /只能关闭/);
  await denied('list_comments', { pageId: crypto.randomUUID() }, /未加入 DraftPins/);
  assert.equal((await read('get_versions', { pageId })).versions.length, 1);
  const targets = () => read('list_targets', { pageId, query: '退款' });
  await popup.locator('#agent > summary').click();
  await shot('agent-connected');
  await popup.locator('#pause-options').click();
  await popup.locator('#pause-page').click();
  await popup.locator('#paused').waitFor();
  const pausedTab = pages.items.find(row => row.pageId === pageId).tabIds[0];
  const paused = await read('list_pages', { tabId: pausedTab });
  assert.equal(paused.items[0].tabState, 'paused');
  assert.equal(paused.tabStatus.state, 'paused');
  assert.equal(paused.tabStatus.retryable, false);
  await denied('inspect_page', { pageId }, /停用批注/);
  await denied('open_tab', { url }, /停用批注/);
  await popup.locator('#resume').click();
  await popup.locator('#page-version').waitFor();
  await page.bringToFront();
  const draft = { pageId, version, body: '已结算订单是否允许退款？', targetId: (await targets()).items[0].targetId };
  await denied('click_element', { pageId, version, tabId: await activeTab(), targetId: draft.targetId }, /open_tab/);
  await page.evaluate(() => document.querySelector('dialog').showModal());
  await denied('create_comment', draft, /已变化/);
  assert.deepEqual((await targets()).items.map(item => item.label), ['确认退款']);
  await page.evaluate(() => document.querySelector('dialog').close());
  await page.waitForSelector('html > [popover]:popover-open', { state: 'attached' });
  draft.targetId = (await targets()).items[0].targetId;
  await denied('create_comment', { ...draft, version: 2 }, /版本/);
  await denied('create_comment', { ...draft, color: 'pink' }, /color/);
  const created = await read('create_comment', { ...draft, color: 'red' });
  const ref = { pageId, number: created.number };
  assert.equal(created.location, '退款');
  assert.equal(created.color, 'red');
  assert.equal((await read('get_comment', ref, owner)).messages[0].body, draft.body);
  assert.equal((await read('list_comments', { pageId }, third)).items.length, 1);
  await denied('create_comment', draft, /已变化/);
  const first = (await read('get_comment', ref)).messages[0];
  const png = 'data:image/png;base64,' + (await page.screenshot({ clip: { x: 48, y: 118, width: 255, height: 108 } })).toString('base64');
  const edit = { ...ref, version, at: first.at, revision: 0, body: '已结算订单还允许退款吗？', images: [png] };
  assert.equal((await read('update_comment', { ...edit, color: 'purple' })).color, 'purple');
  await denied('update_comment', { ...edit, color: 'green' }, /修改/);
  const remove = { ...ref, version, at: first.at, revision: 1 };
  await denied('delete_comment', { ...remove, revision: 0 }, /已变化/);
  await denied('delete_comment', { ...remove, version: 2 }, /版本/);
  assert.equal(created.hasScreenshot, true);
  assert.equal((await call('get_screenshot', ref)).content[1].mimeType, 'image/webp');
  const picture = { ...ref, at: first.at, revision: 1, index: 1 };

  // The original stdio process goes away. Neither survivor needs a client restart
  // or a click on the extension's reconnect button.
  await owner.close();
  const afterHandoff = await Promise.all([read('get_comment', ref), read('list_comments', { pageId }, third)]);
  assert.equal(afterHandoff[0].messages[0].body, edit.body);
  assert.equal(afterHandoff[0].canDelete, true);
  assert.equal(afterHandoff[1].items[0].color, 'purple');
  assert.equal(afterHandoff[1].items.length, 1);

  const ui = await getUI(browser, page);
  const pin = await ui(async function () {
    await new Promise(requestAnimationFrame);
    const p = this.querySelector('.pin:not([hidden])');
    return p.getBoundingClientRect().toJSON();
  });
  await page.mouse.click(pin.x + 10, pin.y + 8);
  // Reset to the implicit default while the card is open; no message revision.
  await read('update_comment', { ...remove, color: 'blue' }, third);
  assert.deepEqual(await ui(async function () {
    await new Promise(requestAnimationFrame);
    return [this.querySelector('.pin').dataset.color,
      this.querySelector('.card-header .num').style.getPropertyValue('--pin-color')];
  }), ['blue', '#1456f0']);
  assert.deepEqual((await read('get_comment', ref)).messages, afterHandoff[0].messages);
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
  assert.equal((await read('get_comment', ref)).canDelete, false);
  await denied('delete_comment', remove, /无回复/);
  await ui(function () { this.querySelector('.thread-card textarea').focus(); });
  await page.keyboard.insertText('还没发的回复');
  await read('update_comment', { ...remove, color: 'red' });
  await read('reply_comment', { ...ref, version, body: '明白，已结算时隐藏退款入口。' });
  assert.deepEqual((await read('search_comments', { query: '财务入账' })).items.map(item => item.color), ['red']);
  assert.equal((await read('list_comments', { pageId })).items[0].replies, 2);
  assert.deepEqual(await ui(function () {
    return [this.querySelectorAll('.conversation li > .meta .agent-label').length,
      this.querySelectorAll('.edit-history .agent-label').length, this.activeElement.value];
  }), [2, 2, '还没发的回复']);
  await shot('agent-thread', page);
  assert.equal((await read('get_comment', ref)).resolved, false);
  // A DOM click starts a worker write. Read through MCP only after the card
  // reflects the saved state; the two requests use different transports.
  const changeSolution = selector => ui(async function (selector) {
    const control = this.querySelector('.thread-card ' + selector);
    control.click();
    const until = performance.now() + 3000;
    while (control.isConnected && performance.now() < until) await new Promise(requestAnimationFrame);
    if (control.isConnected) throw new Error(this.querySelector('.thread-card').innerText);
  }, selector);
  await changeSolution('.conversation > li:last-child .adopt');
  const partial = await read('get_comment', ref);
  assert.equal(partial.status, 'partial');
  assert.equal(partial.resolved, false);
  assert.equal(partial.solutions[0].reply.at, partial.messages.at(-1).at);
  await changeSolution('.finish');
  const resolved = await read('get_comment', ref);
  assert.ok(resolved.resolved);
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.resolution.body, resolved.messages.at(-1).body);
  assert.equal(resolved.resolution.version, version);
  assert.equal(resolved.resolution.reply.at, resolved.messages.at(-1).at);
  assert.equal((await read('list_comments', { pageId })).items[0].resolved, true);
  await changeSolution('.reopen');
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
  assert.equal(user.canDelete, false);
  await denied('update_comment', { ...userRef, version, at: user.messages[0].at, revision: 0, color: 'red' }, /自己/);
  await denied('delete_comment', { ...userRef, version, at: user.messages[0].at, revision: 0 }, /Agent 创建/);
  await denied('update_comment', { ...edit, ...userRef, at: user.messages[0].at }, /自己/);
  await popup.bringToFront();
  const image = (await call('get_screenshot', userRef)).content[1];
  assert.equal(image.mimeType, 'image/webp');
  assert.equal(Buffer.from(image.data, 'base64').toString('ascii', 8, 12), 'WEBP');
  const reference = (await call('get_comment_image', picture)).content[1];
  assert.equal(reference.mimeType, 'image/webp');
  assert.equal((await read('update_comment', { ...picture, version, images: [png] })).color, 'red');
  await denied('get_comment_image', picture, /已变化/);
  assert.equal((await messages())[0].imageCount, 2);
  assert.equal((await messages())[0].body, edit.body);
  assert.equal((await call('get_comment_image', { ...picture, revision: 2 })).content[1].data, reference.data);
  await denied('update_comment', { ...picture, revision: 2, version, images: [png.slice(0, 32)] }, /无法打开/);
  await denied('update_comment', { ...picture, revision: 2, version, images: Array(8).fill(png) }, /最多/);
  await read('update_comment', { ...picture, revision: 2, version, body: '继续保留图片。' });
  assert.equal((await messages())[0].imageCount, 2);
  // The extension popup is foreground, the prototype is not. Never capture or
  // activate the wrong tab, even when the default screenshot request is used.
  const foreground = await activeTab();
  const states = (await read('list_pages')).items;
  assert.equal(states.find(row => row.pageId === pageId).tabState, 'background');
  assert.equal(states.find(row => row.pageId === other.id).tabState, 'closed');
  await denied('inspect_page', { pageId: other.id }, /先打开/);
  const background = await call('inspect_page', { pageId });
  assert.equal(background.content.length, 1);
  const behind = JSON.parse(background.content[0].text);
  assert.equal(behind.tabState, 'background');
  assert.match(behind.screenshotError, /后台/);
  assert.ok(!('masks' in behind));
  const status = behind.texts.find(item => item.text === '订单状态：已结算');
  const bg = { pageId, version, body: '后台审阅', viewId: behind.viewId };
  const button = behind.controls.find(item => item.label === '退款');
  assert.equal((await read('create_text_comment', { ...bg, textId: status.textId, exact: '已结算' })).location, '已结算');
  assert.equal((await read('create_area_comment', { ...bg, ...button.rect })).location, '框选区域');
  const [target] = (await targets()).items;
  assert.equal((await read('create_comment', { pageId, version, body: '后台标注', targetId: target.targetId })).location, '退款');
  assert.equal(await activeTab(), foreground);
  const [originalId] = states.find(row => row.pageId === pageId).tabIds;
  await denied('click_element', { pageId, version, tabId: originalId, targetId: target.targetId }, /open_tab/);
  await denied('close_tab', { tabId: originalId }, /只能关闭/);
  const { opened: duplicate, tabId } = await openTab(url);
  await duplicate.waitForSelector('html > [popover]:popover-open', { state: 'attached' });
  const copies = (await read('list_pages')).items.find(row => row.pageId === pageId);
  assert.equal(copies.tabState, 'multiple');
  assert.deepEqual(new Set(copies.tabIds), new Set([originalId, tabId]));
  await denied('inspect_page', { pageId }, /多个后台标签页/);
  assert.deepEqual((await read('list_pages', { tabId })).items.map(row => row.pageId), [pageId]);
  await denied('inspect_page', { pageId: other.id, tabId }, /不匹配/);
  await page.bringToFront();
  // A foreground copy of the same URL must not win over an explicit tabId.
  const exact = await read('inspect_page', { pageId, tabId });
  assert.equal(exact.tabId, tabId);
  assert.equal(exact.tabState, 'background');
  const scoped = { pageId, version, tabId, viewId: exact.viewId, body: '指定后台副本' };
  assert.equal((await read('find_text', { pageId, tabId, query: '已结算' })).items.length, 1);
  const textPart = exact.texts.find(item => item.text === '订单状态：已结算');
  await read('create_text_comment', { ...scoped, textId: textPart.textId, exact: '已结算' });
  await read('create_area_comment', { ...scoped, ...exact.controls.find(item => item.label === '退款').rect });
  const buttons = await read('list_targets', { pageId, tabId, query: '退款' });
  assert.equal(buttons.tabId, tabId);
  await read('create_comment', { pageId, tabId, version, targetId: buttons.items[0].targetId, body: '后台控件' });
  assert.equal(await activeTab(), originalId);
  assert.ok((await read('close_tab', { tabId })).closed);
  await denied('inspect_page', { pageId, tabId }, /不匹配/);
  const retained = await openTab(link);
  assert.deepEqual((await read('list_pages', { tabId: retained.tabId })).items, []);
  await retained.opened.bringToFront();
  await page.bringToFront();
  const retainedStatus = (await read('list_pages', { tabId: retained.tabId })).tabStatus;
  assert.equal(retainedStatus.managed, false);
  assert.match(retainedStatus.managementReason, /切入/);
  await denied('close_tab', { tabId: retained.tabId }, /切入.*接手/);
  await retained.opened.close();
  await page.keyboard.press('Escape');
  assert.equal((await read('list_pages')).items.find(p => p.current)?.pageId, pageId);
  await page.evaluate(() => {
    document.querySelector('p').insertAdjacentHTML('afterend',
      '<p hidden>隐藏文案</p><button disabled>批量退款</button><input placeholder="退款原因" value="机密信息"><input type="password" value="隐藏密码">');
  });
  const live = await call('inspect_page', { pageId });
  assert.ok(!live.isError, live.content[0].text);
  const view = JSON.parse(live.content[0].text);
  assert.equal(view.tabState, 'current');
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
  assert.deepEqual((await read('list_projects')).commentFormats, ['plain', 'markdown']);
  const textPin = await read('create_text_comment', { ...quote, color: 'orange', format: 'markdown',
    body: '### 确认状态\n\n**已结算**可以退款吗？' });
  const formatted = { pageId, number: textPin.number };
  const [written] = (await read('get_comment', formatted)).messages;
  assert.equal(written.format, 'markdown');
  assert.match(written.body, /\*\*已结算\*\*/);
  assert.equal(textPin.body, '确认状态\n已结算可以退款吗？');
  await read('update_comment', { ...formatted, version, at: written.at, revision: 0, body: '确认**退款**条件' });
  await read('reply_comment', { ...formatted, version, format: 'markdown', body: '以 `到账时间` 为准' });
  assert.deepEqual((await read('get_comment', formatted)).messages.map(m => m.format), ['markdown', 'markdown']);
  const hit = (await read('search_comments', { pageId, query: '确认退款条件' })).items;
  assert.equal(hit.find(row => row.number === textPin.number).match, '确认退款条件');
  assert.equal(textPin.location, '已结算');
  assert.equal(textPin.color, 'orange');
  const box = { ...observed, ...refund.rect, body: '确认退款按钮组的间距。' };
  await denied('create_area_comment', { ...box, x: 955 }, /bounds/);
  const areaPin = await read('create_area_comment', { ...box, color: 'green' });
  assert.equal(areaPin.location, '框选区域');
  assert.equal(areaPin.color, 'green');
  const imageOnly = await read('create_comment', { pageId, version, targetId: refund.targetId, images: [png], color: 'red' });
  assert.equal(imageOnly.body, '');
  assert.equal(imageOnly.imageCount, 1);
  const temporary = { pageId, number: imageOnly.number };
  const detail = await read('get_comment', temporary);
  assert.ok(detail.canDelete && detail.hasScreenshot);
  const removeImage = { ...temporary, version, at: detail.messages[0].at, revision: 0 };
  await denied('delete_comment', { ...removeImage, at: first.at }, /已变化/);
  const attachments = await worker.evaluate(async ({ pageId, number }) => {
    const key = 'page:' + pageId;
    const thread = (await chrome.storage.local.get(key))[key].threads.find(t => t.number === number);
    return [thread.attachmentId, ...thread.records[0].imageIds].map(id => 'attachment:' + id);
  }, temporary);
  const stored = () => worker.evaluate(async keys => Object.keys(await chrome.storage.local.get(keys)), attachments);
  assert.equal((await stored()).length, 2);
  const pinNumbers = () => ui(async function () {
    await new Promise(requestAnimationFrame);
    return [...this.querySelectorAll('.pin span')].map(pin => Number(pin.textContent));
  });
  assert.ok((await pinNumbers()).includes(temporary.number));
  assert.deepEqual(await read('delete_comment', removeImage, third), { ...temporary, deleted: true });
  assert.deepEqual(await stored(), []);
  assert.ok(!(await pinNumbers()).includes(temporary.number));
  await denied('get_comment', temporary, /找不到/);
  await denied('delete_comment', removeImage, /找不到/);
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
  const next = await read('create_area_comment', { ...box, viewId: dialog.viewId, ...dialog.controls[0].rect });
  assert.equal(next.number, temporary.number + 1);
  assert.equal(next.color, 'blue');
  await page.evaluate(() => document.querySelector('dialog').close());
  const saved = (await read('list_comments', { pageId })).items;
  assert.equal(saved.at(-1).dialog, '退款审核');
  await popup.bringToFront();
  await read('reply_comment', { ...ref, version, body: '仅回复，不查看画面。' });
  await read('reply_comment', { ...ref, version, images: [png] });
  const photoReply = (await messages()).at(-1);
  assert.equal(photoReply.body, '');
  assert.equal(photoReply.imageCount, 1);
  assert.equal((await read('list_projects')).memos, 'write');
  await denied('list_memos', { pageId, scope: 'prototype' }, /memoScopes/);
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
  assert.equal((await call('get_memo_image', { ...memo, index: 1 })).content[1].mimeType, 'image/webp');
  await denied('get_memo', { ...memo, pageId: other.id }, /不存在/);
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
    // The checkbox is restored until update_memo commits and replaces the sticky.
    while (task.isConnected && performance.now() < until) await new Promise(requestAnimationFrame);
    if (!this.querySelector('.sticky .memo-body input:not(:checked)')) throw new Error('便签修改未保存');
  });
  const userMemo = await read('get_memo', memo);
  assert.equal(userMemo.author, 'user');
  assert.equal(userMemo.body, data.body);
  await popup.bringToFront();
  const { groupId, pages: registered } = await read('create_group', { name: '订单', pages: [
    { url, title: '不要覆盖原名' }, { pageId: other.id, role: 'document' }, { url: url + '#summary' }
  ] });
  assert.deepEqual(registered.map(item => [item.pageId, item.role, item.title, item.added]),
    [[pageId, 'page', '订单详情', true], [other.id, 'document', '其他页面', true]]);
  assert.equal((await read('list_pages', { groupId: 'personal' })).items.find(item => item.pageId === other.id).role, 'page');
  await denied('create_group', { name: ' 订单 ' }, /已存在/);
  await denied('rename_group', { groupId: 'personal', name: '系统' }, /未分组/);
  await denied('open_tab', { groupId, url: url + '/unregistered' }, /不在指定分组/);
  const wide = { pageId, groupId, scope: 'group' };
  await denied('get_comment', ref, /groupId/);
  ref.groupId = memo.groupId = 'personal';
  assert.equal((await read('list_pages', { groupId })).items.length, 2);
  assert.deepEqual((await read('list_comments', { pageId, groupId })).items, []);
  const grouped = await openTab(url, groupId);
  await grouped.opened.waitForSelector('html > [popover]:popover-open', { state: 'attached' });
  const instance = { pageId, groupId, tabId: grouped.tabId };
  await denied('inspect_page', { ...instance, groupId: 'personal' }, /不匹配/);
  await denied('close_tab', { tabId: grouped.tabId, groupId: 'personal' }, /只能关闭/);
  const targetB = await read('list_targets', { ...instance, query: '退款' }, third);
  const [otherGroup, firstGroup] = await Promise.all([
    read('create_comment', { ...instance, version, targetId: targetB.items[0].targetId, color: 'yellow', body: '仅订单组' }, third),
    read('get_comment', ref)
  ]);
  assert.equal(otherGroup.number, firstGroup.number);
  assert.equal(otherGroup.groupId, groupId);
  assert.equal(firstGroup.color, 'red');
  const sameNumber = { groupId, pageId, number: otherGroup.number };
  assert.equal((await read('get_comment', sameNumber)).color, 'yellow');
  assert.equal((await read('search_comments', { query: '仅订单组', groupId: 'personal' })).items.length, 0);
  assert.equal((await read('search_comments', { query: '仅订单组', groupId })).items.length, 1);
  assert.ok((await read('close_tab', { tabId: grouped.tabId, groupId }, third)).closed);
  const shared = await read('create_memo', { ...wide, title: '通用规则' });
  assert.equal((await read('list_memos', { ...wide, pageId: other.id })).items[0].memoId, shared.memoId);
  assert.equal((await read('get_memo', memo)).pinned, true);
  await denied('delete_memo', memo, /已变化/);
  const latestMemo = { ...memo, revision: userMemo.revision };
  assert.equal((await call('get_memo_image', { ...latestMemo, index: 2 })).content[1].mimeType, 'image/webp');
  const trimmed = await read('update_memo', { ...latestMemo, keepImageIndexes: [2], commentNumbers: [] });
  assert.equal(trimmed.imageCount, 1);
  assert.deepEqual((await read('get_comment', ref)).memos, []);
  // Agent edits cannot erase the protection of a human revision.
  await denied('delete_memo', { ...memo, revision: trimmed.revision }, /用户从未修改/);
  assert.deepEqual(await read('get_memo', memo), trimmed);
  await request({ type: 'update-page', url: url + '/other', pageId: other.id, title: '其他页面', projectName: '单独分组' });

  const all = await read('list_projects', {}, third);
  assert.equal(all.scope, 'all');
  assert.equal(all.projects.length, 3);
  assert.ok(all.background && all.live && all.write && all.screenshots && all.messageImages);
  assert.ok(all.deleteOwnMemos);
  assert.equal((await read('list_memos', wide)).items[0].memoId, shared.memoId);
  await request({ type: 'track', url: new URL('/added', url).href, title: '新增页面', projectName: '新增分组' });
  const added = (await read('list_pages')).items.find(row => row.title === '新增页面');
  assert.equal(added.tabState, 'closed');
  const noteOnNewPage = await read('create_memo', { pageId: added.pageId, title: '检查权限' });
  assert.ok((await read('delete_memo', { pageId: added.pageId, memoId: noteOnNewPage.memoId, revision: 1 })).deleted);
  // Connection status is independent of the active tab.
  const unrelated = await browser.newPage();
  await unrelated.goto(new URL('/untracked', url).href);
  await popup.reload();
  await popup.locator('#page').waitFor();
  await popup.bringToFront();
  await popup.locator('#agent > summary').click();
  await popup.getByText('已连接', { exact: true }).waitFor();
  assert.equal((await read('list_pages')).items.length, 6);
  // Enabling the entry does not grant live access. A later enrollment
  // must respect an explicit pause, including when added alongside another URL.
  await popup.locator('#enable-page').click();
  await unrelated.waitForSelector('html > [popover]:popover-open', { state: 'attached' });
  assert.equal((await read('list_pages')).items.length, 6);
  await popup.locator('#pause-options').click();
  await popup.locator('#pause-page').click();
  await popup.locator('#paused').waitFor();
  // Opening a URL, even under an existing group's path, never enrolls it.
  const childUrl = url + '/new#/confirm';
  const child = await openTab(childUrl);
  await expectInactive(child, childUrl);
  assert.deepEqual((await read('list_pages', { tabId: child.tabId })).items, []);
  await read('add_group_pages', { groupId, pages: [{ url: childUrl, title: '确认订单' }, { url: unrelated.url() }] });
  await child.opened.waitForSelector('html > [popover]:popover-open', { state: 'attached' });
  const excluded = (await read('list_pages', { groupId })).items.find(item => item.url === unrelated.url());
  assert.equal(excluded.tabState, 'paused');
  assert.equal(excluded.version, null);
  assert.equal(await unrelated.locator('html > [popover]').count(), 0);
  await popup.waitForFunction(async url => {
    const { registry } = await chrome.storage.local.get('registry');
    const { id } = registry.routes.find(route => route.url === url);
    const key = 'page:' + id;
    return (await chrome.storage.local.get(key))[key].versions.length === 1;
  }, childUrl);
  const [discovered] = (await read('list_pages', { tabId: child.tabId })).items;
  assert.equal(discovered.url, childUrl);
  assert.equal(discovered.title, '确认订单');
  assert.equal(discovered.tabState, 'background');
  await worker.evaluate(async id => {
    await chrome.tabs.update(id, { pinned: true });
    await chrome.tabs.update(id, { pinned: false });
  }, child.tabId);
  await denied('close_tab', { tabId: child.tabId }, /固定.*接手/);
  await child.opened.close();
  await read('add_group_pages', { groupId, pages: [{ url: url + '/billing', title: '计费规则' }] });
  await exerciseBilling({ browser, openTab, url, read, denied, activeTab, popup, third });

  await exerciseGroups({ browser, openTab, url, read, denied, groupId, sameNumber, third });

  await exerciseLongDocument({ browser, url, read, denied, activeTab, groupId });

  // Reload with a legacy identity while both stdio processes stay alive.
  await worker.evaluate(async agentId => {
    await chrome.storage.local.remove('agentId');
    await chrome.storage.local.set({ agentGrant: { agentId, key: 'legacy', local: false } });
  }, agentId);
  await unrelated.goto('chrome://extensions');
  const reloaded = browser.waitForEvent('serviceworker');
  await unrelated.evaluate(async id => {
    await chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });
    await chrome.developerPrivate.reload(id, { failQuietly: true });
  }, new URL(settings).host);
  const fresh = await reloaded;
  await unrelated.goto(settings);
  await unrelated.locator('#agent-state.online').waitFor();
  assert.equal((await read('get_comment', ref)).messages[0].author, 'agent');
  assert.equal((await read('get_comment', ref)).color, 'red');
  const original = await read('get_comment', ref);
  const photo = (await call('get_screenshot', ref)).content[1].data;
  const linkedMemo = await read('create_memo', { pageId, groupId: 'personal', title: '原始需求', commentNumbers: [ref.number] });
  const existingMemo = await read('create_memo', { pageId, groupId, title: '目标组备忘录' });
  const move = { groupId, pageIds: [pageId, pageId, other.id] };
  await denied('migrate_ungrouped_pages', { ...move, groupId: 'personal' }, /未分组/);
  await denied('migrate_ungrouped_pages', { groupId, pageIds: [pageId, added.pageId] }, /未分组/);
  assert.deepEqual((await read('get_comment', ref)).messages, original.messages);
  const migrated = await read('migrate_ungrouped_pages', move, third);
  assert.equal(migrated.pages.length, 2);
  const newNumber = migrated.pages[0].renumbered.find(item => item.from === ref.number).to;
  const movedRef = { pageId, groupId, number: newNumber };
  const moved = await read('get_comment', movedRef);
  assert.deepEqual(moved.messages, original.messages);
  assert.deepEqual(moved.resolutionHistory, original.resolutionHistory);
  assert.equal(moved.color, original.color);
  assert.equal(moved.previousNumber, ref.number);
  assert.ok((await call('get_screenshot', movedRef)).content[1].data === photo);
  assert.equal((await read('get_comment', sameNumber)).body, '仅订单组');
  assert.deepEqual((await read('get_memo', { pageId, groupId, memoId: linkedMemo.memoId })).commentNumbers, [newNumber]);
  assert.equal((await read('get_memo', { pageId, groupId, memoId: existingMemo.memoId })).title, '目标组备忘录');
  assert.deepEqual(await read('get_memo', { ...memo, groupId }), trimmed);
  assert.ok(!(await read('list_pages', { groupId: 'personal' })).items.some(item => move.pageIds.includes(item.pageId)));
  await denied('migrate_ungrouped_pages', move, /未分组/);
  assert.deepEqual(await fresh.evaluate(() => chrome.storage.local.get(['agentId', 'agentGrant'])), { agentId });
  await Promise.all([client.close(), third.close()]);
  await unrelated.getByText('等待客户端连接', { exact: true }).waitFor();
  await occupy(0);
  await occupy(1);
  await assert.rejects(openBridge(ports), /均被不支持共享的服务占用/);
});

async function exerciseGroups({ browser, openTab, url, read, denied, groupId, sameNumber, third }) {
  const before = browser.pages().length;
  const doc = { url: url + '/prd', title: '退款 PRD', role: 'document' };
  const page = { url: url + '/view#/edit', title: '修改退款' };
  const name = '退款改版';
  await denied('create_group', { name, pages: [doc, { url: 'file:///private' }] }, /HTTP/);
  assert.ok(!(await read('list_projects')).projects.some(group => group.name === name));
  const created = await read('create_group', { name, pages: [doc, page, { ...page, url: page.url + '#section' }] });
  const id = created.groupId;
  assert.equal(browser.pages().length, before, '建组不自动打开网址');
  const members = async () => (await read('list_pages', { groupId: id }, third)).items;
  assert.deepEqual((await members()).map(item => [item.url, item.role, item.version]), [
    [doc.url, 'document', null], [page.url, 'page', null]
  ]);
  const ids = created.pages.map(item => item.pageId);
  await denied('add_group_pages', { groupId: id, pages: [page, { ...page, url: url + '/other-view' },
    { pageId: ids[1], role: 'page' }, { ...page, role: 'document' }] }, /同一网址/);
  assert.equal((await members()).length, 2);
  const added = await read('add_group_pages', { groupId: id, pages: [{ url: doc.url }, { pageId: ids[1], role: 'document' }] });
  assert.deepEqual(added.pages.map(item => [item.added, item.role]), [[false, 'document'], [false, 'document']]);
  await denied('rename_group', { groupId: id, name: '订单' }, /已存在/);
  await read('rename_group', { groupId: id, name: '退款二期' });
  assert.equal((await read('list_projects', {}, third)).projects.find(group => group.id === id).name, '退款二期');
  await denied('delete_group', { groupId: id, name }, /不匹配/);
  await denied('delete_group', { groupId: id, name: '退款二期' }, /空分组/);
  await denied('remove_group_pages', { groupId: id, pageIds: [ids[0], sameNumber.pageId] }, /不在指定分组/);
  assert.equal((await members()).length, 2);
  const { tabId } = await openTab(doc.url, id);
  await read('remove_group_pages', { groupId: id, pageIds: ids });
  assert.equal((await members()).length, 0);
  assert.ok((await read('delete_group', { groupId: id, name: '退款二期' })).deleted);
  assert.ok(!(await read('list_projects')).projects.some(item => item.id === id));
  await denied('close_tab', { tabId, groupId }, /只能关闭/);
  assert.ok((await read('close_tab', { tabId, groupId: id })).closed);

  const pages = (await read('list_pages', { groupId })).items;
  await read('remove_group_pages', { groupId, pageIds: pages.map(p => p.pageId) });
  await denied('delete_group', { groupId, name: '订单' }, /保留/);
  await read('add_group_pages', { groupId, pages: pages.map(({ pageId }) => ({ pageId })) });
  assert.equal((await read('get_comment', sameNumber)).body, '仅订单组');
  assert.equal((await read('list_pages', { groupId })).items.find(item => item.role === 'document').title, '其他页面');
}

async function getUI(browser, page) {
  const cdp = await browser.newCDPSession(page);
  const { root } = await cdp.send('DOM.getDocument', { depth: 2, pierce: true });
  const shadow = root.children.find(el => el.nodeName === 'HTML').children.find(el => el.shadowRoots?.length).shadowRoots[0];
  const { object } = await cdp.send('DOM.resolveNode', { nodeId: shadow.nodeId });
  return async function ui(fn, arg) {
    const result = await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId,
      functionDeclaration: String(fn), arguments: [{ value: arg }], returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception.description);
    return result.result.value;
  };
}

async function exerciseBilling({ browser, openTab, url, read, denied, activeTab, popup, third }) {
  const original = await activeTab();
  const { opened, tabId } = await openTab(url + '/billing');
  await opened.waitForSelector('html > [popover]:popover-open', { state: 'attached' });
  const [{ pageId }] = (await read('list_pages', { tabId })).items;
  await popup.waitForFunction(async id => (await chrome.storage.local.get('page:' + id))['page:' + id]?.visits.length, pageId);
  const page = { tabId, pageId };
  const inspect = () => read('inspect_page', { ...page, includeScreenshot: false });
  const { version, controls, viewId } = await inspect();
  const base = { ...page, version };
  const find = async (query, where = {}, name = 'find_element') => {
    const result = await read(name, { ...page, query, where });
    assert.equal(result.items.length, 1, JSON.stringify(result.items));
    assert.ok(result.items[0].targetId, query);
    return { ...base, targetId: result.items[0].targetId };
  };
  const scroll = await read('scroll_page', { ...base, viewId, deltaY: 600 });
  assert.ok(scroll.deltaY > 0);
  await denied('scroll_page', { ...base, viewId, deltaY: 600 }, /已变化/);
  await read('scroll_page', { ...base, viewId: (await inspect()).viewId, deltaY: -600 });
  assert.ok(controls.filter(item => item.label === '重名').every(item => !item.targetId));
  assert.equal(controls.find(item => item.row?.房间号 === '102').row.收费标准, '电费');
  assert.ok(!JSON.stringify(controls).includes('非公开'));
  await denied('click_element', await find('停用'), /禁用/);
  await denied('click_element', await find('提交'), /提交/);
  const edit = { section: '收费管理', card: '在住房间', column: '操作', row: { 房间号: '102' } };
  await find('编辑', { card: '空置房间' });
  const placed = await read('create_comment', { ...await find('编辑', edit), body: '核对 102 的收费标准', color: 'yellow' });
  assert.equal(placed.location, '编辑');
  assert.equal(placed.color, 'yellow');
  const stale = await find('编辑', edit);
  await opened.evaluate(() => {
    const body = document.querySelector('tbody');
    body.prepend(body.lastElementChild);
  });
  await denied('click_element', stale, /已变化/);
  assert.equal(await opened.getAttribute('body', 'data-room'), null);
  await read('click_element', await find('编辑', edit));
  assert.equal(await opened.getAttribute('body', 'data-room'), '102');
  assert.deepEqual((await read('find_element', { ...page, query: '编辑' })).items, []);
  const form = { dialog: '修改收费', form: '收费设置', group: '费用规则' };
  await read('click_element', await find('是否计费', { ...form, type: 'switch' }));
  await find('收费标准', { ...form, type: 'input' }, 'wait_for_element');
  const choose = await find('选择标准', { ...form, field: '收费标准' });
  await read('click_element', choose);
  await read('hover_element', await find('展开更多', { dialog: '选择标准' }));
  const inner = await inspect();
  assert.equal(inner.dialog, '选择标准');
  assert.equal(inner.scrolls.length, 1);
  await read('scroll_page', { ...base, viewId: inner.viewId, scrollId: inner.scrolls[0].scrollId, deltaY: 300 });
  const option = await find('公区电费', { type: 'option', dialog: '选择标准' }, 'wait_for_element');
  // A delayed scroll notification for the position just inspected is not a
  // second scroll. It must not invalidate the newly issued target.
  await opened.evaluate(() => document.querySelector('#options').dispatchEvent(new Event('scroll')));
  assert.equal((await read('create_comment', { ...option, body: '补充电费口径' })).dialog, '选择标准');
  assert.equal(await activeTab(), original);
  // Waiting must not lock out another client or queued content-script updates.
  const waiting = read('wait_for_element', { ...page, query: '异步结果', timeoutMs: 3000 });
  assert.equal((await read('get_versions', { pageId }, third)).version, version);
  await opened.evaluate(() => document.querySelector('#choose button').textContent = '异步结果');
  assert.equal((await waiting).items[0].label, '异步结果');
  await denied('wait_for_element', { ...page, query: '不存在', timeoutMs: 150 }, /等待超时/);
  await opened.evaluate(() => document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()));
  await opened.bringToFront();
  await opened.waitForSelector('html > [popover]:popover-open', { state: 'attached' });
  const ui = await getUI(browser, opened);
  const room = await ui(async function () {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const pin = this.querySelector('.pin:not([hidden])').getBoundingClientRect();
    const y = pin.top + pin.height / 2;
    return [...document.querySelectorAll('tbody tr')].find(row => {
      const rect = row.getBoundingClientRect();
      return rect.top <= y && y <= rect.bottom;
    })?.cells[0].textContent;
  });
  assert.equal(room, '102', '表格换序后批注应跟随原来的房间');
  await opened.screenshot({ path: fileURLToPath(new URL('../../test-results/agent-billing.png', import.meta.url)),
    clip: { x: 18, y: 16, width: 400, height: 270 } });
  const ref = { pageId, number: placed.number };
  const detail = await read('get_comment', ref);
  assert.equal(detail.color, 'yellow');
  const { at, revision } = detail.messages[0];
  const editPin = { ...ref, at, revision, version };
  await ui(function () {
    this.querySelector('.pin:not([hidden])').click();
    this.querySelector('.thread-card [aria-label="在侧栏打开"]').click();
  });
  await read('update_comment', { ...editPin, color: 'orange' });
  assert.equal(await ui(async function () {
    await new Promise(requestAnimationFrame);
    return this.querySelector('.pin-swatch[aria-pressed=true]').dataset.color;
  }), 'orange');
  assert.equal((await read('update_comment', { ...editPin, color: 'yellow' })).color, 'yellow');
  await ui(async function () {
    const swatch = this.querySelector('.pin-swatch[data-color=blue]');
    const palette = swatch.closest('.pin-palette');
    swatch.click();
    // The click starts an asynchronous extension write. Wait for its receipt
    // before reading the saved color through a separate MCP connection.
    if (palette.hasAttribute('aria-busy')) await new Promise(resolve => {
      const observer = new MutationObserver(() => { observer.disconnect(); resolve(); });
      observer.observe(palette, { attributeFilter: ['aria-busy'] });
    });
  });
  const manual = await read('get_comment', ref);
  assert.equal(manual.color, 'blue');
  assert.equal(manual.canDelete, false);
  await denied('update_comment', { ...editPin, color: 'green', body: '不应生效' }, /用户设置/);
  await denied('delete_comment', editPin, /只能删除/);
  assert.deepEqual(await read('get_comment', ref), manual);
  await denied('click_element', await find('编辑', edit), /接手/);
  await opened.close();
}

async function exerciseLongDocument({ browser, url, read, denied, activeTab, groupId: other }) {
  const capabilities = await read('list_projects');
  assert.ok(capabilities.fullText && capabilities.tabDiagnostics);
  assert.ok(capabilities.resumeDiscarded);
  assert.equal(capabilities.mcpVersion, capabilities.extensionVersion);
  const address = new URL(documentPath + '#version-history', url).href;
  const { groupId, pages } = await read('create_group', { name: '长文档审阅', pages: [{ url: address, title: '智能仪表预付费 PRD', role: 'document' }] });
  const original = await browser.newPage();
  await original.goto(address);
  await original.bringToFront();
  const tabId = await activeTab();
  const page = { pageId: pages[0].pageId, groupId, tabId };
  const ready = id => read('list_pages', { groupId, tabId: id, waitMs: 4000 });
  const { tabStatus } = await ready(tabId);
  assert.equal(tabStatus.state, 'ready', JSON.stringify(tabStatus));
  assert.equal(tabStatus.managed, false);
  await denied('open_tab', { url: address, resumeDiscarded: true }, /groupId/);
  await denied('open_tab', { groupId, url: address, resumeDiscarded: true }, /已卸载/);
  const version = tabStatus.version;
  const queries = [
    '仅「超支是否自动停表」开启且「允许透支金额」> 0 时生效，否则余额为 0 直接停表并推送停表通知',
    '达到停表标准日期起第 N 天后（N=0 为当天）的指定整点 0～23 点',
    '默认开、08:00-20:00',
    '{当前余额} 取仪表当前余额，透支时显示为负数（如 -25.00）'
  ];
  const search = (query, where) => read('find_text', { ...page, query, where });
  const time = queries[2];
  const { items } = await search(time);
  assert.deepEqual(items.map(item => item.row), ['推送余额预警（推送设置）', '推送余额为0通知（推送设置）']);
  const where = { section: '3.3', row: '推送余额预警', column: '关键说明' };
  assert.deepEqual((await search(time, where)).items, [items[0]]);
  const outline = await read('list_sections', page);
  const section = outline.items.find(item => item.title.startsWith('3.3 '));
  assert.equal(section.level, 3);
  const cells = [];
  let offset = 0;
  do {
    const part = await read('read_section', { ...page, sectionId: section.sectionId, offset });
    cells.push(...part.items);
    offset = part.nextOffset;
  } while (offset !== null);
  assert.equal(cells.filter(cell => cell.type === 'cell' && cell.text.includes(time)).length, 2);
  assert.ok(!cells.some(cell => cell.text.startsWith('3.6 ')));

  const otherPage = await browser.newPage();
  await otherPage.bringToFront();
  await original.bringToFront();
  await otherPage.close();
  const top = await original.evaluate(() => {
    const target = [...document.querySelectorAll('td')].find(cell => cell.innerText.includes('达到停表标准日期起'));
    target.scrollIntoView({ block: 'center' });
    return scrollY;
  });
  assert.ok(top > 1000);
  const matches = await Promise.all(queries.map(async (query, i) => {
    const results = (await search(query, i === 2 ? where : { section: i < 2 ? '3.6' : '3.3' })).items;
    assert.equal(results.length, 1, query);
    return results[0];
  }));
  assert.equal(matches[2].matchId, items[0].matchId, '切换标签页、滚动和再次检索后仍可用同一匹配');
  assert.deepEqual(matches.map(item => item.inViewport), [true, true, false, false]);
  const drafts = matches.map(({ matchId }, i) => ({ ...page, matchId, version, body: '核对规则 #' + (128 + i), color: 'purple' }));
  await denied('create_text_comment', { ...drafts[0], exact: queries[0] }, /不能混用/);
  await denied('create_text_comment', { ...drafts[0], version: version + 1 }, /版本/);

  await original.evaluate(() => {
    window.viewChanges = [];
    for (const name of ['visibilitychange', 'scroll']) document.addEventListener(name, () => window.viewChanges.push(name));
  });
  const copies = [];
  for (let i = 0; i < 2; i++) {
    const opened = await read('open_tab', { groupId, url: address });
    assert.equal(opened.tabStatus.active, false);
    assert.ok(opened.tabStatus.managed);
    copies.push(opened.tabId);
  }
  for (const id of copies) {
    const result = await ready(id);
    assert.equal(result.tabStatus.state, 'ready', JSON.stringify(result.tabStatus));
    assert.deepEqual(result.items[0].tabIds, [id]);
    assert.equal(result.tabStatus.pageId, page.pageId);
    assert.equal(result.tabStatus.groupId, groupId);
    assert.equal((await read('inspect_page', { ...page, tabId: id, includeScreenshot: false })).tabState, 'background');
    assert.equal((await read('list_pages', { groupId: other, tabId: id })).tabStatus.state, 'group_mismatch');
    await denied('create_text_comment', { ...drafts[0], tabId: id }, /find_text/);
    if (id === copies[0]) {
      const bg = await read('find_text', { ...page, tabId: id, query: time, where });
      const comment = await read('create_text_comment', { ...drafts[2], tabId: id, matchId: bg.items[0].matchId });
      assert.equal(comment.hasScreenshot, false);
      assert.match(comment.screenshotError, /后台/);
    }
    assert.ok((await read('close_tab', { groupId, tabId: id })).closed);
    const closed = (await ready(id)).tabStatus;
    assert.equal(closed.state, 'closed');
    assert.equal(closed.isWindowClosing, false);
    assert.ok(closed.elapsedMs >= 0);
  }
  assert.equal(await activeTab(), tabId);
  await read('inspect_page', { ...page, includeScreenshot: false });
  const comments = await Promise.all(drafts.map(draft => read('create_text_comment', draft)));
  assert.deepEqual(comments.map(item => item.hasScreenshot), [true, true, false, false]);
  for (const [i, item] of comments.entries()) {
    assert.equal(item.color, 'purple');
    assert.equal(item.documentContext.exact, queries[i]);
    if (i >= 2) assert.match(item.screenshotError, /未滚动/);
  }
  assert.equal(comments[2].documentContext.row, items[0].row);
  assert.equal(await activeTab(), tabId);
  assert.equal(await original.evaluate(() => scrollY), top);
  assert.deepEqual(await original.evaluate(() => window.viewChanges), []);
  const ui = await getUI(browser, original);
  const visiblePins = () => ui(async function () {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return [...this.querySelectorAll('.pin:not([hidden]) span')].map(node => Number(node.textContent));
  });
  for (const comment of comments.slice(0, 2)) assert.ok((await visiblePins()).includes(comment.number));
  await original.evaluate(() => {
    const cell = [...document.querySelectorAll('td')].find(item => item.innerText.includes('默认开、08:00-20:00'));
    cell.scrollIntoView({ block: 'center' });
  });
  assert.ok((await visiblePins()).includes(comments[2].number));
  const context = await ui(function (number) {
    const pin = [...this.querySelectorAll('.pin')].find(item => Number(item.querySelector('span').textContent) === number);
    pin.click();
    this.querySelector('.thread-card [aria-label="在侧栏打开"]').click();
    this.querySelector('.excerpt-toggle').click();
    return this.querySelector('.target-card').innerText;
  }, comments[2].number);
  assert.match(context, /推送余额预警（推送设置）/);
  assert.match(context, /开关关闭时不显示时间段/);
  await original.screenshot({ path: fileURLToPath(new URL('../../test-results/agent-document.png', import.meta.url)) });
  await original.keyboard.press('Escape');
  await original.evaluate(() => {
    const paragraph = [...document.querySelectorAll('p')].find(item => item.innerText.includes('计划停表模板变量'));
    paragraph.scrollIntoView({ block: 'center' });
  });
  assert.ok((await visiblePins()).includes(comments[3].number));
  await original.evaluate(() => {
    const cell = [...document.querySelectorAll('td')].find(item => item.innerText.includes('默认开、08:00-20:00'));
    cell.textContent = '已调整';
    const demo = document.createElement('section');
    demo.innerHTML = '<textarea>私有</textarea><span hidden>私有</span><div contenteditable>私有</div>' +
      '<details><summary>折叠内容</summary>私有<p>私有</p></details><span style="opacity:0">私有</span>' +
      '<div aria-hidden="true">私有</div><p>相同目标</p><p>相同目标</p>' + '<li>列表项</li>'.repeat(32);
    document.body.append(demo);
  });
  assert.equal((await search('私有')).items.length, 0);
  assert.equal((await search('核对规则 #130')).items.length, 0);
  assert.equal((await search('列表项')).nextOffset, 30);
  assert.equal((await read('find_text', { ...page, query: '列表项', offset: 30 })).items.length, 2);
  await denied('create_text_comment', drafts[2], /find_text/);
  const duplicate = (await search('相同目标')).items[0];
  await denied('create_text_comment', { ...drafts[2], matchId: duplicate.matchId }, /位置不唯一/);
  await original.reload();
  assert.equal((await ready(tabId)).tabStatus.state, 'ready');
  await denied('create_text_comment', drafts[0], /find_text/);
  const raw = new URL(documentPath + '?raw', url).href;
  await read('add_group_pages', { groupId, pages: [{ url: raw }] });
  const [copy, opened] = await Promise.all([browser.waitForEvent('page'), read('open_tab', { url: raw, groupId })]);
  await copy.waitForURL(raw);
  const target = { tabId: opened.tabId, groupId };
  const unavailable = (await read('list_pages', { ...target, waitMs: 200 })).tabStatus;
  assert.equal(unavailable.state, 'unresponsive');
  assert.equal(unavailable.retryable, true);
  await copy.goto(url + '/untracked');
  const redirected = (await ready(target.tabId)).tabStatus;
  assert.equal(redirected.state, 'url_mismatch');
  assert.equal(redirected.retryable, false);
  assert.ok((await read('close_tab', target)).closed);
  assert.equal(await activeTab(), tabId);
  await original.close();
}
