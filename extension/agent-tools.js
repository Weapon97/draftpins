import { hasUserPinColor, pageUrl, pinColors, sitePattern } from './model.js';
import { memoIndex, memoScopes, memoTools, runMemo } from './memos.js';
import { isMessage } from './message-images.js';
import { captureInspection, captureRegion, waitForCaptureSlot } from './capture.js';
import { openTab, closeTab, requireAgentTab, withVisibleTab } from './agent-tabs.js';

const latest = item => item.edits?.at(-1) ?? item;
const versionOf = page => page.visits.at(-1)?.to ?? null;
const author = item => item.agentId ? 'agent' : 'user';
const batch = 30;
const interactions = ['click_element', 'hover_element', 'scroll_page'];

function slice(items, offset = 0) {
  return { items: items.slice(offset, offset + batch), nextOffset: offset + batch < items.length ? offset + batch : null };
}

function summary(page, thread, full = false) {
  const anchor = (thread.positions ?? thread.records).findLast(item => item.anchor).anchor;
  const messages = thread.records.filter(isMessage);
  const first = latest(messages[0]);
  const solutions = thread.solutions ?? [];
  const text = value => full ? value : value.slice(0, 300);
  // Keep the original closed-thread field for clients that read a single conclusion.
  const resolution = thread.resolution && {
    ...thread.resolution, body: text(solutions.map(item => item.body).join('\n')),
    ...(solutions.length === 1 && { reply: solutions[0].reply })
  };
  return {
    pageId: page.id, version: versionOf(page), number: thread.number, color: thread.pinColor ?? pinColors[0].id,
    locations: thread.locations,
    location: (anchor.description || anchor.exact || '框选区域').slice(0, 180), dialog: anchor.layer?.title,
    body: first.body.slice(0, 300), imageCount: first.imageIds?.length ?? 0, author: author(first), writtenIn: first.version,
    resolved: Boolean(thread.resolution),
    status: thread.resolution ? 'resolved' : solutions.length ? 'partial' : 'open',
    resolution, solutions: solutions.map(item => ({ ...item, body: text(item.body) })),
    replies: messages.length - 1, hasScreenshot: Boolean(thread.attachmentId)
  };
}

function canDeleteComment(grant, thread) {
  const [first] = thread.records;
  // A move is a separate record, and linked discussions keep positions even
  // after being reduced to one page. Neither is an untouched standalone pin.
  return Boolean(grant.write && grant.agentId && first.agentId === grant.agentId &&
    first.kind === 'create' && isMessage(first) && !first.edits?.some(edit => edit.agentId !== grant.agentId) &&
    thread.records.length === 1 && !thread.positions && !hasUserPinColor(thread) &&
    !thread.resolution && !thread.solutions?.length && !thread.resolutionHistory?.length);
}

function conversation(page, thread, offset) {
  const messages = thread.records.filter(isMessage);
  const result = slice(messages, offset);
  const reviews = page.visits.flatMap(visit => {
    const review = visit.review?.find(item => item.id === thread.id);
    return review ? [{ from: visit.from, to: visit.to, at: visit.at, reason: review.reason, confirmed: !!review.confirmed }] : [];
  });
  return { ...summary(page, thread, true), resolutionHistory: thread.resolutionHistory ?? [],
    reviews, nextOffset: result.nextOffset, messages: result.items.map(item => {
    const current = latest(item);
    return { at: item.at, pageId: current.pageId, revision: item.edits?.length ?? 0, updatedAt: current.at, version: current.version,
      author: author(current), body: current.body, imageCount: current.imageIds?.length ?? 0, quote: item.quote };
  }) };
}

// Limit the browser query to the sites on this batch of authorized pages.
// A site match alone is never a page match (notably for hash-based prototypes).
async function matchingTabs(routes, tabId) {
  const byUrl = new Map(routes.map(route => [route.url, []]));
  if (!routes.length) return byUrl;
  const candidates = tabId === undefined
    ? await chrome.tabs.query({ url: [...new Set(routes.map(route => sitePattern(route.url)))] })
    : [await chrome.tabs.get(tabId).catch(() => null)];
  for (const tab of candidates) {
    if (!tab?.url || tab.incognito || tab.pendingUrl) continue;
    const url = pageUrl(tab.url, true);
    byUrl.get(url)?.push(tab);
  }
  return byUrl;
}

async function liveTabs(routes, grant, tabId) {
  const [current] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  // Grants made before background inspection was offered remain foreground-only.
  const matches = grant.background ? await matchingTabs(routes, tabId) : null;
  function select(route) {
    if (!matches) {
      if (current?.url && !current.incognito && !current.pendingUrl && (tabId === undefined || current.id === tabId) &&
          pageUrl(current.url, true) === route.url) {
        return { tab: current, tabState: 'current' };
      }
      return {};
    }
    const tabs = matches.get(route.url);
    if (!tabs.length) return { tabState: 'closed' };
    const ready = tabs.filter(tab => !tab.discarded && !tab.frozen);
    if (!ready.length) return { tabState: 'unavailable' };
    const tabIds = ready.map(tab => tab.id);
    const active = ready.find(tab => tab.id === current?.id);
    if (active) return { tab: active, tabState: 'current', tabIds };
    // Two copies may show different forms or dialogs. Don't pick one at random.
    if (ready.length > 1) return { tabState: 'multiple', tabIds };
    return { tab: ready[0], tabState: 'background', tabIds };
  }
  return new Map(routes.map(route => [route.id, select(route)]));
}

async function commentPhoto(tab, viewId, send) {
  try {
    return await withVisibleTab(tab, async () => {
      const { area, masks } = await send('prepare-photo', { viewId });
      const photo = await captureRegion(tab, area, masks);
      await send('check-photo', { viewId });
      return photo;
    });
  } catch {
    // The verified anchor remains usable without screenshot permission or a stable frame.
    return null;
  } finally {
    await send('finish-photo', { viewId }).catch(() => {});
  }
}

async function liveTarget(route, name, args, grant) {
  if (!grant.live) throw new Error('当前连接不支持查看页面。');
  const { tab, tabState } = (await liveTabs([route], grant, args.tabId)).get(route.id);
  if (!tab) {
    if (!grant.background) throw new Error('当前连接仅限前台，请切回该页。');
    if (tabState === 'multiple') throw new Error('该页面有多个后台标签页。请指定目标 tabId，或将目标页切到前台。');
    if (tabState === 'unavailable') throw new Error('浏览器已暂停或卸载该标签页，请先激活一次。');
    if (args.tabId !== undefined) throw new Error('指定标签页与该页面不匹配或尚未加载，请用 list_pages 核对 tabId 和 pageId。');
    throw new Error('请先打开该原型页，可用 open_tab 在后台打开原型链接。');
  }
  async function send(action, options) {
    const reply = await chrome.tabs.sendMessage(tab.id, {
      ...options, type: 'workspace:agent-target', pageId: route.id, url: route.url, action
    }, { frameId: 0 }).catch(() => null);
    if (!reply && interactions.includes(action)) throw new Error('交互结果未确认，请检查页面状态，不要重复操作。');
    if (!reply || reply.error) throw new Error(reply?.error || '请刷新原型页，等待 DraftPins 加载后重试。');
    return reply;
  }
  if (name === 'wait_for_element') return { tabId: tab.id, ready: send(name, args) };
  if (interactions.includes(name)) {
    if (tab.id !== args.tabId) throw new Error('请指定 open_tab 返回的 tabId。');
    await requireAgentTab(grant, tab.id);
    // A click may replace the document. Never replay it or use the result
    // as proof that the destination is still in the authorized scope.
    const result = await send(name, args);
    return { ...result, tabId: tab.id };
  }
  const wantsImage = name === 'inspect_page' && args.includeScreenshot;
  const view = await send(name, wantsImage && tabState !== 'current' ? { ...args, includeScreenshot: false } : args);
  if (wantsImage && !view.masks) {
    view.screenshotError = '已读取后台页面结构，可直接批注。仅获取实时截图时需要切到前台。';
  } else if (wantsImage) {
    try {
      Object.assign(view, await captureInspection(tab, view));
    } catch (error) {
      view.screenshotError = error.message.includes('没有截图权限')
        ? '本次只有页面结构。请在当前标签页点一次浏览器工具栏里的 DraftPins，再调用 inspect_page。'
        : '未取得截图，仅返回页面结构。请稍后再调用 inspect_page。';
    } finally {
      delete view.masks;
      await send('finish', { viewId: view.viewId });
    }
  }
  const after = (await liveTabs([route], grant, args.tabId)).get(route.id);
  if (after.tab?.id !== tab.id || after.tabState !== tabState) throw new Error('标签页已切换，请重新查看。');
  if (view.anchor) view.photo = await commentPhoto(tab, view.viewId, send);
  return { ...view, tabState, tabId: tab.id };
}

export async function runTool(grant, name, args, index, { getPage, recordMessage, deleteThread, locationImage, readImage }) {
  if (name === 'open_tab') return openTab(grant, args.url);
  if (name === 'close_tab') return closeTab(grant, args.tabId);
  // Resolve membership on every request: moving a page must revoke the old group's access.
  const routes = grant.all ? index.routes : index.routes.filter(route => grant.pageId
    ? route.id === grant.pageId && route.url === grant.url : route.projectId === grant.projectId);
  if (name === 'list_projects') {
    const ids = new Set(routes.map(route => route.projectId));
    return { projects: grant.all ? index.projects : index.projects.filter(item => ids.has(item.id)),
      memos: grant.memos ?? 'off', deleteOwnMemos: grant.deleteOwnMemos === true,
      deleteOwnComments: Boolean(grant.write && grant.agentId), commentColors: pinColors.map(item => item.id),
      scope: grant.all ? 'all' : grant.pageId ? 'page' : 'project', write: grant.write,
      background: grant.background === true, tabs: true, interactions: Boolean(grant.live && grant.background && grant.write),
      screenshots: grant.photos, messageImages: grant.images === true, live: grant.live === true };
  }
  if (name === 'list_pages') {
    const specific = args.tabId !== undefined;
    if (specific && !grant.live) throw new Error('当前连接不支持查看页面。');
    const result = specific ? { items: routes, nextOffset: null } : slice(routes, args.offset);
    const tabs = grant.live ? await liveTabs(result.items, grant, args.tabId) : null;
    if (specific) result.items = routes.filter(route => {
      const state = tabs.get(route.id).tabState;
      return state && state !== 'closed';
    });
    result.items = await Promise.all(result.items.map(async route => {
      const page = await getPage(route, index);
      const { tabState, tabIds } = tabs?.get(route.id) ?? {};
      return { pageId: route.id, title: route.title, projectId: route.projectId,
        memoScopes: memoScopes(index, route, grant), version: versionOf(page),
        comments: page.threads.length, current: tabState === 'current', tabState, tabIds };
    }));
    return result;
  }
  const allowed = new Set(routes.map(route => route.id));
  function visible(result) {
    if (!result.locations) return result;
    result.locations = result.locations.filter(location => allowed.has(location.pageId));
    // The conversation is shared, but a grant for one location doesn't grant
    // access to other page identities, titles, anchors or attachments.
    function stamp(item) {
      if (!item || !item.pageId || allowed.has(item.pageId)) return item;
      const { pageId, ...rest } = item;
      return rest;
    }
    result.resolution = stamp(result.resolution);
    result.solutions = result.solutions.map(stamp);
    if (result.messages) result.messages = result.messages.map(stamp);
    if (result.resolutionHistory) result.resolutionHistory = result.resolutionHistory.map(entry => ({
      ...stamp(entry), reopened: stamp(entry.reopened), withdrawn: stamp(entry.withdrawn)
    }));
    return result;
  }
  const route = routes.find(item => item.id === args.pageId);
  if (!route && !(name === 'search_comments' && !args.pageId)) throw new Error('页面未加入 DraftPins，请用 list_pages 核对页面。');
  if (memoTools.includes(name)) return runMemo(index, route, name, args, { readImage, grant });
  if (name === 'list_comments' || name === 'search_comments') {
    const query = args.query?.toLowerCase();
    const rows = [], seen = new Set();
    const offset = args.offset ?? 0;
    for (const source of route ? [route] : routes) {
      const page = await getPage(source, index);
      for (const thread of page.threads) {
        if (seen.has(thread.id)) continue;
        const row = visible(summary(page, thread));
        if (query) {
          const hit = [...(thread.solutions ?? []), ...thread.records.map(latest), ...(thread.resolutionHistory ?? [])]
            .find(item => item?.body?.toLowerCase().includes(query));
          if (!hit && !row.location.toLowerCase().includes(query) && query !== '#' + thread.number) continue;
          if (hit) row.match = hit.body.slice(0, 300);
        }
        seen.add(thread.id);
        rows.push(row);
        if (rows.length > offset + batch) return slice(rows, offset);
      }
    }
    return slice(rows, offset);
  }
  const page = await getPage(route, index);
  const version = versionOf(page);
  if (name === 'get_versions') return {
    version, versions: page.versions.map(({ number, firstSeenAt }) => ({ number, firstSeenAt })),
    visits: page.visits.map(({ at, from, to, kind }) => ({ at, from, to, kind }))
  };
  if (name === 'wait_for_element') return liveTarget(route, name, args, grant);
  if (interactions.includes(name)) {
    if (!grant.write) throw new Error('只读模式不允许操作网页。');
    if (!version || args.version !== version) throw new Error('页面版本已变化，请重新查看。');
    return liveTarget(route, name, args, grant);
  }
  if (name === 'list_targets' || name === 'inspect_page' || name === 'find_element') {
    const view = await liveTarget(route, name, args, grant);
    if (view.version !== version) throw new Error('目标标签页版本已过期，请刷新原型页。');
    return view;
  }
  const creating = ['create_comment', 'create_text_comment', 'create_area_comment'].includes(name);
  const thread = page.threads.find(item => item.number === args.number);
  if (!creating && !thread) throw new Error('找不到这条批注。');
  if (name === 'get_comment') {
    const result = visible(conversation(page, thread, args.offset));
    result.canDelete = canDeleteComment(grant, thread);
    if (memoScopes(index, route, grant).length) {
      result.memos = (await memoIndex(index, route, grant)).filter(item => item.threadIds.includes(thread.id))
        .map(({ memoId, scope, title, revision }) => ({ memoId, scope, title, revision }));
    }
    return result;
  }
  if (name === 'get_comment_image') {
    if (!grant.images) throw new Error('当前连接不支持读取消息图片。');
    const item = thread.records.find(record => isMessage(record) && record.at === args.at);
    if (!item || (item.edits?.length ?? 0) !== args.revision) throw new Error('消息已变化，请重新读取对话。');
    const id = latest(item).imageIds?.[args.index - 1];
    if (!id) throw new Error('此消息没有这张图片。');
    return { data: (await readImage(id)).split(',')[1], version: latest(item).version };
  }
  if (name === 'get_screenshot') {
    if (!grant.photos) throw new Error('当前连接不支持读取截图。');
    const data = await locationImage(page, thread.id);
    return { data: data.split(',')[1], version: (thread.positions ?? thread.records)[0].version };
  }
  if (!grant.write) throw new Error('当前仅允许读取。');
  if (!version || args.version !== version) throw new Error('页面版本已变化或尚未读取，请重新确认版本。');
  if (name === 'delete_comment') {
    if (!canDeleteComment(grant, thread)) {
      throw new Error('只能删除由 Agent 创建、未经用户修改、无回复、无跨页关联和解决记录的批注。');
    }
    const [first] = thread.records;
    if (first.at !== args.at || (first.edits?.length ?? 0) !== args.revision) {
      throw new Error('批注已变化，请用 get_comment 重新核对。');
    }
    await deleteThread(page, thread);
    return { pageId: page.id, number: thread.number, deleted: true };
  }
  const { images, color, ...targetArgs } = args;
  const message = { version, body: args.body, images, threadId: thread?.id };
  if (creating) {
    // Wait before resolving the target so a quota delay cannot leave a stale
    // selection or keep a background tab in front of the user.
    await waitForCaptureSlot();
    const target = await liveTarget(route, name, targetArgs, grant);
    if (target.version !== version) throw new Error('打开的标签页与最近访问版本不一致，请刷新原型页。');
    message.kind = 'create';
    message.pinColor = color;
    message.anchor = target.anchor;
    message.image = target.photo?.data;
    message.attachmentBounds = target.photo?.bounds;
  } else if (name === 'reply_comment') {
    message.kind = 'add';
  } else if (name === 'update_comment') {
    Object.assign(message, { kind: 'edit', at: args.at, revision: args.revision, pinColor: color });
  } else throw new Error('未知 Agent 操作。');

  const { threadId } = await recordMessage(page, message, grant.agentId);
  const updated = page.threads.find(item => item.id === threadId);
  for (const tab of (await matchingTabs([route])).get(route.url)) {
    void chrome.tabs.sendMessage(tab.id, {
      type: 'workspace:agent-change', pageId: page.id, thread: updated
    }, { frameId: 0 }).catch(() => {});
  }
  return visible(summary(page, updated));
}
