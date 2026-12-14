import { pageKey, personalProject, prototypeAt } from './model.js';

export const tabGroupKey = id => 'group:' + id;
export const inGroup = (route, id) => route.groupIds.includes(id);
export const allGroups = route => [...route.groupIds, ...(route.detachedGroupIds ?? [])];
export function selectedGroup(route, requested) {
  return inGroup(route, requested) ? requested : route.groupIds[0];
}

export const memoKey = (scope, owner, groupId) => scope === 'page'
  ? 'memos:page:' + owner + ':' + groupId : 'memos:group:' + groupId;

export function joinGroup(route, id) {
  if (!inGroup(route, id)) route.groupIds.push(id);
  if (route.detachedGroupIds) route.detachedGroupIds = route.detachedGroupIds.filter(item => item !== id);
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
