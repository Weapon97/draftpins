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
.launcher{position:absolute;right:max(16px,env(safe-area-inset-right));bottom:max(24px,env(safe-area-inset-bottom));pointer-events:auto;display:inline-flex;align-items:center;gap:9px;min-height:52px;padding:7px 17px 7px 8px;border:1px solid #ffffffc7;border-radius:999px;background:var(--ink);color:#fff;font-size:15px;font-weight:700;white-space:nowrap;box-shadow:0 8px 24px #1514124d,0 2px 5px #15141238}
.launcher::before{content:'+' / '';display:grid;place-items:center;width:32px;height:32px;border-radius:50%;background:#fff;color:var(--ink);font-size:22px;font-weight:500;line-height:1}
.launcher.return::before{content:'←' / '';font-size:18px}
.launcher:hover:enabled{background:var(--ink-hover)}
.launcher:active:enabled{box-shadow:0 2px 9px #1514124d}
.launcher:focus-visible{outline:2px solid #fff;outline-offset:2px;box-shadow:0 0 0 6px var(--ink),var(--shadow)}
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
.tabs{display:flex;gap:4px;align-self:flex-start;margin:0 16px;padding:3px;border-radius:999px;background:var(--surface)}
.tabs button{padding:5px 13px;border:0;border-radius:999px;background:none;color:var(--muted);font-size:13px;font-weight:600}
.tabs button:hover{color:var(--ink)}
.tabs [aria-pressed=true]{background:var(--ink);color:#fff}
.tabs [aria-pressed=true]:hover{background:var(--ink-hover);color:#fff}
.content{overflow:auto;flex:1;min-height:0;padding:14px 16px 20px;overscroll-behavior:contain}
.content>*+*{margin-top:12px}
.empty{color:var(--muted);border-top:1px solid var(--line);padding:14px 0}
.list{list-style:none;padding:0;margin:0}
.list li+li{border-top:1px solid var(--line)}
.thread{border:0;background:none;text-align:left;display:grid;width:100%;grid-template-columns:26px minmax(0,1fr);gap:9px;padding:10px 5px;border-radius:6px}
.thread:hover{background:var(--surface)}
.thread p{margin:3px 0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.thread-target,.target-name h2{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
.num,.pin{display:grid;place-items:center;border-radius:7px;font-weight:700;font-size:12px;min-width:24px;height:24px;padding:0 4px}
.num{background:color-mix(in srgb,var(--pin-color,var(--ink)) 12%,white);color:var(--pin-color,var(--ink))}
.pin{position:absolute;pointer-events:auto;background:var(--pin-color,var(--ink));color:#fff;border:2px solid #fff;box-shadow:0 1px 6px #201c1955;translate:-50% -55%}
.pin:hover,.pin[aria-current=true]{background:color-mix(in srgb,var(--pin-color,var(--ink)) 88%,black)}
.focus-mark{position:absolute;border:2px solid var(--pin-color,var(--ink));border-radius:4px;background:color-mix(in srgb,var(--pin-color,var(--ink)) 9%,transparent);pointer-events:none}
.pin-settings{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px}
.pin-palette{display:flex;flex-wrap:wrap;gap:4px}
.pin-swatch{display:grid;place-items:center;width:28px;height:28px;padding:0;border:1px solid transparent;border-radius:50%;background:transparent;color:#fff;position:relative}
.pin-swatch::before{content:'';position:absolute;inset:4px;border-radius:50%;background:var(--pin-color)}
.pin-swatch:hover{background:var(--surface)}
.pin-swatch[aria-pressed=true]{border-color:var(--pin-color)}
.pin-swatch[aria-pressed=true]::after{content:'✓';position:relative;font-size:12px;font-weight:700;line-height:1}
.pin-palette[aria-busy=true]{opacity:.65}
.pin-feedback{flex-basis:100%}
.pin-feedback:empty{display:none}
.note{white-space:pre-wrap;overflow-wrap:anywhere}
.quote{border-left:2px solid var(--stroke);padding:2px 0 2px 9px;overflow-wrap:anywhere;color:var(--muted)}
.quote.compact{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.uncertain{color:#915d0c}
.target-card{background:var(--surface);padding:14px;border-radius:16px}
.target-heading{display:grid;grid-template-columns:24px minmax(0,1fr);gap:9px;align-items:start}
.target-name h2{margin:2px 0 0}
.target-card>.actions,.target-card>.uncertain{margin-top:8px}
.thread-notes{padding:0 2px}
.thread-notes>.meta{margin-top:4px}
.thread-notes .link,.timeline .link{text-decoration:underline;text-underline-offset:2px}
.original-note{font-size:15px}
.note-update{border-left:2px solid var(--line);margin-top:10px;padding-left:10px}
.note-update>.note{margin-top:4px}
details{border-top:1px solid var(--line);padding-top:9px}
summary{cursor:pointer;font-weight:600}
.timeline{margin:9px 0 0 4px;padding:0 0 0 13px;border-left:1px solid var(--stroke);list-style:none}
.timeline li{position:relative;margin-bottom:10px}
.timeline li::before{content:'';position:absolute;left:-17px;top:7px;border-radius:50%;width:7px;height:7px;background:var(--muted)}
.timeline li p{margin-top:2px}
.form{border-top:1px solid var(--line);padding-top:10px;display:grid;gap:8px}
textarea,select{padding:8px 10px;border:1px solid var(--stroke);border-radius:10px;background:#fff;width:100%}
textarea{resize:vertical;min-height:72px;border-radius:14px}
.banner,.pick{pointer-events:auto;position:absolute;display:flex;align-items:center;gap:9px;max-width:calc(100vw - 24px);border:1px solid var(--line);border-radius:16px;background:var(--panel);padding:8px 10px;box-shadow:var(--shadow)}
.banner{top:12px;right:12px}
.pick{bottom:16px;left:50%;translate:-50% 0;width:max-content}
.pick button{flex:none}
.composer{position:absolute;pointer-events:auto;width:min(320px,calc(100vw - 20px));max-height:calc(100vh - 20px);overflow:auto;overscroll-behavior:contain;padding:14px 16px;border:1px solid var(--line);border-radius:20px;background:var(--panel);box-shadow:var(--shadow)}
.composer .meta{margin-top:6px}
.composer .form{margin-top:10px}
.status{padding:8px 16px;background:#fff3e0;color:#854909;border-top:1px solid #fee4b6}
.version-row{padding:10px 0}
.version-row .actions{margin-top:5px}
.diff{background:var(--surface);border:1px solid var(--line);padding:8px;border-radius:6px;overflow:auto;white-space:pre-wrap;word-break:break-word;font:12px/1.55 ui-monospace,Menlo,monospace;tab-size:2}
.diff span{display:block;min-height:1.55em}
.diff .plus{background:#e0f5e9;color:#22623c}
.diff .minus{background:#fee9e7;color:#8b342b}
`;
