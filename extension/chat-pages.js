import { pausedUrls } from './availability.js';
import { inGroup, selectedGroup, tabGroupKey } from './groups.js';
import { fileName, pageResolver, personalProject } from './model.js';

export const pageAccessKey = url => 'chat-page:' + url;

// Never pass a URL, query string or local path as a page title to the CLI.
export function pageLabel(url, title) {
  const address = new URL(url);
  const fallback = !title || /^(https?:|file:|\/)/i.test(title) || title.startsWith(address.host + '/');
  return fallback ? address.hostname || fileName(address) : title.slice(0, 100);
}

// A page can be open under a different group, or twice with different form
// state. Bind a choice to one live top-level document, not just its URL.
async function identify(tabId, route, groupId, documentId) {
  const request = chrome.tabs.sendMessage(tabId, {
    type: 'chat:identify', url: route.url, pageId: route.id, groupId
  }, documentId ? { documentId } : { frameId: 0 }).catch(() => null);
  let timer;
  const timeout = new Promise(resolve => { timer = setTimeout(resolve, 500); });
  const key = await Promise.race([request, timeout]);
  clearTimeout(timer);
  return key;
}

export async function groupCatalog(index, tab, only) {
  const resolve = pageResolver(index.routes);
  const { groupId } = tab;
  const group = index.projects.find(item => item.id === groupId && item.id !== personalProject.id);
  if (!group) return;
  const source = await chrome.tabs.get(tab.id);
  const routes = index.routes.filter(route => inGroup(route, groupId) &&
    (!only || route.id === tab.pageId || only.has(route.id)));
  const origin = routes.find(route => route.id === tab.pageId && route.url === tab.url);
  if (!origin || source.incognito || source.pendingUrl || resolve(source.url) !== tab.url) return;
  const tabs = await chrome.tabs.query({ windowId: source.windowId });
  const urls = routes.map(route => route.url);
  const [groups, paused, access] = await Promise.all([
    chrome.storage.session.get(tabs.map(item => tabGroupKey(item.id))),
    pausedUrls(urls), chrome.storage.local.get(urls.map(pageAccessKey))
  ]);
  const byUrl = new Map();
  for (const item of tabs) {
    if (item.incognito) continue;
    const url = resolve(item.url);
    if (!byUrl.has(url)) byUrl.set(url, []);
    byUrl.get(url).push(item);
  }
  const pages = await Promise.all(routes.map(async route => {
    const current = route === origin;
    const page = { pageId: route.id, title: pageLabel(route.url, route.title), url: route.url, current,
      document: !!route.documentGroupIds?.includes(groupId) };
    const matches = (byUrl.get(route.url) ?? []).filter(item => (!current || item.id === tab.id) &&
      selectedGroup(route, groups[tabGroupKey(item.id)]) === groupId);
    if (paused.has(route.url)) page.reason = '已停用';
    else if (!current && access[pageAccessKey(route.url)] === false) page.reason = '已关闭读取';
    else if (!matches.length) page.canOpen = true;
    else if (matches.length > 1) page.reason = '有多个标签页';
    else {
      const [target] = matches;
      if (target.discarded || target.frozen) page.reason = '请先激活';
      else if (target.pendingUrl) page.reason = '加载中';
      else {
        page.tabId = target.id;
        page.key = await identify(target.id, route, groupId, current && tab.documentId);
        if (!page.key) page.reason = '页面未就绪';
      }
    }
    return page;
  }));
  if (!pages.some(page => page.current && page.key)) return;
  pages.sort((a, b) => b.current - a.current || b.document - a.document);
  return { groupId, name: group.name, pages };
}

export function pageChoices(catalog) {
  return catalog?.pages.map(({ pageId, title, current, document, reason, canOpen }) =>
    ({ pageId, title, current, document, reason, canOpen }));
}

export async function readCurrentPage(tab, reader, event) {
  const pageId = tab.pageId ?? 'current';
  if (event.pageId !== undefined && event.pageId !== pageId) throw new Error('本轮只允许读取当前页面。');
  const page = { title: tab.pageTitle, pageId, current: true };
  if (event.listPages) return { data: { pages: event.options.offset ? [] : [page], nextOffset: null } };
  const result = await chrome.tabs.sendMessage(tab.id, {
    type: 'chat:read', url: reader.url, options: event.options
  }, { documentId: reader.documentId }).catch(() => null);
  if (!result) throw new Error('页面已切换，请重新提问。');
  return { data: { title: page.title, ...result }, page };
}

export async function readGroupPage(tab, reader, event) {
  const { groupId, pages } = reader.scope;
  const requested = event.listPages ? pages : pages.filter(page =>
    event.pageId === undefined ? page.current : page.pageId === event.pageId);
  if (!requested.length) throw new Error('该页面不在本轮授权范围内。请在输入框上方重新选择页面。');
  const catalog = await tab.catalog(new Set(requested.map(page => page.pageId)));
  if (catalog?.groupId !== groupId) throw new Error('当前页面或分组已变化，请重新选择页面范围。');
  const live = new Map(catalog.pages.map(page => [page.pageId, page]));
  const available = requested.map(page => {
    const item = live.get(page.pageId);
    if (item?.key === page.key && item.tabId === page.tabId) return item;
  }).filter(Boolean);
  if (!available.length) {
    const reason = live.get(requested[0].pageId)?.reason;
    throw new Error(reason ? '页面' + reason + '，请检查后重新选择。' : '页面已关闭、刷新或切换分组，请重新选择页面范围。');
  }
  if (event.listPages) {
    const start = event.options.offset;
    const end = start + 50;
    const items = available.slice(start, end).map(({ pageId, title, current, document }) =>
      ({ pageId, title, current, document }));
    return { data: { pages: items, unavailable: requested.length - available.length,
      nextOffset: end < available.length ? end : null } };
  }
  const [page] = available;
  const { pageId, title, url, key } = page;
  const result = await chrome.tabs.sendMessage(page.tabId, {
    type: 'chat:read', url, groupId, pageId, key, options: event.options
  }, { frameId: 0 }).catch(() => null);
  if (!result) throw new Error('页面已变化，请重新选择页面范围。');
  return { data: { pageId, title, ...result }, page };
}
