import { tabGroupKey } from './groups.js';
import { webAddress } from './model.js';

// A tab ID is only unique for this browser session. Keep ownership across
// worker restarts, but never across browser restarts or a new Agent identity.
const tabKey = id => 'agent-tab:' + id;
let photoTab;

export function watchAgentTabs(enqueue) {
  const forget = id => enqueue(() => chrome.storage.session.remove(tabKey(id)));
  chrome.tabs.onRemoved.addListener(forget);
  chrome.tabs.onReplaced.addListener((_added, removed) => forget(removed));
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
    forget(tabId);
  });
  chrome.tabs.onUpdated.addListener((id, changes) => {
    if (photoTab?.id === id && (changes.pinned || changes.url)) photoTab.interrupted = true;
    if (changes.pinned) void forget(id);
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

export async function openTab(grant, url, groupId) {
  const address = typeof url === 'string' && /^https?:\/\//i.test(url) && webAddress(url);
  if (!address) throw new Error('请提供不含账号或密码的完整 HTTP 或 HTTPS 链接。');
  const window = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
  if (window.incognito) throw new Error('请先打开普通浏览器窗口。');
  const tab = await chrome.tabs.create({ windowId: window.id, url: address.href, active: false });
  if (!tab.active && !tab.pinned) await chrome.storage.session.set({
    [tabKey(tab.id)]: { agentId: grant.agentId, groupId },
    ...(groupId && { [tabGroupKey(tab.id)]: groupId })
  });
  // Page registration and version detection run on the same queue as this
  // request. Resolve the actual destination with list_pages after navigation.
  return { tabId: tab.id };
}

export async function requireAgentTab(grant, tabId, verb = '操作', groupId) {
  const key = tabKey(tabId);
  const owner = (await chrome.storage.session.get(key))[key];
  if (!Number.isSafeInteger(tabId) || !grant.agentId || owner?.agentId !== grant.agentId ||
      (verb === '关闭' && owner.groupId !== groupId) || (owner.groupId && owner.groupId !== groupId)) {
    throw new Error('只能' + verb + '本次协作用 open_tab 新开且用户未接手的后台标签页。');
  }
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || tab.active || tab.pinned || tab.incognito) throw new Error('标签页已关闭或已由用户接手。');
}

export async function closeTab(grant, tabId, groupId) {
  await requireAgentTab(grant, tabId, '关闭', groupId);
  await chrome.tabs.remove(tabId);
  return { tabId, closed: true };
}
