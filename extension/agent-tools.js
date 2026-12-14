import { pageUrl, prototypeAt, sitePattern } from './model.js';
import { memoIndex, memoScopes, memoTools, runMemo } from './memos.js';
import { isMessage } from './message-images.js';
import { captureInspection } from './capture.js';

const latest = item => item.edits?.at(-1) ?? item;
const versionOf = page => page.visits.at(-1)?.to ?? null;
const author = item => item.agentId ? 'agent' : 'user';
const batch = 30;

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
    pageId: page.id, version: versionOf(page), number: thread.number, color: thread.pinColor ?? 'blue',
    locations: thread.locations,
    location: (anchor.description || anchor.exact || '框选区域').slice(0, 180), dialog: anchor.layer?.title,
    body: first.body.slice(0, 300), imageCount: first.imageIds?.length ?? 0, author: author(first), writtenIn: first.version,
    resolved: Boolean(thread.resolution),
    status: thread.resolution ? 'resolved' : solutions.length ? 'partial' : 'open',
    resolution, solutions: solutions.map(item => ({ ...item, body: text(item.body) })),
    replies: messages.length - 1, hasScreenshot: Boolean(thread.attachmentId)
  };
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

async function matchingTabs(route, index) {
  const tabs = await chrome.tabs.query({ url: sitePattern(route.url) });
  const keepHash = Boolean(prototypeAt(index, route.url));
  return tabs.filter(tab => !tab.incognito && pageUrl(tab.url, keepHash) === route.url);
}

async function currentTab(index) {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.url || tab.incognito || tab.pendingUrl || !pageUrl(tab.url)) return null;
  return { tab, url: pageUrl(tab.url, !!prototypeAt(index, tab.url)) };
}

async function liveTarget(route, index, name, args, grant) {
  if (!grant.live) throw new Error('请在 DraftPins → Agent 协作中开启「允许查看当前页面」。');
  const current = await currentTab(index);
  if (current?.url !== route.url) throw new Error('请将已授权的原型页切到当前标签页，再调用 inspect_page。');
  const { tab } = current;
  async function send(action, options) {
    const reply = await chrome.tabs.sendMessage(tab.id, {
      ...options, type: 'workspace:agent-target', pageId: route.id, url: route.url, action
    }, { frameId: 0 }).catch(() => null);
    if (!reply || reply.error) throw new Error(reply?.error || '请刷新原型页，等待 DraftPins 加载后重试。');
    return reply;
  }
  const view = await send(name, args);
  if (name === 'inspect_page' && args.includeScreenshot) {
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
  const after = await currentTab(index);
  if (after?.tab.id !== tab.id || after.url !== route.url) throw new Error('当前标签页已切换，请重新查看。');
  return view;
}

export async function runTool(grant, name, args, index, { getPage, recordMessage, locationImage, readImage }) {
  // Resolve membership on every request: moving a page must revoke the old group's access.
  const routes = index.routes.filter(route => grant.pageId
    ? route.id === grant.pageId && route.url === grant.url : route.projectId === grant.projectId);
  if (name === 'list_projects') {
    const ids = new Set(routes.map(route => route.projectId));
    return { projects: index.projects.filter(item => ids.has(item.id)),
      memos: grant.memos ?? 'off', scope: grant.pageId ? 'page' : 'project', write: grant.write,
      screenshots: grant.photos, messageImages: grant.images === true, live: grant.live === true };
  }
  if (name === 'list_pages') {
    const result = slice(routes, args.offset);
    const current = grant.live ? await currentTab(index) : null;
    result.items = await Promise.all(result.items.map(async route => {
      const page = await getPage(route, index);
      return { pageId: route.id, title: route.title, projectId: route.projectId,
        memoScopes: memoScopes(index, route, grant), version: versionOf(page),
        comments: page.threads.length, current: current?.url === route.url };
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
  if (!route && !(name === 'search_comments' && !args.pageId)) throw new Error('页面不存在或未授权。');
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
  if (name === 'list_targets' || name === 'inspect_page') {
    const view = await liveTarget(route, index, name, args, grant);
    if (view.version !== version) throw new Error('当前标签页版本已过期，请刷新原型页。');
    return view;
  }
  const creating = ['create_comment', 'create_text_comment', 'create_area_comment'].includes(name);
  const thread = page.threads.find(item => item.number === args.number);
  if (!creating && !thread) throw new Error('找不到这条批注。');
  if (name === 'get_comment') {
    const result = visible(conversation(page, thread, args.offset));
    if (memoScopes(index, route, grant).length) {
      result.memos = (await memoIndex(index, route, grant)).filter(item => item.threadIds.includes(thread.id))
        .map(({ memoId, scope, title, revision }) => ({ memoId, scope, title, revision }));
    }
    return result;
  }
  if (name === 'get_comment_image') {
    if (!grant.images) throw new Error('请在插件的 Agent 协作中单独允许读取消息图片。');
    const item = thread.records.find(record => isMessage(record) && record.at === args.at);
    if (!item || (item.edits?.length ?? 0) !== args.revision) throw new Error('消息已变化，请重新读取对话。');
    const id = latest(item).imageIds?.[args.index - 1];
    if (!id) throw new Error('此消息没有这张图片。');
    return { data: (await readImage(id)).split(',')[1], version: latest(item).version };
  }
  if (name === 'get_screenshot') {
    if (!grant.photos) throw new Error('请在插件的 Agent 协作中单独允许读取截图。');
    const data = await locationImage(page, thread.id);
    return { data: data.split(',')[1], version: (thread.positions ?? thread.records)[0].version };
  }
  if (!grant.write) throw new Error('当前仅允许读取。请在 Agent 协作中允许写入。');
  if (!version || args.version !== version) throw new Error('页面版本已变化或尚未读取，请重新确认版本。');
  const { images, ...targetArgs } = args;
  const message = { version, body: args.body, images, threadId: thread?.id };
  if (creating) {
    const target = await liveTarget(route, index, name, targetArgs, grant);
    if (target.version !== version) throw new Error('打开的标签页与最近访问版本不一致，请刷新原型页。');
    message.kind = 'create';
    message.anchor = target.anchor;
  } else if (name === 'reply_comment') {
    message.kind = 'add';
  } else if (name === 'update_comment') {
    Object.assign(message, { kind: 'edit', at: args.at, revision: args.revision });
  } else throw new Error('未知 Agent 操作。');

  const { threadId } = await recordMessage(page, message, grant.agentId);
  const updated = page.threads.find(item => item.id === threadId);
  for (const tab of await matchingTabs(route, index)) {
    void chrome.tabs.sendMessage(tab.id, {
      type: 'workspace:agent-change', pageId: page.id, thread: updated
    }, { frameId: 0 }).catch(() => {});
  }
  return visible(summary(page, updated));
}
