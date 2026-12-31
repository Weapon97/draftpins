import { blankPage, pageKey, pageResolver, personalProject } from './model.js';
import { chooseProject, inGroup, joinGroup, leaveGroup, newRoute, renameGroup, setDocumentRole } from './groups.js';
import { deleteGroup } from './group-deletion.js';
import { migrateUngroupedPages } from './group-migration.js';

export const groupTools = ['create_group', 'rename_group', 'add_group_pages', 'migrate_ungrouped_pages', 'remove_group_pages', 'delete_group'];
const invalidUrl = '请提供不含账号或密码的完整 HTTP(S) 网页地址。';

export function canManageGroups(grant) {
  return Boolean(grant.all && grant.write && !grant.pageId && !grant.projectId);
}

// The picker has already checked the selected tabs; MCP supplies exact URLs
// or existing page IDs. Both paths keep the saved title and page history.
export function addGroupPages(index, groupId, pages, changes) {
  const resolve = pageResolver(index.routes);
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
      const address = resolve(url);
      if (!address || new URL(address).hostname === 'chromewebstore.google.com') throw new Error(invalidUrl);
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
    // Only the browser's tab picker can enroll a local file by URL.
    const pages = args.pages ?? [];
    if (pages.some(({ url }) => url !== undefined && (typeof url !== 'string' || !/^https?:\/\//i.test(url)))) {
      throw new Error(invalidUrl);
    }
    result.pages = addGroupPages(index, groupId, pages, changes);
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
    if (group.name !== args.name) throw new Error('分组名称不匹配，请用 list_projects 重新核对。');
    await deleteGroup(index, group, store);
    return { groupId, name: group.name, deleted: true };
  }
  await store.set(changes);
  await notifyGroup(index, groupId, { pages: result.pages, removed: result.removed });
  return { ...result, name: group.name };
}
