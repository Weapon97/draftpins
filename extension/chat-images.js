import { encodeBitmap } from './image-encoding.js';
import { maxChatImages } from './side-chat.js';

const $ = id => document.getElementById(id);

export function chatImages(post, composer) {
  const form = $('composer');
  const picker = $('image-files');
  const add = $('add-image');
  const tray = $('draft-images');
  const viewer = $('image-view');
  const preview = viewer.querySelector('img');
  const cache = new Map();
  let session, supported, ids = [];

  viewer.addEventListener('click', event => {
    if (event.target !== preview) viewer.close();
  });
  viewer.addEventListener('close', () => preview.removeAttribute('src'));

  function show(event) {
    if (event.id !== session.id || !cache.has(event.image)) return;
    cache.set(event.image, event.data);
    for (const img of document.querySelectorAll('img[data-image="' + event.image + '"]')) img.src = event.data;
  }

  function tile(id, index, editable = false) {
    const box = document.createElement('div');
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'photo';
    open.title = '放大查看图片 ' + (index + 1);
    const img = new Image();
    img.alt = '图片 ' + (index + 1);
    img.dataset.image = id;
    if (!cache.has(id)) {
      cache.set(id, null);
      post('get-image', { image: id });
    }
    if (cache.get(id)) img.src = cache.get(id);
    open.append(img);
    open.addEventListener('click', () => {
      if (!img.src) return;
      preview.src = img.src;
      viewer.showModal();
    });
    box.append(open);
    if (editable) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'remove-photo';
      remove.setAttribute('aria-label', '移除图片 ' + (index + 1));
      remove.textContent = '×';
      remove.addEventListener('click', () => {
        post('remove-image', { image: id });
        $('question').focus();
      });
      box.append(remove);
    }
    return box;
  }

  function render(state) {
    const { chat } = state;
    supported = state.connection === 'ready' && state.supportsImages;
    add.hidden = !supported;
    const changed = chat.id !== session?.id;
    if (changed) {
      viewer.close();
      cache.clear();
      session = { id: chat.id, pending: 0, queue: Promise.resolve() };
    }
    if (changed || ids.join() !== chat.images.join()) {
      for (const id of ids) {
        if (!chat.images.includes(id) && !chat.messages.some(row => row.images?.includes(id))) cache.delete(id);
      }
      ids = chat.images;
      tray.replaceChildren(...ids.map((id, i) => tile(id, i, true)));
      $('materials').scrollTop = $('materials').scrollHeight;
    }
  }

  function blocked(model) {
    const { pending } = session;
    add.disabled = ids.length + pending >= maxChatImages;
    const message = pending ? '正在处理图片…' :
      ids.length && !supported ? '请更新本机连接程序后再发送图片。' :
      ids.length && model?.supportsImages === false ? '当前模型不支持图片，请更换模型或移除图片。' : '';
    $('image-status').textContent = message;
    return !!message;
  }

  function attach(files) {
    if (!files.length || !session) return;
    const error = $('error');
    if (!supported) {
      error.textContent = $('page-context').hidden ? '请先连接本地 CLI。' : '请更新本机连接程序后再添加图片。';
      return;
    }
    if (files.length + session.pending + ids.length > maxChatImages) {
      error.textContent = '一次最多发送 ' + maxChatImages + ' 张图片。';
      return;
    }
    if (files.some(file => !picker.accept.split(',').includes(file.type) || file.size > 20 * 1024 * 1024)) {
      error.textContent = '请添加不超过 20 MB 的 PNG、JPEG 或 WebP 图片。';
      return;
    }
    const owner = session;
    owner.pending += files.length;
    error.textContent = '';
    $('question').focus({ preventScroll: true });
    composer();
    // Decode one file at a time and preserve order across repeated pastes.
    owner.queue = owner.queue.then(async () => {
      try {
        const images = [];
        for (const file of files) {
          if (owner !== session) return;
          images.push(await encodeBitmap(await createImageBitmap(file), 'image/png'));
        }
        if (owner === session) post('attach', { images });
      } catch {
        if (owner === session) error.textContent = '无法处理图片，请更换图片或缩小后重试。';
      } finally {
        owner.pending -= files.length;
        if (owner === session) composer();
      }
    });
  }

  add.addEventListener('click', () => picker.click());
  picker.addEventListener('change', () => {
    attach([...picker.files]);
    picker.value = '';
  });
  form.addEventListener('paste', event => {
    const files = [...event.clipboardData.files];
    if (!files.length) return;
    event.preventDefault();
    attach(files);
  });
  for (const type of ['dragover', 'drop']) form.addEventListener(type, event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    if (type === 'drop') attach([...event.dataTransfer.files]);
  });

  return { render, show, tile, blocked };
}
