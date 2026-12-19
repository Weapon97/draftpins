import { pageKey, personalProject, prototypeAt } from './model.js';

export const tabGroupKey = id => 'group:' + id;
export const inGroup = (route, id) => route.groupIds.includes(id);
export const allGroups = route => [...route.groupIds, ...(route.detachedGroupIds ?? [])];

// Agent tabs and cross-page links request a group for the whole tab. A
// toolbar selection is bound to one page, including a visit to 未分组.
export function selectedGroup(route, requested) {
  if (requested?.pageId) requested = requested.pageId === route.id ? requested.groupId : undefined;
  if (inGroup(route, requested)) return requested;
  if (inGroup(route, route.preferredGroupId)) return route.preferredGroupId;
  return route.groupIds.find(id => id !== personalProject.id) ?? personalProject.id;
}

export function rememberGroup(route, groupId) {
  if (groupId === personalProject.id || route.preferredGroupId === groupId) return false;
  route.preferredGroupId = groupId;
  return true;
}

export function orderedGroups(groups, current) {
  const rank = group => group.id === current ? 0 : group.id === personalProject.id ? 2 : 1;
  return groups.toSorted((a, b) => rank(a) - rank(b));
}

export const memoKey = (scope, owner, groupId) => scope === 'page'
  ? 'memos:page:' + owner + ':' + groupId : 'memos:group:' + groupId;

function groupName(index, value, current) {
  const name = typeof value === 'string' && value.trim();
  if (!name || name.length > 100) throw new Error('请输入 1 至 100 字的分组名称。');
  if (name === personalProject.name || index.projects.some(group => group !== current && group.name === name)) {
    throw new Error('分组已存在，请直接选择。');
  }
  return name;
}

export function chooseProject(index, { projectId, projectName }) {
  const existing = index.projects.find(item => item.id === projectId);
  if (existing) return existing;
  if (projectId && projectId !== personalProject.id) throw new Error('分组已不存在，请重新选择。');
  const project = projectId === personalProject.id ? { ...personalProject }
    : { id: crypto.randomUUID(), name: groupName(index, projectName) };
  index.projects.push(project);
  return project;
}

export function renameGroup(index, group, name) {
  if (group.id === personalProject.id) throw new Error('不能重命名「未分组」。');
  group.name = groupName(index, name, group);
}

export function newRoute(index, url, title, groupId) {
  const route = { id: crypto.randomUUID(), url, title, groupIds: [groupId] };
  index.routes.push(route);
  return route;
}

export function setDocumentRole(route, groupId, document) {
  const ids = new Set(route.documentGroupIds);
  if (document) ids.add(groupId);
  else ids.delete(groupId);
  route.documentGroupIds = [...ids];
}

export function joinGroup(route, id) {
  if (!inGroup(route, id)) route.groupIds.push(id);
  if (route.detachedGroupIds) route.detachedGroupIds = route.detachedGroupIds.filter(item => item !== id);
}

export function leaveGroup(index, route, page) {
  const { groupId } = page;
  if (page.threads.some(t => t.locations?.length > 1)) {
    throw new Error('本页仍有跨页批注，请先取消关联，再移出分组。');
  }
  removeMembership(index, route, groupId);
  (route.detachedGroupIds ??= []).push(groupId);
}

export function removeMembership(index, route, groupId) {
  if (groupId === personalProject.id) throw new Error('未分组页面不能移除。');
  route.groupIds = route.groupIds.filter(id => id !== groupId);
  if (route.preferredGroupId === groupId) delete route.preferredGroupId;
  if (!route.groupIds.length) joinGroup(route, chooseProject(index, { projectId: personalProject.id }).id);
}

export function requireGroup(index, route, id) {
  const group = index.projects.find(item => item.id === id);
  if (!group || !inGroup(route, id)) throw new Error('页面不在该分组中，请重新选择分组。');
  return group;
}

// A version belongs to the URL. Its review is computed once per group, including
// groups not open when the change was first observed.
export function pageView(saved, groupId) {
  const threads = saved.threads.filter(item => item.groupId === groupId);
  const first = Math.min(...threads.map(t => Date.parse((t.positions ?? t.records)[0].at)));
  const visits = saved.visits.map(({ reviews, ...visit }) => {
    if (visit.from) visit.review = reviews?.[groupId] ?? (first <= Date.parse(visit.at) ? null : []);
    return visit;
  });
  return { ...saved, groupId, threads, visits };
}

// The worker serializes all writes. Replace only the submitting group's slice;
// never persist a filtered page over the other groups' threads or confirmations.
export function mergePage(saved, view) {
  const { groupId, threads, visits, ...common } = view;
  const others = saved?.threads.filter(item => item.groupId !== groupId) ?? [];
  const history = visits.map(({ review, ...visit }, i) => {
    const reviews = saved?.visits[i]?.reviews;
    if (reviews || review) visit.reviews = { ...reviews, ...(review && { [groupId]: review }) };
    return visit;
  });
  return { ...common, threads: [...others, ...threads], visits: history };
}

// A legacy prototype may contain pages filed in several projects. Keep its
// conversations together and retain each named folder as an extra membership.
export function migrateGroups(index, records) {
  const changes = { registry: index };
  const personal = index.projects.find(item => item.id === personalProject.id);
  if (personal) personal.name = personalProject.name;
  const rules = index.prototypes ?? [];
  const owners = rules.map(rule => rule.projectId);
  for (const rule of rules) {
    const mixed = index.routes.some(r => prototypeAt(index, r.url) === rule && rule.projectId !== r.projectId);
    // Two prototype-wide drafts cannot both become the same group's new draft.
    const separate = owners.indexOf(rule.projectId) !== owners.lastIndexOf(rule.projectId);
    if (mixed || separate || rule.projectId === personalProject.id) {
      const name = availableName(index, rule.title || new URL(rule.scope).hostname);
      index.projects.push({ id: rule.id, name });
      rule.projectId = rule.id;
    }
    const group = index.projects.find(g => g.id === rule.projectId);
    group.lastThreadNumber = Math.max(group.lastThreadNumber ?? 0, rule.lastThreadNumber ?? 0);
    delete rule.lastThreadNumber;
    moveMemos(records, changes, 'memos:prototype:' + rule.id, memoKey('group', rule.projectId, rule.projectId));
  }
  for (const route of index.routes) {
    const groupId = prototypeAt(index, route.url)?.projectId ?? route.projectId;
    route.groupIds = [groupId];
    if (route.projectId !== personalProject.id) joinGroup(route, route.projectId);
    delete route.projectId;
    const key = pageKey(route.id);
    const page = changes[key] = records[key];
    for (const thread of page.threads) thread.groupId = groupId;
    for (const visit of page.visits) {
      if (visit.review) visit.reviews = { [groupId]: visit.review };
      delete visit.review;
    }
    moveMemos(records, changes, 'memos:page:' + route.id, memoKey('page', route.id, groupId));
  }
  for (const group of index.projects) {
    if (group.id !== personalProject.id) numberGroup(group, changes, records);
  }
  index.groupsVersion = 2;
  return changes;
}

export function availableName(index, title) {
  let name = title;
  for (let i = 2; name === personalProject.name || index.projects.some(item => item.name === name); i++) name = title + ' (' + i + ')';
  return name;
}

function moveMemos(records, changes, from, to) {
  const memos = records[from] ?? [];
  if (memos.length) changes[to] = memos;
  for (const id of ['new', ...memos.map(item => item.id)]) {
    for (const prefix of ['draft:', 'images:draft:']) {
      const value = records[prefix + from + ':' + id];
      if (value) changes[prefix + to + ':' + id] = value;
    }
  }
}

// Reserve deleted numbers, assign a linked conversation only once, and retain
// its previous number for finding old references after a collision.
function numberGroup(group, changes, records) {
  const pages = changes.registry.routes.filter(route => route.groupIds[0] === group.id)
    .map(route => changes[pageKey(route.id)]);
  let last = group.lastThreadNumber ?? 0;
  for (const page of pages) {
    last = Math.max(last, page.lastThreadNumber ?? 0);
    for (const thread of page.threads) if (thread.groupId === group.id) last = Math.max(last, thread.number);
  }
  const used = new Set(), assigned = new Map();
  for (const page of pages) {
    for (const thread of page.threads) {
      if (thread.groupId !== group.id) continue;
      const number = assigned.get(thread.id) ?? (used.has(thread.number) ? ++last : thread.number);
      used.add(number);
      assigned.set(thread.id, number);
      if (thread.number !== number) {
        thread.previousNumber = thread.number;
        thread.number = number;
      }
      if (thread.positions) {
        const key = 'discussion:' + thread.id;
        changes[key] = { ...records[key], groupId: group.id, number, previousNumber: thread.previousNumber };
      }
    }
    page.threads.sort((a, b) => a.number - b.number);
  }
  group.lastThreadNumber = last;
}
