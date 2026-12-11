(() => {
  function lines(before, after) {
    const oldLines = before.split(/\r?\n/);
    const newLines = after.split(/\r?\n/);
    let head = 0;
    let tail = 0;
    while (head < Math.min(oldLines.length, newLines.length) && oldLines[head] === newLines[head]) head++;
    while (tail < Math.min(oldLines.length, newLines.length) - head &&
      oldLines[oldLines.length - 1 - tail] === newLines[newLines.length - 1 - tail]) tail++;
    const left = oldLines.slice(head, oldLines.length - tail);
    const right = newLines.slice(head, newLines.length - tail);
    const rows = [];

    if (left.length && right.length && left.length * right.length <= 500000) {
      const width = right.length + 1;
      const lengths = new Uint32Array((left.length + 1) * width);
      for (let i = left.length - 1; i >= 0; i--) {
        for (let j = right.length - 1; j >= 0; j--) {
          const k = i * width + j;
          lengths[k] = left[i] === right[j] ? 1 + lengths[k + width + 1] : Math.max(lengths[k + width], lengths[k + 1]);
        }
      }
      let i = 0, j = 0;
      while (i < left.length || j < right.length) {
        if (i < left.length && j < right.length && left[i] === right[j]) rows.push([' ', left[i++]]);
        else if (i < left.length && (j === right.length || lengths[(i + 1) * width + j] >= lengths[i * width + j + 1])) {
          rows.push(['−', left[i++]]);
        } else rows.push(['+', right[j++]]);
      }
    } else {
      for (const line of left) rows.push(['−', line]);
      for (const line of right) rows.push(['+', line]);
    }

    // Single-line HTML is common; show the changed span with a little surrounding context.
    if (rows.length === 2 && rows[0][0] === '−' && rows[1][0] === '+') {
      const a = rows[0][1], b = rows[1][1];
      let start = 0, end = 0;
      while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
      while (end < Math.min(a.length, b.length) - start && a[a.length - end - 1] === b[b.length - end - 1]) end++;
      for (const row of rows) {
        row[1] = (start > 48 ? '…' : '') + row[1].slice(Math.max(0, start - 48), row[1].length - Math.max(0, end - 48)) + (end > 48 ? '…' : '');
      }
    }
    return [
      ...oldLines.slice(Math.max(0, head - 2), head).map(line => [' ', line]),
      ...rows,
      ...oldLines.slice(oldLines.length - tail, oldLines.length - Math.max(0, tail - 2)).map(line => [' ', line])
    ];
  }

  globalThis.prototypeNotesDiff = lines;
})();
