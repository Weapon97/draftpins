import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runTool } from '../extension/agent-tools.js';
import { numberPrototype, linkThread, discussion, expandPage, storedPage } from '../extension/linked-threads.js';

const routes = ['orders', 'finance'].map(id => ({
  id, title: id, url: 'https://demo.example/draft/' + id, projectId: 'team'
}));

test('已有原型的重号在最大已发编号之后重新分配', async () => {
  const prototype = { scope: 'https://demo.example/draft/' };
  const index = { routes, prototypes: [prototype] };
  const data = {
    'page:orders': { id: 'orders', threads: [{ number: 1 }], lastThreadNumber: 5 },
    'page:finance': { id: 'finance', threads: [{ number: 1 }, { number: 2 }] }
  };
  await numberPrototype(index, prototype, {
    get: async keys => Object.fromEntries(keys.map(key => [key, structuredClone(data[key])])),
    set: async changes => Object.assign(data, changes)
  });
  assert.equal(data.registry.prototypes[0].lastThreadNumber, 6);
  assert.deepEqual(data['page:finance'].threads.map(t => t.number), [6, 2]);
  assert.equal(data['page:orders'].threads[0].number, 1);
});

test('MCP 跨页搜索按对话去重，单页授权只返回本页位置和附图', async () => {
  const index = { routes };
  const thread = { id: 'rule', number: 1, attachmentId: 'orders-photo',
    records: [{ kind: 'create', body: '先校验', at: '2026-12-01', version: 3, anchor: { description: '提交订单' } }] };
  const [source, target] = routes.map(route => ({ ...route, visits: [], threads: [] }));
  source.threads.push(thread);
  linkThread(source, target, thread, { at: '2026-12-02', version: 1, anchor: { description: '核对账单' } });
  const shared = { 'discussion:rule': discussion(thread) };
  const pages = [source, target].map(page => expandPage(storedPage(page), shared, index));
  const tools = { getPage: async route => pages.find(page => page.id === route.id) };
  const found = await runTool({ projectId: 'team' }, 'search_comments', { query: '#1' }, index, tools);
  assert.equal(found.items.length, 1);
  assert.deepEqual(found.items[0].locations.map(item => item.version), [3, 1]);
  const grant = { pageId: target.id, url: target.url };
  const comment = await runTool(grant, 'get_comment', { pageId: target.id, number: 1 }, index, tools);
  assert.equal(comment.body, '先校验');
  assert.equal(comment.location, '核对账单');
  assert.equal(comment.hasScreenshot, false);
  assert.deepEqual(comment.locations.map(item => item.pageId), [target.id]);
  assert.doesNotMatch(JSON.stringify(comment), /orders|提交订单/);
});
