// Only the cropped WebP leaves the worker. The browser's viewport image is transient.
export const attachmentKey = id => 'attachment:' + id;
export const maxImageBytes = 50000;

export async function captureRegion(tab, area) {
  const { x, y, width, height, viewportWidth, viewportHeight } = area;
  if (![x, y, width, height, viewportWidth, viewportHeight].every(Number.isFinite) ||
      x < 0 || y < 0 || width < 1 || height < 1 ||
      x + width > viewportWidth + 1 || y + height > viewportHeight + 1) {
    throw new Error('选中的位置不在可截图区域内。');
  }
  async function sameTab() {
    const [current] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
    return current?.id === tab.id && current.url === tab.url && !current.pendingUrl;
  }
  let switched = false;
  const onActivate = info => { if (info.windowId === tab.windowId && info.tabId !== tab.id) switched = true; };
  chrome.tabs.onActivated.addListener(onActivate);
  let source;
  try {
    if (!await sameTab() || switched) throw new Error('截图时页面已切换。');
    source = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    if (!await sameTab() || switched) throw new Error('截图时页面已切换。');
  } catch (error) {
    if (/activeTab|all_urls|permission/i.test(error.message)) {
      throw new Error('这次没有截图权限。想在新标签页直接附图，可在 DraftPins 插件菜单开启「以后自动附图」。');
    }
    throw new Error('浏览器未能截取当前页的位置。');
  } finally {
    chrome.tabs.onActivated.removeListener(onActivate);
  }
  const bitmap = await createImageBitmap(await (await fetch(source)).blob());
  try {
    // Chromium can return a shorter visible surface than innerHeight. Pixels are
    // square: scaling Y independently would move the image under the saved outline.
    const ratio = bitmap.width / viewportWidth;
    const visibleHeight = Math.min(height, bitmap.height / ratio - y);
    if (visibleHeight < 1 || area.targetY >= y + visibleHeight) {
      throw new Error('所选位置不在截图内，请滚动到屏幕中央再试。');
    }
    const scale = Math.min(1, 1280 / Math.max(width, visibleHeight));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(visibleHeight * scale)));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.drawImage(bitmap, x * ratio, y * ratio, width * ratio, visibleHeight * ratio, 0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#245ceb';
    ctx.lineWidth = 2;
    ctx.scale(canvas.width / width, canvas.height / visibleHeight);
    const left = area.targetX - x - 1, top = area.targetY - y - 1;
    const w = area.targetWidth + 2, h = area.targetHeight + 2;
    ctx.strokeRect(left, top, w, h);
    // Keep the outline in the original crop's coordinate space, even after a pin moves.
    const bounds = {
      left: Math.max(0, left / width), top: Math.max(0, top / visibleHeight),
      right: Math.min(1, (left + w) / width), bottom: Math.min(1, (top + h) / visibleHeight)
    };
    for (const quality of [0.85, 0.72, 0.60]) {
      const image = await canvas.convertToBlob({ type: 'image/webp', quality });
      const prefix = 'data:image/webp;base64,';
      if (image.type !== 'image/webp' || prefix.length + 4 * Math.ceil(image.size / 3) > maxImageBytes) continue;
      const bytes = new Uint8Array(await image.arrayBuffer());
      return { data: prefix + btoa(String.fromCharCode(...bytes)), bounds };
    }
    throw new Error('这张局部图超过 50 KB，未附图。');
  } finally {
    bitmap.close();
  }
}
