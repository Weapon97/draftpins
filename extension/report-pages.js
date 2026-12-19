import { inGroup } from './groups.js';
import { pageKey, pinColors } from './model.js';
import { threadPages } from './linked-threads.js';
import { attachmentKey } from './capture.js';

const { shareContent } = globalThis.prototypeNotesSharing;
const store = chrome.storage.local;
const [current, groupId] = location.hash.slice(1).split(':');
function reportRoutes(registry) {
  const routes = registry.routes.filter(item => inGroup(item, groupId));
  if (!routes.some(item => item.id === current)) throw new Error('分组已变更，请重新打开导出窗口。');
  return routes;
}
const search = document.querySelector('input[type=search]');
const all = document.querySelector('#all');
const list = document.querySelector('#pages');
const empty = document.querySelector('#empty');
const output = document.querySelector('output');
const download = document.querySelector('#download');
const preview = document.querySelector('#preview');
const entries = [];

function update() {
  const query = search.value.trim().toLowerCase();
  const ids = new Set();
  let checked = 0, visible = 0, selected = 0, total = 0;
  for (const { label, box, text, threads } of entries) {
    label.hidden = !text.includes(query);
    if (!label.hidden) {
      visible++;
      if (box.checked) checked++;
    }
    if (box.checked) {
      selected++;
      total += threads.length;
      for (const id of threads) ids.add(id);
    }
  }
  all.nextElementSibling.textContent = query ? '全选搜索结果' : '全选';
  all.disabled = !visible;
  all.checked = visible > 0 && checked === visible;
  all.indeterminate = checked > 0 && checked < visible;
  list.hidden = !visible;
  empty.hidden = Boolean(visible);
  empty.textContent = entries.length ? '没有匹配的网址。' : '还没有可导出的批注。';
  output.className = '';
  const hidden = selected > checked ? `（含 ${selected - checked} 个未显示）` : '';
  output.textContent = `已选 ${selected} 个网址${hidden}，${total > ids.size ? '去重后 ' : ''}${ids.size} 条批注`;
  preview.disabled = download.disabled = !selected;
}

async function loadPages() {
  const { registry } = await store.get('registry');
  const routes = reportRoutes(registry);
  document.querySelector('h1').textContent = registry.projects.find(g => g.id === groupId).name + ' · 选择导出网址';
  const pages = await store.get(routes.map(route => pageKey(route.id)));
  routes.sort((a, b) => Number(b.id === current) - Number(a.id === current));
  for (const route of routes) {
    const threads = pages[pageKey(route.id)].threads.filter(thread => thread.groupId === groupId);
    if (!threads.length) continue;
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = route.id === current;
    const title = document.createElement('span');
    title.textContent = route.title + (box.checked ? ' · 当前页' : '');
    const address = document.createElement('small');
    address.textContent = route.url;
    title.append(address);
    const count = document.createElement('b');
    count.textContent = threads.length;
    label.append(box, title, count);
    list.append(label);
    const text = (route.title + ' ' + route.url).toLowerCase();
    entries.push({ route, label, box, text, threads: threads.map(thread => thread.id) });
  }
  update();
}

async function readImage(id) {
  const key = attachmentKey(id);
  const image = (await store.get(key))[key];
  if (!image) throw new Error('未找到本机图片。');
  return image;
}

function reportThread({ thread, section }) {
  return shareContent(thread, section, 'thread', {
    color: (pinColors.find(color => color.id === thread.pinColor) ?? pinColors[0]).value,
    loadImage: readImage,
    loadPhoto: () => readImage(thread.attachmentId)
  });
}

async function exportPages(previewing) {
  const selected = entries.filter(entry => entry.box.checked);
  const { registry } = await store.get('registry');
  const members = reportRoutes(registry);
  const routes = selected.map(({ route }) => members.find(item => item.id === route.id && item.url === route.url));
  if (routes.some(route => !route)) throw new Error('网址已变更，请刷新后重新选择。');
  const pages = await threadPages(registry, routes, store, groupId);
  const included = new Set(pages.map(page => page.id));
  const rows = [];
  for (const section of pages) {
    if (!section.threads.length) throw new Error('所选页面的批注已删除，请刷新后重新选择。');
    for (const thread of section.threads.toReversed()) {
      // A linked discussion is shared, but its other page titles and screenshots are not.
      if (thread.locations) thread.locations = thread.locations.filter(place => included.has(place.pageId));
      rows.push({ section, thread });
    }
  }
  const group = registry.projects.find(item => item.id === groupId);
  const title = pages.length === 1 ? group.name + ' · ' + pages[0].title : group.name;
  await globalThis.exportNotesReport({ title, rows, loadThread: reportThread }, previewing ? document.body : null);
}

search.addEventListener('input', update);
list.addEventListener('change', update);
all.addEventListener('change', () => {
  for (const { label, box } of entries) if (!label.hidden) box.checked = all.checked;
  update();
});
document.querySelector('#cancel').onclick = () => window.close();
preview.onclick = () => start(true);
download.onclick = () => start(false);
async function start(previewing) {
  list.inert = true;
  all.disabled = search.disabled = true;
  preview.disabled = download.disabled = true;
  if (!previewing) download.textContent = '正在导出…';
  try {
    await exportPages(previewing);
    if (previewing) return;
    output.className = '';
    output.textContent = '已生成评审单，下载已开始。';
    document.querySelector('#cancel').textContent = '关闭';
  } catch (error) {
    output.className = 'error';
    output.textContent = error.message;
  } finally {
    list.inert = false;
    search.disabled = false;
    all.disabled = list.hidden;
    preview.disabled = download.disabled = false;
    download.textContent = '导出评审单';
  }
}
loadPages().catch(error => { empty.textContent = error.message; });
