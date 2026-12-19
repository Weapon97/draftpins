// The same paper at screen, preview and print sizes. Markdown rules are shared with the sidebar.
globalThis.prototypeNotesReportStyle = `
*{box-sizing:border-box}
body{margin:0;background:#f6f6f7;padding:32px 16px}
h1,h2,p,blockquote{margin:0}
.report{--line:#e6e6e9;--dim:#666971;--green:#126e4d;--grid:62px minmax(0,1fr) minmax(95px,24%) 86px;
  color:#232427;background:white;border:1px solid var(--line);border-radius:14px;
  margin:auto;max-width:860px;padding:36px 46px 20px;overflow-wrap:anywhere;
  font:16px/1.74 system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
header,footer,.info,.brand,.subject,.state,.columns{display:flex;align-items:center}
header,footer{justify-content:space-between;flex-wrap:wrap;gap:7px 16px}
header{display:grid;grid-template-columns:minmax(0,1fr) auto;border-bottom:1px solid var(--line);padding-bottom:18px}
h1{font-size:25px;line-height:1.4;letter-spacing:-.02em}
h1 small{font-size:14px;font-weight:500;margin-left:10px;color:var(--dim);white-space:nowrap}
.brand{font-size:15px;letter-spacing:-.4px;gap:6px}
.brand::before{content:"";width:21px;height:21px;background:radial-gradient(ellipse 1px 2px at 40% 49%,#222 85%,transparent),radial-gradient(ellipse 1px 2px at 61% 49%,#222 85%,transparent),radial-gradient(ellipse 7px 6px,#fff 90%,transparent),#24252a;border-radius:6px;transform:rotate(-6deg)}
.info,footer,.module,.meta,.columns,.page-title small,.photo summary,.directory summary{font-size:13px;color:var(--dim);font-weight:400}
.info{flex-basis:100%;gap:10px;flex-wrap:wrap}
.info span{border-left:1px solid var(--line);padding-left:12px;line-height:1.4}
footer{margin-top:20px;font-size:12px}
summary{cursor:pointer;list-style:none}
summary::-webkit-details-marker{display:none}
summary:focus-visible,a:focus-visible{outline:2px solid #333;outline-offset:3px}
header:not(:has(.directory)) .info,.directory[open]{grid-column:1/-1}
.directory summary{padding:2px 0;text-align:right;font-weight:550}
.directory summary:after,.subject:after,.photo summary:after{content:'';display:inline-block;width:7px;height:7px;border:solid #71717b;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg);margin:0 6px 1px 10px;flex:none}
details[open]>summary:after{transform:rotate(45deg)}
nav{display:grid;margin-bottom:10px}
nav a{padding:4px 0;text-decoration:none;color:inherit;font-size:14px}
nav .page{font-weight:650;margin-top:6px}
a:hover,.subject:hover span:first-of-type{color:#7142ad}
.record{border-bottom:1px solid var(--line);scroll-margin:16px}
.record:target{border-bottom-color:#745799}
.subject{gap:12px;line-height:1.5;padding:17px 0;font-weight:560}
.subject span:first-of-type{flex:1;min-width:0}
.subject:after{margin-left:0}
.number{font-size:14px;font-variant-numeric:tabular-nums;white-space:nowrap}
.record[open]>.subject{font-size:20px;font-weight:660;padding:20px 0 0}
.record[open]>.subject .number{font-size:16px}
.record[open] .excerpt{display:none}
.state{color:var(--dim);font-size:13px;gap:6px;white-space:nowrap;margin-left:auto;font-weight:500}
.state:before{content:'';width:7px;height:7px;background:#7442bd;border-radius:50%}
.state.resolved{color:var(--green)}
.resolved:before{background:var(--green)}
.partial:before{background:#a95511}
article{padding:15px 0 24px}
article>*+*,.reply>*+*,.solutions>*+*{margin-top:14px}
.pin-context,.pin-quote{font-size:15px;white-space:pre-wrap}
.report .note{line-height:1.74}
.report .prose>*+*{margin-top:14px}
.meta{display:block;margin-top:9px}
.reply{padding-top:16px;border-top:1px solid var(--line)}
.solutions{padding:14px 18px;border-radius:9px;background:#f6f8f7}
.solutions>strong{color:var(--green);font-size:15px}
.solutions .note{margin-top:6px}
.section-title,.page-title{font-size:19px;line-height:1.45;margin:26px 0 4px;scroll-margin:16px}
.page-title small{display:block;margin:5px 0 10px}
.photo summary{width:fit-content}
img{display:block;max-width:100%;height:auto;margin:12px 0 0;border:1px solid var(--line);border-radius:8px}
.columns,:is(.list,.decisions) .record>.subject{display:grid;grid-template-columns:var(--grid);gap:12px;padding:12px 8px;align-items:center;font-size:15px;font-weight:500}
.columns{font-size:13px;font-weight:500;background:#f8f8f9;padding-block:9px;margin-top:18px;border-block:1px solid var(--line)}
.columns span:last-child{text-align:right}
:is(.list,.decisions) .record>.subject:after{display:none}
:is(.list,.decisions) .record>.subject .number{font-size:14px}
:is(.list,.decisions) .record[open]>.subject{background:#f8f8f9;box-shadow:inset 3px 0 #222}
.comparison{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-top:18px}
.comparison>.prose{border-top:2px solid var(--line);padding-top:10px}
.comparison>.prose:first-child :is(h2,h3,h4){color:#dc0032}
@media(max-width:720px){
  body{padding:0}
  .report{--grid:48px minmax(0,1fr) 76px;padding:20px 16px;border:0;border-radius:0;font-size:15px}
  h1{font-size:20px}
  .subject{font-size:15px;gap:8px}
  .record[open]>.subject{font-size:17px}
  .info,.state,.meta{font-size:12px}
  .columns span:nth-child(3){display:none}
  :is(.list,.decisions) .record>.subject{gap:4px 8px;padding-inline:4px;font-size:14px}
  .module{grid-area:2/2;font-size:12px}
  .comparison{grid-template-columns:1fr}
}
@media(max-width:520px){
  .brand{display:none}
  h1{grid-column:1/-1}
  :is(.full,.product,.bugs) .subject{display:grid;grid-template-columns:1fr auto auto;gap:4px 10px}
  .subject span:first-of-type{grid-area:2/1/3/-1}
  :is(.list,.decisions) .subject span:first-of-type{grid-area:1/2}
}
@media print{
  body{padding:0;background:#fff}
  .report{border:none;padding:0;max-width:none;font-size:11pt}
  .record>.subject:after,.photo summary:after,.directory{display:none}
  .subject,.pin-context,.photo summary,h1,h2,th{break-after:avoid}
  .meta,article,.pin-quote{break-before:avoid}
  .record:not(:has(table,img)){break-inside:avoid}
  .page-title~.page-title{break-before:page}
  .record[open] .subject{font-size:14pt}
  .record article{padding:8px 0 14px}
  p{widows:2;orphans:2}
  .report .prose .table-wrap{overflow:visible}
  .report .prose table{overflow:visible;table-layout:fixed}
  .report .prose :is(th,td){min-width:0}
  .report .prose table .right,.report .prose .amount{white-space:normal}
  thead{display:table-header-group}
  .comparison{display:block}
  .comparison>div+div{margin-top:12px}
  img{max-height:65vh;object-fit:contain;break-inside:avoid}
}
`;
