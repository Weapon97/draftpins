function pageAddress(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'file:') return !url.host && /\.html?$/i.test(url.pathname) ? url : null;
    if (!['http:', 'https:'].includes(url.protocol) || !url.href.startsWith(url.origin + '/')) return null;
    return url;
  } catch {
    return null;
  }
}

// Legacy site rules and Agent-supplied links are web-only.
export function webAddress(value) {
  const url = pageAddress(value);
  return url?.protocol === 'file:' ? null : url;
}

// Backups and network requests retain the actual query, including legacy keys.
export function documentAddress(value, keepHashRoute = false) {
  const url = pageAddress(value);
  if (!url) return null;
  url.hash = keepHashRoute && /^#!?\//.test(url.hash) ? url.hash.split('#', 2).join('#') : '';
  return url.href;
}

// Ignore a millisecond cache stamp, not arbitrary query parameters or hash
// routes. Filtering raw fields avoids rewriting %20, +, repeated keys or order.
function withoutStamp(address) {
  if (!address || address.startsWith('file:') || !address.includes('t=')) return address;
  const [base, hash] = address.split('#', 2);
  const start = base.indexOf('?');
  if (start === -1) return address;
  const fields = base.slice(start + 1).split('&');
  const kept = fields.filter(field => !/^t=[12]\d{12}$/.test(field));
  if (kept.length === fields.length) return address;
  return base.slice(0, start) + (kept.length ? '?' + kept.join('&') : '') + (hash ? '#' + hash : '');
}

export function pageUrl(value, keepHashRoute = false) {
  return withoutStamp(documentAddress(value, keepHashRoute));
}

// Resolve against the full registry before filtering by group or permission.
// Never merge existing page IDs. Exact old links keep their own history; an
// unambiguous old entry also serves visits with a fresh stamp or no stamp.
export function pageResolver(routes) {
  const saved = new Set(routes.map(route => route.url));
  const aliases = new Map();
  for (const url of saved) {
    const key = withoutStamp(url);
    if (key !== url) aliases.set(key, aliases.has(key) ? key : url);
  }
  return value => {
    const address = documentAddress(value, true);
    if (saved.has(address)) return address;
    const key = withoutStamp(address);
    return saved.has(key) ? key : aliases.get(key) ?? key;
  };
}

export function fileName(address) {
  const name = address.pathname.split('/').at(-1);
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

// Only used to interpret the prototype rules in older data and backups.
function pathWithin(path, base) {
  // A bare origin is a page, never permission to track the entire site.
  if (base === '/' || !base.endsWith('/')) return path === base;
  return path === base.slice(0, -1) || path.startsWith(base);
}

function sameValues(left, right, key) {
  const a = left.getAll(key), b = right.getAll(key);
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

export function inPrototype(scope, value) {
  const base = new URL(scope);
  const url = webAddress(value);
  return url?.origin === base.origin && pathWithin(url.pathname, base.pathname) &&
    [...new Set(base.searchParams.keys())].every(key => sameValues(base.searchParams, url.searchParams, key));
}

export function scopesOverlap(left, right) {
  const a = new URL(left), b = new URL(right);
  return a.origin === b.origin && (pathWithin(a.pathname, b.pathname) || pathWithin(b.pathname, a.pathname)) &&
    [...new Set(a.searchParams.keys())].every(key => !b.searchParams.has(key) || sameValues(a.searchParams, b.searchParams, key));
}

export function prototypeAt(index, url) {
  return index.prototypes?.find(item => inPrototype(item.scope, url));
}

export function sitePattern(url) {
  const { protocol, hostname } = new URL(url);
  return `${protocol}//${hostname}/*`;
}

export const snapshotKey = (id, version) => `snapshot:${id}:${version}`;
export const pageKey = id => `page:${id}`;
export const documentFiles = ['anchors.js', 'document-text.js'];
export const workspaceFiles = ['semantics.js', ...documentFiles, 'interaction.js', 'inspection.js', 'review.js', 'diff.js', 'markdown.js', 'style.js', 'share.js', 'report-style.js', 'report.js', 'report-preview.js', 'sticky-notes.js', 'memo-panel.js', 'group-confirm.js', 'group-panel.js', 'workspace.js'];
export const personalProject = { id: 'personal', name: '未分组' };
export const pinColors = [
  { id: 'blue', label: '蓝色', value: '#1456f0' },
  { id: 'green', label: '绿色', value: '#16734c' },
  { id: 'yellow', label: '黄色', value: '#806400', fill: '#f4ca16' },
  { id: 'orange', label: '橙色', value: '#aa4a12' },
  { id: 'red', label: '红色', value: '#bc344c' },
  { id: 'purple', label: '紫色', value: '#7547bd' }
];

export function hasUserPinColor(thread) {
  // Before Agent coloring, only a user could set a non-default color.
  return thread.pinColorSource ? thread.pinColorSource === 'user' : Boolean(thread.pinColor);
}

export function setPinColor(thread, id, source) {
  const color = pinColors.find(item => item.id === id);
  if (!color) throw new Error('请选择一种标注颜色。');
  if (id === (thread.pinColor ?? pinColors[0].id)) return;
  if (source === 'agent' && hasUserPinColor(thread)) throw new Error('不能覆盖用户设置的标注颜色。');
  if (color === pinColors[0]) delete thread.pinColor;
  else thread.pinColor = id;
  thread.pinColorSource = source;
}

export async function contentRevision(source) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function observe(page, digest, at) {
  const from = page.visits.at(-1)?.to ?? null;
  let version = page.versions.find(item => item.digest === digest);
  const isNew = !version;
  if (!version) {
    version = { number: page.versions.length + 1, digest, firstSeenAt: at, firstFrom: from };
    page.versions.push(version);
  }
  const to = version.number;
  const transition = from === to ? null : { from, to, at, kind: isNew ? 'new' : 'return' };
  if (transition) page.visits.push(transition);
  return { version: to, transition, isNew };
}

export const blankRegistry = () => ({ groupsVersion: 2, projects: [], routes: [] });
export const blankPage = id => ({ id, versions: [], visits: [], threads: [] });
