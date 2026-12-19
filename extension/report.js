globalThis.downloadNotesReport = async function (title, rows, loadThread) {
  const { clock, downloadFile } = globalThis.prototypeNotesSharing;
  const report = await globalThis.prototypeNotesReport(title, clock(new Date()), rows, loadThread);
  const name = title.replace(/[\\/:*?"<>|]/g, '-').slice(0, 60);
  downloadFile(report, `DraftPins-${name}-评审单.html`);
};

// A self-contained document: only saved attachments and the current wording of each message.
globalThis.prototypeNotesReport = async function (title, date, rows, loadThread) {
  const { readable, render, style } = globalThis.prototypeNotesMarkdown;
  const states = { open: '未解决', partial: '部分解决', resolved: '已解决' };
  const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const index = [], articles = [];
  const conversations = new Map();
  let section, pageCount = 0;

  function addPhotos(photos) {
    for (const photo of photos) {
      articles.push(`<figure><img alt="原位置截图" src="${escape(photo.data)}">
        <figcaption>${escape(photo.caption)}</figcaption></figure>`);
    }
  }

  // Keep images in separate Blob parts instead of building one large UTF-16 string.
  for (const row of rows) {
    if (row.section && section !== row.section) {
      section = row.section;
      const key = 'page-' + ++pageCount;
      index.push(`<a class="page" href="#${key}"><span>${escape(section.title)}</span></a>`);
      articles.push(`<h2 id="${key}">${escape(section.title)}<small>${escape(section.url)}</small></h2>`);
    }
    const { number, color, title: path, location, messages, photos, loadImage } = await loadThread(row);
    const state = globalThis.prototypeNotesSharing.solutionStatus(row.thread);
    const solutions = row.thread.solutions ?? [];
    const id = section ? `page-${pageCount}-pin-${number}` : 'pin-' + number;
    const badge = `<b style="color:${color}">#${number}</b>`;
    const place = path === (section?.title ?? title) ? location : path + ' › ' + location;
    // Numbers can repeat across prototypes. Only an identical thread ID shares a discussion.
    const original = conversations.get(row.thread.id);
    if (original) {
      articles.push(`<aside><a href="#${original}">${badge}${escape(place)} · 查看关联批注 ↑</a>`);
      addPhotos(photos);
      articles.push('</aside>');
      continue;
    }
    conversations.set(row.thread.id, id);
    const preview = readable(messages[0]) || '［图片］';
    index.push(`<a href="#${id}">${badge}<span>${escape(preview.slice(0, 80))}</span></a>`);
    articles.push(`<article id="${id}"><header>${badge}<span class="pin-context"><strong>批注位置：</strong> ${escape(place)}</span>
      <strong class="${state}">${states[state]}</strong></header>`);
    for (const [i, message] of messages.entries()) {
      if (i) articles.push('<section>');
      if (message.quote) articles.push(`<blockquote>${escape(message.quote)}</blockquote>`);
      if (message.body) articles.push(render(message).outerHTML);
      for (const imageId of message.imageIds) {
        articles.push(`<img alt="消息图片" src="${escape(await loadImage(imageId))}">`);
      }
      articles.push(`<small>${i ? '回复 · ' : ''}${escape(message.meta)}</small>`);
      if (i) articles.push('</section>');
      else addPhotos(photos);
    }
    if (solutions.length) {
      articles.push('<section class="solutions"><strong>解决方案</strong>');
      for (const solution of solutions) articles.push(render(solution).outerHTML);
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
h2{font-size:20px;line-height:1.4;margin:36px 0 14px;scroll-margin:20px;break-after:avoid}
h2:first-child{margin-top:0}
h2 small{font-weight:400}
.page{font-weight:650}
.page:not(:first-child){border-top:1px solid #e4e1db;border-radius:0;margin-top:12px;padding-top:14px}
aside{padding:12px 18px;background:#edeae5;border-radius:12px;break-inside:avoid}
aside a{padding:0}
small,figcaption{display:block;color:#696661;font-size:13px;margin-top:6px}
main{display:grid;grid-template-columns:25% minmax(0,1fr);gap:32px;margin-top:28px}
nav{position:sticky;top:20px;align-self:start;max-height:calc(100vh - 40px);overflow:auto}
a,header{display:flex;align-items:baseline;gap:12px;font-size:14px}
a{color:inherit;text-decoration:none;padding:8px;border-radius:6px}
a:hover{background:#eae8e3}
a span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
b{flex:none;font-variant-numeric:tabular-nums}
article{background:white;padding:24px 28px;border:1px solid #e4e1db;border-radius:14px;scroll-margin:20px}
:is(article,aside)+:is(article,aside){margin-top:18px}
article:target{border-color:#99958f}
header{margin-bottom:12px;color:#625f5b}
header b{font-size:17px}
header>strong{margin-left:auto;flex:none;font-size:13px}
.open{color:#9b4a16}.partial{color:#7350a0}.resolved,.solutions strong{color:#176445}
p,blockquote{margin:0;white-space:pre-wrap}
article>.note{font-size:16px}
article>.note,article>section{max-width:46em}
article>blockquote{margin-bottom:12px}
article .pin-context{white-space:pre-wrap}
article .pin-context strong{font-size:inherit}
article .note+small{margin-top:12px}
img{display:block;max-width:100%;height:auto;margin-top:12px;border-radius:7px;border:1px solid #e7e4e0}
figure{margin:16px 0 0}
section{margin-top:18px;padding-top:16px;border-top:1px solid #ebe9e5}
blockquote{padding-left:12px;margin-bottom:8px;border-left:3px solid #d6d2ce;color:#625f5b;font-size:14px}
.solutions{border:0;border-radius:8px;padding:14px 18px;background:#edf6f0}
.solutions>.note{margin-top:6px}
${style}
@media(max-width:760px),print{body{padding:18px}main{display:block;margin-top:20px}nav{display:none}article{padding:18px}}
@media print{
  body{background:white}
  main>div>h2:not(:first-child){break-before:page}
  article,figure,section{break-inside:avoid}
  .prose .table-wrap{overflow:visible}
  .prose table{overflow:visible;table-layout:fixed}
  .prose :is(th,td){min-width:0}
  .prose table .right{white-space:normal}
  thead{display:table-header-group}
  header{break-after:avoid}
  img{max-height:65vh;object-fit:contain}
}
</style></head><body>
<h1>${escape(title)} · 评审单</h1>
<small>共 ${pageCount ? pageCount + ' 个网址，' : ''}${conversations.size} 条批注　·　${escape(date)}　·　DraftPins</small>
<main><nav aria-label="批注目录">`, ...index, '</nav><div>', ...articles, '</div></main></body></html>'],
  { type: 'text/html;charset=utf-8' });
};
