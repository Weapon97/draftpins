// Lay out the saved conversation, independent of panel size, scroll position and page styles.
globalThis.prototypeNotesImage = async function ({ title, number, color, location, photo, messages }) {
  const width = 520, pad = 28, inner = width - pad * 2;
  const ink = '#201f1e', muted = '#65625e', rule = '#e8e6e3';
  const family = 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
  const measure = new OffscreenCanvas(1, 1).getContext('2d');
  const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });
  const draw = [];
  let y = 24;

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

  function paragraph(value, size, lineHeight, weight, fill, inset = 0, limit = Infinity) {
    const font = weight + ' ' + size + 'px ' + family;
    measure.font = font;
    let line = '', count = 0;
    function flush() {
      text(line, pad + inset, y + size, font, fill, inner - inset);
      y += lineHeight;
      line = '';
      count++;
    }
    for (const { segment } of segmenter.segment(value)) {
      if (segment.includes('\n') || measure.measureText(line + segment).width > inner - inset) {
        if (count + 1 === limit) {
          line += '…';
          flush();
          return;
        }
        flush();
        if (segment.includes('\n')) continue;
      }
      line += segment;
    }
    flush();
  }

  const badge = '#' + number;
  measure.font = '650 14px ' + family;
  const badgeWidth = Math.ceil(measure.measureText(badge).width) + 18;
  box(pad, y, badgeWidth, 26, 8, color + '18');
  text(badge, pad + 9, y + 18, measure.font, color, badgeWidth - 18);
  paragraph(title, 18, 26, 650, ink, badgeWidth + 10, 2);
  y += 6;
  paragraph(location, 13, 20, 400, muted, 0, 2);
  if (photo) {
    const image = new Image();
    image.src = photo.data;
    await image.decode();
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
    paragraph(photo.caption, 12, 17, 400, muted);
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
    paragraph(message.body, index ? 16 : 18, index ? 25 : 28, index ? 400 : 600, ink);
    y += 5;
    paragraph(message.meta, 12, 18, 400, muted);
  }
  text('DraftPins', width - pad - 62, y - 6, '600 12px ' + family, muted, 62);
  const height = Math.ceil(y + 24);
  if (height > 30000) throw new Error('对话太长，无法放进一张图片。');
  const scale = Math.min(2, Math.floor(30000 / height));
  const canvas = new OffscreenCanvas(width * scale, height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  for (const paint of draw) paint(ctx);
  return canvas.convertToBlob({ type: 'image/png' });
};
