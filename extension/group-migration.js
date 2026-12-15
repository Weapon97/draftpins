import { pageKey, personalProject } from './model.js';
import { inGroup, joinGroup, memoKey, rememberGroup, setDocumentRole } from './groups.js';

const source = personalProject.id;
const notes = (id, groupId) => memoKey('page', id, groupId);

export async function ungroupedCounts(store, id) {
  const key = notes(id, source);
  const records = await store.get([pageKey(id), key]);
  return {
    comments: records[pageKey(id)].threads.filter(thread => thread.groupId === source).length,
    memos: records[key]?.length ?? 0
  };
}

// A visit can have completed comparisons in one group while the other has
// never opened this version. Resume just the missing comparisons on next load.
function moveReviews(page, target) {
  let count = 0;
  for (const visit of page.visits) {
    const byGroup = visit.reviews;
    if (!byGroup || (!byGroup[source] && !byGroup[target])) continue;
    const from = byGroup[source], to = byGroup[target];
    count += from?.length ?? 0;
    const merged = [...(to ?? []), ...(from ?? [])];
    if (!from || !to) {
      const missing = from ? target : source;
      const at = Date.parse(visit.at);
      const ids = page.threads.filter(thread => thread.groupId === missing &&
        Date.parse((thread.positions ?? thread.records)[0].at) <= at).map(thread => thread.id);
      if (ids.length) visit.pendingReviewIds = [...(visit.pendingReviewIds ?? []), ...ids];
    }
    byGroup[target] = merged;
    delete byGroup[source];
  }
  return count;
}

// The stable thread ID connects replies, screenshots, reviews and memo links.
// Only the owner and, when a number is reserved, the display number change.
function moveThreads(page, group) {
  const reviews = moveReviews(page, group.id);
  const renumbered = [];
  const moved = page.threads.filter(thread => thread.groupId === source);
  for (const thread of moved) {
    const number = thread.number;
    page.lastThreadNumber = Math.max(page.lastThreadNumber ?? 0, number);
    thread.groupId = group.id;
    if (number <= (group.lastThreadNumber ?? 0)) {
      thread.previousNumber = number;
      thread.number = group.lastThreadNumber + 1;
      renumbered.push({ from: number, to: thread.number });
    }
    group.lastThreadNumber = thread.number;
  }
  page.threads.sort((a, b) => a.number - b.number);
  return { comments: moved.length, reviews, renumbered };
}

// Reads and writes share the worker's serialized queue. Replace both sides in
// one storage.set, including draft images, so a failed batch never half-moves.
export async function migrateUngroupedPages(index, group, pageIds, store) {
  if (group.id === source || !Array.isArray(pageIds) || !pageIds.length || pageIds.length > 100) {
    throw new Error('请选择目标分组和 1 至 100 个未分组页面。');
  }
  const routes = [...new Set(pageIds)].map(id => {
    const route = index.routes.find(item => item.id === id);
    if (!route || !inGroup(route, source)) throw new Error('页面已不在「未分组」中，请重新核对后再迁移。');
    return route;
  });
  const records = await store.get(routes.flatMap(({ id }) => [pageKey(id), notes(id, source), notes(id, group.id)]));
  const drafts = [];
  for (const { id } of routes) {
    const from = notes(id, source), to = notes(id, group.id);
    for (const memoId of ['new', ...(records[from] ?? []).map(memo => memo.id)]) {
      for (const prefix of ['draft:', 'images:draft:']) {
        drafts.push([prefix + from + ':' + memoId, prefix + to + ':' + memoId]);
      }
    }
  }
  const pending = await store.get(drafts.flat());
  const changes = { registry: index };
  for (const [from, to] of drafts) {
    if (!pending[from]) continue;
    if (pending[to]) throw new Error('两边都有未保存的备忘录草稿。请先保存其中一份，再迁移。');
    changes[to] = pending[from];
    changes[from] = null;
  }
  const pages = routes.map(route => {
    const id = route.id;
    const page = records[pageKey(id)];
    const from = notes(id, source), to = notes(id, group.id);
    const memos = records[from] ?? [];
    if (memos.length) {
      changes[to] = [...(records[to] ?? []), ...memos];
      changes[from] = [];
    }
    joinGroup(route, group.id);
    route.groupIds = route.groupIds.filter(item => item !== source);
    if (route.documentGroupIds?.includes(source)) setDocumentRole(route, source, false);
    rememberGroup(route, group.id);
    changes[pageKey(id)] = page;
    return { pageId: id, memos: memos.length, ...moveThreads(page, group) };
  });
  await store.set(changes);
  return { groupId: group.id, name: group.name, pages };
}
