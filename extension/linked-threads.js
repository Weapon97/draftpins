import { inPrototype, pageKey } from './model.js';
import { readThreads } from './solutions.js';

// A prototype can absorb several previously independent pages. Reserve every
// number already issued, including deleted ones, before repairing collisions.
export async function numberPrototype(index, prototype, store) {
  const routes = index.routes.filter(route => inPrototype(prototype.scope, route.url));
  const pages = Object.values(await store.get(routes.map(route => pageKey(route.id))));
  let last = 0;
  for (const page of pages) {
    last = Math.max(last, page.lastThreadNumber ?? 0);
    for (const thread of page.threads) last = Math.max(last, thread.number);
  }
  const used = new Set(), changes = {};
  for (const page of pages) {
    for (const thread of page.threads) {
      if (used.has(thread.number)) {
        thread.number = ++last;
        changes[pageKey(page.id)] = page;
      }
      used.add(thread.number);
    }
  }
  prototype.lastThreadNumber = last;
  await store.set({ registry: index, ...changes });
}

// Only linked conversations need a separate record. Their page entries own
// the local placement history and photo, never a second copy of the messages.
export const discussionKey = id => 'discussion:' + id;

export function storedPage(page) {
  const { title, projectName, prototypeId, prototypeName, ...record } = page;
  record.threads = page.threads.map(thread => {
    if (!thread.positions) return thread;
    const { id, number, positions, attachmentId, attachmentBounds } = thread;
    return { id, number, positions, attachmentId, attachmentBounds };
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

export async function threadPages(index, routes, store) {
  const pages = await store.get(routes.map(item => pageKey(item.id)));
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
    if (visit.review) visit.review = visit.review.filter(item => item.id !== id);
  }
}
