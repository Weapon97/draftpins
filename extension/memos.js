import { inPrototype, prototypeAt, sitePattern } from './model.js';
import { threadPages } from './linked-threads.js';
import { attachmentKey } from './capture.js';
import { imageIds, isMessage, prepareImages } from './message-images.js';

export const memoKey = (scope, id) => 'memos:' + scope + ':' + id;
export const memoTools = ['list_memos', 'get_memo', 'get_memo_image', 'create_memo', 'update_memo', 'delete_memo'];

export function memoScopes(index, route, grant) {
  if (grant && !['read', 'write', 'delete'].includes(grant.memos)) return [];
  const scopes = ['page'];
  const prototype = prototypeAt(index, route.url);
  // A project grant must cover the entire prototype, including future pages.
  if (prototype && (!grant || grant.all || (!grant.pageId && prototype.projectId === grant.projectId &&
    index.routes.every(item => item.projectId === grant.projectId || !inPrototype(prototype.scope, item.url))))) {
    scopes.push('prototype');
  }
  return scopes;
}

export function validMemoEntry(entry) {
  return typeof entry.title === 'string' && entry.title.length <= 120 &&
    typeof entry.body === 'string' && entry.body.length <= 10000 &&
    typeof entry.pinned === 'boolean' && Array.isArray(entry.threadIds) && Array.isArray(entry.imageIds) &&
    entry.imageIds.length <= 9 && Boolean(entry.body.trim() || entry.title.trim() || entry.imageIds.length);
}

const byPriority = (a, b) => b.pinned - a.pinned || b.at.localeCompare(a.at);

function latest({ id, entries }, scope) {
  return { memoId: id, scope, revision: entries.length, ...entries.at(-1) };
}

// Placement belongs to the page, not to a content revision. A shared memo can
// be stuck in different places (or left in the drawer) on different pages.
export function stickyPlacement({ pageId, x, y, scroll, color = 'yellow', collapsed = false, hidden = false }) {
  const placed = x !== undefined || y !== undefined;
  if ((placed && !(Number.isFinite(x) && Number.isFinite(y))) ||
    !['yellow', 'green', 'blue', 'pink'].includes(color) ||
    typeof collapsed !== 'boolean' || typeof hidden !== 'boolean') throw new Error('便签位置或样式无效。');
  const spot = { pageId, ...(placed && { x, y }), color, collapsed, hidden };
  if (scroll != null) {
    if (!placed || typeof scroll.selector !== 'string' || !scroll.selector ||
      !Number.isFinite(scroll.x) || !Number.isFinite(scroll.y)) throw new Error('便签的滚动位置无效。');
    spot.scroll = { selector: scroll.selector, x: scroll.x, y: scroll.y };
  }
  return spot;
}

function place(memo, pageId, patch) {
  const placements = memo.placements ??= [];
  const at = placements.findIndex(position => position.pageId === pageId);
  const position = stickyPlacement({ ...placements[at], ...patch, pageId });
  if (at < 0) placements.push(position);
  else placements[at] = position;
}

export async function memoIndex(index, route, grant) {
  const scopes = memoScopes(index, route, grant);
  if (!scopes.length) return [];
  const keys = scopes.map(scope => memoKey(scope, scope === 'page' ? route.id : prototypeAt(index, route.url).id));
  const saved = await chrome.storage.local.get(keys);
  return keys.flatMap((key, i) => (saved[key] ?? []).map(item => {
    const row = latest(item, scopes[i]);
    if (!grant) {
      row.sticky = item.placements?.find(pos => pos.pageId === route.id) ??
        stickyPlacement({ pageId: route.id, hidden: row.scope === 'prototype' });
      row.createdAt = item.entries[0].at;
    }
    return row;
  })).sort(byPriority);
}

async function notify(route, scope, ownerId, tabId) {
  for (const tab of await chrome.tabs.query({ url: sitePattern(route.url) })) {
    if (tab.id !== tabId && !tab.incognito) void chrome.tabs.sendMessage(tab.id, {
      type: 'workspace:memos', scope, ownerId
    }, { frameId: 0 }).catch(() => {});
  }
}

// Shared write boundary for workspace and Agent. Links use stable IDs, never display numbers.
export async function runMemo(index, route, name, args, { readImage, grant, tabId }) {
  const store = chrome.storage.local;
  const { scope = 'page', memoId, revision } = args;
  if (!memoScopes(index, route, grant).includes(scope)) throw new Error('该页面不支持此备忘录范围，请检查 list_pages 返回的 memoScopes。');
  if (grant) {
    if (!memoTools.includes(name)) throw new Error('未知备忘录操作。');
    if (['create_memo', 'update_memo'].includes(name) && grant.memos === 'read') throw new Error('备忘录仅允许读取。');
  }
  const prototype = scope === 'prototype' && prototypeAt(index, route.url);
  const ownerId = prototype ? prototype.id : route.id;
  const key = memoKey(scope, ownerId);
  const draftKey = 'draft:' + key + ':' + (memoId ?? 'new');
  // Text edits should never resend or rewrite megabytes of pending images.
  const draftImages = 'images:' + draftKey;
  if (name === 'draft') {
    if (args.draft === null) return store.remove([draftKey, draftImages]);
    if (args.draft) {
      const update = { [draftKey]: args.draft };
      if (args.images) update[draftImages] = args.images;
      return store.set(update);
    }
    const saved = await store.get([draftKey, draftImages]);
    return saved[draftKey] && { ...saved[draftKey], images: saved[draftImages] ?? [] };
  }

  let options;
  async function comments() {
    if (options) return options;
    options = new Map();
    const routes = [route];
    if (prototype) routes.push(...index.routes.filter(item => item !== route && inPrototype(prototype.scope, item.url)));
    for (const page of await threadPages(index, routes, store)) {
      for (const thread of page.threads) {
        if (options.has(thread.id)) continue;
        const first = thread.records.find(isMessage);
        const text = (first.edits?.at(-1) ?? first).body.slice(0, 80) || '图片';
        options.set(thread.id, { threadId: thread.id, number: thread.number, pageId: page.id, title: page.title, text });
      }
    }
    return options;
  }

  if (name === 'options') return [...(await comments()).values()];
  const memos = (await store.get(key))[key] ?? [];
  const memo = name === 'create_memo' ? { id: crypto.randomUUID(), entries: [] } : memos.find(item => item.id === memoId);
  if (name === 'list_memos') {
    const { offset = 0, query = '' } = args;
    const term = query.toLowerCase();
    const found = memos.map(item => latest(item, scope))
      .filter(item => (item.title + '\n' + item.body).toLowerCase().includes(term))
      .sort(byPriority);
    const items = found.slice(offset, offset + 30).map(({ imageIds, threadIds, body, ...item }) =>
      ({ ...item, body: body.slice(0, 300), imageCount: imageIds.length }));
    return { items, nextOffset: offset + items.length < found.length ? offset + items.length : null };
  }
  if (!memo) throw new Error('备忘录不存在或已被删除。');
  if (name === 'place') {
    place(memo, route.id, args.placement);
    await store.set({ [key]: memos });
    await notify(route, 'page', route.id, tabId);
    return;
  }
  const current = memo.entries.at(-1);
  const needsRevision = name === 'update_memo' || name === 'delete_memo' || (grant && name === 'get_memo_image');
  if (needsRevision && revision !== memo.entries.length) throw new Error('备忘录已变化，请重新读取。');
  if (name === 'get_memo_image') {
    if (grant && !grant.images) throw new Error('请单独允许读取消息图片。');
    const id = memo.entries[revision - 1]?.imageIds[args.index - 1];
    if (!id) throw new Error('备忘录没有这张图片。');
    const data = await readImage(id);
    return grant ? { data: data.split(',')[1], version: revision } : data;
  }
  if (name === 'delete_memo') {
    // A later Agent edit must not make a user's revision disposable.
    if (grant && grant.memos !== 'delete' &&
        (!grant.deleteOwnMemos || memo.entries.some(entry => entry.author !== 'agent'))) {
      throw new Error('Agent 只能删除由 Agent 创建且用户从未修改过的备忘录。');
    }
    await store.set({ [key]: memos.filter(item => item !== memo) });
    await store.remove([draftKey, draftImages, ...[...imageIds(memo.entries)].map(attachmentKey)]);
    await notify(route, scope, ownerId, tabId);
    return { memoId, deleted: true };
  }
  if (name === 'create_memo' || name === 'update_memo') {
    let threadIds = current?.threadIds ?? [];
    const selected = grant ? args.commentNumbers : args.threadIds;
    if (selected?.length === 0) threadIds = [];
    else if (selected !== undefined) {
      const ids = new Map([...(await comments()).values()].map(item => [grant ? item.number : item.threadId, item.threadId]));
      if (!Array.isArray(selected) || selected.some(value => !ids.has(value))) throw new Error('关联批注不存在或已移除。');
      threadIds = [...new Set(selected.map(value => ids.get(value)))];
    }
    let keepImageIds = grant ? undefined : args.keepImageIds;
    if (grant && args.keepImageIndexes) keepImageIds = args.keepImageIndexes.map(i => current?.imageIds[i - 1]);
    const extra = {};
    const entry = {
      title: (args.title ?? current?.title ?? '').trim(), body: args.body ?? current?.body ?? '',
      pinned: args.pinned ?? current?.pinned ?? false, threadIds,
      at: new Date().toISOString(), author: grant ? 'agent' : 'user',
      imageIds: await prepareImages({ images: args.images, keepImageIds }, current, extra)
    };
    if (!validMemoEntry(entry)) throw new Error('请填写标题、正文或添加图片。标题最多 120 字，正文最多 10000 字。');
    const unchanged = current && entry.title === current.title && entry.body === current.body && entry.pinned === current.pinned &&
      entry.imageIds.join() === current.imageIds.join() && entry.threadIds.join() === current.threadIds.join();
    const placement = !grant && args.placement;
    if (unchanged && !placement) throw new Error('备忘录内容没有变化。');
    if (!current) memos.push(memo);
    if ((!current && prototype) || placement) place(memo, route.id, placement || {});
    if (!unchanged) memo.entries.push(entry);
    await store.set({ [key]: memos, ...extra });
    if (!grant && args.fromEditor) await store.remove([draftKey, draftImages]);
    await notify(route, scope, ownerId, tabId);
  } else if (name !== 'get_memo') throw new Error('未知备忘录操作。');
  const result = latest(memo, scope);
  if (!grant) {
    if (name !== 'get_memo') return result;
    const linked = new Set(memo.entries.flatMap(entry => entry.threadIds));
    const links = linked.size ? [...(await comments()).values()].filter(link => linked.has(link.threadId)) : [];
    return { ...result, history: memo.entries.slice(0, -1), links };
  }
  const { imageIds: images, threadIds, ...fields } = result;
  const links = threadIds.length ? await comments() : new Map();
  return { ...fields, imageCount: images.length, commentNumbers: threadIds.filter(id => links.has(id)).map(id => links.get(id).number) };
}
