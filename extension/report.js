// A self-contained document: only saved attachments and the current wording of each message.
globalThis.prototypeNotesReport = async function (title, date, rows, loadThread) {
  const states = { open: '未解决', partial: '部分解决', resolved: '已解决' };
  const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const index = [], articles = [];

  // Keep images in separate Blob parts instead of building one large UTF-16 string.
  for (const row of rows) {
    const { number, color, title: path, location, state, messages, photos, loadImage, solutions } = await loadThread(row);
    const id = 'pin-' + number;
    const badge = `<b style="color:${color}">#${number}</b>`;
    const preview = messages[0].body || '［图片］';
    index.push(`<a href="#${id}">${badge}<span>${escape(preview.slice(0, 80))}</span></a>`);
    const place = path === title ? location : path + ' › ' + location;
    articles.push(`<article id="${id}"><header>${badge}<span>${escape(place)}</span>
      <strong class="${state}">${states[state]}</strong></header>`);
    for (const [i, message] of messages.entries()) {
      if (i) articles.push('<section>');
      if (message.quote) articles.push(`<blockquote>${escape(message.quote)}</blockquote>`);
      if (message.body) articles.push(`<p>${escape(message.body)}</p>`);
      for (const imageId of message.imageIds) {
        articles.push(`<img alt="消息图片" src="${escape(await loadImage(imageId))}">`);
      }
      articles.push(`<small>${i ? '回复 · ' : ''}${escape(message.meta)}</small>`);
      if (i) articles.push('</section>');
      else for (const photo of photos) {
        articles.push(`<figure><img alt="原位置截图" src="${escape(photo.data)}">
          <figcaption>${escape(photo.caption)}</figcaption></figure>`);
      }
    }
    if (solutions.length) {
      articles.push('<section class="solutions"><strong>解决方案</strong>');
      for (const solution of solutions) articles.push(`<p>${escape(solution.body)}</p>`);
      articles.push('</section>');
    }
    articles.push('</article>');
  }

  return new Blob([`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)} · 评审单</title>
<style>
*{box-sizing:border-box}
body{margin:0 auto;max-width:1120px;padding:40px 32px;color:#222120;background:#f7f6f3;font:15px/1.65 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
h1{font-size:26px;line-height:1.35;letter-spacing:-.02em;margin:0 0 8px}
small,figcaption{display:block;color:#696661;font-size:13px;margin-top:6px}
main{display:grid;grid-template-columns:25% minmax(0,1fr);gap:32px;margin-top:28px}
nav{position:sticky;top:20px;align-self:start;max-height:calc(100vh - 40px);overflow:auto}
a,header{display:flex;align-items:baseline;gap:12px;font-size:14px}
a{color:inherit;text-decoration:none;padding:8px;border-radius:6px}
a:hover{background:#eae8e3}
a span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
b{flex:none;font-variant-numeric:tabular-nums}
article{background:white;padding:24px 28px;border:1px solid #e4e1db;border-radius:14px;scroll-margin:20px}
article+article{margin-top:18px}
article:target{border-color:#99958f}
header{margin-bottom:12px;color:#625f5b}
header b{font-size:17px}
header strong{margin-left:auto;flex:none;font-size:13px}
.open{color:#9b4a16}.partial{color:#7350a0}.resolved,.solutions strong{color:#176445}
p,blockquote{margin:0;white-space:pre-wrap}
article>p{font-size:18px;font-weight:600}
img{display:block;max-width:100%;height:auto;margin-top:12px;border-radius:7px;border:1px solid #e7e4e0}
figure{margin:16px 0 0}
section{margin-top:18px;padding-top:16px;border-top:1px solid #ebe9e5}
blockquote{padding-left:12px;margin-bottom:8px;border-left:3px solid #d6d2ce;color:#625f5b;font-size:14px}
.solutions{border:0;border-radius:8px;padding:14px 18px;background:#edf6f0}
.solutions p{margin-top:6px}
@media(max-width:760px),print{body{padding:18px}main{display:block;margin-top:20px}nav{display:none}article{padding:18px}}
@media print{body{background:white}article,figure,section{break-inside:avoid}img{max-height:65vh;object-fit:contain}}
</style></head><body>
<h1>${escape(title)} · 评审单</h1>
<small>共 ${rows.length} 条批注　·　${escape(date)}　·　DraftPins</small>
<main><nav aria-label="批注目录">`, ...index, '</nav><div>', ...articles, '</div></main></body></html>'],
  { type: 'text/html;charset=utf-8' });
};
