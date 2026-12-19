// Only an inspected live node can be used here. No selectors, scripts or
// arbitrary event names are accepted from the client.
globalThis.prototypeNotesInteraction = (() => {
  let hovered;

  function hover(node, rect) {
    const previous = hovered?.isConnected ? hovered : null;
    const point = { clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2, view: window };
    function emit(target, kind, relatedTarget, bubbles = true) {
      const init = { ...point, relatedTarget, bubbles, composed: bubbles };
      target.dispatchEvent(new PointerEvent('pointer' + kind, { ...init, pointerType: 'mouse', isPrimary: true }));
      target.dispatchEvent(new MouseEvent('mouse' + kind, init));
    }
    if (previous && previous !== node) {
      emit(previous, 'out', node);
      for (let part = previous; part && !part.contains(node); part = part.parentElement) emit(part, 'leave', node, false);
    }
    if (previous !== node) {
      emit(node, 'over', previous);
      const entered = [];
      for (let part = node; part && !part.contains(previous); part = part.parentElement) entered.push(part);
      for (const part of entered.reverse()) emit(part, 'enter', previous, false);
    }
    emit(node, 'move', null);
    hovered = node;
  }

  function activate(action, node, item) {
    const control = node.control ?? node;
    if (item.disabled || control.matches(':disabled,[aria-disabled=true]')) throw new Error('控件已禁用。');
    if (action === 'hover_element') {
      hover(node, item.rect);
      return;
    }
    if (control.matches('input[type=file],input[type=password],input[type=image],a[download]') ||
        (control.form && ['submit', 'reset'].includes(control.type)) ||
        (control.matches('a[href]') && !['http:', 'https:'].includes(control.protocol))) {
      throw new Error('不支持提交或重置表单、文件、密码、下载或特殊协议操作。');
    }
    node.click();
  }

  // Hidden documents can stay on the first frame of an entrance indefinitely.
  // Finish only the opening layer's own CSS effects, never its fields or the page.
  function finishEntrance(layer) {
    for (let node = layer; node && node !== document.body; node = node.parentElement) {
      for (const animation of node.getAnimations()) {
        if (!(animation instanceof CSSAnimation || animation instanceof CSSTransition) ||
            animation.playState !== 'running' || animation.playbackRate <= 0) continue;
        const effect = animation.effect;
        if (effect.pseudoElement || effect.getComputedTiming().endTime > 1000) continue;
        const frames = effect.getKeyframes();
        const fadeIn = frames[0]?.opacity === '0' && Number(frames.at(-1)?.opacity) > 0;
        const slideIn = node === layer && frames.some(frame => frame.transform || frame.translate);
        if (fadeIn || slideIn) animation.finish();
      }
      if (layer.checkVisibility({ checkOpacity: true })) break;
    }
  }

  // Split tables often sync their clipped heading in requestAnimationFrame.
  // A synthetic scroll event cannot run that frame while the tab is hidden.
  function syncTableHeader(node, layer) {
    const table = node.querySelector('table');
    if (!table?.tBodies.length || table.tHead) return;
    for (let part = node; part && part !== document.body && part !== layer; part = part.parentElement) {
      const header = part.previousElementSibling;
      const head = header?.querySelector('table');
      if (!head?.tHead || head.rows.length !== head.tHead.rows.length) continue;
      if (getComputedStyle(header).overflowX !== 'hidden' || header.scrollWidth !== node.scrollWidth ||
          head.offsetWidth !== table.offsetWidth) return;
      const top = header.getBoundingClientRect(), body = node.getBoundingClientRect();
      if (Math.abs(top.left - body.left) <= 1 && Math.abs(top.bottom - body.top) <= 1) {
        header.scrollLeft = node.scrollLeft;
      }
      return;
    }
  }

  function scroll(view, { scrollId, deltaX = 0, deltaY = 0 }) {
    if (![deltaX, deltaY].every(value => Number.isFinite(value) && Math.abs(value) <= 10000) || (!deltaX && !deltaY)) {
      throw new Error('请提供非零滚动距离，每个方向最多 10000 个 CSS 像素。');
    }
    let node = view.layer ?? document.scrollingElement;
    if (scrollId !== undefined) {
      node = view.scrollNodes[scrollId - 1];
      if (!node?.isConnected) throw new Error('滚动容器不存在，请重新调用 inspect_page。');
    } else if (view.layer && !view.scrollNodes.includes(node)) {
      if (view.scrollNodes.length !== 1) throw new Error('请从当前弹窗的 scrolls 选择滚动容器。');
      node = view.scrollNodes[0];
    }
    const x = node.scrollLeft, y = node.scrollTop;
    node.scrollBy({ left: deltaX, top: deltaY, behavior: 'instant' });
    if (document.hidden && node.scrollLeft !== x && node !== document.scrollingElement) syncTableHeader(node, view.layer);
    return { deltaX: node.scrollLeft - x, deltaY: node.scrollTop - y, scrollX: node.scrollLeft, scrollY: node.scrollTop };
  }

  function waitFor(check, timeoutMs = 3000) {
    if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 8000) throw new Error('等待时间须在 100–8000 毫秒之间。');
    return new Promise((resolve, reject) => {
      const observer = new MutationObserver(update);
      const timer = setTimeout(() => finish(new Error('等待超时，未找到符合条件的可见控件。')), timeoutMs);
      function finish(error) {
        observer.disconnect();
        clearTimeout(timer);
        document.removeEventListener('transitionend', update, true);
        document.removeEventListener('animationend', update, true);
        if (error) reject(error);
        else resolve({ ready: true });
      }
      function update() {
        try {
          if (check()) finish();
        } catch (error) { finish(error); }
      }
      observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
      document.addEventListener('transitionend', update, true);
      document.addEventListener('animationend', update, true);
      update();
    });
  }
  return { activate, finishEntrance, scroll, waitFor };
})();
