import { blankPage, blankRegistry, inPrototype, observe, pageKey, pageUrl, personalProject, pinColors,
  prototypeAt, scopesOverlap, sitePattern, snapshotKey, webAddress, workspaceFiles } from './model.js';
import { agentLink } from './agent-link.js';
import { runTool } from './agent-tools.js';
import { readThreads, updateSolutions } from './solutions.js';
import { attachmentKey, captureRegion, maxImageBytes } from './capture.js';

const store = chrome.storage.local;
let pending = Promise.resolve();
chrome.runtime.onInstalled.addListener(() => {
  pending = pending.then(async () => {
    await store.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
    // Updating an unpacked extension can clear its dynamic script registrations.
    const index = await registry();
    await restoreSiteScripts(index);
  }).catch(error => console.error('DraftPins:', error));
});

// Keep cross-tab version allocation and appends in a single write order.
function enqueue(work) {
  const job = pending.then(work);
  pending = job.catch(() => {});
  return job;
}

const manageAgent = agentLink(enqueue, async (grant, name, args) =>
  runTool(grant, name, args, await registry(), { getPage, recordMessage, locationImage }));

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const job = enqueue(() => dispatch(message, sender));
  job.then(data => respond({ data }), error => respond({ error: error.message }));
  return true;
});

async function registry() {
  return (await store.get('registry')).registry ?? blankRegistry();
}

function trackedSites(index) {
  return [...new Set([...index.routes.map(route => sitePattern(route.url)),
    ...(index.prototypes ?? []).map(prototype => sitePattern(prototype.scope))])];
}

async function restoreSiteScripts(index) {
  for (const match of trackedSites(index)) {
    if (await chrome.permissions.contains({ origins: [match] })) await enableSite(match);
  }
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
  return { ...page, threads: readThreads(page), ...pageLabels(route, index) };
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
  const { title, projectName, prototypeId, prototypeName, ...record } = page;
  await store.set({ [pageKey(record.id)]: record, ...extra });
}

async function enableSite(match) {
  const scripts = await chrome.scripting.getRegisteredContentScripts();
  const existing = scripts.find(script => script.matches.includes(match));
  if (existing && existing.js.join(',') !== workspaceFiles.join(',')) {
    await chrome.scripting.updateContentScripts([{ id: existing.id, js: workspaceFiles }]);
  } else if (!existing) {
    await chrome.scripting.registerContentScripts([{
      id: crypto.randomUUID(), matches: [match], js: workspaceFiles, runAt: 'document_idle'
    }]);
  }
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
    if (message.type.startsWith('agent-')) return manageAgent(message, index);
    if (message.type === 'tracked-sites') return trackedSites(index);
    if (message.type === 'restore-site-scripts') return restoreSiteScripts(index);
    return handlePopup(message, index);
  }
  if (!sender.tab || sender.frameId !== 0) throw new Error('无法确认当前页面。');
  // The frame's original document URL may survive History API navigation.
  const address = pageUrl(sender.tab.url, true);
  const prototype = prototypeAt(index, address);
  const url = pageUrl(address, Boolean(prototype));
  if (!url || pageUrl(message.url, Boolean(prototype)) !== url) throw new Error('页面地址已切换，请重试。');
  let route = index.routes.find(item => item.url === url);
  if (message.type === 'page') {
    const sourceUrl = prototype && inPrototype(prototype.scope, message.documentUrl)
      ? pageUrl(message.documentUrl)
      : pageUrl(url);
    const entryUrl = sourceUrl !== pageUrl(url) ? sourceUrl : undefined;
    if (!route && prototype) {
      route = await addRoute(index, { url, title: routeTitle(url, prototype), projectId: prototype.projectId, entryUrl });
    } else if (route && prototype && route.entryUrl !== entryUrl) {
      if (entryUrl) route.entryUrl = entryUrl;
      else delete route.entryUrl;
      await store.set({ registry: index });
    }
    if (!route) return null;
    return { ...await getPage(route, index), sourceUrl, pinColors };
  }
  if (!route || route.id !== message.pageId) throw new Error('页面链接已变更，请重新打开 DraftPins。');
  if (message.type === 'prototype-threads') {
    if (!prototype) throw new Error('当前页没有启用整个原型。');
    const routes = index.routes.filter(item => inPrototype(prototype.scope, item.url));
    const pages = await store.get(routes.map(item => pageKey(item.id)));
    return routes.map(({ id, title, url, entryUrl }) => ({
      id, title, url, entryUrl, threads: readThreads(pages[pageKey(id)])
    }));
  }
  if (message.type === 'visit-result' || message.type === 'result-image') {
    const target = index.routes.find(item => item.id === message.targetId);
    if (!target || !prototype || !inPrototype(prototype.scope, target.url)) throw new Error('此页面不在当前原型内。');
    if (message.type === 'result-image') return locationImage(await getPage(target, index), message.threadId);
    const tabs = await chrome.tabs.query({ url: sitePattern(target.url), windowId: sender.tab.windowId });
    const open = tabs.find(tab => pageUrl(tab.url, true) === target.url);
    if (open) await chrome.tabs.update(open.id, { active: true });
    else await chrome.tabs.create({ url: target.entryUrl || target.url, windowId: sender.tab.windowId });
    return;
  }
  if (message.type === 'capture-region') return captureRegion(sender.tab, message.area);
  const page = await getPage(route, index);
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
    const position = page.threads.findIndex(thread => thread.id === message.threadId);
    if (position === -1) throw new Error('这条批注已不存在。');
    const thread = page.threads[position];
    let removeThread = message.type === 'delete-thread';
    if (!removeThread) {
      // Records predate message IDs. Reject ambiguous or stale confirmations.
      const messages = thread.records.filter(item => item.body);
      const matches = messages.filter(item => item.at === message.at);
      if (matches.length !== 1 || (matches[0].edits?.length ?? 0) !== message.revision ||
          (messages.length === 1) !== message.last) {
        throw new Error('对话已变化，请刷新页面后重新确认。');
      }
      const [item] = matches;
      removeThread = messages.length === 1;
      if (item === thread.records[0]) {
        // The initial anchor, version and timestamp also describe the original attachment.
        delete item.body;
        delete item.edits;
      } else {
        thread.records.splice(thread.records.indexOf(item), 1);
      }
    }
    if (removeThread) {
      page.lastThreadNumber = Math.max(page.lastThreadNumber ?? 0, page.threads.at(-1).number);
      page.threads.splice(position, 1);
      for (const visit of page.visits) {
        if (visit.review) visit.review = visit.review.filter(item => item.id !== thread.id);
      }
    }
    await savePage(page);
    if (removeThread && thread.attachmentId) await store.remove(attachmentKey(thread.attachmentId));
    for (const tab of await chrome.tabs.query({ url: sitePattern(url) })) {
      if (tab.id !== sender.tab.id) void chrome.tabs.sendMessage(tab.id, {
        type: removeThread ? 'workspace:thread-deleted' : 'workspace:message-deleted',
        pageId: page.id, threadId: thread.id
      }).catch(() => {});
    }
    return removeThread ? null : thread;
  }
  if (message.type === 'location-image') return locationImage(page, message.threadId);
  if (message.type === 'set-pin-color') {
    const thread = page.threads.find(item => item.id === message.threadId);
    if (!thread) throw new Error('找不到这条批注。');
    const color = pinColors.find(item => item.id === message.pinColor);
    if (!color) throw new Error('请选择一种标注颜色。');
    if (color === pinColors[0]) delete thread.pinColor;
    else thread.pinColor = color.id;
    await savePage(page);
    return color.id;
  }
  if (message.type === 'observe') {
    const { source } = message;
    if (typeof source !== 'string' || !source.trim()) throw new Error('没有取得可保存的 HTML。');
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
    const digest = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
    const result = observe(page, digest, new Date().toISOString());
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
    updateSolutions(thread, message);
    await savePage(page);
    for (const tab of await chrome.tabs.query({ url: sitePattern(url) })) {
      if (tab.id !== sender.tab.id) void chrome.tabs.sendMessage(tab.id, {
        type: 'workspace:resolution-changed', pageId: page.id, threadId: thread.id
      }).catch(() => {});
    }
    return thread;
  }
  if (message.type === 'record') return recordMessage(page, message);
  throw new Error('未知页面操作。');
}

async function recordMessage(page, message, agentId) {
  const { kind, body, anchor, threadId } = message;
  if (!['create', 'add', 'correct', 'verify', 'move', 'edit'].includes(kind)) throw new Error('无法保存这条批注。');
  if (kind !== 'move' && (typeof body !== 'string' || !body.trim() || body.length > 10000)) {
    throw new Error('请输入 1–10000 字的批注。');
  }
  if (['create', 'move'].includes(kind) && !['element', 'quote', 'area'].includes(anchor?.kind)) {
    throw new Error('请先选择页面上的位置。');
  }
  const at = new Date().toISOString();
  const record = { kind, at, version: message.version };
  if (agentId) record.agentId = agentId;
  if (kind !== 'move') record.body = body.trim();
  if (anchor) record.anchor = anchor;
  let thread;
  if (kind === 'create') {
    const number = Math.max(page.lastThreadNumber ?? 0, page.threads.at(-1)?.number ?? 0) + 1;
    thread = { id: crypto.randomUUID(), number, records: [record] };
    page.threads.push(thread);
  } else {
    thread = page.threads.find(item => item.id === threadId);
    if (!thread) throw new Error('找不到这条批注。');
    if (kind === 'edit') {
      const first = thread.records.find(item => item.body);
      if (first.at !== message.at || (first.edits?.length ?? 0) !== message.revision) {
        throw new Error('这条批注已在其他标签页修改。请复制草稿，刷新后再试。');
      }
      if (agentId && (first.edits?.at(-1) ?? first).agentId !== agentId) {
        throw new Error('只能修改自己写下、未经他人改写的首条批注。');
      }
      (first.edits ??= []).push({ at, version: message.version, body: record.body, ...(agentId && { agentId }) });
    } else {
      if (kind === 'add' && message.quote) {
        const { at, revision } = message.quote;
        const sources = thread.records.filter(item => item.body && item.at === at);
        if (sources.length !== 1 || !Number.isInteger(revision) || revision < 0 ||
            revision > (sources[0].edits?.length ?? 0)) {
          throw new Error('引用的消息已失效，请取消引用后再发送。');
        }
        record.quote = { at, revision };
      }
      thread.records.push(record);
    }
  }
  const attachments = {};
  if (kind === 'create' && message.image) {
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
    attachments[attachmentKey(thread.attachmentId)] = data;
  }
  await savePage(page, attachments);
  return { page, threadId: thread.id };
}

async function locationImage(page, threadId) {
  const thread = page.threads.find(item => item.id === threadId);
  if (!thread?.attachmentId) throw new Error('这条批注没有位置截图。');
  const key = attachmentKey(thread.attachmentId);
  const image = (await store.get(key))[key];
  if (!image) throw new Error('未找到本机的位置截图。');
  return image;
}

async function handlePopup(message, index) {
  if (message.type === 'export') {
    const { registry: _, ...records } = await store.get(null);
    return {
      format: 'prototype-notes', schemaVersion: 1, exportedAt: new Date().toISOString(),
      projects: index.projects,
      attachments: Object.fromEntries(Object.entries(records)
        .filter(([key]) => key.startsWith('attachment:')).map(([key, data]) => [key.slice('attachment:'.length), data])),
      ...(index.prototypes?.length && { prototypes: index.prototypes }),
      pages: index.routes.map(route => {
        const page = records[pageKey(route.id)];
        return {
          ...route, ...page, threads: readThreads(page),
          versions: page.versions.map(item => ({ ...item, html: records[snapshotKey(page.id, item.number)] }))
        };
      })
    };
  }
  const address = pageUrl(message.url, true);
  const prototype = prototypeAt(index, address);
  const url = pageUrl(address, Boolean(prototype));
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
    if (!scope || scope.hash || !inPrototype(scope.href, address)) {
      throw new Error('范围必须在同一个网站，并包含当前页面。请去掉网址里的 # 和后面的内容。');
    }
    if (index.prototypes?.some(item => scopesOverlap(item.scope, scope.href))) {
      throw new Error('这个范围和已启用的原型有重叠，请缩小范围。');
    }
    const title = message.title?.trim();
    if (!title) throw new Error('请输入原型名称。');
    const projectId = route?.projectId ?? chooseProject(index, message).id;
    await enableSite(sitePattern(url));
    index.prototypes ??= [];
    index.prototypes.push({ id: crypto.randomUUID(), scope: scope.href, title, projectId });
    // A single page at the exact entry keeps its existing id and snapshots.
    const key = pageUrl(address, true);
    if (!index.routes.some(item => item.url === key)) {
      await addRoute(index, { url: key, title, projectId });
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
    await enableSite(sitePattern(url));
    if (previous) {
      const oldUrl = previous.url;
      previous.url = url;
      await store.set({ registry: index });
      const tabs = await chrome.tabs.query({ url: sitePattern(oldUrl) });
      for (const tab of tabs) {
        if (pageUrl(tab.url) === oldUrl) {
          void chrome.tabs.sendMessage(tab.id, { type: 'workspace:removed', url: oldUrl }).catch(() => {});
        }
      }
    } else {
      await addRoute(index, { url, title, projectId: project.id });
    }
    return;
  }
  if (message.type === 'enable' && (route || prototype)) return enableSite(sitePattern(url));
  throw new Error('未知扩展操作。');
}
