const {chromium}=require(process.env.PW_PACKAGE||'playwright');
const {pathToFileURL}=require('url'), assert=require('node:assert/strict'),path=require('path');
(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined});
try{
const url=pathToFileURL(path.resolve(__dirname,'../module/webroot/index.html')).href;
for(const [w,scheme] of [[320,'dark'],[393,'light'],[430,'dark']]){
const p=await browser.newPage({viewport:{width:w,height:850},colorScheme:scheme});
let errors=[];p.on('pageerror',e=>errors.push(e.message));
await p.addInitScript(()=>{
window.calls=[];let mode='auto';
window.ksu={exec(cmd,opts,cb){
 const op=cmd.split(' ').pop();window.calls.push(op);document.body.dataset.calls=window.calls.join(",");
 if(op==='auto'||op==='monitor')mode=op;
 const d={version:'v1.0.2',managed:'yes',net:'up',health:'up',peer:'100.x.y.2',gateway:'100.x.y.3',packets:137,app:'healthy',tunnel:'up',rules:'healthy',http:'200',rollback:'ready',mode};
 let out=op==='status'?Object.entries(d).map(([k,v])=>k+'='+v).join('\n'):op==='logs'?'[net] 2026-12-21 16:42:08 repaired\n[health] 2026-12-21 16:40:38 check state=healthy pid=2487\n[admin] 2026-12-21 16:35:43 managed':'';
 setTimeout(()=>window[cb](document.body.dataset.failed?1:0,out,''),12)
}};
});
await p.goto(url);await p.waitForSelector('main[aria-busy=false]');
assert.equal(await p.innerText('#headline'),'网关运行正常');
const layout=await p.evaluate(()=>{
  const box=el=>el.getBoundingClientRect();
  const icon=box(document.querySelector('.hero svg'));
  const tabs=[...document.querySelectorAll('nav button')].map(box);
  return {
    css:[...document.styleSheets].map(s=>new URL(s.href).pathname.split('/').pop()),
    js:[...document.scripts].map(s=>new URL(s.src).pathname.split('/').pop()),
    icon:icon.width>0&&icon.width<=80&&icon.height<=80,
    nav:tabs.length===3&&tabs.every((t,i)=>t.y===tabs[0].y&&t.width>0&&(!i||tabs[i-1].right<=t.left)),
    rows:document.querySelectorAll('#services .row, #access .row').length
  };
});
assert.deepEqual(layout,{css:['sms-gateway-xio.css'],js:['sms-gateway-xio.js'],icon:true,nav:true,rows:9});
for(const tab of ['overview','logs','settings']){
await p.click('[data-tab='+tab+']');assert(await p.isVisible('#'+tab));
assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
if(process.env.SCREEN)await p.screenshot({path:process.env.SCREEN+'/'+tab+w+'.png',fullPage:true});
if(tab==='logs'){await p.click('[data-filter=net]');assert.equal(await p.locator('.item').count(),1);}
}
for(const op of ['mode','mode','repair']){
await p.click('#'+op);await p.waitForSelector('main[aria-busy=false]');
}
assert.deepEqual(await p.evaluate(()=>document.body.dataset.calls.split(",").filter(x=>x!=='status'&&x!=='logs')),['monitor','auto','repair']);
await p.evaluate(()=>document.body.dataset.failed="yes");await p.click('#refresh');await p.waitForSelector('main[aria-busy=false]');
assert.equal(await p.innerText('#headline'),'未能刷新');
assert.deepEqual(errors,[]);await p.close();
console.log(w,scheme,'passed');
}
const p=await browser.newPage();await p.goto(url);await p.waitForSelector('#notice');assert(await p.isDisabled('#repair'));console.log('no bridge passed');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
