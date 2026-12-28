// Shared by the on-page workspace and the extension's local URL picker.
globalThis.prototypeNotesSharing = (() => {
  const time = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  });
  const versionLabel = n => n ? `V${n}` : '未记录';
  const clock = iso => time.format(new Date(iso));
  const shortTime = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const positions = thread => thread.positions ?? thread.records.filter(record => record.anchor);
  const origin = thread => positions(thread)[0];
  const isMessage = item => typeof item.body === 'string';
  const excerpt = item => globalThis.prototypeNotesMarkdown.readable(item) || (item.imageIds?.length ? '［图片］' : '首条批注已删除');
  const firstMessage = thread => thread.records.find(isMessage);
  const messagesOf = thread => thread.records.filter(isMessage);
  const latest = item => item.edits?.at(-1) ?? item;
  const placement = thread => positions(thread).at(-1);

  function listLocation(anchor, node) {
    if (anchor.kind === 'quote') return `「${anchor.exact}」`;
    if (anchor.description.length > 24 && ['div', 'section', 'article', 'li', 'dialog'].includes(anchor.tag) &&
        !['button', 'link', 'tab'].includes(anchor.role)) {
      return node?.getAttribute('aria-label') || node?.getAttribute('title') || '所选区域';
    }
    return anchor.description;
  }

  function solutionStatus(thread) {
    if (thread.resolution) return 'resolved';
    return thread.solutions?.length ? 'partial' : 'open';
  }

  function resultPath(owner, thread) {
    const layer = placement(thread).anchor.layer;
    return owner.title + (layer ? ' › ' + (layer.title || '弹窗') : '');
  }

  function quotedMessage(thread, quote) {
    const source = thread.records.find(item => isMessage(item) && item.at === quote.at);
    return quote.revision ? source?.edits?.[quote.revision - 1] : source;
  }

  function recordVersion(item, thread, ownerId) {
    if (!item.pageId || item.pageId === ownerId) return versionLabel(item.version);
    const source = thread?.locations?.find(place => place.pageId === item.pageId);
    return (source?.title || '其他页面') + ' ' + versionLabel(item.version);
  }

  function imageTime(iso) {
    const date = new Date(iso);
    const day = date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit',
      year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
    return day + ' ' + shortTime.format(date);
  }

  function shareContent(thread, owner, mode, { color, loadImage, loadPhoto }) {
    const first = firstMessage(thread);
    const entries = mode === 'thread' ? messagesOf(thread) : [first];
    const messages = entries.map(item => {
      const current = latest(item);
      return {
        body: current.body, format: current.format,
        imageIds: current.imageIds ?? [],
        meta: (current.agentId ? 'Agent · ' : '') + recordVersion(current, thread, owner.id) + '  ·  ' + (mode === 'current' ? imageTime(current.at) : clock(current.at)),
        quote: mode === 'thread' && item.quote && excerpt(quotedMessage(thread, item.quote) ?? { body: '引用的消息已删除' })
      };
    });
    return {
      loadImage,
      mode, title: resultPath(owner, thread), number: thread.number, color,
      location: listLocation(placement(thread).anchor), messages,
      photo: thread.attachmentId && {
        load: loadPhoto,
        bounds: thread.attachmentBounds,
        caption: mode === 'thread' || latest(first).version !== origin(thread).version || placement(thread) !== origin(thread)
          ? '原位置截图  ·  ' + versionLabel(origin(thread).version) : ''
      }
    };
  }

  async function shareThread(...args) {
    const entry = shareContent(...args);
    if (entry.photo) entry.photo.data = await entry.photo.load();
    return entry;
  }

  function downloadFile(blob, filename) {
    const link = document.createElement('a');
    link.download = filename;
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  return { versionLabel, clock, shortTime, positions, origin, isMessage, excerpt, firstMessage, messagesOf, latest,
    placement, listLocation, solutionStatus, resultPath, quotedMessage, recordVersion, shareContent, shareThread, downloadFile };
})();

// Lay out the saved conversation, independent of panel size, scroll position and page styles.
globalThis.prototypeNotesImage = async function ({ mode, title, number, color, location, photo, messages, loadImage }) {
  const width = 520, pad = 28, inner = width - pad * 2;
  const ink = '#201f1e', muted = '#65625e', rule = '#e8e6e3';
  const family = 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
  const measure = new OffscreenCanvas(1, 1).getContext('2d');
  const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });
  const draw = [];

  function box(x, top, w, h, radius, fill) {
    draw.push(ctx => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(x, top, w, h, radius);
      ctx.fill();
    });
  }

  function text(value, x, top, font, fill, maxWidth) {
    draw.push(ctx => {
      ctx.font = font;
      ctx.fillStyle = fill;
      ctx.fillText(value, x, top, maxWidth);
    });
  }

  function wrap(value, font, maxWidth, limit = Infinity) {
    measure.font = font;
    const lines = [];
    let line = '';
    for (const { segment } of segmenter.segment(value)) {
      if (segment.includes('\n') || measure.measureText(line + segment).width > maxWidth) {
        if (lines.length + 1 === limit) return [...lines, line + '…'];
        lines.push(line);
        line = '';
        if (segment.includes('\n')) continue;
      }
      line += segment;
    }
    return [...lines, line];
  }

  function paragraph(value, size, lineHeight, weight, fill, inset = 0, limit = Infinity) {
    const font = weight + ' ' + size + 'px ' + family;
    for (const line of wrap(value, font, inner - inset, limit)) {
      text(line, pad + inset, y + size, font, fill, inner - inset);
      y += lineHeight;
    }
  }

  // Use the same parsed blocks in shared images, not the width or scroll
  // position of the open editor. Wrap styled runs before painting each row.
  function markdown(body) {
    const { blocks, inline } = globalThis.prototypeNotesMarkdown;
    function* words(text, width) {
      // Do not start a line with punctuation or split a short signed amount.
      const units = text.split(/([+−-]?[¥￥]?\d[\d,.]*(?:[ \t]*元)?)/);
      let pending = '';
      for (const [index, unit] of units.entries()) {
        if (!unit) continue;
        const chunks = index % 2 && measure.measureText(unit).width <= width
          ? [{ segment: unit }] : segmenter.segment(unit);
        for (const { segment } of chunks) {
          if (pending && pending !== '\n' && /^[，。；：！？、）”」]/.test(segment)) {
            pending += segment;
          } else {
            if (pending) yield pending;
            pending = segment;
          }
        }
      }
      if (pending) yield pending;
    }

    function layout(value, width, size, bold = false, color = ink) {
      const lines = [{ runs: [], width: 0 }];
      let line = lines[0];
      for (const { tag, text } of inline(value)) {
        const font = (bold || tag === 'strong' ? '650 ' : '400 ') + size + 'px ' +
          (tag === 'code' ? 'monospace' : family);
        const fill = tag === 'strong' ? '#dc0032' : tag === 'code' ? '#137327' : color;
        measure.font = font;
        const units = tag === 'code' && measure.measureText(text).width <= width ? [text] : words(text, width);
        for (const segment of units) {
          const w = measure.measureText(segment).width;
          if (segment === '\n' || line.width + w > width) {
            line = { runs: [], width: 0 };
            lines.push(line);
            if (segment === '\n') continue;
          }
          const run = line.runs.at(-1);
          if (run && run.tag === tag) {
            run.value += segment;
            run.width += w;
          } else line.runs.push({ tag, value: segment, font, fill, width: w });
          line.width += w;
        }
      }
      const step = Math.round(size * 1.6);
      return {
        height: lines.length * step,
        paint(left, top, align) {
          for (const line of lines) {
            const extra = width - line.width;
            let x = left + (align === 'right' ? extra : align === 'center' ? extra / 2 : 0);
            for (const run of line.runs) {
              if (run.tag === 'code') box(x, top, run.width, size + 4, 3, '#f4f5f4');
              text(run.value, x, top + size, run.font, run.fill, run.width);
              if (run.tag === 'del') box(x, top + size * .65, run.width, 1, 0, run.fill);
              x += run.width;
            }
            top += step;
          }
        }
      };
    }
    for (const block of blocks(body)) {
      if (block.tag === 'pre') {
        const font = '15px ui-monospace, Menlo, Consolas, monospace';
        const lines = wrap(block.text.replaceAll('\t', '    '), font, inner - 28);
        box(pad, y, inner, lines.length * 24 + 20, 10, '#f6f6f8');
        y += 10;
        for (const line of lines) {
          text(line, pad + 14, y + 15, font, ink, inner - 28);
          y += 24;
        }
        y += 10;
      } else if (block.rows) {
        // Split wide tables into column groups rather than squeezing the text.
        for (let start = 0; start < block.align.length; start += 3) {
          const cellWidth = inner / Math.min(3, block.align.length - start);
          block.rows.forEach((row, index) => {
            const cells = row.slice(start, start + 3).map(v => layout(v, cellWidth - 18, 15, index === 0));
            const height = Math.max(...cells.map(cell => cell.height)) + 14;
            box(pad, y, inner, height + 1, 0, rule);
            cells.forEach((cell, i) => {
              const x = pad + cellWidth * i;
              box(x + 1, y + 1, cellWidth - 2, height - 1, 0, index ? '#fff' : '#f7f7f8');
              cell.paint(x + 9, y + 7, block.align[start + i]);
            });
            y += height;
          });
          y += 8;
        }
      } else if (block.items) {
        block.items.forEach((item, i) => {
          const marker = block.tag === 'ol' ? (block.start + i) + '.' : '•';
          const inset = Math.max(18, marker.length * 10 + 5);
          text(marker, pad, y + 16, '500 16px ' + family, ink, inset - 4);
          const row = layout(item, inner - inset, 16);
          row.paint(pad + inset, y);
          y += row.height + 4;
        });
      } else {
        const heading = block.tag.startsWith('h');
        const quote = block.tag === 'blockquote';
        const inset = quote ? 14 : 0;
        const row = layout(block.text, inner - inset, heading ? 19 : 16, heading, quote ? muted : ink);
        if (quote) box(pad, y, 3, row.height, 1, rule);
        row.paint(pad + inset, y);
        y += row.height;
      }
      y += 9;
    }
  }

  function png(w, h, scale = 2) {
    if (h > 30000) throw new Error('对话太长，无法放进一张图片。');
    scale = Math.min(scale, Math.floor(30000 / h));
    const canvas = new OffscreenCanvas(Math.ceil(w * scale), Math.ceil(h * scale));
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, Math.ceil(w), Math.ceil(h));
    for (const paint of draw) paint(ctx);
    return canvas.convertToBlob({ type: 'image/png' });
  }

  // Check the proposed strip, including the leader. Lossy WebP adds slight
  // variations even to a flat background.
  function clearStrip(x, y, width, height) {
    const { width: w, height: h } = measure.canvas;
    if (x >= w || y >= h) return true;
    const pixels = measure.getImageData(x, y, Math.min(width, w - x), Math.min(height, h - y)).data;
    for (let i = 4; i < pixels.length; i += 4) {
      for (let c = 0; c < 3; c++) if (Math.abs(pixels[i + c] - pixels[c]) > 24) return false;
    }
    return true;
  }

  // A callout may extend beyond the crop, but must not cover adjacent controls.
  function annotatedImage(image, bounds, message) {
    const fit = Math.min(1, 620 / image.width, 600 / image.height);
    const w = Math.max(1, Math.round(image.width * fit)), h = Math.max(1, Math.round(image.height * fit));
    const font = '650 17px ' + family;
    const lines = wrap(message.body, font, 286);
    measure.font = '400 13px ' + family;
    const minWidth = Math.max(162, measure.measureText(message.meta).width);
    measure.font = font;
    const bw = Math.ceil(lines.reduce((size, line) => Math.max(size, measure.measureText(line).width), minWidth)) + 36;
    const bh = lines.length * 25 + 51;
    const margin = 18, gap = 42;
    const left = bounds ? bounds.left * w : 0, right = bounds ? bounds.right * w : w;
    const top = bounds ? bounds.top * h : 0, bottom = bounds ? bounds.bottom * h : h;
    const cx = (left + right) / 2, cy = (top + bottom) / 2;
    const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

    let x = (w - bw) / 2, y = h + 20, direction;
    if (bounds) {
      measure.canvas.width = w;
      measure.canvas.height = h;
      measure.drawImage(image, 0, 0, w, h);
      const sideY = clamp(cy - bh / 2, 0, h - bh);
      const belowX = clamp(cx - bw / 2, 0, w - bw);
      const sideFree = clearStrip(Math.ceil(right + 3), sideY, gap + bw, bh);
      const belowFree = clearStrip(belowX, Math.ceil(bottom + 3), bw, gap + bh);
      const preferSide = right + gap + bw <= w || h > w || w - right < gap || !belowFree;
      if (sideFree && preferSide && bh <= h + gap) {
        x = right + gap;
        y = sideY;
        direction = 'right';
      } else if (belowFree) {
        x = belowX;
        y = bottom + gap;
        direction = 'below';
      } else {
        x = belowX;
      }
    }
    const dx = margin - Math.min(0, x);
    const width = Math.max(w, x + bw) + dx + margin;
    const height = Math.max(h, y + bh) + margin + 38;
    draw.push(ctx => {
      ctx.translate(dx, margin);
      ctx.drawImage(image, 0, 0, w, h);
      ctx.strokeStyle = color;
      if (bounds) {
        ctx.beginPath();
        ctx.roundRect(left, top, right - left, bottom - top, 2);
        ctx.fillStyle = color + '0c';
        ctx.fill();
        ctx.lineWidth = 2.8;
        ctx.stroke();
      }

      // Draw a single silhouette so the tail has neither a seam nor its own shadow.
      const side = direction === 'right';
      const tip = side ? clamp(cy - y, 20, bh - 20) : clamp(cx - x, 20, bw - 20);
      ctx.save();
      ctx.translate(x, y);
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (side) { ctx.moveTo(-gap, cy - y); ctx.lineTo(-10, tip); }
      if (direction === 'below') { ctx.moveTo(cx - x, -gap); ctx.lineTo(tip, -10); }
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(13, 0);
      if (direction === 'below') {
        ctx.lineTo(tip - 9, 0); ctx.lineTo(tip, -12); ctx.lineTo(tip + 9, 0);
      }
      ctx.arcTo(bw, 0, bw, bh, 13);
      ctx.arcTo(bw, bh, 0, bh, 13);
      ctx.arcTo(0, bh, 0, 0, 13);
      if (side) {
        ctx.lineTo(0, tip + 9); ctx.lineTo(-12, tip); ctx.lineTo(0, tip - 9);
      }
      ctx.arcTo(0, 0, bw, 0, 13);
      ctx.closePath();
      ctx.shadowColor = '#15192429';
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 6;
      ctx.fillStyle = 'white';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = '#dadbdd';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.font = font;
      ctx.fillStyle = ink;
      lines.forEach((line, i) => ctx.fillText(line, 18, 30 + i * 25));
      ctx.font = '400 13px ' + family;
      ctx.fillStyle = muted;
      ctx.fillText(message.meta, 18, bh - 16);
      ctx.restore();

      // Older attachments only have a baked-in outline. Label the note itself
      // rather than guessing a position from today's page.
      ctx.font = '650 14px ' + family;
      const pinWidth = Math.max(23, Math.ceil(ctx.measureText(number).width) + 12);
      const px = clamp(bounds ? right : x, pinWidth / 2 - dx + 3, width - dx - pinWidth / 2 - 3);
      const py = bounds ? top : y;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(px - pinWidth / 2, py - 12, pinWidth, 23, 7);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = 'white';
      ctx.fillText(number, px, py + 4);
      ctx.font = '500 12px ' + family;
      ctx.fillStyle = '#848486';
      ctx.textAlign = 'left';
      if (photo.caption) ctx.fillText(photo.caption, 0, height - margin - 13);
      ctx.textAlign = 'right';
      ctx.fillText('DraftPins', width - dx - margin, height - margin - 13);
    });
    return png(width, height);
  }

  let image;
  if (photo) {
    image = new Image();
    image.src = photo.data;
    await image.decode();
    if (mode === 'photo') {
      draw.push(ctx => ctx.drawImage(image, 0, 0));
      return png(image.width, image.height, 1);
    }
    if (mode === 'current' && messages[0].format !== 'markdown' && !messages[0].imageIds.length) return annotatedImage(image, photo.bounds, messages[0]);
  }

  let y = 24;
  const badge = '#' + number;
  measure.font = '650 14px ' + family;
  const badgeWidth = Math.ceil(measure.measureText(badge).width) + 18;
  box(pad, y, badgeWidth, 26, 8, color + '18');
  text(badge, pad + 9, y + 18, measure.font, color, badgeWidth - 18);
  paragraph(title, 18, 26, 650, ink, badgeWidth + 10, 2);
  y += 6;
  paragraph(location, 13, 20, 400, muted, 0, 2);
  if (photo) {
    const fit = Math.min(inner / image.width, 420 / image.height);
    const w = image.width * fit, h = image.height * fit, top = y + 14;
    box(pad - 1, top - 1, inner + 2, h + 2, 10, rule);
    draw.push(ctx => {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(pad, top, inner, h, 9);
      ctx.clip();
      ctx.fillStyle = '#f7f7f6';
      ctx.fillRect(pad, top, inner, h);
      ctx.drawImage(image, (width - w) / 2, top, w, h);
      ctx.restore();
    });
    y = top + h + 6;
    if (photo.caption) paragraph(photo.caption, 12, 17, 400, muted);
  }
  for (const [index, message] of messages.entries()) {
    y += 16;
    box(pad, y, inner, 1, 0, rule);
    y += 15;
    if (message.quote) {
      const top = y;
      paragraph(message.quote, 13, 20, 400, muted, 11, 2);
      box(pad, top, 3, y - top, 1, color);
      y += 6;
    }
    if (message.format === 'markdown') markdown(message.body);
    else if (message.body) paragraph(message.body, index ? 16 : 18, index ? 25 : 28, index ? 400 : 600, ink);
    for (const id of message.imageIds) {
      if (y > 30000) throw new Error('对话太长，无法放进一张图片。');
      const reference = new Image();
      reference.src = await loadImage(id);
      await reference.decode();
      const fit = Math.min(1, inner / reference.width, 480 / reference.height);
      const w = reference.width * fit, h = reference.height * fit, top = y + 8;
      draw.push(ctx => ctx.drawImage(reference, pad, top, w, h));
      y = top + h;
    }
    y += 5;
    paragraph(message.meta, 12, 18, 400, muted);
  }
  text('DraftPins', width - pad - 62, y - 6, '600 12px ' + family, muted, 62);
  return png(width, Math.ceil(y + 24));
};
