import { pageKey } from './model.js';
import { readThreads } from './solutions.js';

// Only linked conversations need a separate record. Their page entries own
// the local placement history and photo, never a second copy of the messages.
export const discussionKey = id => 'discussion:' + id;

export function storedPage(page) {
  const { title, projectName, ...record } = page;
  record.threads = page.threads.map(thread => {
    if (!thread.positions) return thread;
    const { id, number, groupId, positions, attachmentId, attachmentBounds } = thread;
    return { id, number, groupId, positions, attachmentId, attachmentBounds };
  });
  return record;
}

export function expandPage(page, records, index) {
  for (const thread of readThreads(page)) {
    if (!thread.positions) continue;
    const shared = records[discussionKey(thread.id)];
    Object.assign(thread, shared, {
      locations: shared.locations.map(location => {
        const route = index.routes.find(item => item.id === location.pageId);
        return { ...location, title: route.title };
      })
    });
  }
  return page;
}

export async function threadPages(index, routes, store, groupId) {
  const pages = await store.get(routes.map(item => pageKey(item.id)));
  for (const page of Object.values(pages)) page.threads = page.threads.filter(t => t.groupId === groupId);
  const keys = Object.values(pages).flatMap(page => page.threads.filter(t => t.positions).map(t => discussionKey(t.id)));
  const shared = keys.length ? await store.get([...new Set(keys)]) : {};
  return routes.map(({ id, title, url, entryUrl }) => ({
    id, title, url, entryUrl, threads: expandPage(pages[pageKey(id)], shared, index).threads
  }));
}

export function discussion(thread) {
  const { positions, attachmentId, attachmentBounds, locations, ...shared } = thread;
  shared.locations = locations.map(({ title, ...item }) => item);
  return shared;
}

export function describePosition(page, position) {
  const { anchor, version, at } = position;
  return { pageId: page.id, title: page.title, version, at, description: anchor.description,
    layer: anchor.layer?.title };
}

export function linkThread(source, target, thread, position) {
  if (!thread.positions) {
    thread.positions = thread.records.filter(item => item.anchor)
      .map(({ anchor, at, version }) => ({ anchor, at, version }));
    thread.locations = [describePosition(source, thread.positions.at(-1))];
    thread.records = thread.records.filter(item => item.kind !== 'move').map(({ anchor, ...item }) => {
      item.pageId = source.id;
      for (const edit of item.edits ?? []) edit.pageId = source.id;
      return item;
    });
  }
  thread.locations.push(describePosition(target, position));
  const linked = { ...discussion(thread), positions: [position], locations: thread.locations };
  target.threads.push(linked);
  target.threads.sort((a, b) => a.number - b.number);
  return linked;
}

export function removePosition(page, id) {
  page.threads = page.threads.filter(thread => thread.id !== id);
  for (const visit of page.visits) {
    if (visit.pendingReviewIds) {
      visit.pendingReviewIds = visit.pendingReviewIds.filter(item => item !== id);
      if (!visit.pendingReviewIds.length) delete visit.pendingReviewIds;
    }
    if (visit.review) visit.review = visit.review.filter(item => item.id !== id);
    for (const [key, items] of Object.entries(visit.reviews ?? {})) {
      visit.reviews[key] = items.filter(item => item.id !== id);
    }
  }
}
