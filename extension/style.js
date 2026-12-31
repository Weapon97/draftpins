globalThis.prototypeNotesStyle = `
:host{all:initial!important;position:fixed!important;inset:0!important;width:auto!important;height:auto!important;margin:0!important;border:0!important;padding:0!important;background:transparent!important;display:block!important;pointer-events:none!important;z-index:2147483647!important;overflow:visible!important;color-scheme:light!important}
:host::backdrop{pointer-events:none;background:transparent}
*{box-sizing:border-box}
[hidden]{display:none!important}
.ui{font:14px/1.5 system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:#222120;--muted:#625f5b;--line:#e7e4e0;--stroke:#d6d2ce;--panel:#fcfbf9;--surface:#f1efec;--hover:#e9e6e2;--ink:#1d1c1b;--ink-hover:#393633;--shadow:0 12px 40px #201c1924,0 2px 8px #201c1910}
button,textarea,select{font:inherit;color:inherit}
button{cursor:pointer}
button:disabled{opacity:.55;cursor:default}
button:focus-visible,textarea:focus-visible,select:focus-visible,summary:focus-visible,pre:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
button.action{display:inline-flex;align-items:center;justify-content:center;gap:5px;background:#fff;border:1px solid var(--stroke);border-radius:999px;padding:6px 12px;min-height:34px;font-weight:550}
button.action:hover:enabled{background:var(--surface)}
button.primary{background:var(--ink);color:#fff;border-color:var(--ink)}
button.primary:hover:enabled{background:var(--ink-hover);border-color:var(--ink-hover)}
button.link{border:0;padding:3px 0;background:none;color:var(--ink);font-weight:550;text-align:left}
button.link:hover:enabled{text-decoration:underline}
.drawer{pointer-events:auto;position:absolute;top:12px;right:12px;bottom:12px;width:min(398px,calc(100vw - 24px));background:var(--panel);border:1px solid var(--line);border-radius:20px;box-shadow:var(--shadow);display:flex;flex-direction:column;overflow:hidden}
.launcher{position:absolute;left:50%;bottom:max(22px,env(safe-area-inset-bottom));translate:-50% 0;pointer-events:auto;width:max-content;max-width:calc(100vw - 24px);display:flex;align-items:center;gap:4px;padding:5px;border:1px solid var(--stroke);border-radius:15px;background:var(--panel);box-shadow:0 5px 18px #201c1926,0 1px 3px #201c1910}
.launcher-action{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:38px;padding:5px 12px;border:0;border-radius:9px;background:none;font-weight:600;white-space:nowrap}
.launcher{z-index:2;flex-wrap:wrap;justify-content:center;user-select:none}
.launcher.moved{bottom:auto;translate:none}
.toolbar-grip{background:none;border:0;border-radius:7px;color:#99958f;width:22px;height:36px;display:grid;place-items:center;cursor:grab;touch-action:none;padding:0}
.toolbar-grip::before{content:'';width:12px;height:18px;background:radial-gradient(circle,currentColor 1.25px,transparent 1.5px) 0 0/6px 6px}
.toolbar-grip:hover,.toolbar-grip:active{background:var(--surface);color:var(--ink)}
.toolbar-grip:active{cursor:grabbing}
.launcher .icon-button{width:28px;height:36px;color:var(--muted)}
.launcher .icon-button:hover{color:var(--ink)}
.launcher:not(.collapsed) .toolbar-toggle{position:relative;margin-left:7px;width:32px}
.launcher:not(.collapsed) .toolbar-toggle::before{content:'';position:absolute;left:-6px;height:20px;width:1px;background:var(--stroke)}
.launcher:not(.collapsed) .toolbar-toggle svg:not(:first-child),.launcher.collapsed .toolbar-toggle svg:first-child{display:none}
.launcher.collapsed{padding:2px;border-radius:13px}
.launcher.collapsed .toolbar-toggle{display:flex;align-items:center;justify-content:center;gap:5px;width:56px;height:34px;border-radius:10px;color:var(--ink)}
.toolbar-toggle svg:last-child{width:14px;height:14px;color:var(--muted)}
.launcher.has-navigation .launcher-action:has(.list-count){min-width:116px;padding-inline:5px}
.launcher-action.browsing{font-variant-numeric:tabular-nums}
.launcher-action.browsing .list-count{display:none}
.launcher .pending-button{font-size:13px;color:#8c4708;background:#fff0d8;gap:6px;padding-inline:10px;min-height:32px}
.launcher .pending-button::before{content:'';width:7px;height:7px;border-radius:50%;background:#da7d11}
.launcher .pending-button:enabled:hover{background:#ffe4ba}
.launcher .chat-trigger{color:#6842a3}
.launcher .chat-trigger[aria-expanded=true]{background:#eee8f8}
@media(max-width:780px){
  .launcher{gap:2px}
  .launcher-action{padding-inline:8px;gap:4px}
}
@media(max-width:500px){
  .launcher.has-navigation .launcher-action:has(.list-count){min-width:86px}
  .launcher-action:has(.list-count) svg{display:none}
}
.launcher-action svg,.actions svg,.icon-button svg{width:18px;height:18px;flex:none}
.icon-button{display:grid;place-items:center;width:30px;height:30px;border:0;border-radius:8px;color:var(--ink);padding:0;background:none}
.icon-button:not(.primary):hover{background:var(--surface)}
.list-count,.memo-count{color:var(--muted);font-size:12px;font-weight:500;font-variant-numeric:tabular-nums}
.marker-controls{display:flex;align-items:center;border-radius:9px}
.marker-controls:has(:popover-open){background:var(--surface)}
.marker-controls .icon-button{width:22px}
.marker-controls .icon-button svg{width:15px;height:15px}
.marker-toggle{width:32px;justify-content:center;padding:0;color:var(--muted)}
@media(max-width:360px){.launcher-action{padding-inline:8px;gap:5px}.marker-toggle{width:28px;padding:0}}
.launcher-action:not(.primary):hover{background:var(--surface)}
.launcher-action:focus-visible{outline-offset:1px}
.pick{display:flex;align-items:center;gap:8px;min-width:0}
.pick span{padding:4px 0 4px 10px;overflow-wrap:anywhere}
.pick .launcher-action{flex:none;background:var(--surface)}
.pick .launcher-action:hover{background:var(--hover)}
.pick .launcher-action[aria-pressed=true]{background:var(--ink);color:white}
.marquee{position:absolute;inset:0;pointer-events:auto;cursor:crosshair;touch-action:none;user-select:none}
.pick span{min-width:0}
.link-bar{padding-left:10px}
.link-bar svg{flex:none;width:18px;height:18px}
.link-bar span{padding-left:0;max-width:40vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.link-bar button.primary{background:var(--ink)}
.link-bar button.primary:hover:enabled{background:var(--ink-hover)}
@media(max-width:480px){.pick{flex-wrap:wrap;justify-content:center;gap:4px}.pick span{flex-basis:100%;text-align:center;padding:3px}}
.header{padding:15px 16px 10px}
.heading,.line,.actions{display:flex;align-items:center;justify-content:space-between;gap:8px}
.heading{align-items:flex-start}
.actions{justify-content:flex-start;flex-wrap:wrap}
.identity{min-width:0}
.project{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
h1,h2,h3,p{margin:0}
h1{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-size:18px;font-weight:650;line-height:1.35;overflow-wrap:anywhere}
h2{font-size:17px;line-height:1.35;margin:0 0 10px}
h3{font-size:13px;color:var(--muted);margin:6px 0}
.header-meta,.meta{font-size:12px;color:var(--muted)}
.header-meta{margin-top:6px}
.chip{display:inline-block;padding:2px 8px;background:var(--surface);border-radius:999px;color:var(--ink);font-weight:600;white-space:nowrap}
.close{display:grid;place-items:center;background:none;border:0;border-radius:5px;width:28px;height:28px;padding:0;font-size:20px;line-height:1;flex:none;color:var(--muted)}
.close:hover{background:var(--hover)}
.drawer-tools{display:flex;align-items:center;justify-content:space-between;gap:6px 12px;flex-wrap:wrap;padding:0 16px}
.version-notice{display:flex;align-items:center;gap:8px;margin:10px 16px 0;padding:4px 6px 4px 10px;border-radius:10px;background:var(--surface);font-size:12px}
.version-notice strong{flex:1}
.tabs{display:flex;gap:4px;padding:3px;border-radius:999px;background:var(--surface)}
.tabs button{padding:5px 10px;border:0;border-radius:999px;background:none;color:var(--muted);font-size:13px;font-weight:600}
.tabs button:hover{color:var(--ink)}
.tabs [aria-pressed=true]{background:var(--ink);color:#fff}
.tabs [aria-pressed=true]:hover{background:var(--ink-hover);color:#fff}
.content{overflow:auto;flex:1;min-height:0;padding:14px 16px 20px;overscroll-behavior:contain}
.content>*+*{margin-top:12px}
.empty{color:var(--muted);border-top:1px solid var(--line);padding:14px 0}
.list{list-style:none;padding:0;margin:0}
.list li+li{border-top:1px solid var(--line)}
.launcher-action:has(.memo-count) svg{fill:#ffea94;stroke-width:1.6}
.placing-sticky{background:#ffdf5c0d}
.memo-place::before,.placing-sticky~.launcher .pick span::before{content:'';display:inline-block;vertical-align:-1px;width:14px;height:14px;background:linear-gradient(-45deg,transparent 3px,#e4b932 3px 5px,#ffea94 5px)}
.placing-sticky~.launcher .pick span::before{margin-right:7px}
.sticky-tools{gap:14px;font-size:13px}
.sticky-tools:empty{display:none}
.sticky-tools .action{background:#fff3b9;border-color:#eddf97}
.sticky-layer{position:absolute;inset:0;isolation:isolate;overflow:clip}
.sticky,.paper-color{--paper:#fff2ac;--glue:#f7df76;--fold:#efcb52}
[data-color=green]{--paper:#d3f3d9;--glue:#aee5bb;--fold:#8bd29c}
[data-color=blue]{--paper:#dceeff;--glue:#bddffc;--fold:#95c7f1}
[data-color=pink]{--paper:#ffe0e6;--glue:#ffc5d0;--fold:#efa6b3}
.sticky{position:absolute;pointer-events:auto;display:flex;flex-direction:column;width:min(264px,calc(100vw - 20px));max-height:min(340px,calc(100dvh - 28px));border-radius:5px 5px 0 5px;color:#332d24;background:linear-gradient(-45deg,transparent 14px,var(--paper) 14.5px);filter:drop-shadow(0 1px 1px #45330e27) drop-shadow(0 6px 8px #49380d20)}
.sticky:not(.folded,.sticky-editor)::after{content:'';position:absolute;bottom:0;right:0;width:20px;height:20px;border-radius:4px 0 0 0;pointer-events:none;background:linear-gradient(-45deg,transparent 14px,var(--fold) 14.5px);filter:drop-shadow(-1px -1px 1px #553d101a)}
.sticky-head{display:flex;align-items:center;gap:2px;padding:3px 6px;background:color-mix(in srgb,var(--glue) 74%,var(--paper));border-radius:5px 5px 0 0;flex:none}
.sticky-grip{display:flex;align-items:center;align-self:stretch;flex:1;cursor:grab;min-width:26px;touch-action:none;background:none;color:#46380d88;border:none;border-radius:4px}
.sticky-grip::before{content:'';width:12px;height:18px;background:radial-gradient(circle,currentColor 1.3px,transparent 1.5px) 0 0/6px 6px}
.sticky-grip:hover,.sticky-grip:active{color:var(--ink)}
.sticky-grip:active{cursor:grabbing}
.sticky .sticky-head .icon-button,.sticky-editor .add-image{color:inherit;width:27px;height:27px;border-radius:5px}
.sticky .icon-button svg{width:16px;height:16px}
.sticky .icon-button:hover,.sticky .delete-link:hover{background:#44381813}
.sticky-content{min-height:min(116px,28vh);padding:12px 16px 20px;overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere}
.sticky-content h2{font-size:16px;margin-bottom:6px}
.sticky-content .memo-body{line-height:1.65}
.sticky-content .memo-body :is(h2,h3,h4){font-size:15px;margin:6px 0}
.sticky-content .memo-body code{background:#fff6}
.sticky input[type=checkbox]{accent-color:#55451d}
.sticky .message-images{margin:10px 0 0}
.sticky .image-thumb{border:0;border-radius:5px}
.sticky.folded{width:min(200px,calc(100vw - 20px));background:var(--glue);border-radius:5px}
.sticky.folded .sticky-head{border-radius:inherit}
.folded .sticky-grip{flex:0}
.sticky-label{border:0;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;background:none;text-align:left;padding:3px}
.sticky-error:empty{display:none}
.sticky-error,.sticky .memo-notice{color:#97241c;padding:6px 12px 0;font-size:13px}
.sticky-editor{width:min(300px,calc(100vw - 20px));max-height:calc(100dvh - 28px);background:var(--paper);border-radius:5px}
.sticky-editor .sticky-head{gap:6px;padding:5px 8px}
.paper-color{padding:0;width:19px;height:19px;background:var(--paper);border:1px solid #49331229;border-radius:50%}
.paper-color[aria-pressed=true]{outline:1.5px solid #534934;outline-offset:1px}
.sticky-editor .memo-form{padding:12px 14px;gap:6px;border:none;overflow:auto;overscroll-behavior:contain}
.sticky-editor .memo-title,.sticky-editor textarea{padding:2px;border-radius:0;border:none;background:transparent;outline:none}
.sticky-editor .memo-form .memo-title{font-size:16px;color:inherit;border:0;background:none;padding:2px}
.sticky-editor .memo-form :is(.memo-title,textarea):focus{outline:0;box-shadow:0 1px 0 #473c244d;border-radius:0}
.sticky-editor .memo-form textarea{min-height:100px;height:120px;resize:vertical}
.sticky-editor .memo-form :is(input,textarea)::placeholder{color:#64573bc9}
.sticky-editor .memo-choices{border-color:#3d331b26;padding:7px 0}
.sticky-editor summary{cursor:pointer}
.sticky-editor .memo-form .actions{gap:6px}
.sticky-editor .primary{min-height:30px;padding:4px 13px}
.sticky-editor .delete-link{color:#5b5042}
.sticky-layer:has(.sticky-editor) .sticky:not(.sticky-editor){pointer-events:none;opacity:.62}
.ui:has(.sticky-editor) .sticky-layer{z-index:3}
.memo-toolbar{flex-wrap:wrap}
.memo-toolbar .actions{margin-left:auto}
.memo-toolbar .actions button{font-size:13px;padding-inline:10px}
.memo-count:empty,.memo-notice:empty,.memo-backlinks:empty{display:none}
.memo-main>*+*,.memo-entry>*+*{margin-top:12px}
.memo-main .search-scopes{margin:0}
.memo-notice{color:#a32927;padding:0 0 12px}
.memo-row{display:grid;gap:4px;width:100%;padding:14px 6px;text-align:left;border:0;border-bottom:1px solid var(--line);background:none}
.memo-row:hover{background:var(--surface)}
.memo-row .actions{flex-wrap:nowrap}
.memo-row strong,.memo-backlinks .link{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.memo-snippet{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:13px;overflow-wrap:anywhere;color:var(--muted)}
.memo-entry{overflow-wrap:anywhere}
.memo-entry h2{margin:0 0 4px;font-size:20px}
.memo-entry .meta{margin-top:0}
.memo-body{line-height:1.8;white-space:pre-wrap}
.memo-body>div{min-height:1em}
.memo-body :is(h2,h3,h4){color:var(--ink);margin:10px 0 4px;font-size:16px}
.memo-body code{background:var(--surface);padding:2px 4px;border-radius:4px}
.memo-choices label,.memo-body label{display:flex;align-items:baseline;gap:8px;cursor:pointer;overflow-wrap:anywhere}
.memo-panel input[type=checkbox]{flex:none;margin:0;accent-color:var(--ink)}
.memo-body input:checked+span{text-decoration:line-through;color:var(--muted)}
.memo-form .memo-title{font:inherit;font-weight:600;padding:8px 10px;border:1px solid var(--stroke);border-radius:10px;width:100%}
.memo-form textarea{min-height:clamp(100px,25vh,220px);border-radius:10px;line-height:1.65}
.memo-title:focus{outline:1px solid var(--ink)}
.memo-form .meta,.memo-form .primary{margin-left:auto}
.memo-form .actions,.memo-links,.memo-backlinks,.memo-history{font-size:13px}
.memo-form .primary{font-size:14px}
.memo-form .draft-images{margin:0}
.memo-choices,.memo-links,.memo-history{border-top:1px solid var(--line);padding:10px 0}
.memo-choices{max-height:180px;overflow:auto;font-size:13px}
.memo-choices label{padding:6px 0}
.memo-history .memo-entry{margin-top:12px;border-left:2px solid var(--stroke);padding-left:12px}
.memo-history h2{font-size:16px}
.memo-panel summary{cursor:pointer;font-weight:550}
.memo-links .link,.memo-backlinks .link{display:block;max-width:100%}
.memo-links h3{margin-top:0}
.thread-card .memo-backlinks{margin:6px 16px 0;max-height:80px;overflow:auto}
@media(max-width:480px){.launcher-action:has(.memo-count) svg{display:none}.launcher-action:has(.memo-count){padding-inline:6px}}
.thread-search{display:flex;position:sticky;top:0;z-index:1;align-items:center;gap:9px;padding:0 9px 0 12px;background:var(--panel);border:1px solid var(--stroke);border-radius:9px;margin-bottom:6px}
.thread-search:focus-within{border-color:var(--ink)}
.search-glass{position:relative;width:12px;height:12px;border:1.5px solid var(--muted);border-radius:50%;flex:none}
.search-glass::after{content:'';position:absolute;width:5px;height:1.5px;right:-4px;bottom:-2px;background:var(--muted);transform:rotate(45deg)}
.thread-search input{font:inherit;font-size:13px;color:inherit;background:transparent;border:0;outline:0;min-width:0;flex:1;height:36px}
.thread-search input::-webkit-search-cancel-button{display:none}
.search-clear{background:none;border:0;color:var(--muted);font-size:18px;padding:0 5px}
.search-result{margin:6px 2px}
.status-filter{display:flex;gap:4px 12px;flex-wrap:wrap;margin:8px 0 0}
.state-option{display:flex;align-items:center;gap:5px;padding:4px 2px;border:0;border-bottom:2px solid transparent;background:none;font-size:13px;color:var(--muted)}
.state-option span{font-size:12px;font-variant-numeric:tabular-nums}
.state-option:hover,.state-option[aria-pressed=true]{color:var(--ink)}
.state-option[aria-pressed=true]{font-weight:600;border-color:currentColor}
.list-tools{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:2px 0 6px;border-bottom:1px solid var(--line)}
.color-filter{display:flex;align-items:center;gap:1px}
.color-filter .pin-swatch{width:24px;height:24px}
.color-filter .pin-swatch::before{inset:3px}
.report-actions{display:flex;align-items:center;margin-left:auto;background:var(--surface);border-radius:8px}
.report-actions button{padding:6px 4px;background:none;border:0;border-radius:7px;font-size:12px;font-weight:550}
.report-actions button+button{box-shadow:-1px 0 var(--stroke)}
.report-preview::backdrop{background:#15151b75}
.group-reports{display:flex;flex-wrap:wrap;gap:8px}
.report-actions button:hover:enabled{background:var(--hover)}
.all-colors{border:none;background:transparent;color:var(--muted);font-size:12px;border-radius:20px;padding:4px 7px}
.all-colors:hover,.all-colors[aria-pressed=true]{background:var(--surface);color:var(--ink);font-weight:550}
.content:has(>.thread-search){overflow-anchor:none}
.search-scopes{display:flex;gap:4px;margin:6px 0}
.search-scopes button.action{min-height:28px;padding:2px 10px;border:0;background:transparent;color:var(--muted);font-size:12px}
.search-scopes button[aria-pressed=true]{background:var(--surface);color:var(--ink)}
.prototype-results mark{background:#ffedb3;color:inherit}
.result-path{display:block;margin:3px 0 1px;color:var(--muted);font-size:13px;overflow-wrap:anywhere}
.search-target{padding:10px 0 14px;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
.search-target h2{margin-bottom:4px}
.search-target p+p,.search-target .action{margin-top:8px}
.search-reply{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;font-size:13px;margin-top:4px}
.thread{border:0;background:none;text-align:left;display:grid;width:100%;grid-template-columns:26px minmax(0,1fr);gap:9px;padding:12px 5px;border-radius:6px}
.thread:hover{background:var(--surface)}
.thread-copy{min-width:0}
.thread-body,.target-name{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
.thread-body{font-size:15px;font-weight:600}
.thread-meta{display:flex;align-items:baseline;gap:4px;margin-top:4px;white-space:nowrap}
.thread-place{overflow:hidden;text-overflow:ellipsis;min-width:0}
.thread-meta time{flex:none}
.agent-label{display:inline-block;font:600 11px/18px system-ui;padding:0 6px;border-radius:6px;background:#edeaf8;color:#6041a1;white-space:nowrap}
.thread-status{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;margin:-5px 5px 9px 40px}
.thread-status .link{font-size:12px;text-decoration:underline;text-underline-offset:2px}
.num,.pin{--pin-fill:color-mix(in srgb,var(--pin-accent,var(--ink)) var(--pin-tint,12%),white);display:grid;place-items:center;border-radius:6px;font-weight:650;font-size:12px;min-width:24px;height:24px;padding:0 4px;background:var(--pin-fill);color:var(--pin-color,var(--ink))}
.pin{--pin-stroke:color-mix(in srgb,var(--pin-color,var(--ink)) 46%,white);position:absolute;isolation:isolate;pointer-events:auto;min-width:20px;height:18px;line-height:1;background:none;border:0}
[data-marker-style=dots] .pin{width:20px;height:20px;border-radius:50%;padding:0}
[data-marker-style=dots] .pin>*{display:none}
[data-marker-style=dots] .pin::before{content:'';width:12px;height:12px;border:2px solid white;border-radius:50%;background:var(--pin-accent);box-shadow:0 1px 4px #201c1940,0 0 0 1px #201c1914}
[data-marker-style=dots] .pin:is(:hover,:focus-visible,[aria-current=true])::before{box-shadow:0 0 0 4px color-mix(in srgb,var(--pin-color) 20%,transparent),0 1px 4px #201c1940}
.pin-preview{position:absolute;z-index:1;pointer-events:none;display:flex;align-items:flex-start;gap:8px;width:max-content;max-width:min(320px,calc(100vw - 12px));background:var(--panel);color:var(--ink);border:1px solid var(--line);border-radius:10px;box-shadow:var(--shadow);padding:8px 11px 8px 8px;overflow-wrap:anywhere}
.pin-number{flex:none;border-radius:6px;padding:0 6px;color:var(--pin-color);background:color-mix(in srgb,var(--pin-accent) var(--pin-tint,10%),white);font-variant-numeric:tabular-nums}
.pin-summary{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.review-item{border-top:1px solid var(--line);padding:14px 0;overflow-wrap:anywhere}
.review-item .meta{margin:5px 0;line-height:1.65}
.review-item .check-review{font-size:13px;min-height:30px;padding:4px 12px;margin-top:5px}
.review-item .checked{color:#16734c;display:block}
.pending-title{margin-top:6px}
.banner,.version-notice{flex-wrap:wrap}
.pin>svg:first-child{position:absolute;inset:0;z-index:-1;width:100%;height:100%;overflow:visible;pointer-events:none;fill:var(--pin-fill);stroke:var(--pin-stroke);stroke-width:1;stroke-linejoin:round}
[data-marker-style=numbers] .pin:has(.chain){display:flex;align-items:center;gap:2px;padding-inline:5px}
.pin .chain,.thread-meta .chain{width:12px;height:12px;flex:none;stroke-width:2.3}
.pin:hover,.pin[aria-current=true]{--pin-fill:var(--pin-accent);--pin-stroke:var(--pin-fill);color:var(--pin-on-accent)}
.focus-mark{position:absolute;border:1px solid var(--pin-color,var(--ink));border-radius:4px;background:color-mix(in srgb,var(--pin-color,var(--ink)) 5%,transparent);pointer-events:none}
.focus-mark.resizable{border-width:1.5px;border-radius:1px;background:color-mix(in srgb,var(--pin-color) 9%,transparent)}
.resizable .handle{position:absolute;z-index:1;background:white;border:2px solid var(--pin-color);width:12px;height:12px;pointer-events:auto;touch-action:none;border-radius:2px}
.handle:hover{background:var(--pin-color);box-shadow:0 0 0 3px #1456f022}
.handle::before{content:'';position:absolute;inset:-8px}
.nw,.se{cursor:nwse-resize}.sw,.ne{cursor:nesw-resize}
.nw,.ne{top:-6px;margin-top:var(--handle-top)}.sw,.se{bottom:-6px;margin-bottom:var(--handle-bottom)}
.nw,.sw{left:-6px;margin-left:var(--handle-left)}.ne,.se{right:-6px;margin-right:var(--handle-right)}
.pin-palette{display:flex;flex-wrap:wrap;gap:4px}
.pin-swatch{display:grid;place-items:center;width:28px;height:28px;padding:0;border:1px solid transparent;border-radius:50%;background:transparent;color:#fff;position:relative}
.pin-swatch::before{content:'';position:absolute;inset:4px;border-radius:50%;background:var(--pin-accent)}
.pin-swatch:hover{background:var(--surface)}
.pin-swatch[aria-pressed=true]{border-color:var(--pin-color)}
.pin-swatch svg{display:none;position:relative;width:12px;height:12px;stroke-width:3.5;color:var(--pin-on-accent)}
.pin-swatch[aria-pressed=true] svg{display:block}
.pin-palette[aria-busy=true]{opacity:.65}
.pin-feedback{color:#915d0c}
.pin-feedback:empty{display:none}

.ui.capturing,.ui.agent-capturing{opacity:0}
.capture-option{display:flex;align-items:center;gap:6px;color:var(--muted);font-size:13px}
.capture-option input{margin:0;accent-color:var(--ink)}
.message-images{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 8px}
.message-images:empty,.note:empty{display:none}
.image-tile{position:relative;width:calc((100% - 12px)/3);aspect-ratio:1.25}
.message-images:not(.draft-images) .image-tile:only-child{width:fit-content;max-width:100%;aspect-ratio:auto}
.message-images:not(.draft-images) .image-tile:only-child .image-thumb img{width:auto;height:auto;max-width:100%}
.image-thumb{display:block;width:100%;height:100%;border:1px solid var(--line);background:var(--surface);padding:0;border-radius:9px;overflow:hidden;cursor:zoom-in}
.image-thumb:hover{border-color:var(--muted)}
.image-thumb img{display:block;width:100%;height:100%;object-fit:cover;max-height:156px}
.image-tile:only-child img{object-fit:contain}
.draft-images{grid-column:1/-1;min-width:0;margin:0;flex-wrap:nowrap;overflow-x:auto;padding:4px;gap:10px}
.draft-images .image-tile{flex:none;width:56px;height:56px}
.draft-images .image-thumb img{object-fit:cover}
.image-remove{position:absolute;right:-4px;top:-4px;width:19px;height:19px;border:1px solid white;background:var(--ink);color:white;border-radius:50%;font:16px/1 system-ui;padding:0}
.image-remove:hover{background:#bc344c}
.composer:not(.area-composer) .add-image{margin-right:auto}
.edit-form .draft-images{margin-top:6px}
.reply-form .actions,.edit-form>.actions{gap:5px}
.location-photo{margin-top:10px}
.location-photo summary{color:var(--muted);font-size:13px}
.photo-thumb{position:relative;display:block;width:100%;margin-top:8px;border:0;padding:0;border-radius:8px;overflow:hidden;background:var(--panel);cursor:zoom-in}
.photo-thumb img{display:block;width:100%;height:auto;max-height:220px;object-fit:contain}
.photo-thumb span{position:absolute;right:6px;bottom:6px;background:var(--panel);color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:1px 6px;font-size:12px}
.photo-viewer{pointer-events:auto;max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px);padding:12px;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--ink);box-shadow:var(--shadow)}
.photo-viewer::backdrop{background:#171614a8}
.photo-viewer img{display:block;width:auto;height:auto;max-width:100%;max-height:calc(100dvh - 90px);margin:8px auto 0}
.quote{border-left:2px solid var(--stroke);padding:2px 0 2px 9px;overflow-wrap:anywhere;color:var(--muted)}
.quote.compact{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.uncertain{color:#915d0c}
.linked-pages{flex:none;font-size:13px}
.thread-card .linked-pages{margin:8px 16px 0}
.linked-pages .actions,.linked-pages .add-location{display:inline-flex;align-items:center;gap:6px;font-weight:550}
.linked-pages .chain{width:15px;height:15px}
.linked-pages .add-location{font-size:13px;color:var(--muted)}
.locations{border-radius:10px;background:var(--surface);padding:3px 10px;margin-top:5px;max-height:130px;overflow:auto}
.location-row{min-height:31px;gap:6px}
.location-row+.location-row,.detach-confirm+.location-row{border-top:1px solid var(--line)}
.location-row .location-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:450}
.location-row .delete-link{padding:4px 0}
.detach-confirm{padding:4px 0;text-align:right}
.detach-confirm p{text-align:left;margin:0 0 4px}
.detach-confirm button:last-child{color:#a32927;margin-left:10px}
:is(.thread-card,.drawer):has(.resolution-form,.edit-form) .linked-pages{display:none}
.conversation{list-style:none;padding:0 2px;margin:12px 0}
.conversation>li{padding:10px 0}
.conversation>li+li{border-top:1px solid var(--line)}
.solved-label,.partial-label,.thread-card .resolution strong{font-size:13px;font-weight:600;white-space:nowrap}
.solved-label,.adopted{color:#176846}
.partial-label{color:#915d0c}
.thread-meta :is(.solved-label,.partial-label){font-size:12px}
.resolution{--divider:var(--line)}
.resolution:not([data-state=open]){background:#f8f6f0;border-radius:13px;padding:10px 13px}
.resolution[data-state=resolved]{background:#edf6f0;--divider:#d6e6db}
.solutions{list-style:none;margin:7px 0 0;padding:0}
.solutions>li{padding:6px 0;border-top:1px solid var(--divider)}
.resolution .note{margin:1px 0 3px;font-size:14px}
.resolution .link{font-size:12px}
.resolution .reopen,.resolution .finish{color:#176846}
.solution-actions .finish{display:inline-flex;align-items:center;gap:4px}
.solution-actions .finish svg{width:16px;height:16px}
.resolution .withdraw{font-weight:400;color:var(--muted);flex:none}
.resolution .withdraw:hover{color:#a32927}
.solutions+.solution-actions{border-top:1px solid var(--divider);padding-top:6px}
.resolution-history{color:var(--muted);font-size:13px;border:0;padding:0}
.resolution-history .note{color:var(--ink);font-size:14px}
.resolution-history .meta:nth-of-type(odd){margin-top:10px}
.resolution .resolution-history{margin-top:8px;border-top:1px solid var(--divider);padding-top:7px}
.thread-card .resolution{margin:9px 14px 0;max-height:min(244px,38vh);overflow:auto;flex:none;overscroll-behavior:contain}
.thread-card .solutions{max-height:134px;overflow:auto}
.resolution-form{padding:12px 16px}
.resolution-form .actions{justify-content:flex-end}
.resolution-form textarea{max-height:25vh;resize:none}
.message-actions{display:inline-flex;align-items:center;gap:6px;margin-left:auto}
.adopt{color:#176846;background:none;font-size:12px;padding:1px 2px;border:0}
.adopt:hover{text-decoration:underline}
:is(.thread-card,.drawer):has(.resolution-form) :is(.message-actions,.edit-button,.solution-actions,.withdraw),
:is(.thread-card,.drawer):has(.edit-form) :is(.message-actions,.solution-actions,.withdraw,.reopen){display:none}
.delete-link{border:0;background:none;color:var(--muted);padding:4px;font-size:12px}
.delete-link:hover{color:#a32927;text-decoration:underline}
.conversation .delete-link{padding:1px 2px}
.quote-action{background:none;border:0;font-size:12px;color:var(--muted);padding:1px 2px}
.quote-action:hover{color:var(--ink);text-decoration:underline}
.conversation:has(.edit-form) :is(.quote-text,.quote-action){display:none}
.quote-draft{grid-column:1/-1;display:flex;align-items:center;gap:6px;min-width:0}
.quote-text{display:block;width:100%;min-width:0;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:var(--surface);color:var(--muted);border:0;border-left:3px solid var(--stroke);border-radius:3px 6px 6px 3px;font-size:13px;padding:5px 9px}
.conversation .quote-text{margin-bottom:6px}
button.quote-text:hover{background:var(--hover);color:var(--ink)}
.reply-confirm{margin:8px 0;padding:10px 12px;border-radius:10px;background:var(--surface);font-size:13px;justify-content:flex-end}
.reply-confirm span{flex-basis:100%}
.reply-confirm .action{padding:4px 10px;min-height:30px}
.delete-confirm{padding:12px 14px;border:1px solid var(--stroke);border-radius:12px}
.delete-confirm p{margin:3px 0 10px}
button.danger{background:#a32927;border-color:#a32927;color:white}
button.danger:hover:enabled{background:#88201f}
.conversation .note{font-size:15px}
.conversation .meta{margin-top:3px;gap:6px}
.conversation .link,.timeline .link{text-decoration:underline;text-underline-offset:2px}
details{border-top:1px solid var(--line);padding-top:9px}
summary{cursor:pointer;font-weight:600}
.timeline{margin:9px 0 0 4px;padding:0 0 0 13px;border-left:1px solid var(--stroke);list-style:none}
.timeline li{position:relative;margin-bottom:10px}
.timeline li::before{content:'';position:absolute;left:-17px;top:7px;border-radius:50%;width:7px;height:7px;background:var(--muted)}
.timeline li p{margin-top:2px}
.form{border-top:1px solid var(--line);padding-top:10px;display:grid;gap:8px}
.reply-form{grid-template-columns:minmax(0,1fr) auto;align-items:end;padding:12px 16px}
.reply-form textarea{min-height:40px;height:40px;max-height:20vh;resize:none}
.reply-form .actions{align-self:stretch}
.reply-form button:disabled{opacity:.45}
textarea,select{padding:8px 10px;border:1px solid var(--stroke);border-radius:10px;background:#fff;width:100%}
textarea{resize:vertical;min-height:72px;border-radius:14px}
.banner{pointer-events:auto;position:absolute;display:flex;align-items:center;gap:9px;max-width:calc(100vw - 24px);border:1px solid var(--line);border-radius:16px;background:var(--panel);padding:8px 10px;box-shadow:var(--shadow)}
.banner{top:12px;right:12px}
.composer{position:absolute;pointer-events:auto;width:min(320px,calc(100vw - 20px));max-height:calc(100vh - 20px);overflow:auto;overscroll-behavior:contain;padding:14px 16px;border:1px solid var(--line);border-radius:20px;background:var(--panel);box-shadow:var(--shadow)}
.composer .meta{margin-top:6px}
.composer .form{margin-top:10px}
.thread-card,.area-composer{width:min(346px,calc(100vw - 24px));border:1px solid var(--stroke);border-radius:16px;background:white;box-shadow:0 10px 28px #17203220,0 2px 6px #1720320d}
.thread-card{position:absolute;pointer-events:auto;display:flex;flex-direction:column;max-height:min(520px,calc(100dvh - 24px));overflow:auto;overscroll-behavior:contain}
.card-header,.edit-form>.line{padding:9px 13px 8px 16px;border-bottom:1px solid var(--line)}
.card-header .actions{gap:3px}
.card-header strong{display:flex;align-items:center;gap:8px;white-space:nowrap}
.card-header .num{color:var(--pin-on-accent);background:var(--pin-accent);height:23px;min-width:23px;font-size:13px}
.copy-group{display:flex;align-items:center;background:var(--surface);border-radius:9px}
.copy-group:has(:popover-open),.copy-group .icon-button:not(.primary):hover{background:var(--hover)}
.copy-group .icon-button:nth-child(2){width:22px}
.copy-group .icon-button:nth-child(2) svg{width:15px;height:15px}
.copy-options,.marker-options,.detail-menu{position:fixed;inset:auto;margin:0;padding:5px;width:min(202px,calc(100vw - 16px));max-height:calc(100dvh - 16px);border:1px solid var(--line);border-radius:14px;color:var(--ink);background:white;box-shadow:var(--shadow);pointer-events:auto}
.menu-option{display:flex;align-items:center;gap:10px;border:0;background:none;width:100%;border-radius:9px;padding:9px 10px;font-weight:500}
.copy-options .menu-option:first-child,.menu-option[aria-pressed=true]{background:#f6f5f4}
.menu-option:enabled:hover{background:var(--hover)}
.menu-option svg{width:18px;height:18px}
.menu-option>:last-child:not(:first-child){margin-left:auto;font-size:12px}
.group-trigger{gap:3px;padding-inline:9px;color:var(--muted);font-size:13px}
.group-trigger span,.group-page span,.group-page small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.group-trigger span{max-width:min(9em,22vw)}
.group-trigger svg{width:14px;height:14px}
.group-menu{width:min(258px,calc(100vw - 16px));overflow:auto}
.group-menu .menu-option{text-align:left;overflow-wrap:anywhere}
.group-menu .menu-option[aria-pressed=true]::after{content:'✓';margin-left:auto}
.group-menu .menu-option:not([aria-pressed]){background:none}
.group-menu .menu-option:hover{background:var(--hover)}
.group-menu hr{margin:4px;border:0;border-top:1px solid var(--line)}
.group-menu .meta,.group-error{margin:6px 10px}
.group-error{color:#ac3526;font-size:13px}
.group-error:empty{display:none}
.group-form{display:flex;gap:6px;padding:4px;width:100%}
.group-form input{font:inherit;border:1px solid var(--stroke);border-radius:9px;padding:6px 10px;min-width:0;flex:1}
.group-migration{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding:10px}
.group-migration strong{font-size:16px}
.group-migration select,.group-migration input{font:inherit;color:var(--ink);background:#fff;border:1px solid var(--stroke);border-radius:9px;padding:8px;min-width:0}
.group-migration .meta{margin:0;line-height:1.6}
.group-migration .actions{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}
.group-panel .line strong{overflow-wrap:anywhere;font-size:16px}
.group-panel .line button{flex:none}
.group-panel h3{margin:18px 0 6px}
.group-page{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;align-items:center;width:100%;padding:9px 10px;text-align:left;border:none;background:none;border-radius:9px;cursor:pointer}
.group-page:hover,.group-page[aria-current]{background:var(--surface)}
.group-page b{grid-column:2;grid-row:1/3;font-size:12px;color:#246140}
.group-page small{grid-column:1;color:var(--muted);font-size:12px}
.group-panel .actions{margin:18px 0;justify-content:space-between;gap:10px}
.group-panel .actions .link{font-size:13px}
.group-panel:has(.group-choices){display:flex;flex-direction:column;height:100%}
.group-panel:has(.group-choices) .actions{justify-content:flex-end;margin:12px 0 0}
.group-footer{border-top:1px solid var(--line);padding-top:12px;display:flex;justify-content:space-between;align-items:baseline;font-size:13px;color:var(--muted)}
.group-footer .delete-link{flex:none;font-size:13px}
.group-footer:has(details[open]) .delete-link{display:none}
.group-confirm{overflow-wrap:anywhere}
.group-confirm .actions{justify-content:flex-end;margin:12px 0 0}
.group-confirm [role=alert]{color:#a32927;font-size:13px}
.group-confirm [role=alert]:empty{display:none}
.group-panel summary{cursor:pointer}
.group-panel details button{margin:10px 12px 0 0}
.group-choices{margin-top:12px;overflow:auto;overscroll-behavior:contain}
.group-choices label{grid-template-columns:auto minmax(0,1fr)}
.group-choices small{grid-column:2}
.group-choices input{grid-row:1/3;width:16px;height:16px;margin:0 6px 0 0;accent-color:var(--ink)}
.group-choices label:has(:checked){background:var(--surface)}
.marker-options{width:min(184px,calc(100vw - 16px))}
.marker-options [data-mode=dots] svg{fill:#1456f0;stroke:none}
.marker-options [aria-pressed=true]::after{content:'✓';margin-left:auto;font-weight:650}
.marker-options .meta:not(:empty){padding:5px 10px}
.copy-result{background:var(--surface);color:var(--ink);font-size:13px;padding:7px 12px;text-align:center;border-radius:8px;margin:5px 8px;overflow-wrap:anywhere}
.copy-result .link{text-decoration:underline}
.thread-card strong,.area-composer strong,.edit-form strong{font-weight:650;font-size:16px}
.thread-card .conversation{overflow:auto;overscroll-behavior:contain;padding:0 16px;margin:0;min-height:52px}
.thread-card .conversation>li{padding:11px 0}
.thread-card .conversation .link{color:inherit;font-weight:450;text-decoration:none;padding:0}
.thread-card .conversation .link:hover{text-decoration:underline}
.thread-card .reply-form{padding:11px 14px;align-items:center;gap:10px}
.thread-card .reply-form textarea{border-radius:11px}
.thread-card .reply-form .primary{width:36px;height:36px;border-radius:50%;background:var(--ink);color:white}
.thread-card .reply-form .primary:enabled:hover{background:var(--ink-hover)}
.area-composer{padding:11px 14px 14px}
.area-composer>.actions{justify-content:flex-end;margin-top:12px}
.area-composer .form{border:none;padding:0;gap:14px}
.area-composer textarea,.edit-form textarea{min-height:88px;max-height:45vh;resize:vertical;border-radius:10px;font-size:15px}
.area-composer textarea:focus,.edit-form textarea:focus,.thread-card textarea:focus{outline:none;border-color:var(--ink);box-shadow:0 0 0 .5px var(--ink)}
.area-composer .capture-option,.edit-form .meta{margin-right:auto;gap:6px}
.area-composer .capture-option input{accent-color:#1456f0;width:16px;height:16px}
.area-composer .action,.edit-form .action{border-radius:11px}
.edit-button{margin-left:auto}
.edit-form{padding:0 14px 14px}
.edit-form>.line{margin:0 -14px 12px}
.edit-form>.actions{margin-top:10px}
.edit-form .meta svg{width:16px;height:16px}
.edit-history{border:0;padding:5px 0 0;color:var(--muted);font-size:12px}
.edit-history summary{font-weight:500}
.edit-history .meta{margin-top:9px}
.edit-history .note{font-size:13px}
.status{padding:8px 16px;background:#fff3e0;color:#854909;border-top:1px solid #fee4b6}
.version-row{padding:10px 0}
.version-row .actions{margin-top:5px}
.version-back.link{font-size:13px;color:var(--muted);font-weight:500}
.version-heading{display:grid;grid-template-columns:1fr auto;align-items:center;gap:3px 10px;margin-top:12px}
.version-heading h2{margin:0;font-size:22px}
.version-heading time{grid-column:1/-1;grid-row:2}
.version-heading button{grid-column:2;grid-row:1;font-size:12px}
.version-source{padding:0;border:0}
.version-source summary{width:fit-content;padding:4px 0;font-size:13px;font-weight:500;color:var(--muted)}
.version-source pre{margin:6px 0;max-height:40vh;white-space:pre}
.version-notes-title{display:flex;align-items:baseline;gap:8px;margin:16px 0 0;padding:12px 0 2px;border-top:1px solid var(--line);color:var(--ink);font-size:14px}
.version-notes-title span{font-weight:400}
.diff{background:var(--surface);border:1px solid var(--line);padding:8px;border-radius:6px;overflow:auto;white-space:pre-wrap;word-break:break-word;font:12px/1.55 ui-monospace,Menlo,monospace;tab-size:2}
.diff span{display:block;min-height:1.55em}
.diff .plus{background:#e0f5e9;color:#22623c}
.diff .minus{background:#fee9e7;color:#8b342b}
${globalThis.prototypeNotesMarkdown.style}
.format-button{font:600 14px system-ui;color:var(--muted)}
.format-button[aria-pressed=true]{background:#eeebff;color:#6143ab}
.format-tools{display:flex;align-items:center;flex-wrap:wrap;gap:2px;grid-column:1/-1}
.format-tool{padding:4px 6px;font-size:13px;font-weight:550;border:none;border-radius:6px;background:none}
.format-tool:hover{background:var(--hover)}
.format-tool[title="删除线"]{text-decoration:line-through}
.format-tool[title="加粗"]{font-weight:750}
.composer [data-format=markdown] textarea,.edit-form[data-format=markdown] textarea{height:min(210px,33vh);line-height:1.6}
.format-switch{margin-left:auto;color:#6042a6}
.format-preview{overflow:auto;min-width:0;max-height:min(360px,32vh);padding:10px;border:1px solid var(--line);border-radius:10px;background:white}
.reply-form:has(.format-preview:not([hidden])) .format-preview{grid-column:1/-1;max-height:22vh}
.reply-form:has(.format-preview:not([hidden])) .actions{grid-column:1/-1;justify-content:flex-end}
.reply-form[data-format=markdown] textarea{height:78px;line-height:1.5}
.reply-form[data-format=markdown] .actions{align-self:end}
.form:not(.reply-form){grid-template-columns:minmax(0,1fr)}
.composer:has([data-format=markdown]),.thread-card:has(.prose,.format-tools:not([hidden])){width:min(410px,calc(100vw - 24px))}
.thread-card:has(.prose){max-height:min(740px,calc(100dvh - 24px),var(--available-height,100dvh));z-index:3}
.conversation .prose+.meta{margin-top:10px}
.conversation .pin-context{margin:0 0 12px;overflow-wrap:anywhere}
.thread-card:not(:has(.conversation .prose,.solutions .prose)) .expand-card{display:none}
@media(max-width:434px){.thread-card .expand-card{display:none}}
@media(min-width:435px){
  .thread-card.expanded:has(.conversation .prose,.solutions .prose){width:min(760px,calc(100vw - 24px));max-height:min(calc(100dvh - 24px),var(--available-height,100dvh))}
  .thread-card.expanded .conversation{padding:0 26px}
  .thread-card.expanded .conversation>li{padding:18px 0}
  .thread-card.expanded .conversation>li>.prose,.thread-card.expanded .pin-context{font-size:16px}
}
.expand-card[aria-expanded=true] path{d:path("M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5")}
.thread-detail{--line:#eaeaec;--stroke:#dadadd;--muted:#69696e;--ink:#242425;--surface:#f3f3f4;--hover:#f3f3f4;background:white;border-color:#dedee1;border-radius:18px}
.thread-detail .header{padding:13px 17px 5px}
.thread-detail .identity{display:grid;grid-template-columns:minmax(0,auto) max-content;align-items:center;gap:3px 8px}
.thread-detail .header-meta{grid-column:1/-1;margin:0;max-width:100%;min-width:0;font-size:12.5px}
.thread-detail .chip{justify-self:start;font-size:11.5px;border-radius:6px;color:#57575b;padding:2px 7px}
.thread-detail .drawer-tools{border-bottom:1px solid var(--line);padding:0 17px}
.thread-detail .tabs{gap:clamp(14px,5vw,24px);padding:0;background:none}
.thread-detail .tabs button{border-radius:0;font-weight:500;font-size:13.5px;padding:8px 0 10px;white-space:nowrap}
.thread-detail .tabs [aria-pressed=true]{font-weight:650;background:none;color:var(--ink);box-shadow:inset 0 -2.5px var(--ink)}
.thread-detail .content{padding:9px 18px 16px}
.thread-nav{margin:0 -3px}
.thread-nav .actions{gap:3px;flex-wrap:nowrap}
.thread-nav>.link{font-size:13px;color:#505053}
.thread-nav .copy-group{background:none}
.thread-nav .icon-button,.thread-detail .reply-form .icon-button{color:#515155}
.thread-nav .edit-button{margin:0}
.thread-detail:has(.resolution-form,.edit-form,.delete-confirm:not([hidden])) .thread-nav .detail-more,
.thread-detail .conversation>li:has(.reply-confirm:not([hidden])) .detail-more{display:none}
.detail-more svg{stroke-width:3.5}
.detail-options{width:min(174px,calc(100vw - 16px))}
.detail-options .menu-option{color:var(--ink);font-size:13px;text-align:left;padding:9px 11px;text-decoration:none}
.detail-options .delete-link{color:#b3263b}
.detail-options .delete-link:not(:first-child){border-top:1px solid var(--line);border-radius:0 0 8px 8px}
.detail-menu.pin-settings{width:auto;padding:9px}
.target-card{margin-top:6px;border-bottom:1px solid var(--line);padding-bottom:12px}
.target-heading{display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap}
.target-heading .num{display:flex;align-items:center;gap:7px;height:28px;font-size:16px;color:var(--ink);padding:0;border:none;background:none;font-variant-numeric:tabular-nums}
.target-heading .num::before{content:'';width:11px;height:11px;background:var(--pin-accent);border-radius:50%}
.target-heading .num:hover::before{box-shadow:0 0 0 4px var(--pin-fill)}
.target-heading :is(.solved-label,.partial-label){padding:3px 8px;font-size:12px;font-weight:600;border-radius:20px;background:#eaf7f0;color:#13714e}
.target-heading .partial-label{background:#fff5df;color:#915d0c}
.target-heading .link{font-size:12.5px;color:var(--muted);font-weight:500}
.target-heading .reopen,.target-heading .solution-actions{margin-left:auto}
.target-heading .solution-actions{gap:12px}
.target-heading .finish{color:#13714e}
.target-name{font-size:14px;line-height:1.6;font-weight:400;padding-left:11px;margin:9px 0 0;border-left:3px solid #e0e0e3;color:#48484c}
.target-card>.uncertain{margin-top:6px}
.document-path{margin-top:8px;line-height:1.6;overflow-wrap:anywhere}
.target-name.document-excerpt{display:block;max-height:12em;overflow:auto;color:var(--muted)}
.document-excerpt strong{color:var(--ink)}
.target-actions .excerpt-toggle{font-size:12.5px;font-weight:500;color:var(--muted)}
.target-actions{gap:4px 16px;margin-top:6px}
.target-actions .location-photo{margin:0;padding:0;border:none;min-width:0}
.target-actions .location-photo[open]{flex-basis:100%}
.target-actions :is(.locate,summary){display:flex;align-items:center;gap:5px;padding:3px 0;background:none;border:none;font-size:12.5px;font-weight:500;color:var(--muted)}
.target-actions :is(.locate:enabled,summary):hover{color:var(--ink);text-decoration:underline}
.target-actions .locate svg,.target-actions summary svg,.resolved-log svg{width:15px;height:15px}
.thread-detail .conversation{padding:0;margin:0}
.thread-detail .prose code{word-break:keep-all;overflow-wrap:anywhere}
.thread-detail .conversation>li{padding:15px 0 14px}
.thread-detail .conversation>li>.meta{margin:0 0 8px;gap:4px 7px;min-height:22px;font-variant-numeric:tabular-nums}
.thread-detail .conversation .link{color:inherit;text-decoration:none;font-weight:450;padding:0}
.thread-detail .conversation .link:hover{text-decoration:underline}
.conversation .meta :is(.self-label,.agent-label){display:inline-flex;gap:5px;align-items:center;font:600 13px/1.5 system-ui;color:var(--ink);padding:0;background:none}
.conversation .meta .self-label svg{width:21px;height:21px;padding:3px;border-radius:50%;background:var(--surface);color:#5a5a60}
.conversation .meta .agent-label{color:#6940ab}
.thread-detail .message-actions{gap:6px}
.thread-detail .message-actions .icon-button{width:22px;height:22px;color:var(--muted)}
.thread-detail .quote-action{display:flex;gap:4px;align-items:center;font-size:12.5px}
.thread-detail .quote-action svg{width:15px;height:15px}
.thread-detail .conversation .quote-text{padding:1px 0 1px 9px;margin:0 0 8px;border-radius:0;background:none}
.thread-detail .conversation button.quote-text:hover{background:var(--surface)}
.thread-detail .content>.resolution{background:none;padding:0;margin:0}
.thread-detail .resolved-log{display:flex;align-items:center;gap:6px;margin-top:2px}
.resolved-log svg{color:#13714e}
.resolved-log::after{content:'';flex:1;border-top:1px solid var(--line)}
.thread-detail .solutions-title{display:block;border-top:1px solid var(--line);padding:12px 0 4px;color:#13714e}
.thread-detail .solutions{margin:0 0 8px}
.thread-detail .solutions>li:first-child{border:0}
.thread-detail .reply-form{margin:12px 15px 14px;padding:6px 7px 6px 12px;align-items:center;border:1px solid var(--stroke);border-radius:14px;box-shadow:0 1px 3px #17182104;position:relative;min-width:0}
.thread-detail .reply-form::before{content:'';position:absolute;top:-13px;left:-16px;right:-16px;border-top:1px solid var(--line)}
.thread-detail .reply-form:focus-within{border-color:#8e8e92}
.thread-detail .reply-form textarea{border:0;padding:5px 0;height:32px;min-height:32px;outline:none;background:none}
.thread-detail .reply-form[data-format=markdown] textarea{height:78px}
.thread-detail .reply-form .actions{gap:4px}
.thread-detail .reply-form .primary{font-size:13px;border-radius:9px;min-height:32px;padding:4px 12px}
.thread-detail .reply-form .primary:disabled{background:#eeeef0;color:#77777e;border-color:transparent;opacity:1}
@media(max-width:395px){
  .thread-detail .content{padding-inline:13px}
  .thread-detail .reply-form{margin-inline:11px}
  .thread-detail .conversation>li>.meta{column-gap:4px}
  .thread-detail .quote-action{font-size:0;gap:0;padding:4px}
}
.edit-form .format-tools{margin-bottom:6px}
`;
