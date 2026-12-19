import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { tabStatus, watchAgentTabs } from '../extension/agent-tabs.js';

test('查询失败可重试，只有浏览器确认后才报告关闭或替换', async t => {
  const grant = { agentId: 'reviewer', background: true };
  const session = { 'agent-tab:1': grant, 'agent-tab:2': grant };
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
  await listeners.onRemoved(2);
  const closed = await status(2);
  assert.equal(closed.state, 'closed');
  assert.equal(closed.retryable, false);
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
