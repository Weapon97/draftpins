import { pageKey, documentAddress, prototypeAt, scopesOverlap, snapshotKey, webAddress } from './model.js';
import { discussion, discussionKey, expandPage, storedPage } from './linked-threads.js';
import { attachmentKey } from './capture.js';
import { allGroups, memoKey, migrateGroups } from './groups.js';
import { stickyPlacement, validMemoEntry } from './memos.js';
import { commentFormats, imageIds, isMessage } from './message-images.js';

export function exportBackup({ registry: index = { projects: [], routes: [] }, ...records }) {
  const scopes = [
    ...index.routes.flatMap(route => allGroups(route).map(groupId => ({ scope: 'page', ownerId: route.id, groupId }))),
    ...index.projects.map(({ id }) => ({ scope: 'group', ownerId: id, groupId: id }))
  ];
  return {
    format: 'prototype-notes', schemaVersion: 2, exportedAt: new Date().toISOString(),
    projects: index.projects,
    memos: scopes.flatMap(({ scope, ownerId, groupId }) =>
      (records[memoKey(scope, ownerId, groupId)] ?? []).map(memo => ({ scope, ownerId, groupId, ...memo }))),
    attachments: Object.fromEntries(Object.entries(records)
      .filter(([key]) => key.startsWith('attachment:')).map(([key, data]) => [key.slice('attachment:'.length), data])),
    ...(index.prototypes?.length && { prototypes: index.prototypes }),
    pages: index.routes.map(({ preferredGroupId, ...route }) => {
      const page = records[pageKey(route.id)];
      return {
        ...route, ...expandPage(page, records, index),
        versions: page.versions.map(item => ({ ...item, html: records[snapshotKey(page.id, item.number)] }))
      };
    })
  };
}

function check(condition) {
  if (!condition) throw new Error('备份格式不正确或内容不完整。');
}

// Restore only the records represented by a backup, never extension preferences or Agent permissions.
export function restoreBackup(backup) {
  check(backup?.format === 'prototype-notes' && [1, 2].includes(backup.schemaVersion));
  const legacy = backup.schemaVersion === 1;
  const { projects, pages, prototypes = [], attachments = {} } = backup;
  check(Array.isArray(pages) && Array.isArray(projects) && Array.isArray(prototypes));
  check(pages.length || (!legacy && projects.length));
  const validId = id => typeof id === 'string' && /^[a-z0-9-]+$/i.test(id);
  const projectIds = new Set(projects.map(item => item.id));
  check(projectIds.size === projects.length && projects.every(item => validId(item.id) && typeof item.name === 'string'));
  const registry = { projects: structuredClone(projects), routes: [], prototypes: structuredClone(prototypes) };
  if (!legacy) registry.groupsVersion = 2;
  const numbers = new Map(), threadGroups = new Map();
  const records = { registry };
  for (const [i, prototype] of prototypes.entries()) {
    check(validId(prototype.id) && webAddress(prototype.scope) && projectIds.has(prototype.projectId));
    check(!prototypes.slice(0, i).some(other => scopesOverlap(other.scope, prototype.scope)));
  }
  const linked = new Map(), owners = new Map(), threads = new Set();
  function attachment(id, owner) {
    const data = attachments[id];
    check(validId(id) && typeof data === 'string' && data.length <= 1400000 && data.startsWith('data:image/webp;base64,'));
    check(!owners.has(id) || owners.get(id) === owner);
    owners.set(id, owner);
    records[attachmentKey(id)] = data;
  }
  for (const { url, title, projectId, groupIds, detachedGroupIds = [], documentGroupIds = [], entryUrl, ...page } of pages) {
    const { id, visits, versions } = page;
    const prototype = legacy && prototypeAt(registry, url);
    check(validId(id) && !records[pageKey(id)] && typeof title === 'string');
    const route = { id, url, title, ...(entryUrl && { entryUrl }) };
    if (legacy) {
      check(projectIds.has(projectId));
      route.projectId = projectId;
    } else {
      check(Array.isArray(groupIds) && groupIds.length && Array.isArray(detachedGroupIds));
      route.groupIds = groupIds;
      if (detachedGroupIds.length) route.detachedGroupIds = detachedGroupIds;
      const ids = allGroups(route);
      check(Array.isArray(documentGroupIds) && documentGroupIds.every(group => ids.includes(group)));
      if (documentGroupIds.length) route.documentGroupIds = documentGroupIds;
      check(ids.every(group => projectIds.has(group)) && new Set(ids).size === ids.length);
    }
    check(documentAddress(url, true) === url && url && !registry.routes.some(route => route.url === url));
    if (entryUrl) {
      check(documentAddress(entryUrl) === entryUrl && webAddress(entryUrl)?.origin === new URL(url).origin);
      if (legacy) check(prototype && prototypeAt(registry, entryUrl) === prototype);
    }
    registry.routes.push(route);
    check(Array.isArray(page.threads) && Array.isArray(visits) && Array.isArray(versions));
    page.versions = versions.map(({ html, ...version }, i) => {
      check(version.number === i + 1 && typeof html === 'string' && typeof version.digest === 'string');
      records[snapshotKey(id, version.number)] = html;
      return version;
    });
    check(visits.every(visit => versions[visit.to - 1]?.number === visit.to && Number.isFinite(Date.parse(visit.at))));
    for (const thread of page.threads) {
      check(validId(thread.id) && Number.isInteger(thread.number) && thread.number > 0);
      if (!legacy) {
        check(allGroups(route).includes(thread.groupId));
        const owner = thread.groupId === 'personal' ? 'page:' + id : thread.groupId;
        const ref = owner + ':' + thread.number;
        check(!numbers.has(ref) || numbers.get(ref) === thread.id);
        numbers.set(ref, thread.id);
        threadGroups.set(thread.id, thread.groupId);
        const counter = owner === thread.groupId ? registry.projects.find(g => g.id === owner) : page;
        counter.lastThreadNumber = Math.max(counter.lastThreadNumber ?? 0, thread.number);
      }
      check(Array.isArray(thread.records) && thread.records.some(isMessage));
      check((thread.positions ?? thread.records).some(item => ['area', 'quote', 'element'].includes(item.anchor?.kind)));
      if (thread.attachmentId) attachment(thread.attachmentId, id + ':' + thread.id);
      for (const item of thread.records) {
        for (const revision of [item, ...item.edits ?? []]) {
          check(Number.isFinite(Date.parse(revision.at)));
          if (revision.imageIds) check(Array.isArray(revision.imageIds) && revision.imageIds.length <= 9);
          if (isMessage(revision)) {
            check(revision.body.trim() || revision.imageIds?.length);
            check(revision.format === undefined || commentFormats.includes(revision.format));
          }
        }
      }
      for (const entry of [...thread.solutions ?? [], ...thread.resolutionHistory ?? []]) {
        check(entry.format === undefined || commentFormats.includes(entry.format));
      }
      for (const image of imageIds(thread.records)) attachment(image, thread.id);
      if (!thread.positions) {
        check(!threads.has(thread.id) && !thread.locations);
      } else {
        check((legacy ? prototype : thread.groupId !== 'personal') && thread.locations.some(location => location.pageId === id));
        const shared = discussion(thread);
        const key = discussionKey(thread.id);
        if (!linked.has(thread.id)) {
          check(!threads.has(thread.id));
          records[key] = shared;
          linked.set(thread.id, { prototype, pages: new Set() });
        } else check(JSON.stringify(shared) === JSON.stringify(records[key]));
        const group = linked.get(thread.id);
        check((!legacy || group.prototype === prototype) && !group.pages.has(id));
        group.pages.add(id);
      }
      threads.add(thread.id);
    }
    if (!legacy) {
      for (const visit of visits) {
        if (visit.pendingReviewIds) {
          check(Array.isArray(visit.pendingReviewIds) && visit.pendingReviewIds.every(id => {
            const thread = page.threads.find(item => item.id === id);
            const saved = thread && visit.reviews?.[thread.groupId];
            return Array.isArray(saved) && !saved.some(item => item.id === id);
          }));
        }
        for (const [group, items] of Object.entries(visit.reviews ?? {})) {
          check(allGroups(route).includes(group) && Array.isArray(items) &&
            items.every(item => page.threads.some(t => t.groupId === group && t.id === item.id)));
        }
      }
    }
    records[pageKey(id)] = storedPage(page);
  }
  for (const [id, group] of linked) {
    const { locations } = records[discussionKey(id)];
    check(locations.length === group.pages.size && locations.every(location => group.pages.delete(location.pageId)));
  }
  const memoIds = new Set();
  const memos = backup.memos ?? [];
  check(Array.isArray(memos));
  for (const { id, scope, ownerId, groupId, entries, placements } of memos) {
    check(validId(id) && !memoIds.has(id) && Array.isArray(entries) && entries.length);
    memoIds.add(id);
    const targets = scope === 'page' ? registry.routes : legacy && scope === 'prototype' ? registry.prototypes
      : !legacy && scope === 'group' ? registry.projects : [];
    const owner = targets.find(target => target.id === ownerId);
    check(owner && (legacy || (scope === 'page' ? allGroups(owner).includes(groupId)
      : owner.id === groupId && groupId !== 'personal')));
    const history = entries.map(({ title, body, pinned, threadIds, imageIds, at, author }) => {
      const entry = { title, body, pinned, threadIds, imageIds, at, author };
      check(validMemoEntry(entry) && threadIds.every(validId) && new Set(threadIds).size === threadIds.length);
      if (!legacy) check(threadIds.every(id => !threadGroups.has(id) || threadGroups.get(id) === groupId));
      check(['agent', 'user'].includes(author) && typeof at === 'string' && Number.isFinite(Date.parse(at)));
      check(new Set(imageIds).size === imageIds.length);
      for (const image of imageIds) attachment(image, 'memo:' + scope + ':' + id);
      return entry;
    });
    const memo = { id, entries: history };
    if (placements !== undefined) {
      const seen = new Set();
      check(Array.isArray(placements));
      memo.placements = placements.map(position => {
        const route = registry.routes.find(item => item.id === position?.pageId);
        check(route && !seen.has(route.id) && (scope === 'page' ? route === owner : legacy ? prototypeAt(registry, route.url) === owner : allGroups(route).includes(groupId)));
        seen.add(route.id);
        return stickyPlacement(position);
      });
    }
    const key = legacy ? 'memos:' + scope + ':' + ownerId : memoKey(scope, ownerId, groupId);
    (records[key] ??= []).push(memo);
  }
  if (legacy) {
    const migrated = migrateGroups(registry, records);
    for (const key of Object.keys(records)) if (key.startsWith('memos:')) delete records[key];
    Object.assign(records, migrated);
  }
  return records;
}
