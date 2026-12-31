import { selectedGroup, tabGroupKey } from './groups.js';
import { pageResolver, sitePattern, webAddress } from './model.js';

// A tab ID is only unique for this browser session. Keep ownership across
// worker restarts, but never across browser restarts or a new Agent identity.
const tabKey = id => 'agent-tab:' + id;
let photoTab;
const released = new Map();

function recent(id) {
  const entry = released.get(id);
  if (entry?.until > Date.now()) return entry;
}

export function watchAgentTabs(enqueue) {
  function forget(id, reason, state, isWindowClosing) {
    const at = Date.now();
    return enqueue(async () => {
      const key = tabKey(id);
      const owner = (await chrome.storage.session.get(key))[key];
      const prior = recent(id);
      const openedAt = (owner ?? prior)?.openedAt;
      const event = { reason, state, isWindowClosing,
        elapsedMs: openedAt === undefined ? undefined : Math.max(0, at - openedAt) };
      if (!owner) {
        // A tab can be removed after the user took over. Keep the last
        // confirmed lifecycle event without restoring management rights.
        if (prior && state) Object.assign(prior, event);
        return;
      }
      await chrome.storage.session.remove(key);
      released.set(id, { ...owner, ...event, until: at + 300000 });
      for (const key of released.keys()) if (!recent(key)) released.delete(key);
    });
  }
  chrome.tabs.onRemoved.addListener((id, { isWindowClosing }) =>
    forget(id, isWindowClosing ? '标签页随窗口关闭。' : '标签页已关闭。', 'closed', isWindowClosing));
  chrome.tabs.onReplaced.addListener((_added, removed) =>
    forget(removed, '原标签页已被浏览器替换，请用 list_pages 重新核对。', 'replaced'));
  // Once the user takes over, putting the tab back in the background does
  // not make it disposable again.
  chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
    if (photoTab?.windowId === windowId) {
      if (photoTab.activating && photoTab.id === tabId && !photoTab.activated) {
        photoTab.activated = true;
        return;
      }
      photoTab.interrupted = true;
    }
    forget(tabId, '用户已切入并接手该标签页。');
  });
  chrome.tabs.onUpdated.addListener((id, changes) => {
    if (photoTab?.id === id && (changes.pinned || changes.url)) photoTab.interrupted = true;
    if (changes.pinned) void forget(id, '用户已固定并接手该标签页。');
  });
}

// Only the comment's local attachment needs a visible tab. Preserve background
// review and tab ownership unless the user switches tabs during the capture.
export async function withVisibleTab(tab, capture) {
  if (tab.active) return capture();
  const [previous] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
  if (!previous || previous.id === tab.id) return;
  photoTab = { id: tab.id, windowId: tab.windowId };
  try {
    const target = await chrome.tabs.get(tab.id);
    if (photoTab.interrupted || target.active || target.pendingUrl || target.url !== tab.url ||
        target.windowId !== tab.windowId || target.pinned !== tab.pinned) return;
    photoTab.activating = true;
    await chrome.tabs.update(tab.id, { active: true });
    return await capture();
  } finally {
    const current = await chrome.tabs.get(tab.id).catch(() => null);
    const attempt = photoTab;
    photoTab = null;
    if (attempt.activated && !attempt.interrupted && current?.active && current.windowId === tab.windowId &&
        !current.pendingUrl && current.url === tab.url) {
      await chrome.tabs.update(previous.id, { active: true }).catch(() => {});
    }
  }
}

// Resuming is an explicit alternative to creating a managed copy. Never
// change the user's group selection, take ownership or reload a live page.
async function resumeTab(windowId, route, groupId, resolve) {
  const tabs = await chrome.tabs.query({ windowId, url: sitePattern(route.url) });
  const matches = tabs.filter(tab => !tab.incognito && resolve(tab.url) === route.url);
  const keys = await chrome.storage.session.get(matches.map(tab => tabGroupKey(tab.id)));
  const candidates = matches.filter(tab => selectedGroup(route, keys[tabGroupKey(tab.id)]) === groupId);
  if (candidates.length !== 1) throw new Error('当前窗口没有唯一的同组标签页，请用 list_pages 核对。');
  const [candidate] = candidates;
  const id = candidate.id;
  const session = await chrome.storage.session.get([tabKey(id), tabGroupKey(id)]);
  const tab = await chrome.tabs.get(id).catch(() => null);
  if (!tab || tab.windowId !== windowId || tab.url !== candidate.url || tab.incognito || tab.pendingUrl ||
      tab.active || tab.pinned || !tab.discarded || session[tabKey(id)] ||
      selectedGroup(route, session[tabGroupKey(id)]) !== groupId) {
    throw new Error('只能唤醒当前组中未固定、已卸载的用户后台页，请用 list_pages 重新核对。');
  }
  await chrome.tabs.reload(id);
  return { tabId: id, reused: true };
}

export async function openTab(grant, url, groupId, resumeRoute, resolve) {
  const address = typeof url === 'string' && /^https?:\/\//i.test(url) && webAddress(url);
  if (!address) throw new Error('请提供不含账号或密码的完整 HTTP 或 HTTPS 链接。');
  const window = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
  if (window.incognito) throw new Error('请先打开普通浏览器窗口。');
  if (resumeRoute) return resumeTab(window.id, resumeRoute, groupId, resolve);
  const openedAt = Date.now();
  const tab = await chrome.tabs.create({ windowId: window.id, url: address.href, active: false });
  const owner = { agentId: grant.agentId, groupId, openedAt };
  if (tab.active || tab.pinned) {
    released.set(tab.id, { ...owner, reason: '新标签页已激活或固定，未取得管理权。', until: Date.now() + 300000 });
  } else {
    await chrome.storage.session.set({
      [tabKey(tab.id)]: owner,
      ...(groupId && { [tabGroupKey(tab.id)]: groupId })
    });
  }
  // Page registration and version detection run on the same queue as this
  // request. Resolve the actual destination with list_pages after navigation.
  return { tabId: tab.id };
}

export async function requireAgentTab(grant, tabId, verb = '操作', groupId) {
  const key = tabKey(tabId);
  const owner = (await chrome.storage.session.get(key))[key];
  if (!Number.isSafeInteger(tabId) || !grant.agentId || owner?.agentId !== grant.agentId ||
      (verb === '关闭' && owner.groupId !== groupId) || (owner.groupId && owner.groupId !== groupId)) {
    const history = recent(tabId);
    const reason = owner?.agentId === grant.agentId ? '分组与打开时不一致。'
      : history?.agentId === grant.agentId && history.groupId === groupId ? history.reason : '';
    throw new Error(reason + '只能' + verb + '本次协作用 open_tab 新开且用户未接手的后台标签页。');
  }
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || tab.active || tab.pinned || tab.incognito) throw new Error('标签页已关闭或已由用户接手。');
}

export async function closeTab(grant, tabId, groupId) {
  await requireAgentTab(grant, tabId, '关闭', groupId);
  await chrome.tabs.remove(tabId);
  return { tabId, closed: true };
}

// A matching URL is not proof that the content script has read this version.
// Never return a destination URL or identifiers outside the authorized routes.
export async function tabStatus(grant, tabId, groupId, routes, resolve = pageResolver(routes)) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const keys = await chrome.storage.session.get([tabKey(tabId), tabGroupKey(tabId)]);
  const owner = keys[tabKey(tabId)];
  const history = recent(tabId);
  const owned = Boolean(grant.agentId && owner?.agentId === grant.agentId);
  const known = owned || Boolean(grant.agentId && history?.agentId === grant.agentId);
  const url = resolve(tab?.url);
  const route = routes.find(item => item.url === url);
  if (tab?.incognito || (!known && (!route || (!grant.background && !tab?.active)))) {
    return { state: 'out_of_scope', retryable: false, managed: false, reason: '标签页不在当前查看范围。' };
  }
  const managed = Boolean(owned && tab && !tab.active && !tab.pinned && owner.groupId === groupId);
  const status = { managed, active: Boolean(tab?.active) };
  if (!tab) {
    if (history?.state) return { ...status, state: history.state, reason: history.reason, retryable: false,
      elapsedMs: history.elapsedMs, isWindowClosing: history.isWindowClosing };
    return { ...status, state: 'lookup_failed', retryable: true,
      reason: '暂时无法查询标签页，请用同一 tabId 重试 list_pages，勿重复打开。' };
  }
  if (!managed && known) status.managementReason = history?.reason ||
    (owner?.groupId !== groupId ? '分组与打开时不一致。' : '标签页已激活或固定。');
  function result(state, reason, retryable = false) {
    return { ...status, state, reason, retryable };
  }
  if (tab.discarded || tab.frozen) return result('suspended', '浏览器已暂停该标签页，请先激活。');
  if (tab.pendingUrl || !tab.url || tab.status === 'loading') return result('loading', '正在加载页面。', true);
  if (!route) return owned && owner.groupId !== groupId
    ? result('group_mismatch', '分组与打开时不一致。')
    : result('url_mismatch', '当前网址不在指定评审范围。');
  const selected = selectedGroup(route, keys[tabGroupKey(tabId)]);
  if (groupId && selected !== groupId) return result('group_mismatch', '标签页当前使用其他分组。');
  status.pageId = route.id;
  status.groupId = selected;
  const request = chrome.tabs.sendMessage(tabId, {
    type: 'workspace:agent-status', url: route.url
  }, { frameId: 0 }).catch(() => null);
  // A suspended renderer may never dispatch the synchronous probe.
  let timer;
  const timeout = new Promise(resolve => { timer = setTimeout(resolve, 300); });
  const probe = await Promise.race([request, timeout]);
  clearTimeout(timer);
  if (!probe) return result('unresponsive', '扩展未注入或无响应，持续失败时请刷新页面。', true);
  if (probe.paused) return result('paused', '此页面已停用批注，请在 DraftPins 插件弹窗中重新启用。');
  if (probe.failed) return result('version_error', '页面版本读取失败，请重试读取版本。');
  if (probe.loading || !probe.version) return result('initializing', 'DraftPins 正在读取页面和版本。', true);
  if (probe.groupId !== selected || probe.pageId !== route.id) return result('group_mismatch', '页面或分组已变化，请重新核对。');
  return { ...status, state: 'ready', retryable: false, version: probe.version };
}
