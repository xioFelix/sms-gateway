// Builds the HTML pages the UI checks load (written to tests/ui/.out/, git-ignored):
//   dash_<variant>.html     the in-app dashboard (WebView page) for every fixture variant
//   widgets_<light|dark>.html every widget family x every variant, rendered through scriptable-shim.js
"use strict";
const fs = require("fs");
const path = require("path");
const { variant, VARIANTS } = require("./fixtures.js");

const ROOT = path.resolve(__dirname, "../..");
const OUT = path.join(__dirname, ".out");
fs.mkdirSync(OUT, { recursive: true });
const SRC = fs.readFileSync(path.join(ROOT, "iphone/scriptable/SmsF-网关小组件.js"), "utf8");

// ---------- dashboard pages ----------
// Evaluate everything above the entry point with stub Scriptable globals, then call dashboardHTML().
const pre = SRC.slice(0, SRC.indexOf("// ======================= 入口"));
const Color = function () {}; Color.dynamic = () => ({}); Color.white = () => ({}); Color.gray = () => ({});
const body = pre.replace(/^const fm = FileManager\.local\(\);[\s\S]*?^const CACHE.*$/m, "") + ";return {dashboardHTML};";
const { dashboardHTML } = new Function("Color", "FileManager", "Request", body)(Color, { local: () => ({}) }, function () {});
for (const v of VARIANTS) fs.writeFileSync(path.join(OUT, `dash_${v}.html`), dashboardHTML(variant(v)));

// ---------- widget matrix pages ----------
const SIZES = { small: [158, 158], medium: [338, 158], large: [338, 354], accessoryRectangular: [160, 72], accessoryCircular: [72, 72] };
const shim = fs.readFileSync(path.join(__dirname, "scriptable-shim.js"), "utf8");
const fixtures = fs.readFileSync(path.join(__dirname, "fixtures.js"), "utf8");
const widgetSrc = SRC.replace(/<\/script>/g, "<\\/script>");

function page(dark) {
  const rows = [], runs = [];
  for (const v of VARIANTS) {
    rows.push(`<div class="mrow"><div class="lbl">${v}</div>` +
      Object.entries(SIZES).map(([f, [w, h]]) => `<div class="frame ${f}" style="width:${w}px;height:${h}px" id="f_${v}_${f}"></div>`).join("") + "</div>");
    for (const f of Object.keys(SIZES)) {
      runs.push(`await (async()=>{const config={runsInWidget:true,widgetFamily:'${f}'};const DATA=variant('${v}');
 const Request=function(){this.loadJSON=async()=>{if(DATA._bridgeDown)throw new Error('bridge down');return DATA}};
 const FileManager={local:()=>({joinPath:(a,b)=>a+b,documentsDirectory:()=>'',writeString(){},fileExists:()=>'${v}'==='nosurge',readString:()=>JSON.stringify(variant('charging'))})};
 const Script={name:()=>'SmsF-网关小组件',setWidget:w=>document.getElementById('f_${v}_${f}').appendChild(w.el),complete(){}};const Safari={open(){}};const WebView=function(){};
 ${widgetSrc}
})();`);
    }
  }
  return `<!doctype html><html><head><meta charset=utf-8><style>
body{margin:0;padding:12px;background:${dark ? "#000" : "#d9dde6"};font-family:-apple-system,"SF Pro Rounded",system-ui,"Noto Sans CJK SC",sans-serif;width:1200px}
.mrow{display:flex;gap:12px;align-items:flex-start;margin-bottom:12px}.lbl{width:70px;color:#888;font:12px monospace;padding-top:6px}
.frame{border-radius:20px;overflow:hidden;position:relative;flex:none}
.frame.accessoryRectangular,.frame.accessoryCircular{background:rgba(120,120,130,.35);border-radius:12px;color:#fff}
.st{display:flex;min-width:0}.st.row{flex-direction:row}.col{flex-direction:column}.widget{width:100%;height:100%;box-sizing:border-box}
.tx{overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-box-orient:vertical;line-height:1.2}img{display:block;flex:none}
</style></head><body>${rows.join("")}<script>window.__DARK__=${dark};</script><script>${shim}</script><script>${fixtures}</script>
<script>(async()=>{${runs.join("\n")}
 const issues=[];
 document.querySelectorAll('.frame').forEach(fr=>{const w=fr.firstElementChild;if(!w)return issues.push(fr.id+' empty (script threw?)');
  if(w.scrollHeight>fr.clientHeight+1)issues.push(fr.id+' vertical overflow '+w.scrollHeight+'>'+fr.clientHeight);
  const fb=fr.getBoundingClientRect();
  fr.querySelectorAll('.tx').forEach(t=>{const b=t.getBoundingClientRect();
   if(t.scrollWidth>t.clientWidth+1)issues.push(fr.id+' truncated: '+t.textContent.slice(0,40));
   if(b.right>fb.right+0.5||b.left<fb.left-0.5)issues.push(fr.id+' out of frame: '+t.textContent.slice(0,30))});
 });
 window.__ISSUES__=issues;document.body.dataset.done=1;})().catch(e=>{window.__ISSUES__=['page error: '+e.stack];document.body.dataset.done=1});</script></body></html>`;
}
for (const dark of [false, true]) fs.writeFileSync(path.join(OUT, `widgets_${dark ? "dark" : "light"}.html`), page(dark));
console.log(`built ${VARIANTS.length} dashboard pages + 2 widget matrices in ${path.relative(ROOT, OUT)}/`);
