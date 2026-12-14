// Deterministic fixtures for the device-status widget / dashboard tests.
// Works in the browser (globals) and in Node (module.exports).
// variant(name) returns a bridge payload shaped like smsf_gateway.js compact() output.
let __seed = 20261214;
function rnd() { __seed = (__seed * 1664525 + 1013904223) % 4294967296; return __seed / 4294967296; }
function resetSeed() { __seed = 20261214; }
function mock(kind){
  const now=Date.now(),H=3600000,pts=[],hist=[];
  let lvl=62,charging=false;
  for(let t=now-24*H;t<=now;t+=10*60000){
    const hour=new Date(t).getHours();
    charging = (hour>=23||hour<6) || (hour>=13&&hour<15);
    lvl += charging? 2.2 : -0.9; lvl=Math.max(18,Math.min(80,lvl));
    let ok=1,k='ok',ms=Math.round(180+rnd()*260);
    if(t>now-15*H&&t<now-14.3*H){ok=0;k='gateway';ms=0}
    if(t>now-7*H&&t<now-6.8*H){ok=0;k='iphone';ms=0}
    if(rnd()<0.04&&ok){k='retry';ms+=4000}
    if(kind==='down'&&t>now-0.6*H){ok=0;k='gateway';ms=0}
    hist.push([t,ok,ms,k,ok?Math.round(lvl):null,ok?(charging?1:0):null,31]);
  }
  const hours=[];const end=Math.floor(now/H)*H+H;
  for(let i=23;i>=0;i--){const t0=end-(i+1)*H,xs=hist.filter(x=>x[0]>=t0&&x[0]<t0+H),gw=xs.filter(x=>x[3]!=='iphone');const lat=gw.filter(x=>x[1]).map(x=>x[2]).sort((a,b)=>a-b);
    const lastFail=gw.filter(x=>!x[1]).pop();
    const why=lastFail?(lastFail[0]>now-H?'请求超时：网关没有响应（可能被冻结、断网或隧道未就绪）':'连接被拒绝：网关服务端没在运行'):null;
    // one entry per 10-minute slot here, so n/ok/fail are slot counts; panel + manual checks make 'checks' larger
    hours.push({t:t0,n:xs.length,ok:gw.filter(x=>x[1]).length,fail:gw.filter(x=>!x[1]).length,iphone:xs.length-gw.length,
      retry:gw.filter(x=>x[3]==='retry').length,ms:lat.length?lat[Math.floor(lat.length/2)]:null,checks:xs.length*2+(i%5===0?3:0),why})}
  const battery=hist.filter(x=>x[1]).map(x=>[x[0],x[4],x[5]]);
  const lastOk=battery[battery.length-1];
  const g = kind==='down'
    ? {ok:false,kind:'gateway',ts:now-60000,lastOk:now-36*60000,err:'The request timed out.',reason:'请求超时：网关没有响应（可能被冻结、断网或隧道未就绪）',level:lastOk[1],onPower:!!lastOk[2],status:'未充电',temp:31.5}
    : {ok:true,ts:now-2*60000,lastOk:now-2*60000,level:lastOk[1],onPower:!!lastOk[2],status:lastOk[2]?'充电中':'放电中',plugged:lastOk[2]?'AC':'',temp:31.5,ms:286};
  g.device={name:(typeof DEVNAME!=='undefined'?DEVNAME:'OnePlus 15T'),sim1:'移动主卡',sim2:'',sims:[{slot:1,carrier:'中国移动'},{slot:2,carrier:'中国联通'}],version:'3.5.0',ts:now};
  const failures=[[now-0.5*H,'gateway','请求超时：网关没有响应（可能被冻结、断网或隧道未就绪）'],[now-6.9*H,'iphone','iPhone 这边 Tailscale 没连上（另一台机器也连不上）'],[now-14.5*H,'gateway','连接被拒绝：网关服务端没在运行']].filter(f=>kind==='down'||f[0]<now-H).map(f=>({ts:f[0],kind:f[1],reason:f[2]}));
  return {gateway:g,battery,hours,failures,generatedAt:now};
}
function variant(name){
  resetSeed();
  const base = mock(name==='down'||name==='iphone'||name==='config'||name==='nosurge'?'down':'ok');
  const g = base.gateway, now=Date.now();
  const set=(o)=>Object.assign(g,o);
  switch(name){
    case 'charging': set({onPower:true,status:'充电中',plugged:'AC',level:72}); break;
    case 'full': set({onPower:true,status:'充满电',plugged:'AC',level:100}); break;
    case 'paused': set({onPower:true,status:'未充电',plugged:'AC',level:80}); break;
    case 'battery': set({onPower:false,status:'放电中',plugged:'',level:55}); break;
    case 'low': set({onPower:false,status:'放电中',plugged:'',level:15}); break;
    case 'hot': set({onPower:true,status:'充电中',plugged:'USB',level:100,temp:46.5}); break;
    case 'down': break;
    case 'iphone': set({kind:'iphone',reason:'iPhone 这边 Tailscale 没连上（另一台机器也连不上）'}); break;
    case 'config': set({kind:'config',err:'密钥格式不对：不是合法的十六进制',reason:'Surge 里的 SM4 密钥没填或格式不对：在配置「短信网关-心跳」的 argument 末尾加 &sm4Key=32位十六进制密钥'}); break;
    case 'nosurge': set({ok:true,kind:null}); base._bridgeDown=true; break;
    case 'empty': return {gateway:{},battery:[],hours:[],failures:[]};
  }
  return base;
}

const VARIANTS = ['charging','full','paused','battery','low','hot','down','iphone','config','nosurge','empty'];
if (typeof module !== 'undefined') module.exports = { mock, variant, VARIANTS };
