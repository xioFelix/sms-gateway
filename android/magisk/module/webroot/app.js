'use strict';
const $=id=>document.getElementById(id);
const bridge=window.ksu && typeof window.ksu.exec==='function';
const allowed=new Set(['status','logs','repair','auto','monitor']);
let seq=0,busy=false,data={},events=[],filter='all',tab='overview';
function run(cmd){
  if(!bridge || !allowed.has(cmd))throw Error('请在一加的 Magisk 模块中点「操作」，通过 WebUI X 打开。');
  return new Promise((resolve,reject)=>{
    const id='smsGateCallback'+(++seq);
    const timer=setTimeout(()=>{delete window[id];reject(Error('操作超时，请刷新核对设备状态。'));},30000);
    window[id]=(rc,out,err)=>{
      clearTimeout(timer);delete window[id];
      if(Number(rc)!==0)reject(Error('操作未完成，请检查模块是否已启用及 WebUI X 授权。'));
      else resolve(String(out||'').trim());
    };
    try{window.ksu.exec('/system/bin/sh /data/adb/modules/sms_gateway_xio/scripts/ctl '+cmd,'{}',id);}
    catch(e){window[id](1);}
  });
}
function node(tag,cls,txt){const el=document.createElement(tag);el.className=cls;el.textContent=txt;return el}
function rows(id,items){
  $(id).replaceChildren(...items.map(([key,value,test])=>{
    const el=node('div','row','');
    el.append(node('span','',key),node('b',test===undefined?'':test?'ok':'issue',value||'未读取'));return el;
  }));
}
const labels={healthy:'正常',foreground_missing:'前台服务缺失',listener_missing:'通知监听未绑定',both_missing:'服务与监听缺失',unknown:'状态未知'};
function paint(d){
  const daemon=d.net==='up'&&d.health==='up', http=d.http==='200', app=d.app==='healthy', tunnel=d.tunnel==='up', rules=d.rules==='healthy',managed=d.managed==='yes';
  const ok=daemon&&http&&app&&tunnel&&rules&&managed;
  $('headline').textContent=ok?'网关运行正常':'需要检查';
  $('detail').textContent=ok?'本机 HTTP 正常 · 隧道已就绪':'请核对下方异常项';
  document.querySelector('.hero').classList.toggle('warn',!ok);
  $('stamp').textContent='本机自检　'+new Date().toLocaleTimeString('zh-CN',{hour12:false});
  $('version').textContent=d.version||'—';
  rows('services',[
    ['SmsForwarder',labels[d.app]||'等待解锁或未就绪',app],
    ['本机接口',d.http==='000'?'无响应':'HTTP '+d.http,http],
    ['Tailscale 接口',tunnel?'地址匹配':'地址未就绪',tunnel],
    ['网络守护',d.net==='up'?'运行中':'未运行',d.net==='up'],
    ['服务守护',d.health==='up'?'运行中':'未运行',d.health==='up']
  ]);
  rows('access',[['防火墙',rules?'规则正常':'规则异常',rules],['允许的 iPhone',d.peer],['一加网关',d.gateway?d.gateway+':5000':'—'],['iPhone 入站包',d.packets||'0']]);
  const paused=d.mode==='monitor';
  $('modeInfo').textContent=paused?'仅监测服务状态，防火墙仍自动修复。':'连续两次异常时尝试恢复服务和已授权的通知监听。不会强行开启已停用的应用。';
  $('mode').textContent=paused?'开启自动恢复':'改为仅监测服务';
  rows('versions',[['运行版本',d.version],['模块接管',managed?'已完成':'未完成',managed],['待重启更新',d.pending==='yes'?'有':'无'],['原脚本备份',d.rollback==='ready'?'已保留':'请检查']]);
}
function drawLogs(){
  const names={net:'防火墙',health:'服务',admin:'管理'};
  const desc={prepared:'安装准备完成',running:'守护进程已启动',repaired:'已修复访问规则',healthy:'规则正常',managed:'已接管旧版入口',manual_check:'手动检查完成',unlocked:'设备已解锁','started waiting_for_unlock':'正在等待设备解锁','mode=auto':'已开启服务自动恢复','mode=monitor':'服务改为仅监测'};
  const items=[];
  for(const line of events){
    const m=line.match(/^\[(net|health|admin)(-old)?\] (\d+-\d+-\d+ \d+:\d+:\d+) (.*)$/);
    if(!m || (filter!=='all'&&m[1]!==filter))continue;
    const el=node('div','item','');
    el.append(node('small','',m[3]+'　'+names[m[1]]+(m[2]?' · 迁移前':'')),node('div','',desc[m[4]]||m[4].replace('check state=healthy pid=','服务正常 · PID ')));
    items.push(el);
  }
  $('list').replaceChildren(...(items.length?items:[node('p','item','暂无事件')]));
}
function notice(msg){$('notice').textContent=msg;$('notice').hidden=!msg}
async function sync(action){
  if(busy)return;
  busy=true;
  notice('');
  document.querySelector('main').setAttribute('aria-busy','true');
  $('refresh').textContent='检查中…';
  for(const id of ['mode','repair','refresh'])$(id).disabled=true;
  try{
    if(action)await run(action);
    const raw=await run('status');
    const next=Object.fromEntries(raw.split(/\r?\n/).filter(l=>l.includes('=')).map(l=>[l.slice(0,l.indexOf('=')),l.slice(l.indexOf('=')+1)]));
    if(!next.version||!next.rules)throw Error('模块返回的数据不完整，请重新打开。');
    data=next;paint(next);
    events=(await run('logs')).split(/\r?\n/);drawLogs();
    if(action)notice(action==='repair'?'检查完成，请在概览核对结果。':'服务恢复模式已更新。');
  }catch(e){notice(e.message);$('headline').textContent='未能刷新';$('detail').textContent='当前状态未确认';document.querySelector('.hero').classList.add('warn');}
  finally{
    $('refresh').textContent='刷新状态';$('refresh').disabled=false;
    for(const id of ['mode','repair'])$(id).disabled=data.managed!=='yes';
    document.querySelector('main').setAttribute('aria-busy','false');busy=false;
  }
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{
  tab=b.dataset.tab;
  document.querySelectorAll('section').forEach(el=>el.hidden=el.id!==tab);
  document.querySelectorAll('[data-tab]').forEach(el=>el.setAttribute('aria-pressed',String(el===b)));
});
document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{
  filter=b.dataset.filter;drawLogs();
  document.querySelectorAll('[data-filter]').forEach(el=>el.setAttribute('aria-pressed',String(el===b)));
});
$('refresh').onclick=()=>sync();
$('repair').onclick=()=>sync('repair');
$('mode').onclick=()=>sync(data.mode==='monitor'?'auto':'monitor');
sync();
