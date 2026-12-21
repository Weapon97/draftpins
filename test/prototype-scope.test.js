import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inPrototype, pageUrl, scopesOverlap, webAddress } from '../extension/model.js';

test('本地 HTML 保留查询和路由，不匹配网站、目录或其他文件类型', () => {
  const url = 'file:///tmp/Orders.HTM?view=all';
  assert.equal(pageUrl(url + '#/orders#intro', true), url + '#/orders');
  assert.equal(pageUrl(url + '#intro', true), url);
  assert.equal(webAddress(url), null);
  for (const value of ['file:///tmp/', 'file:///tmp/data.txt?x=.html', 'file://server/docs/a.html',
    'https://user:pass@example.org/page.html', 'chrome://extensions/']) {
    assert.equal(pageUrl(value), null);
  }
});

test('旧备份的原型范围不越过站点、路径边界或入口参数', () => {
  const host = 'https://demo.example';
  const scope = host + '/draft/?prototype=a';
  assert.ok(inPrototype(scope, host + '/draft?prototype=a'));
  assert.ok(inPrototype(scope, host + '/draft/orders?view=all&prototype=a'));
  assert.ok(!inPrototype(scope, host + '/draft-other?prototype=a'));
  assert.ok(!inPrototype(scope, host + '/draft/orders?prototype=b'));
  assert.ok(!inPrototype(scope, host + '/draft/orders?prototype=a&prototype=b'));
  assert.ok(!inPrototype(scope, 'https://other.example/draft/?prototype=a'));
  assert.ok(!inPrototype(host + '/', host + '/orders'));
  assert.ok(!inPrototype(host + '/index.html', host + '/index.html/other'));
  assert.ok(scopesOverlap(scope, host + '/draft/orders'));
  assert.ok(!scopesOverlap(scope, host + '/draft/orders/?prototype=b'));
});

test('整份原型区分 Hash 路由，普通页和段落锚点不变', () => {
  const entry = 'https://demo.example/draft.html';
  assert.equal(pageUrl(entry + '#/orders'), entry);
  assert.equal(pageUrl(entry + '#introduce', true), entry);
  assert.equal(pageUrl(entry + '#/orders#introduce', true), entry + '#/orders');
  assert.equal(pageUrl(entry + '#!/settings', true), entry + '#!/settings');
});
