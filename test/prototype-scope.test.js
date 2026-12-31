import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inPrototype, pageResolver, pageUrl, scopesOverlap, webAddress } from '../extension/model.js';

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

test('网页只忽略毫秒级 t 时间戳，保留业务参数的原始编码、顺序和前端路由', () => {
  const url = 'https://demo.example/PRD.html';
  const stamp = 't=1798682624223';
  assert.equal(pageUrl(url + '?' + stamp, true), pageUrl(url + '#version-history', true));
  assert.equal(pageUrl(url + '?id=a%20b&' + stamp + '&id=a+b&page=2&t=monthly#!/orders?' + stamp, true),
    url + '?id=a%20b&id=a+b&page=2&t=monthly#!/orders?' + stamp);
  for (const field of ['t=1', 't=20261231', 'T=1798682624223', 'id=1798682624223', 't=1798682624223a']) {
    assert.equal(pageUrl(url + '?' + field), url + '?' + field);
  }
  const local = 'file:///tmp/PRD.html?' + stamp;
  assert.equal(pageUrl(local), local);
});

test('优先精确匹配旧记录，多个旧时间戳不猜测归属', () => {
  const url = 'https://demo.example/PRD.html';
  const [a, b, fresh] = [1, 2, 3].map(i => url + '?t=179868262422' + i);
  const resolve = (...urls) => pageResolver(urls.map(url => ({ url })));
  assert.equal(resolve(a)(url + '#version-history'), a);
  assert.equal(resolve(a)(fresh), a);
  assert.equal(resolve(a, b)(fresh), url);
  assert.equal(resolve(a, b)(b), b);
  assert.equal(resolve(a, b, url)(a + '#version-history'), a);
  assert.equal(resolve(a, b, url)(fresh), url);
});
