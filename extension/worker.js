import { chooseProject, inGroup, joinGroup, leaveGroup, mergePage, migrateGroups, newRoute, pageView,
  orderedGroups, rememberGroup, renameGroup, requireGroup, selectedGroup, setDocumentRole, tabGroupKey } from './groups.js';
import { addGroupPages } from './group-management.js';
import { deleteGroup } from './group-deletion.js';
import { migrateUngroupedPages, ungroupedCounts } from './group-migration.js';
import { blankPage, blankRegistry, contentRevision, fileName, observe, pageKey, documentAddress, pageResolver, pageUrl, personalProject, pinColors,
  setPinColor, sitePattern, snapshotKey, webAddress, documentFiles, workspaceFiles } from './model.js';
import { exportBackup, restoreBackup } from './backup.js';
import { availability, isPaused, setAvailability } from './availability.js';
import { agentLink } from './agent-link.js';
import { watchAgentTabs } from './agent-tabs.js';
import { watchSideChats } from './side-chat.js';
import { groupCatalog, pageLabel } from './chat-pages.js';
import { memoIndex, runMemo } from './memos.js';
import { runTool } from './agent-tools.js';
import { describePosition, discussion, discussionKey, expandPage, linkThread,
  removePosition, storedPage, threadPages } from './linked-threads.js';
import { imageIds, isMessage, messageContent, readable } from './message-images.js';
import { updateSolutions } from './solutions.js';
import { attachmentKey, captureRegion, maxImageBytes } from './capture.js';

const store = chrome.storage.local;
let pending = Promise.resolve();
chrome.runtime.onInstalled.addListener(() => {
  pending = pending.then(async () => {
    await store.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
    // Before universal entry points, each enrolled site had its own script.
    await chrome.scripting.unregisterContentScripts();
  }).catch(error => console.error('DraftPins:', error));
});

// Keep cross-tab version allocation and appends in a single write order.
function enqueue(work) {
  const job = pending.then(work);
  pending = job.catch(() => {});
  return job;
}

watchAgentTabs(enqueue);
const agentStatus = agentLink(enqueue, async (grant, name, args) => {
  const index = await registry();
  return runTool(grant, name, args, index, { getPage, locationImage, readImage, store, notifyGroup,
    deleteThread: (page, thread) => deleteThread(index, page, thread, null, 1),
    recordMessage: (page, message, agentId) => recordMessage(page, message, index, null, agentId) });
});

async function chatContext(tab, url) {
  const { routes } = await registry();
  if (pageResolver(routes)(tab.url) !== url) throw new Error('页面已切换，请重新选择原文。');
  const route = routes.find(item => item.url === url);
  const { mode } = await availability(url, route);
  if (mode !== 'tracked' && mode !== 'quick') throw new Error('请先在当前页启用 DraftPins。');
  const context = { title: pageLabel(url, route?.title || tabTitle(tab, url)) };
  if (!route) return context;
  const groupId = await currentGroup(route, tab.id);
  return { ...context, pageId: route.id, groupId, tabId: tab.id };
}

async function openChatPage(tab, pageId) {
  const index = await registry();
  const catalog = await groupCatalog(index, tab, new Set([pageId]));
  if (!catalog?.pages.some(page => page.pageId === pageId && page.canOpen)) {
    throw new Error('该页面的状态已变化，请刷新页面列表。');
  }
  const route = index.routes.find(item => item.id === pageId);
  const source = await chrome.tabs.get(tab.id);
  const opened = await chrome.tabs.create({ url: route.entryUrl || route.url, windowId: source.windowId });
  await selectGroup(opened.id, route, catalog.groupId);
}

const sideChat = watchSideChats({
  pageContext: (tab, url) => enqueue(() => chatContext(tab, url)),
  catalog: (tab, only) => enqueue(registry).then(index => groupCatalog(index, tab, only)),
  openPage: (tab, pageId) => enqueue(() => openChatPage(tab, pageId))
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const job = message.type === 'chat:open' || message.type === 'chat:choices' ?
    sideChat(message, sender) : enqueue(() => dispatch(message, sender));
  job.then(data => respond({ data }), error => respond({ error: error.message }));
  return true;
});

async function registry() {
  const index = (await store.get('registry')).registry ?? blankRegistry();
  if (!index.groupsVersion) {
    // Do not load every HTML snapshot and attachment just to migrate ownership.
    const memoKeys = [...index.routes.map(item => 'memos:page:' + item.id),
      ...(index.prototypes ?? []).map(item => 'memos:prototype:' + item.id)];
    const records = await store.get([...index.routes.map(item => pageKey(item.id)), ...memoKeys]);
    const discussions = index.routes.flatMap(route => records[pageKey(route.id)].threads
      .filter(thread => thread.positions).map(thread => discussionKey(thread.id)));
    const drafts = memoKeys.flatMap(key => ['new', ...(records[key] ?? []).map(item => item.id)]
      .flatMap(id => ['draft:' + key + ':' + id, 'images:draft:' + key + ':' + id]));
    Object.assign(records, await store.get([...new Set(discussions), ...drafts]));
    const changes = migrateGroups(index, records);
    await store.set(changes);
    // Retire the old memo keys only after the entire new registry is durable.
    const old = [...memoKeys, ...drafts].filter(key => Object.hasOwn(records, key));
    if (old.length) await store.remove(old);
  }
  return index;
}

function trackedSites(index) {
  return [...new Set(index.routes.map(route => sitePattern(route.url)))];
}

async function currentGroup(route, tabId, documentId) {
  const key = tabGroupKey(tabId);
  let requested = (await chrome.storage.session.get(key))[key];
  if (!documentId || typeof requested === 'string') return selectedGroup(route, requested);
  // A batch add must not switch an open personal review mid-edit. Once the
  // document reloads, only an explicit choice of 未分组 should override a group.
  if (requested?.documentId && requested.documentId !== documentId) requested = undefined;
  const groupId = selectedGroup(route, requested);
  if (requested?.pageId !== route.id || requested.groupId !== groupId) {
    const selection = { pageId: route.id, groupId };
    if (groupId === personalProject.id) selection.documentId = documentId;
    await chrome.storage.session.set({ [key]: selection });
  }
  return groupId;
}

async function getPage(route, index, groupId) {
  const group = requireGroup(index, route, groupId);
  const key = pageKey(route.id);
  const page = pageView((await store.get(key))[key], groupId);
  const keys = page.threads.filter(thread => thread.positions).map(thread => discussionKey(thread.id));
  return { ...expandPage(page, keys.length ? await store.get(keys) : {}, index),
    title: route.title, projectName: group.name };
}

async function pageRecord(page) {
  const key = pageKey(page.id);
  return mergePage((await store.get(key))[key], storedPage(page));
}

async function savePage(page, extra = {}) {
  await store.set({ [pageKey(page.id)]: await pageRecord(page), ...extra });
}

function affectedPages(page, thread) {
  return thread.locations?.map(item => item.pageId) ?? [page.id];
}

async function notify(index, groupId, pageIds, threadId, except, removed = []) {
  const resolve = pageResolver(index.routes);
  const routes = index.routes.filter(route => pageIds.includes(route.id));
  const tabs = await chrome.tabs.query({ url: [...new Set(routes.map(item => sitePattern(item.url)))] });
  for (const tab of tabs) {
    if (tab.id === except) continue;
    const url = resolve(tab.url);
    const route = routes.find(route => url === route.url);
    if (route) void chrome.tabs.sendMessage(tab.id, {
      type: removed.includes(route.id) ? 'workspace:thread-deleted' : 'workspace:thread-changed',
      pageId: route.id, url: route.url, threadId, groupId
    }).catch(() => {});
  }
}

async function saveThread(index, page, thread, except, extra = {}) {
  if (thread.positions) extra[discussionKey(thread.id)] = discussion(thread);
  await savePage(page, extra);
  // The Agent already delivers its update directly to the page being edited.
  const ids = affectedPages(page, thread).filter(id => except !== null || id !== page.id);
  if (ids.length) await notify(index, page.groupId, ids, thread.id, except);
}

const linkKey = tabId => 'link:' + tabId;
const jumpKey = tabId => 'jump:' + tabId;
chrome.tabs.onRemoved.addListener(tabId => chrome.storage.session.remove([linkKey(tabId), jumpKey(tabId), tabGroupKey(tabId)]));

async function pendingLink(tabId, groupId, index) {
  const key = linkKey(tabId);
  const link = (await chrome.storage.session.get(key))[key];
  if (!link || link.groupId !== groupId) return null;
  const route = index.routes.find(route => route.id === link.sourceId && inGroup(route, groupId));
  const source = route && await getPage(route, index, groupId);
  const thread = source?.threads.find(item => item.id === link.threadId);
  if (!thread) {
    await chrome.storage.session.remove(key);
    return null;
  }
  return { source, thread };
}

function linkLabel(thread) {
  const first = thread.records.find(isMessage);
  return { threadId: thread.id, number: thread.number, body: readable(first.edits?.at(-1) ?? first).slice(0, 120) || '［图片］' };
}

async function notifyRoute(resolve, url, type, except) {
  const tabs = await chrome.tabs.query({ url: sitePattern(url) });
  for (const tab of tabs) {
    if (tab.id === except || tab.incognito || resolve(tab.url) !== url) continue;
    void chrome.tabs.sendMessage(tab.id, { type, url }).catch(() => {});
  }
}

async function trackPage(index, url, title, groupId, tabId) {
  const route = newRoute(index, url, title, groupId);
  await store.set({ registry: index, [pageKey(route.id)]: blankPage(route.id) });
  if (groupId !== personalProject.id) await selectGroup(tabId, route, groupId);
  await notifyRoute(pageResolver(index.routes), url, 'workspace:enrolled', tabId);
}

function tabTitle(tab, url) {
  const address = new URL(url);
  return (tab.title?.trim() || address.hostname || fileName(address)).slice(0, 100);
}

async function groupTabs(index, groupId, windowId) {
  const tabs = await chrome.tabs.query({ windowId });
  const resolve = pageResolver(index.routes);
  const routes = new Map(index.routes.map(route => [route.url, route]));
  const choices = new Map();
  for (const tab of tabs) {
    if (tab.incognito || tab.pendingUrl) continue;
    const url = resolve(tab.url);
    if (!url || new URL(url).hostname === 'chromewebstore.google.com') continue;
    const route = routes.get(url);
    if (route && inGroup(route, groupId)) continue;
    if (!choices.has(url)) choices.set(url, { tabIds: [], url, title: tabTitle(tab, url) });
    choices.get(url).tabIds.push(tab.id);
  }
  return choices;
}

async function addGroupTabs(index, groupId, choices, selected) {
  // Bind consent to both the tab and its URL. Never save a page the user
  // didn't see in the picker if a tab navigated or moved to another window.
  const changes = { registry: index };
  const pages = selected.map(({ tabId, url }) => {
    const choice = choices.get(url);
    if (!choice?.tabIds.includes(tabId)) throw new Error('所选标签页已变化，请重新选择。');
    return choice;
  });
  addGroupPages(index, groupId, pages, changes);
  await store.set(changes);
  for (const { tabIds, url } of pages) {
    for (const tabId of tabIds) {
      void chrome.tabs.sendMessage(tabId, { type: 'workspace:enrolled', url }).catch(() => {});
    }
  }
}

async function dispatch(message, sender) {
  const index = await registry();
  if (sender.url === chrome.runtime.getURL('popup.html')) {
    if (message.type === 'agent-status') return agentStatus();
    if (message.type === 'has-saved-data') return Boolean(index.routes.length || index.projects.length);
    return handlePopup(message, index);
  }
  if (!sender.tab || sender.frameId !== 0) throw new Error('无法确认当前页面。');
  // The frame's original document URL may survive History API navigation.
  const resolve = pageResolver(index.routes);
  const url = resolve(sender.tab.url);
  if (!url || resolve(message.url) !== url) throw new Error('页面地址已切换，请重试。');
  const route = index.routes.find(item => item.url === url);
  if (message.type === 'prepare') {
    const { mode } = await availability(url, route);
    if (mode !== 'tracked' && mode !== 'quick') return { mode, url };
    const files = message.chatLoaded ? [] : ['chat-selection.js'];
    if (!message.loaded && (mode === 'tracked' || message.intent)) files.push(...workspaceFiles);
    else if (!message.chatLoaded && !message.loaded) files.push(...documentFiles);
    if (files.length) {
      await chrome.scripting.executeScript({
        target: { tabId: sender.tab.id, documentIds: [sender.documentId] }, files
      });
    }
    return { mode, url };
  }
  if (message.type === 'page') {
    const { mode } = await availability(url, route);
    if (mode === 'paused' || mode === 'off') return null;
    const documentUrl = documentAddress(message.documentUrl);
    const sameSite = webAddress(documentUrl)?.origin === new URL(url).origin;
    // Fetch the actual document, but never save a fresh cache stamp as an SPA entry.
    const sourceUrl = sameSite ? documentUrl : documentAddress(sender.tab.url);
    const entryUrl = pageUrl(sourceUrl) !== pageUrl(url) ? sourceUrl : undefined;
    if (route && route.entryUrl !== entryUrl) {
      if (entryUrl) route.entryUrl = entryUrl;
      else delete route.entryUrl;
      await store.set({ registry: index });
    }
    if (!route && !message.draft) return null;
    const { markerStyle } = await store.get('markerStyle');
    const display = { sourceUrl, pinColors, markerStyle: markerStyle === 'numbers' ? 'numbers' : 'dots' };
    if (!route) return { ...blankPage(null), ...display };
    const groupId = await currentGroup(route, sender.tab.id, sender.documentId);
    const pending = await pendingLink(sender.tab.id, groupId, index);
    const key = jumpKey(sender.tab.id);
    const jump = (await chrome.storage.session.get(key))[key];
    if (jump?.pageId === route.id) await chrome.storage.session.remove(key);
    return { ...await getPage(route, index, groupId), ...display,
      jump: jump?.groupId === groupId ? jump : null,
      linking: pending ? linkLabel(pending.thread) : null };
  }
  // A source fetch or a save may have started just before the user paused.
  if ((message.type === 'observe' || message.type === 'record') && await isPaused(url)) {
    throw new Error('此页面已停用批注。');
  }
  if (!message.pageId && message.type === 'list-groups') {
    return index.projects.filter(group => group.id !== personalProject.id).map(({ id, name }) => ({ id, name }));
  }
  if (!message.pageId && message.type === 'join-group') {
    const group = chooseProject(index, message);
    if (!route) return trackPage(index, url, tabTitle(sender.tab, url), group.id, sender.tab.id);
    joinGroup(route, group.id);
    rememberGroup(route, group.id);
    await store.set({ registry: index });
    return selectGroup(sender.tab.id, route, group.id);
  }
  if (message.pageId === null) {
    if (message.type === 'capture-region') return captureRegion(sender.tab, message.area);
    if (message.type === 'record' && message.kind === 'create') {
      return firstComment(index, route, url, sender, message);
    }
  }
  if (!route || route.id !== message.pageId) throw new Error('页面链接已变更，请重新打开 DraftPins。');
  const groupId = await currentGroup(route, sender.tab.id);
  if (message.groupId !== groupId) throw new Error('当前分组已更改，请重新打开批注。');
  if (message.type === 'list-groups') {
    const groups = orderedGroups(index.projects, groupId).map(({ name, id }) => ({ id, name, joined: inGroup(route, id) }));
    const personal = groups.find(group => group.id === personalProject.id && group.joined);
    if (personal) personal.counts = await ungroupedCounts(store, route.id);
    return groups;
  }
  if (message.type === 'migrate-ungrouped') {
    const target = chooseProject(index, message);
    if (message.projectId && target.name !== message.projectName) throw new Error('目标分组已改名，请重新选择。');
    const result = await migrateUngroupedPages(index, target, [route.id], store);
    await selectGroup(sender.tab.id, route, target.id);
    await notifyGroup(index, target.id, { migrated: [route.id], except: sender.tab.id });
    return result;
  }
  if (message.type === 'group-pages') {
    const members = index.routes.filter(item => inGroup(item, groupId));
    return members.map(item => ({ id: item.id, title: item.title, url: item.url,
      document: item.documentGroupIds?.includes(groupId) }));
  }
  if (message.type === 'delete-group') return confirmGroupDeletion(index, message);
  if (message.type === 'group-tabs' || message.type === 'add-group-tabs') {
    if (groupId === personalProject.id) throw new Error('请先加入分组。');
    const choices = await groupTabs(index, groupId, sender.tab.windowId);
    if (message.type === 'group-tabs') {
      return [...choices.values()].map(({ tabIds, url, title }) => ({ tabId: tabIds[0], url, title }));
    }
    return addGroupTabs(index, groupId, choices, message.tabs);
  }
  if (['switch-group', 'join-group', 'leave-group', 'edit-group', 'document-role'].includes(message.type)) {
    return changeGroup(index, route, sender.tab.id, groupId, message);
  }
  if (message.type === 'choose-report-pages') {
    // Keep the cross-site address list and attachments inside an extension page.
    await chrome.tabs.create({ url: chrome.runtime.getURL('report-pages.html#' + route.id + ':' + groupId), windowId: sender.tab.windowId });
    return;
  }
  if (message.type === 'marker-style') {
    const { markerStyle } = message;
    if (!['dots', 'numbers'].includes(markerStyle)) throw new Error('批注标记样式无效。');
    await store.set({ markerStyle });
    const tabs = await chrome.tabs.query({ url: trackedSites(index) });
    for (const tab of tabs) {
      if (tab.id !== sender.tab.id) void chrome.tabs.sendMessage(tab.id, {
        type: 'workspace:marker-style', markerStyle
      }).catch(() => {});
    }
    return;
  }
  if (message.type === 'memo-index') return memoIndex(route, groupId);
  if (message.type === 'memo') return runMemo(index, route, message.action, message,
    { readImage, tabId: sender.tab.id });
  if (message.type === 'group-threads') {
    const routes = index.routes.filter(item => inGroup(item, groupId));
    return threadPages(index, routes, store, groupId);
  }
  if (['visit-result', 'result-image', 'message-image'].includes(message.type)) {
    const local = message.type === 'message-image' && !message.targetId;
    const target = local ? route : index.routes.find(item => item.id === message.targetId);
    if (!local && (!target || !inGroup(target, groupId))) {
      throw new Error('此页面不在当前分组内。');
    }
    if (message.type === 'message-image') {
      const owner = await getPage(target, index, groupId);
      const thread = owner.threads.find(item => item.id === message.threadId);
      if (!thread || !imageIds(thread.records).has(message.imageId)) throw new Error('此消息没有这张图片。');
      return readImage(message.imageId);
    }
    if (message.type === 'result-image') return locationImage(await getPage(target, index, groupId), message.threadId);
    const tabs = await chrome.tabs.query({ url: sitePattern(target.url), windowId: sender.tab.windowId });
    let open;
    for (const tab of tabs) {
      if (resolve(tab.url) === target.url && await currentGroup(target, tab.id) === groupId) {
        open = tab;
        break;
      }
    }
    const tab = open ? await chrome.tabs.update(open.id, { active: true })
      : await chrome.tabs.create({ url: target.entryUrl || target.url, windowId: sender.tab.windowId });
    if (!open) await selectGroup(tab.id, target, groupId);
    if (rememberGroup(target, groupId)) await store.set({ registry: index });
    if (message.threadId) {
      const jump = { groupId, pageId: target.id, title: target.title, threadId: message.threadId };
      if (open) void chrome.tabs.sendMessage(tab.id, { type: 'workspace:jump', ...jump }).catch(() => {});
      else await chrome.storage.session.set({ [jumpKey(tab.id)]: jump });
    }
    return;
  }
  if (message.type === 'capture-region') return captureRegion(sender.tab, message.area);
  const page = await getPage(route, index, groupId);
  if (message.type === 'cancel-jump') return chrome.storage.session.remove(jumpKey(sender.tab.id));
  if (message.type === 'start-link' || message.type === 'cancel-link') {
    if (groupId === personalProject.id) throw new Error('请先加入分组。');
    const key = linkKey(sender.tab.id);
    if (message.type === 'cancel-link') return chrome.storage.session.remove(key);
    const thread = page.threads.find(item => item.id === message.threadId);
    if (!thread) throw new Error('这条批注已不存在。');
    await chrome.storage.session.set({ [tabGroupKey(sender.tab.id)]: groupId, [key]: { groupId, sourceId: page.id, threadId: thread.id } });
    return linkLabel(thread);
  }
  if (message.type === 'unlink') {
    const thread = page.threads.find(item => item.id === message.threadId);
    if (!(thread?.locations?.length > 1)) throw new Error('请至少保留一个批注位置。');
    const ids = affectedPages(page, thread);
    thread.locations = thread.locations.filter(item => item.pageId !== page.id);
    removePosition(page, thread.id);
    await savePage(page, { [discussionKey(thread.id)]: discussion(thread) });
    if (thread.attachmentId) await store.remove(attachmentKey(thread.attachmentId));
    await notify(index, page.groupId, ids, thread.id, sender.tab.id, [page.id]);
    return;
  }
  if (message.type === 'toolbar-collapsed') {
    if (typeof message.collapsed !== 'boolean') throw new Error('工具栏状态无效。');
    if (message.collapsed) page.toolbarCollapsed = true;
    else delete page.toolbarCollapsed;
    await savePage(page);
    return;
  }
  if (message.type === 'toolbar-position') {
    const point = message.position;
    if (point === null) delete page.toolbarPosition;
    else if ([point.x, point.y].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) {
      page.toolbarPosition = { x: point.x, y: point.y };
    } else throw new Error('工具栏位置无效。');
    await savePage(page);
    return;
  }
  if (message.type === 'save-review' || message.type === 'confirm-review') {
    const changed = [];
    if (message.type === 'save-review') {
      const visit = page.visits.find(item => item.at === message.at && item.from);
      if (!visit) throw new Error('找不到这次版本变化。');
      // Two tabs may finish comparing the same snapshots. Never reopen checked items.
      let ids = new Set(page.threads.map(thread => thread.id));
      if (visit.review) {
        const pending = visit.pendingReviewIds?.filter(id => ids.has(id) && message.compared?.includes(id));
        if (!pending?.length) return [visit];
        ids = new Set(pending);
        visit.pendingReviewIds = visit.pendingReviewIds.filter(id => !ids.has(id));
        if (!visit.pendingReviewIds.length) delete visit.pendingReviewIds;
      }
      visit.review = (visit.review ?? []).concat(message.items.filter(item => ids.has(item.id))
        .map(({ id, reason }) => ({ id, reason })));
      changed.push(visit);
    } else {
      for (const visit of page.visits) {
        if (!message.visits.includes(visit.at)) continue;
        const item = visit.review?.find(entry => entry.id === message.threadId);
        if (!item) continue;
        item.confirmed = true;
        changed.push(visit);
      }
      if (!changed.length) throw new Error('这条复查记录已不存在。');
    }
    await savePage(page);
    for (const tab of await chrome.tabs.query({ url: sitePattern(url) })) {
      if (tab.id !== sender.tab.id) void chrome.tabs.sendMessage(tab.id, {
        type: 'workspace:reviews', pageId: page.id, groupId, visits: changed
      }).catch(() => {});
    }
    return changed;
  }
  if (message.type === 'delete-thread' || message.type === 'delete-message') {
    const thread = page.threads.find(item => item.id === message.threadId);
    if (!thread) throw new Error('这条批注已不存在。');
    if (message.type === 'delete-thread') {
      return deleteThread(index, page, thread, sender.tab.id, message.locationCount);
    }
    // Records predate message IDs. Reject ambiguous or stale confirmations.
    const messages = thread.records.filter(isMessage);
    const matches = messages.filter(item => item.at === message.at);
    if (matches.length !== 1 || (matches[0].edits?.length ?? 0) !== message.revision ||
        (messages.length === 1) !== message.last) {
      throw new Error('对话已变化，请刷新页面后重新确认。');
    }
    if (messages.length === 1) {
      return deleteThread(index, page, thread, sender.tab.id, message.locationCount);
    }
    const [item] = matches;
    const removedImages = imageIds([item]);
    if (item === thread.records[0]) {
      // The initial anchor, version and timestamp also describe the original attachment.
      delete item.body;
      delete item.format;
      delete item.imageIds;
      delete item.edits;
    } else {
      thread.records.splice(thread.records.indexOf(item), 1);
    }
    await saveThread(index, page, thread, sender.tab.id);
    for (const id of imageIds(thread.records)) removedImages.delete(id);
    if (removedImages.size) await store.remove([...removedImages].map(attachmentKey));
    return thread;
  }
  if (message.type === 'location-image') return locationImage(page, message.threadId);
  if (message.type === 'set-pin-color') {
    const thread = page.threads.find(item => item.id === message.threadId);
    if (!thread) throw new Error('找不到这条批注。');
    setPinColor(thread, message.pinColor, 'user');
    await saveThread(index, page, thread, sender.tab.id);
    return message.pinColor;
  }
  if (message.type === 'observe') {
    const { source } = message;
    const result = await observeSource(page, message);
    if (result.transition) {
      // A tab can close between observing a version and comparing its saved HTML.
      if (result.transition.from) result.transition.review = page.threads.length ? null : [];
      await savePage(page, result.isNew ? { [snapshotKey(page.id, result.version)]: source } : {});
    }
    return { ...result, page };
  }
  const version = page.versions.find(item => item.number === message.version);
  if (!version) throw new Error('找不到这条操作对应的 HTML 版本。');
  if (message.type === 'snapshot') {
    const key = snapshotKey(page.id, version.number);
    return (await store.get(key))[key];
  }
  if (message.type === 'change-solutions') {
    const thread = page.threads.find(item => item.id === message.threadId);
    if (!thread) throw new Error('这条批注已不存在。');
    updateSolutions(thread, { ...message, pageId: page.id });
    await saveThread(index, page, thread, sender.tab.id);
    return thread;
  }
  if (message.type === 'record') return recordMessage(page, message, index, sender.tab.id);
  throw new Error('未知页面操作。');
}

async function observeSource(page, { source, rendered }) {
  if (typeof source !== 'string' || !source.trim()) throw new Error('未取得当前网页内容，请重试。');
  if (rendered && !page.versions.length) page.renderedSource = true;
  return observe(page, await contentRevision(source), new Date().toISOString());
}

// Create the route, V1 snapshot and first comment in one storage write. A
// second tab may already have saved this URL while the editor was open.
async function firstComment(index, route, url, { tab, documentId }, message) {
  const { source } = message;
  const extra = {};
  const groupId = personalProject.id;
  let page;
  const project = chooseProject(index, { projectId: groupId });
  if (route) {
    if (!inGroup(route, groupId)) {
      joinGroup(route, groupId);
      extra.registry = index;
    }
    page = await getPage(route, index, groupId);
  } else {
    const title = tabTitle(tab, url);
    route = newRoute(index, url, title, groupId);
    extra.registry = index;
    page = { ...blankPage(route.id), groupId, title, projectName: project.name };
  }
  const result = await observeSource(page, message);
  if (result.isNew) extra[snapshotKey(page.id, result.version)] = source;
  if (result.transition?.from) result.transition.review = page.threads.length ? null : [];
  const saved = await recordMessage(page, { ...message, version: result.version }, index, tab.id, null, extra);
  await selectGroup(tab.id, route, groupId, documentId);
  return saved;
}

async function deleteThread(index, page, thread, except, locationCount) {
  const ids = affectedPages(page, thread);
  if (ids.length !== locationCount) throw new Error('关联页面已变化，请重新确认删除。');
  const updates = await store.get(ids.map(pageKey));
  const remove = [...imageIds(thread.records)].map(attachmentKey);
  if (thread.positions) remove.push(discussionKey(thread.id));
  for (const saved of Object.values(updates)) {
    const local = saved.threads.find(item => item.id === thread.id);
    if (local.attachmentId) remove.push(attachmentKey(local.attachmentId));
    if (page.groupId === personalProject.id) saved.lastThreadNumber = Math.max(saved.lastThreadNumber ?? 0, local.number);
    removePosition(saved, thread.id);
  }
  await store.set(updates);
  if (remove.length) await store.remove(remove);
  await notify(index, page.groupId, ids, thread.id, except, ids);
  return null;
}

async function recordMessage(page, message, index, tabId, agentId, extra = {}) {
  const { groupId } = page;
  const { kind, anchor, threadId } = message;
  if (!['create', 'add', 'correct', 'verify', 'move', 'edit', 'link'].includes(kind)) throw new Error('无法保存这条批注。');
  if (['create', 'move', 'link'].includes(kind) && !['element', 'quote', 'area'].includes(anchor?.kind)) {
    throw new Error('请先选择页面上的位置。');
  }
  const at = new Date().toISOString();
  const record = { kind, at, version: message.version, pageId: page.id };
  if (agentId) record.agentId = agentId;
  if (!['move', 'link', 'edit'].includes(kind)) {
    Object.assign(record, await messageContent(message, null, extra));
  }
  if (anchor) record.anchor = anchor;
  let thread;
  if (kind === 'create') {
    const group = index.projects.find(item => item.id === groupId);
    let number;
    if (groupId === personalProject.id) {
      number = Math.max(page.lastThreadNumber ?? 0, page.threads.at(-1)?.number ?? 0) + 1;
    } else {
      number = group.lastThreadNumber = (group.lastThreadNumber ?? 0) + 1;
      extra.registry = index;
    }
    thread = { id: crypto.randomUUID(), groupId, number, records: [record] };
    page.threads.push(thread);
  } else if (kind === 'link') {
    const pending = groupId !== personalProject.id && await pendingLink(tabId, groupId, index);
    if (!pending || pending.thread.id !== threadId) throw new Error('关联已结束，请从原批注重新开始。');
    if (page.threads.some(item => item.id === threadId)) throw new Error('本页已有这条批注，可直接重新选位置。');
    thread = linkThread(pending.source, page, pending.thread, record);
    extra[pageKey(pending.source.id)] = await pageRecord(pending.source);
  } else {
    thread = page.threads.find(item => item.id === threadId);
    if (!thread) throw new Error('找不到这条批注。');
    if (kind === 'edit') {
      const first = thread.records.find(isMessage);
      if (first.at !== message.at || (first.edits?.length ?? 0) !== message.revision) {
        throw new Error('这条批注已在其他标签页修改。请复制草稿，刷新后再试。');
      }
      if (agentId && (first.edits?.at(-1) ?? first).agentId !== agentId) {
        throw new Error('只能修改自己写下、未经他人改写的首条批注。');
      }
      const colorOnly = agentId && message.pinColor !== undefined && message.body === undefined && !message.format && !message.images?.length;
      if (!colorOnly) {
        const content = await messageContent(message, first.edits?.at(-1) ?? first, extra);
        (first.edits ??= []).push({ at, pageId: page.id, version: message.version, ...content, ...(agentId && { agentId }) });
      }
    } else if (kind === 'move' && thread.positions) {
      thread.positions.push(record);
      Object.assign(thread.locations.find(item => item.pageId === page.id), describePosition(page, record));
    } else {
      if (kind === 'add' && message.quote) {
        const { at, revision } = message.quote;
        const sources = thread.records.filter(item => isMessage(item) && item.at === at);
        if (sources.length !== 1 || !Number.isInteger(revision) || revision < 0 ||
            revision > (sources[0].edits?.length ?? 0)) {
          throw new Error('引用的消息已失效，请取消引用后再发送。');
        }
        record.quote = { at, revision };
      }
      thread.records.push(record);
    }
  }
  if (agentId && message.pinColor !== undefined) setPinColor(thread, message.pinColor, 'agent');
  if ((kind === 'create' || kind === 'link') && message.image) {
    const prefix = 'data:image/webp;base64,';
    const data = message.image;
    if (typeof data !== 'string' || !data.startsWith(prefix) ||
        data.length > maxImageBytes || atob(data.slice(prefix.length)).slice(8, 12) !== 'WEBP') {
      throw new Error('截图格式或大小不正确。');
    }
    thread.attachmentId = crypto.randomUUID();
    if (message.attachmentBounds) {
      const { left, top, right, bottom } = message.attachmentBounds;
      if (![left, top, right, bottom].every(n => Number.isFinite(n) && n >= 0 && n <= 1) ||
          left >= right || top >= bottom) throw new Error('截图标注范围不正确。');
      thread.attachmentBounds = { left, top, right, bottom };
    }
    extra[attachmentKey(thread.attachmentId)] = data;
  }
  await saveThread(index, page, thread, tabId, extra);
  if (kind === 'link') await chrome.storage.session.remove(linkKey(tabId));
  return { page, threadId: thread.id };
}

async function locationImage(page, threadId) {
  const thread = page.threads.find(item => item.id === threadId);
  if (!thread?.attachmentId) throw new Error('这条批注没有位置截图。');
  return readImage(thread.attachmentId);
}

async function readImage(id) {
  const key = attachmentKey(id);
  const image = (await store.get(key))[key];
  if (!image) throw new Error('未找到本机图片。');
  return image;
}

async function selectGroup(tabId, route, groupId, documentId) {
  if (!Number.isInteger(tabId)) return;
  await chrome.storage.session.set({ [tabGroupKey(tabId)]: { pageId: route.id, groupId, documentId } });
  await chrome.storage.session.remove([jumpKey(tabId), linkKey(tabId)]);
}

async function notifyGroup(index, groupId, { pages, removed, migrated, deletedThreads, except } = {}) {
  const added = new Set(pages?.filter(page => page.added).map(page => page.pageId));
  const targets = index.routes.filter(route => inGroup(route, groupId) || removed?.includes(route.id));
  if (!targets.length) return;
  const resolve = pageResolver(index.routes);
  const byUrl = new Map(targets.map(route => [route.url, route]));
  const tabs = await chrome.tabs.query({ url: [...new Set(targets.map(route => sitePattern(route.url)))] });
  for (const tab of tabs) {
    if (tab.id === except || tab.incognito) continue;
    const route = byUrl.get(resolve(tab.url));
    if (!route) continue;
    const moved = migrated?.includes(route.id);
    if (moved) {
      void chrome.tabs.sendMessage(tab.id, {
        type: 'workspace:group-change', groupId: personalProject.id
      }).catch(() => {});
    }
    // Do not switch existing tabs to a different review when adding the URL.
    const message = added.has(route.id) ? { type: 'workspace:enrolled', url: route.url }
      : { type: 'workspace:group-change', groupId, deletedThreadIds: deletedThreads?.get(route.id),
        membersOnly: Boolean(pages || (removed && !removed.includes(route.id)) || (migrated && !moved)) };
    void chrome.tabs.sendMessage(tab.id, message).catch(() => {});
  }
}

async function confirmGroupDeletion(index, { groupId, name, pageIds, revision }) {
  const group = index.projects.find(item => item.id === groupId);
  if (!group || group.name !== name) throw new Error('分组已删除或改名，请重新选择。');
  const result = await deleteGroup(index, group, store, { pageIds, revision });
  if (!result.deleted) return result;
  await notifyGroup(index, groupId, result);
  return { deleted: true };
}

async function changeGroup(index, route, tabId, groupId, message) {
  const current = requireGroup(index, route, groupId);
  let next = current;
  if (message.type === 'switch-group') {
    next = requireGroup(index, route, message.targetGroupId);
  } else if (message.type === 'join-group') {
    next = chooseProject(index, message);
    joinGroup(route, next.id);
  } else if (message.type === 'leave-group') {
    leaveGroup(index, route, await getPage(route, index, groupId));
    next = requireGroup(index, route, selectedGroup(route));
  } else if (message.type === 'edit-group') {
    renameGroup(index, current, message.name);
  } else if (message.type === 'document-role') {
    setDocumentRole(route, groupId, message.document);
  }
  const changed = next !== current && rememberGroup(route, next.id);
  if (message.type !== 'switch-group' || changed) await store.set({ registry: index });
  if (next !== current) await selectGroup(tabId, route, next.id);
  if (message.type === 'leave-group' || message.type === 'edit-group') {
    await notifyGroup(index, groupId, { except: tabId, removed: message.type === 'leave-group' ? [route.id] : null });
  }
  return next.id;
}

async function handlePopup(message, index) {
  if (message.type === 'delete-group') return confirmGroupDeletion(index, message);
  if (message.type === 'export') return exportBackup(await store.get(null));
  if (message.type === 'import') {
    if (index.routes.length || index.projects.length) throw new Error('请在还没有保存页面或分组的浏览器配置中导入。');
    if (!message.resource.startsWith('blob:' + chrome.runtime.getURL(''))) throw new Error('请选择本机的备份文件。');
    const backup = await (await fetch(message.resource)).json();
    const records = restoreBackup(backup);
    await store.set(records);
    return records.registry.routes.length;
  }
  const resolve = pageResolver(index.routes);
  const url = resolve(message.url);
  if (!url) throw new Error('请打开网页或本地 HTML 文件。');
  if (message.type === 'set-availability') return setAvailability(url, message, resolve);
  const route = index.routes.find(item => item.url === url);
  if (message.type === 'setup') return {
    availability: await availability(url, route),
    projects: index.projects,
    routes: index.routes,
    route: route ?? null,
    groupId: route ? await currentGroup(route, message.tabId) : null
  };
  if (await isPaused(url)) throw new Error('请先在插件弹窗中重新启用批注。');
  if (message.type === 'update-page') {
    if (!route || route.id !== message.pageId) throw new Error('当前页面的链接已变更，请重新打开设置。');
    const title = message.title?.trim();
    if (!title) throw new Error('请输入页面名称。');
    route.title = title;
    const group = chooseProject(index, message);
    joinGroup(route, group.id);
    rememberGroup(route, group.id);
    await store.set({ registry: index });
    await selectGroup(message.tabId, route, group.id);
    return { route, groupId: group.id, title, projectName: group.name };
  }
  if (message.type === 'track') {
    if (route) return;
    const title = message.title?.trim();
    const previous = message.previousId ? index.routes.find(item => item.id === message.previousId) : null;
    if (message.previousId && !previous) throw new Error('找不到选中的旧页面。');
    if (!previous && !title) throw new Error('请输入页面名称。');
    const project = previous ? null : chooseProject(index, message);
    if (previous) {
      const oldUrl = previous.url;
      previous.url = url;
      delete previous.entryUrl;
      await store.set({ registry: index });
      await notifyRoute(resolve, oldUrl, 'workspace:removed');
      await notifyRoute(pageResolver(index.routes), url, 'workspace:enrolled', message.tabId);
    } else {
      await trackPage(index, url, title, project.id, message.tabId);
    }
    return;
  }
  throw new Error('未知扩展操作。');
}
