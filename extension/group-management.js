import { blankPage, pageKey, pageUrl, personalProject } from './model.js';
import { chooseProject, inGroup, joinGroup, leaveGroup, memoKey, newRoute, renameGroup, setDocumentRole } from './groups.js';
import { migrateUngroupedPages } from './group-migration.js';

export const groupTools = ['create_group', 'rename_group', 'add_group_pages', 'migrate_ungrouped_pages', 'remove_group_pages', 'delete_group'];

export function canManageGroups(grant) {
  return Boolean(grant.all && grant.write && !grant.pageId && !grant.projectId);
}

// The picker has already checked the selected tabs; MCP supplies exact URLs
// or existing page IDs. Both paths keep the saved title and page history.
export function addGroupPages(index, groupId, pages, changes) {
  const byUrl = new Map(index.routes.map(route => [route.url, route]));
  const byId = new Map(index.routes.map(route => [route.id, route]));
  const entries = new Map();
  for (const { pageId, url, title, role } of pages) {
    if (role !== undefined && role !== 'document' && role !== 'page') throw new Error('页面类型应为 document 或 page。');
    let route;
    if (pageId !== undefined) {
      route = byId.get(pageId);
      if (!route || url !== undefined) throw new Error('请用 list_pages 核对 pageId，或只提供网址。');
    } else {
      const address = typeof url === 'string' && /^https?:\/\//i.test(url) && pageUrl(url, true);
      if (!address || new URL(address).hostname === 'chromewebstore.google.com') {
        throw new Error('请提供不含账号或密码的完整 HTTP(S) 网页地址。');
      }
      route = byUrl.get(address);
      if (!route) {
        const { host, pathname, hash } = new URL(address);
        const label = title?.trim() || (host + pathname + hash).slice(0, 100);
        if (label.length > 100) throw new Error('页面名称不能超过 100 字。');
        route = newRoute(index, address, label, groupId);
        byUrl.set(address, route);
        changes[pageKey(route.id)] = blankPage(route.id);
      }
    }
    const prior = entries.get(route.id);
    if (prior && role && prior.role && prior.role !== role) throw new Error('同一网址不能同时设为需求文档和原型页面。');
    entries.set(route.id, { route, role: role ?? prior?.role });
  }
  return [...entries.values()].map(({ route, role }) => {
    const added = !byId.has(route.id) || !inGroup(route, groupId);
    joinGroup(route, groupId);
    if (role) setDocumentRole(route, groupId, role === 'document');
    return { pageId: route.id, url: route.url, title: route.title, added,
      role: route.documentGroupIds?.includes(groupId) ? 'document' : 'page' };
  });
}

async function deleteEmptyGroup(index, group, name, store, changes) {
  const id = group.id;
  if (group.name !== name) throw new Error('分组名称不匹配，请用 list_projects 重新核对。');
  if (index.routes.some(route => inGroup(route, id))) throw new Error('只能删除空分组，请先移出组内页面。');

  // Leaving a group keeps restorable work. Never orphan it by removing its ID.
  const detached = index.routes.filter(route => route.detachedGroupIds?.includes(id));
  const memos = [memoKey('group', id, id), ...detached.map(route => memoKey('page', route.id, id))];
  const keys = memos.flatMap(key => [key, 'draft:' + key + ':new', 'images:draft:' + key + ':new']);
  const records = await store.get([...keys, ...detached.map(route => pageKey(route.id))]);
  if (memos.some(key => records[key]?.length || records['draft:' + key + ':new'] || records['images:draft:' + key + ':new']) ||
      detached.some(route => {
        const page = records[pageKey(route.id)];
        return page.threads.some(thread => thread.groupId === id) || page.visits.some(visit => visit.reviews?.[id]?.length);
      })) throw new Error('该组仍保留批注、复查记录、备忘录或草稿，不能删除。重新加入原页面可恢复查看。');
  for (const route of detached) {
    route.detachedGroupIds = route.detachedGroupIds.filter(item => item !== id);
    setDocumentRole(route, id, false);
    const key = pageKey(route.id);
    for (const visit of records[key].visits) {
      if (visit.reviews && Object.hasOwn(visit.reviews, id)) {
        delete visit.reviews[id];
        changes[key] = records[key];
      }
    }
  }
  if (index.prototypes) index.prototypes = index.prototypes.filter(rule => rule.projectId !== id);
  index.projects = index.projects.filter(item => item !== group);
}

// The worker supplies a freshly loaded registry per serialized request. Stage
// every change in memory, then persist the entire batch in one storage write.
export async function manageGroup(index, name, args, { store, getPage, notifyGroup }) {
  const create = name === 'create_group';
  const group = create ? chooseProject(index, { projectName: args.name })
    : index.projects.find(item => item.id === args.groupId);
  if (!group) throw new Error('分组不存在，请先调用 list_projects。');
  const groupId = group.id;
  if (groupId === personalProject.id) throw new Error('不能管理系统保留的「未分组」。');
  if (name === 'migrate_ungrouped_pages') {
    const result = await migrateUngroupedPages(index, group, args.pageIds, store);
    await notifyGroup(index, groupId, { migrated: args.pageIds });
    return result;
  }
  const changes = { registry: index };
  const result = { groupId };
  if (create || name === 'add_group_pages') {
    result.pages = addGroupPages(index, groupId, args.pages ?? [], changes);
  } else if (name === 'rename_group') {
    renameGroup(index, group, args.name);
  } else if (name === 'remove_group_pages') {
    result.removed = [...new Set(args.pageIds)];
    for (const id of result.removed) {
      const route = index.routes.find(item => item.id === id);
      if (!route || !inGroup(route, groupId)) throw new Error('页面不在指定分组中，请用 list_pages 重新核对。');
      leaveGroup(index, route, await getPage(route, index, groupId));
    }
  } else if (name === 'delete_group') {
    await deleteEmptyGroup(index, group, args.name, store, changes);
    result.deleted = true;
  }
  await store.set(changes);
  if (!result.deleted) await notifyGroup(index, groupId, { pages: result.pages, removed: result.removed });
  return { ...result, name: group.name };
}
