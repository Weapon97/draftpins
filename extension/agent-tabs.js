import { webAddress } from './model.js';

// A tab ID is only unique for this browser session. Keep ownership across
// worker restarts, but never across browser restarts or a new Agent identity.
const tabKey = id => 'agent-tab:' + id;

export function watchAgentTabs(enqueue) {
  const forget = id => enqueue(() => chrome.storage.session.remove(tabKey(id)));
  chrome.tabs.onRemoved.addListener(forget);
  chrome.tabs.onReplaced.addListener((_added, removed) => forget(removed));
  // Once the user takes over, putting the tab back in the background does
  // not make it disposable again.
  chrome.tabs.onActivated.addListener(({ tabId }) => forget(tabId));
  chrome.tabs.onUpdated.addListener((id, changes) => {
    if (changes.pinned) void forget(id);
  });
}

export async function openTab(grant, url) {
  const address = typeof url === 'string' && /^https?:\/\//i.test(url) && webAddress(url);
  if (!address) throw new Error('请提供不含账号或密码的完整 HTTP 或 HTTPS 链接。');
  const window = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
  if (window.incognito) throw new Error('请先打开普通浏览器窗口。');
  const tab = await chrome.tabs.create({ windowId: window.id, url: address.href, active: false });
  if (!tab.active && !tab.pinned) await chrome.storage.session.set({ [tabKey(tab.id)]: grant.agentId });
  // Page registration and version detection run on the same queue as this
  // request. Resolve the actual destination with list_pages after navigation.
  return { tabId: tab.id };
}

export async function requireAgentTab(grant, tabId, verb = '操作') {
  const key = tabKey(tabId);
  if (!Number.isSafeInteger(tabId) || !grant.agentId || (await chrome.storage.session.get(key))[key] !== grant.agentId) {
    throw new Error('只能' + verb + '本次协作用 open_tab 新开且用户未接手的后台标签页。');
  }
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || tab.active || tab.pinned || tab.incognito) throw new Error('标签页已关闭或已由用户接手。');
}

export async function closeTab(grant, tabId) {
  await requireAgentTab(grant, tabId, '关闭');
  await chrome.tabs.remove(tabId);
  return { tabId, closed: true };
}
