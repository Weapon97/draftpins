import { attachmentKey } from './capture.js';
import { allGroups, inGroup, memoKey, removeMembership, setDocumentRole } from './groups.js';
import { discussionKey } from './linked-threads.js';
import { imageIds } from './message-images.js';
import { contentRevision, pageKey, personalProject } from './model.js';

// Only the extension supplies a confirmation. The Agent can delete empty groups only.
export async function deleteGroup(index, group, store, confirmation) {
  const { id, name } = group;
  if (id === personalProject.id) throw new Error('不能删除「未分组」。');
  const members = index.routes.filter(route => inGroup(route, id));
  if (!confirmation && members.length) throw new Error('只能删除空分组，请先移出组内页面。');
  const confirmed = new Set(confirmation?.pageIds);
  if (members.length !== confirmed.size || members.some(route => !confirmed.has(route.id))) {
    throw new Error('组内页面已变化，请重新打开分组后再确认。');
  }

  // Detached pages keep restorable records. Include them in both the warning and deletion.
  const routes = index.routes.filter(route => allGroups(route).includes(id));
  const memoKeys = [memoKey('group', id, id), ...routes.map(route => memoKey('page', route.id, id))];
  const saved = await store.get([...memoKeys, ...routes.map(route => pageKey(route.id))]);
  const draftKeys = memoKeys.flatMap(key => ['new', ...(saved[key] ?? []).map(memo => memo.id)]
    .map(memoId => 'draft:' + key + ':' + memoId));
  const discussions = new Set();
  const comments = new Set();
  const remove = new Set();
  const deletedThreads = new Map();
  function removeImages(entries) {
    for (const image of imageIds(entries)) remove.add(attachmentKey(image));
  }
  const changes = { registry: index };
  const history = [];
  let reviews = 0;
  for (const route of routes) {
    const key = pageKey(route.id);
    const page = saved[key];
    const threads = page.threads.filter(thread => thread.groupId === id);
    for (const thread of threads) {
      comments.add(thread.id);
      if (thread.attachmentId) remove.add(attachmentKey(thread.attachmentId));
      if (thread.positions) discussions.add(discussionKey(thread.id));
      else removeImages(thread.records);
    }
    if (threads.length) {
      history.push([route.id, threads]);
      deletedThreads.set(route.id, threads.map(thread => thread.id));
      page.threads = page.threads.filter(thread => thread.groupId !== id);
      changes[key] = page;
    }
    for (const visit of page.visits) {
      if (visit.pendingReviewIds && threads.length) {
        visit.pendingReviewIds = visit.pendingReviewIds.filter(item => !comments.has(item));
        if (!visit.pendingReviewIds.length) delete visit.pendingReviewIds;
      }
      const entries = visit.reviews?.[id];
      if (!entries) continue;
      if (entries.length) history.push([route.id, visit.at, entries]);
      reviews += entries.length;
      delete visit.reviews[id];
      changes[key] = page;
    }
  }

  const extra = await store.get([...discussions, ...draftKeys.flatMap(key => [key, 'images:' + key])]);
  const memos = memoKeys.flatMap(key => saved[key] ?? []);
  for (const key of memoKeys) if (saved[key]) remove.add(key);
  for (const memo of memos) removeImages(memo.entries);
  for (const key of discussions) removeImages(extra[key].records);
  for (const key of Object.keys(extra)) remove.add(key);
  const drafts = draftKeys.filter(key => extra[key] || extra['images:' + key]?.length).length;
  const counts = { comments: comments.size, memos: memos.length, drafts, reviews };
  if (Object.values(counts).some(Boolean)) {
    if (!confirmation) throw new Error('该组仍保留批注、复查记录、备忘录或草稿，不能删除。重新加入原页面可恢复查看。');
    // A reply, edit or draft can change between clicks without changing the counts.
    // Bind consent to the affected content without sending private notes to the UI.
    const revision = await contentRevision(JSON.stringify([id, name, history, memos, extra]));
    if (revision !== confirmation.revision) {
      return { counts, revision, detached: routes.length > members.length };
    }
  }

  for (const route of routes) {
    if (inGroup(route, id)) removeMembership(index, route, id);
    else route.detachedGroupIds = route.detachedGroupIds.filter(item => item !== id);
    if (route.documentGroupIds?.includes(id)) setDocumentRole(route, id, false);
  }
  if (index.prototypes) index.prototypes = index.prototypes.filter(rule => rule.projectId !== id);
  index.projects = index.projects.filter(item => item !== group);
  // Keep shared page versions, other groups and all their attachments in place.
  await store.set(changes);
  if (remove.size) await store.remove([...remove]);
  return { deleted: true, removed: routes.map(route => route.id), deletedThreads };
}
