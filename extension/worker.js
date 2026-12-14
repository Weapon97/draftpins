import { blankPage, blankRegistry, inPrototype, observe, pageKey, pageUrl, personalProject, pinColors,
  prototypeAt, scopesOverlap, setPinColor, sitePattern, snapshotKey, webAddress, workspaceFiles } from './model.js';
import { exportBackup, restoreBackup } from './backup.js';
import { agentLink } from './agent-link.js';
import { watchAgentTabs } from './agent-tabs.js';
import { memoIndex, runMemo } from './memos.js';
import { runTool } from './agent-tools.js';
import { describePosition, discussion, discussionKey, expandPage, linkThread, numberPrototype,
  removePosition, storedPage, threadPages } from './linked-threads.js';
import { imageIds, isMessage, messageContent } from './message-images.js';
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
  return runTool(grant, name, args, index, { getPage, locationImage, readImage,
    deleteThread: (page, thread) => deleteThread(index, page, thread, null, 1),
    recordMessage: (page, message, agentId) => recordMessage(page, message, index, null, agentId) });
});

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const job = enqueue(() => dispatch(message, sender));
  job.then(data => respond({ data }), error => respond({ error: error.message }));
  return true;
});

async function registry() {
  const index = (await store.get('registry')).registry ?? blankRegistry();
  for (const prototype of index.prototypes ?? []) {
    if (prototype.lastThreadNumber === undefined) await numberPrototype(index, prototype, store);
  }
  return index;
}

function trackedSites(index) {
  return [...new Set([...index.routes.map(route => sitePattern(route.url)),
    ...(index.prototypes ?? []).map(prototype => sitePattern(prototype.scope))])];
}

function pageLabels(route, index) {
  const prototype = prototypeAt(index, route.url);
  return {
    title: route.title,
    projectName: index.projects.find(p => p.id === route.projectId).name,
    ...(prototype && { prototypeId: prototype.id, prototypeName: prototype.title })
  };
}

async function getPage(route, index) {
  const key = pageKey(route.id);
  const page = (await store.get(key))[key];
  const keys = page.threads.filter(thread => thread.positions).map(thread => discussionKey(thread.id));
  return { ...expandPage(page, keys.length ? await store.get(keys) : {}, index), ...pageLabels(route, index) };
}

function chooseProject(index, { projectId, projectName }) {
  const existing = index.projects.find(item => item.id === projectId);
  if (existing) return existing;
  if (projectId && projectId !== personalProject.id) throw new Error('项目已不存在，请重新打开设置。');
  const name = projectId === personalProject.id ? personalProject.name : projectName?.trim();
  if (!name) throw new Error('请输入项目名称。');
  const project = { id: projectId || crypto.randomUUID(), name };
  index.projects.push(project);
  return project;
}

async function savePage(page, extra = {}) {
  await store.set({ [pageKey(page.id)]: storedPage(page), ...extra });
}

function affectedPages(page, thread) {
  return thread.locations?.map(item => item.pageId) ?? [page.id];
}

async function notify(index, pageIds, threadId, except, removed = []) {
  const routes = index.routes.filter(route => pageIds.includes(route.id));
  const tabs = await chrome.tabs.query({ url: sitePattern(routes[0].url) });
  for (const tab of tabs) {
    if (tab.id === except) continue;
    const route = routes.find(route => pageUrl(tab.url, true) === route.url);
    if (route) void chrome.tabs.sendMessage(tab.id, {
      type: removed.includes(route.id) ? 'workspace:thread-deleted' : 'workspace:thread-changed',
      pageId: route.id, url: route.url, threadId
    }).catch(() => {});
  }
}

async function saveThread(index, page, thread, except, extra = {}) {
  if (thread.positions) extra[discussionKey(thread.id)] = discussion(thread);
  await savePage(page, extra);
  // The Agent already delivers its update directly to the page being edited.
  const ids = affectedPages(page, thread).filter(id => except !== null || id !== page.id);
  if (ids.length) await notify(index, ids, thread.id, except);
}

const linkKey = tabId => 'link:' + tabId;
const jumpKey = tabId => 'jump:' + tabId;
chrome.tabs.onRemoved.addListener(tabId => chrome.storage.session.remove([linkKey(tabId), jumpKey(tabId)]));

async function pendingLink(tabId, prototype, index) {
  const key = linkKey(tabId);
  const link = (await chrome.storage.session.get(key))[key];
  if (!link || link.prototypeId !== prototype?.id) return null;
  const route = index.routes.find(route => route.id === link.sourceId && inPrototype(prototype.scope, route.url));
  const source = route && await getPage(route, index);
  const thread = source?.threads.find(item => item.id === link.threadId);
  if (!thread) {
    await chrome.storage.session.remove(key);
    return null;
  }
  return { source, thread };
}

function linkLabel(thread) {
  const first = thread.records.find(isMessage);
  return { threadId: thread.id, number: thread.number, body: (first.edits?.at(-1) ?? first).body.slice(0, 120) || '［图片］' };
}

async function addRoute(index, { url, title, projectId, entryUrl }) {
  const id = crypto.randomUUID();
  const route = { id, url, title, projectId, ...(entryUrl && { entryUrl }) };
  index.routes.push(route);
  await store.set({ registry: index, [pageKey(id)]: blankPage(id) });
  return route;
}

function routeTitle(url, prototype) {
  const address = new URL(url);
  if (address.hash) return address.hash.replace(/^#!?/, '').slice(0, 100);
  const scope = new URL(prototype.scope);
  const relative = address.pathname.startsWith(scope.pathname) ? address.pathname.slice(scope.pathname.length) : '';
  const title = relative ? `/${relative}` : address.pathname;
  return (title + (address.search === scope.search ? '' : address.search)).slice(0, 100);
}

async function dispatch(message, sender) {
  const index = await registry();
  if (sender.url === chrome.runtime.getURL('popup.html')) {
    if (message.type === 'agent-status') return agentStatus();
    if (message.type === 'tracked-sites') return trackedSites(index);
    return handlePopup(message, index);
  }
  if (!sender.tab || sender.frameId !== 0) throw new Error('无法确认当前页面。');
  // The frame's original document URL may survive History API navigation.
  const url = pageUrl(sender.tab.url, true);
  const prototype = prototypeAt(index, url);
  if (!url || pageUrl(message.url, true) !== url) throw new Error('页面地址已切换，请重试。');
  let route = index.routes.find(item => item.url === url);
  if (message.type === 'prepare') {
    if (!route && !prototype && !message.intent) return false;
    await chrome.scripting.executeScript({
      target: { tabId: sender.tab.id, documentIds: [sender.documentId] }, files: workspaceFiles
    });
    return true;
  }
  if (message.type === 'page') {
    const documentUrl = pageUrl(message.documentUrl);
    const sameSite = documentUrl && new URL(documentUrl).origin === new URL(url).origin;
    const sourceUrl = sameSite && (!prototype || inPrototype(prototype.scope, documentUrl)) ? documentUrl : pageUrl(url);
    const entryUrl = sourceUrl !== pageUrl(url) ? sourceUrl : undefined;
    if (!route && prototype) {
      route = await addRoute(index, { url, title: routeTitle(url, prototype), projectId: prototype.projectId, entryUrl });
    } else if (route && prototype && route.entryUrl !== entryUrl) {
      if (entryUrl) route.entryUrl = entryUrl;
      else delete route.entryUrl;
      await store.set({ registry: index });
    }
    if (!route && !message.draft) return null;
    const { markerStyle } = await store.get('markerStyle');
    const display = { sourceUrl, pinColors, markerStyle: markerStyle === 'numbers' ? 'numbers' : 'dots' };
    if (!route) return { ...blankPage(null), ...display };
    const pending = prototype && await pendingLink(sender.tab.id, prototype, index);
    const key = jumpKey(sender.tab.id);
    const jump = prototype && (await chrome.storage.session.get(key))[key];
    if (jump?.pageId === route.id) await chrome.storage.session.remove(key);
    return { ...await getPage(route, index), ...display,
      jump: jump?.prototypeId === prototype?.id ? jump : null,
      linking: pending ? linkLabel(pending.thread) : null };
  }
  if (message.pageId === null && !prototype) {
    if (message.type === 'capture-region') return captureRegion(sender.tab, message.area);
    if (message.type === 'record' && message.kind === 'create') {
      return firstComment(index, route, url, sender.tab, message);
    }
  }
  if (!route || route.id !== message.pageId) throw new Error('页面链接已变更，请重新打开 DraftPins。');
  if (message.type === 'choose-report-pages') {
    // Keep the cross-site address list and attachments inside an extension page.
    await chrome.tabs.create({ url: chrome.runtime.getURL('report-pages.html#' + route.id), windowId: sender.tab.windowId });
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
  if (message.type === 'memo-index') return memoIndex(index, route);
  if (message.type === 'memo') return runMemo(index, route, message.action, message,
    { readImage, tabId: sender.tab.id });
  if (message.type === 'prototype-threads') {
    if (!prototype) throw new Error('当前页没有启用整个原型。');
    const routes = index.routes.filter(item => inPrototype(prototype.scope, item.url));
    return threadPages(index, routes, store);
  }
  if (['visit-result', 'result-image', 'message-image'].includes(message.type)) {
    const local = message.type === 'message-image' && !message.targetId;
    const target = local ? route : index.routes.find(item => item.id === message.targetId);
    if (!local && (!target || !prototype || !inPrototype(prototype.scope, target.url))) {
      throw new Error('此页面不在当前原型内。');
    }
    if (message.type === 'message-image') {
      const owner = await getPage(target, index);
      const thread = owner.threads.find(item => item.id === message.threadId);
      if (!thread || !imageIds(thread.records).has(message.imageId)) throw new Error('此消息没有这张图片。');
      return readImage(message.imageId);
    }
    if (message.type === 'result-image') return locationImage(await getPage(target, index), message.threadId);
    const tabs = await chrome.tabs.query({ url: sitePattern(target.url), windowId: sender.tab.windowId });
    const open = tabs.find(tab => pageUrl(tab.url, true) === target.url);
    const tab = open ? await chrome.tabs.update(open.id, { active: true })
      : await chrome.tabs.create({ url: target.entryUrl || target.url, windowId: sender.tab.windowId });
    if (message.threadId) {
      const jump = { prototypeId: prototype.id, pageId: target.id, title: target.title, threadId: message.threadId };
      if (open) void chrome.tabs.sendMessage(tab.id, { type: 'workspace:jump', ...jump }).catch(() => {});
      else await chrome.storage.session.set({ [jumpKey(tab.id)]: jump });
    }
    return;
  }
  if (message.type === 'capture-region') return captureRegion(sender.tab, message.area);
  const page = await getPage(route, index);
  if (message.type === 'cancel-jump') return chrome.storage.session.remove(jumpKey(sender.tab.id));
  if (message.type === 'start-link' || message.type === 'cancel-link') {
    if (!prototype) throw new Error('请先在整个原型里启用批注。');
    const key = linkKey(sender.tab.id);
    if (message.type === 'cancel-link') return chrome.storage.session.remove(key);
    const thread = page.threads.find(item => item.id === message.threadId);
    if (!thread) throw new Error('这条批注已不存在。');
    await chrome.storage.session.set({ [key]: { prototypeId: prototype.id, sourceId: page.id, threadId: thread.id } });
    return linkLabel(thread);
  }
  if (message.type === 'unlink') {
    const thread = page.threads.find(item => item.id === message.threadId);
    if (!prototype || !(thread?.locations?.length > 1)) throw new Error('请至少保留一个批注位置。');
    const ids = affectedPages(page, thread);
    thread.locations = thread.locations.filter(item => item.pageId !== page.id);
    removePosition(page, thread.id);
    await savePage(page, { [discussionKey(thread.id)]: discussion(thread) });
    if (thread.attachmentId) await store.remove(attachmentKey(thread.attachmentId));
    await notify(index, ids, thread.id, sender.tab.id, [page.id]);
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
      if (!visit.review) {
        const ids = new Set(page.threads.map(thread => thread.id));
        visit.review = message.items.filter(item => ids.has(item.id))
          .map(({ id, reason }) => ({ id, reason }));
        changed.push(visit);
      } else return [visit];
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
        type: 'workspace:reviews', pageId: page.id, visits: changed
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
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  const digest = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
  return observe(page, digest, new Date().toISOString());
}

// Create the route, V1 snapshot and first comment in one storage write. A
// second tab may already have saved this URL while the editor was open.
async function firstComment(index, route, url, tab, message) {
  const { source } = message;
  const extra = {};
  let page;
  if (route) {
    page = await getPage(route, index);
  } else {
    const title = (tab.title?.trim() || new URL(url).hostname).slice(0, 100);
    const project = chooseProject(index, { projectId: personalProject.id });
    route = { id: crypto.randomUUID(), url, title, projectId: project.id };
    index.routes.push(route);
    extra.registry = index;
    page = { ...blankPage(route.id), ...pageLabels(route, index) };
  }
  const result = await observeSource(page, message);
  if (result.isNew) extra[snapshotKey(page.id, result.version)] = source;
  if (result.transition?.from) result.transition.review = page.threads.length ? null : [];
  return recordMessage(page, { ...message, version: result.version }, index, tab.id, null, extra);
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
    if (!page.prototypeId) saved.lastThreadNumber = Math.max(saved.lastThreadNumber ?? 0, local.number);
    removePosition(saved, thread.id);
  }
  await store.set(updates);
  if (remove.length) await store.remove(remove);
  await notify(index, ids, thread.id, except, ids);
  return null;
}

async function recordMessage(page, message, index, tabId, agentId, extra = {}) {
  const prototype = index.prototypes?.find(item => item.id === page.prototypeId);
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
    const number = prototype ? ++prototype.lastThreadNumber :
      Math.max(page.lastThreadNumber ?? 0, page.threads.at(-1)?.number ?? 0) + 1;
    if (prototype) extra.registry = index;
    thread = { id: crypto.randomUUID(), number, records: [record] };
    page.threads.push(thread);
  } else if (kind === 'link') {
    const pending = prototype && await pendingLink(tabId, prototype, index);
    if (!pending || pending.thread.id !== threadId) throw new Error('关联已结束，请从原批注重新开始。');
    if (page.threads.some(item => item.id === threadId)) throw new Error('本页已有这条批注，可直接重新选位置。');
    thread = linkThread(pending.source, page, pending.thread, record);
    extra[pageKey(pending.source.id)] = storedPage(pending.source);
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
      const colorOnly = agentId && message.pinColor !== undefined && message.body === undefined && !message.images?.length;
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

async function handlePopup(message, index) {
  if (message.type === 'export') return exportBackup(await store.get(null));
  if (message.type === 'import') {
    if (index.routes.length) throw new Error('为避免覆盖已有批注，请在还没有保存页面的浏览器配置中导入。');
    if (!message.resource.startsWith('blob:' + chrome.runtime.getURL(''))) throw new Error('请选择本机的备份文件。');
    const backup = await (await fetch(message.resource)).json();
    const records = restoreBackup(backup);
    await store.set(records);
    return records.registry.routes.length;
  }
  const url = pageUrl(message.url, true);
  const prototype = prototypeAt(index, url);
  const route = index.routes.find(item => item.url === url);
  if (message.type === 'setup') return {
    projects: index.projects,
    routes: index.routes.filter(item => !prototypeAt(index, item.url)),
    route: route ?? null,
    prototype: prototype ?? null
  };
  if (!url) throw new Error('请打开一个 HTTP 或 HTTPS 网页。');
  if (message.type === 'track-prototype') {
    if (prototype) return;
    const scope = webAddress(message.scope?.trim());
    if (!scope || scope.hash || !inPrototype(scope.href, url)) {
      throw new Error('范围必须在同一个网站，并包含当前页面。请去掉网址里的 # 和后面的内容。');
    }
    if (index.prototypes?.some(item => scopesOverlap(item.scope, scope.href))) {
      throw new Error('这个范围和已启用的原型有重叠，请缩小范围。');
    }
    const title = message.title?.trim();
    if (!title) throw new Error('请输入原型名称。');
    const projectId = route?.projectId ?? chooseProject(index, message).id;
    index.prototypes ??= [];
    index.prototypes.push({ id: crypto.randomUUID(), scope: scope.href, title, projectId });
    // A single page at the exact entry keeps its existing id and snapshots.
    if (!route) {
      await addRoute(index, { url, title, projectId });
    } else {
      await store.set({ registry: index });
    }
    return;
  }
  if (message.type === 'update-page') {
    if (!route || route.id !== message.pageId) throw new Error('当前页面的链接已变更，请重新打开设置。');
    const title = message.title?.trim();
    if (!title) throw new Error('请输入页面名称。');
    route.title = title;
    route.projectId = chooseProject(index, message).id;
    await store.set({ registry: index });
    return { route, ...pageLabels(route, index) };
  }
  if (message.type === 'track') {
    if (route || prototype) return;
    const title = message.title?.trim();
    const previous = message.previousId ? index.routes.find(item => item.id === message.previousId) : null;
    if (message.previousId && !previous) throw new Error('找不到选中的旧页面。');
    if (previous && prototypeAt(index, previous.url)) throw new Error('原型范围内的页面不能单独更换链接。');
    if (!previous && !title) throw new Error('请输入页面名称。');
    const project = previous ? null : chooseProject(index, message);
    if (previous) {
      const oldUrl = previous.url;
      previous.url = url;
      await store.set({ registry: index });
      const tabs = await chrome.tabs.query({ url: sitePattern(oldUrl) });
      for (const tab of tabs) {
        if (pageUrl(tab.url, true) === oldUrl) {
          void chrome.tabs.sendMessage(tab.id, { type: 'workspace:removed', url: oldUrl }).catch(() => {});
        }
      }
    } else {
      await addRoute(index, { url, title, projectId: project.id });
    }
    return;
  }
  throw new Error('未知扩展操作。');
}
