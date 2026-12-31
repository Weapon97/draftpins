import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { tabStatus, watchAgentTabs } from '../extension/agent-tabs.js';
import { runTool } from '../extension/agent-tools.js';

test('仅按授权唤醒同组唯一已卸载的旧页，不接管、不新建、不重载冻结页', async t => {
  const url = 'https://example.test/docs/抄表.html';
  const route = { id: 'page', url: new URL(url).href, groupIds: ['a', 'b'] };
  const index = { projects: [{ id: 'a' }, { id: 'b' }], routes: [route] };
  const grant = { all: true, agentId: 'reviewer', live: true, background: true, write: true };
  const tab = { id: 5, windowId: 1, url: route.url + '?t=1798682624223', discarded: true };
  const candidates = [tab];
  const reloaded = [];
  const session = { 'group:5': 'b' };
  globalThis.chrome = {
    windows: { async getLastFocused() { return { id: 1 }; } },
    tabs: {
      async query() { return candidates; },
      async get() { return tab; },
      async reload(id) { reloaded.push(id); tab.discarded = false; tab.status = 'loading'; }
    },
    storage: { session: { async get() { return session; } }, local: { async get() { return {}; } } }
  };
  t.after(() => { delete globalThis.chrome; });
  const resume = groupId => runTool(grant, 'open_tab', { url, groupId, resumeDiscarded: true }, index, {});
  await assert.rejects(resume('a'), /唯一/);
  candidates.push({ ...tab, id: 6 });
  session['group:6'] = 'b';
  await assert.rejects(resume('b'), /唯一/);
  candidates.pop();
  tab.pinned = true;
  await assert.rejects(resume('b'), /未固定/);
  tab.pinned = false;
  const result = await resume('b');
  assert.equal(result.tabId, 5);
  assert.equal(result.reused, true);
  assert.equal(result.tabStatus.managed, false);
  await assert.rejects(runTool(grant, 'close_tab', { groupId: 'b', tabId: 5 }, index, {}), /只能关闭/);
  tab.frozen = true;
  await assert.rejects(resume('b'), /已卸载/);
  // A previously enrolled timestamped link in another group must not
  // become a live tab for the clean URL after filtering to group b.
  index.routes.push({ id: 'other', url: tab.url, groupIds: ['a'] });
  await assert.rejects(resume('b'), /唯一/);
  assert.deepEqual(reloaded, [5]);
});

test('查询失败可重试，只有浏览器确认后才报告关闭或替换', async t => {
  const grant = { agentId: 'reviewer', background: true };
  const session = { 'agent-tab:1': grant, 'agent-tab:2': { ...grant, openedAt: Date.now() - 100 } };
  const listeners = {};
  const tabs = { async get() { throw new Error('lookup failed'); } };
  for (const event of ['onRemoved', 'onReplaced', 'onActivated', 'onUpdated']) {
    tabs[event] = { addListener(fn) { listeners[event] = fn; } };
  }
  globalThis.chrome = { tabs, storage: { session: {
    async get() { return session; },
    async remove(key) { delete session[key]; }
  } } };
  t.after(() => { delete globalThis.chrome; });
  watchAgentTabs(run => run());
  const status = id => tabStatus(grant, id, undefined, []);
  const missing = await status(1);
  assert.equal(missing.state, 'lookup_failed');
  assert.equal(missing.retryable, true);
  assert.equal((await status(3)).state, 'out_of_scope');
  await listeners.onReplaced(3, 1);
  assert.equal((await status(1)).state, 'replaced');
  assert.equal((await status(3)).state, 'out_of_scope');
  await listeners.onRemoved(2, { isWindowClosing: true });
  const closed = await status(2);
  assert.equal(closed.state, 'closed');
  assert.equal(closed.retryable, false);
  assert.equal(closed.isWindowClosing, true);
  assert.ok(closed.elapsedMs >= 100);
});

test('后台交互：分离表头跟随表体，弹层按自己的标题查找且隐藏控件仍不可见', async t => {
  const browser = await chromium.launch({ channel: 'chromium' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://example.test/', route => route.fulfill({ contentType: 'text/html', body: `
    <meta charset="utf-8"><style>
      table { width: 1200px; table-layout: fixed }
      #header, #body { width: 400px; overflow: hidden }
      #body { overflow: auto }
      @keyframes enter { from {opacity:0} to {opacity:1} }
      #overlay { position:fixed; inset:0; background:white; animation:enter .3s .6s both }
    </style>
    <div id="header"><table><thead><tr><th>房间</th><th>日期</th><th>本期读数</th></tr></thead></table></div>
    <div id="body"><table><tr><td>101</td><td>今天</td><td>9985.0000</td></tr></table></div>
    <button id="open">打开</button>
    <aside role="dialog" aria-modal="true" hidden><header id="title">其他抽屉</header></aside>
    <div id="overlay" hidden><aside role="dialog" aria-modal="true" aria-labelledby="title">
      <header id="title">远程抄表计划</header><button>取消</button>
      <button style="opacity:0">未公开</button>
    </aside></div>` }));
  await page.goto('https://example.test/');
  for (const file of ['semantics', 'anchors', 'document-text', 'interaction', 'inspection']) {
    await page.addScriptTag({ path: fileURLToPath(new URL('../extension/' + file + '.js', import.meta.url)) });
  }
  const result = await page.evaluate(async () => {
    // Playwright keeps inspected tabs visible. Exercise the hidden branch
    // before the first paint, without waiting for the real CSS animation.
    Object.defineProperty(document, 'hidden', { value: true });
    const overlay = document.querySelector('#overlay');
    document.querySelector('#open').onclick = () => { overlay.hidden = false; };
    const inspection = prototypeNotesInspection({
      anchors: prototypeNotesAnchors, activeModal: () => overlay.hidden ? null : overlay.firstElementChild,
      getHost: () => null, getUI: () => null
    });
    new MutationObserver(inspection.afterMutation).observe(overlay, { attributes: true });
    const run = (action, args) => inspection.handle({ action, version: 1, ...args }, 1);
    const first = await run('inspect_page');
    await run('scroll_page', { viewId: first.viewId, scrollId: first.scrolls[0].scrollId, deltaX: 800 });
    const header = document.querySelector('#header').scrollLeft;
    const { items } = await run('find_element', { query: '打开' });
    await run('click_element', { targetId: items[0].targetId });
    const view = await run('inspect_page');
    return { header, title: view.dialog, labels: view.controls.map(item => item.label),
      text: view.texts.map(item => item.text), animation: overlay.getAnimations()[0].playState };
  });
  assert.deepEqual(result, { header: 800, title: '远程抄表计划', labels: ['取消'],
    text: ['远程抄表计划', '取消'], animation: 'finished' });
});
