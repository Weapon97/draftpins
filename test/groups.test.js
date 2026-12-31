import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runTool } from '../extension/agent-tools.js';
import { exportBackup, restoreBackup } from '../extension/backup.js';
import { addGroupPages } from '../extension/group-management.js';
import { leaveGroup, migrateGroups, pageView } from '../extension/groups.js';

const at = '2026-12-14T08:00:00.000Z';
const anchor = { kind: 'element', description: '确认' };
const record = { at, version: 1, kind: 'create', body: '同一条规则' };

test('只读或限制范围的连接不能管理分组', async t => {
  globalThis.chrome = { runtime: { getManifest: () => ({ version: '0.0.0' }) } };
  t.after(() => { delete globalThis.chrome; });
  const index = { projects: [{ id: 'orders', name: '订单' }], routes: [] };
  for (const grant of [{ all: true, write: false }, { projectId: 'orders', write: true }, { pageId: 'edit', write: true }]) {
    const capabilities = await runTool(grant, 'list_projects', {}, index, {});
    assert.equal(capabilities.groupManagement, false);
    assert.equal(capabilities.groupMigration, false);
    await assert.rejects(runTool(grant, 'create_group', { name: '退款' }, index, {}), /不允许管理分组/);
    await assert.rejects(runTool(grant, 'migrate_ungrouped_pages', { groupId: 'orders', pageIds: ['edit'] }, index, {}),
      /不允许管理分组/);
  }
});

test('本地 HTML 可从已选标签页加入分组，Agent 不能按文件路径添加', async () => {
  const index = { projects: [{ id: 'orders', name: '订单' }], routes: [] };
  const pages = [{ url: 'file:///tmp/orders.html', title: '订单' }];
  await assert.rejects(runTool({ all: true, write: true }, 'add_group_pages',
    { groupId: 'orders', pages }, index, {}), /HTTP/);
  assert.equal(index.routes.length, 0);
  const [added] = addGroupPages(index, 'orders', pages, {});
  assert.equal(added.url, pages[0].url);
  assert.deepEqual(index.routes[0].groupIds, ['orders']);
});

test('加组时去掉新网址的时间戳，保留已有页面及其独立备份', () => {
  const url = 'https://demo.example/PRD.html';
  const old = url + '?t=1798682624223';
  const registry = { groupsVersion: 2, projects: [{ id: 'docs', name: '需求' }], routes: [] };
  const records = { registry };
  const pages = addGroupPages(registry, 'docs', [{ url: old }, { url: url + '#version-history' }], records);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].url, url);
  registry.routes[0].url = old;
  const [existing] = addGroupPages(registry, 'docs', [{ url }], records);
  assert.equal(existing.pageId, pages[0].pageId);
  assert.equal(existing.url, old);
  addGroupPages(registry, 'docs', [{ url: url + '?id=2' }], records);
  registry.routes[1].url = url;
  const backup = exportBackup(records);
  assert.deepEqual(exportBackup(restoreBackup(backup)).pages, backup.pages);
});

test('只建组、未加入页面时也能恢复备份', () => {
  const registry = { groupsVersion: 2, projects: [{ id: 'orders', name: '订单' }], routes: [] };
  const restored = restoreBackup(exportBackup({ registry }));
  assert.deepEqual(restored.registry.projects, registry.projects);
  assert.deepEqual(restored.registry.routes, []);
});

test('旧原型跨项目：共享讨论、各自位置、待复查和便签一起迁移，恢复后继续隔离', () => {
  const scope = 'https://demo.example/orders/';
  const locations = ['edit', 'list'].map(pageId => ({ pageId, title: pageId, version: 1, at }));
  const pages = locations.map(({ pageId: id }, i) => ({
    id, url: scope + id, title: id, projectId: i ? 'docs' : 'billing',
    versions: [{ number: 1, html: '<button>确认</button>', digest: 'original' },
      { number: 2, html: '<button>提交</button>', digest: 'update' }],
    visits: [{ at, to: 1 }, { from: 1, to: 2, at: '2026-12-14T12:00:00Z',
      review: [{ id: 'common', reason: '文字变了', confirmed: !i }] }],
    threads: [{ id: 'common', number: 7, records: [record], positions: [{ at, version: 1, anchor }],
      locations, attachmentId: id + '-img' }]
  }));
  const entry = { title: '结论', body: '审批规则', author: 'user', at, pinned: false, threadIds: ['common'], imageIds: [] };
  const legacy = { format: 'prototype-notes', schemaVersion: 1,
    projects: [{ id: 'docs', name: '需求' }, { id: 'billing', name: '计费' }],
    prototypes: [{ id: 'orders', scope, projectId: 'billing', title: '订单', lastThreadNumber: 9 }],
    attachments: { 'edit-img': 'data:image/webp;base64,AA==', 'list-img': 'data:image/webp;base64,AQ==' },
    memos: [{ id: 'note', scope: 'prototype', ownerId: 'orders', entries: [entry],
      placements: [{ pageId: 'list', x: 35, y: 60 }] }], pages };
  const converted = restoreBackup(legacy);
  assert.deepEqual(converted.registry.routes.map(route => route.groupIds), [['orders', 'billing'], ['orders', 'docs']]);
  assert.equal(converted.registry.projects.find(group => group.id === 'orders').lastThreadNumber, 9);
  assert.equal(converted['discussion:common'].records[0].body, '同一条规则');
  const newer = exportBackup(converted);
  assert.equal(newer.schemaVersion, 2);
  assert.equal(newer.memos[0].scope, 'group');
  const restored = restoreBackup(newer);
  assert.equal(restored['memos:group:orders'][0].placements[0].pageId, 'list');
  assert.deepEqual(exportBackup(restored).attachments, legacy.attachments);
  for (const [i, page] of newer.pages.entries()) {
    const group = pageView(page, 'orders'), other = pageView(page, legacy.pages[i].projectId);
    assert.equal(group.threads[0].number, 7);
    assert.equal(group.threads[0].locations.length, 2);
    assert.throws(() => leaveGroup(restored.registry, restored.registry.routes[i], group), /跨页批注/);
    assert.equal(group.visits[1].review[0].confirmed, !i);
    assert.deepEqual(other.threads, []);
    assert.deepEqual(other.visits[1].review, []);
  }
  newer.pages[1].threads[0].groupId = 'docs';
  assert.throws(() => restoreBackup(newer), /备份/);
});

test('本机旧数据迁移：不同页面同号不覆盖，草稿和附图不换组', () => {
  const index = { projects: [{ id: 'v1', name: '评审' }],
    routes: ['account', 'meter', 'removed'].map(id => ({ id, url: 'https://example.com/' + id, projectId: 'v1' })) };
  const records = {
    'page:removed': { id: 'removed', visits: [], threads: [], lastThreadNumber: 5 },
    'page:account': { id: 'account', visits: [], threads: [{ id: 'a', number: 1, records: [{ ...record, anchor }] }] },
    'page:meter': { id: 'meter', visits: [], threads: [{ id: 'b', number: 1, records: [{ ...record, anchor }] }] },
    'draft:memos:page:meter:new': { body: '草稿' }, 'images:draft:memos:page:meter:new': ['image']
  };
  const updates = migrateGroups(index, records);
  assert.equal(updates['page:account'].threads[0].number, 1);
  assert.equal(updates['page:meter'].threads[0].number, 6);
  assert.equal(index.projects[0].lastThreadNumber, 6);
  assert.equal(updates['page:meter'].threads[0].previousNumber, 1);
  assert.equal(updates['draft:memos:page:meter:v1:new'].body, '草稿');
  assert.deepEqual(updates['images:draft:memos:page:meter:v1:new'], ['image']);
});
