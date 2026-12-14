// Minimal browser emulation of the Scriptable widget API (ListWidget, stacks, DrawContext, SFSymbol, Color, Font)
// so widget layouts can be rendered and checked for overflow in Chromium. Not a full implementation.
// Minimal Scriptable widget/DrawContext emulation in the browser
const DARK = window.__DARK__;
class Color{constructor(hex,a=1){this.hex=hex.replace('#','');this.alpha=a}
  static dynamic(l,d){return DARK?d:l} static white(){return new Color('#FFFFFF')} static gray(){return new Color('#8E8E93')}
  css(){const h=this.hex;const r=parseInt(h.slice(0,2),16),g=parseInt(h.slice(2,4),16),b=parseInt(h.slice(4,6),16);return `rgba(${r},${g},${b},${this.alpha})`}}
class Size{constructor(w,h){this.width=w;this.height=h}} class Point{constructor(x,y){this.x=x;this.y=y}} class Rect{constructor(x,y,w,h){this.x=x;this.y=y;this.width=w;this.height=h}}
class Path{constructor(){this.ops=[]}move(p){this.ops.push(['m',p])}addLine(p){this.ops.push(['l',p])}addRoundedRect(r,cw,ch){this.ops.push(['rr',r,cw])}}
class DrawContext{constructor(){this.size=new Size(10,10);this.paths=[];this._ops=[];this.lw=1}
  _c(){if(!this.cv){this.cv=document.createElement('canvas');this.cv.width=this.size.width*3;this.cv.height=this.size.height*3;this.g=this.cv.getContext('2d');this.g.scale(3,3)}return this.g}
  setFillColor(c){this._c().fillStyle=c.css()} setStrokeColor(c){this._c().strokeStyle=c.css()} setLineWidth(w){this._c().lineWidth=w}
  fillRect(r){this._c().fillRect(r.x,r.y,r.width,r.height)} fillEllipse(r){const g=this._c();g.beginPath();g.ellipse(r.x+r.width/2,r.y+r.height/2,r.width/2,r.height/2,0,0,7);g.fill()}
  addPath(p){const g=this._c();g.beginPath();for(const o of p.ops){if(o[0]==='m')g.moveTo(o[1].x,o[1].y);else if(o[0]==='l')g.lineTo(o[1].x,o[1].y);else{const r=o[1];g.roundRect(r.x,r.y,r.width,r.height,o[2])}}}
  strokePath(){const g=this._c();g.lineCap='round';g.stroke()} fillPath(){this._c().fill()}
  getImage(){this._c();return {src:this.cv.toDataURL()}}}
const Font={}; for(const [n,w] of [['heavyRoundedSystemFont',800],['boldRoundedSystemFont',700],['semiboldRoundedSystemFont',600],['mediumRoundedSystemFont',500],['regularRoundedSystemFont',400],['systemFont',400],['semiboldSystemFont',600],['boldSystemFont',700]]) Font[n]=s=>({s,w});
class Stack{constructor(dir){this.el=document.createElement('div');this.el.className='st '+dir;this.dir=dir}
  set size(s){if(s.width)this.el.style.width=s.width+'px';if(s.height)this.el.style.height=s.height+'px';this.el.style.flex='none'}
  set backgroundColor(c){this.el.style.background=c.css()} set cornerRadius(r){this.el.style.borderRadius=r+'px'}
  set backgroundImage(i){this.el.style.background=`url(${i.src}) center/contain no-repeat`}
  set url(u){this.el.dataset.url=u}
  setPadding(t,l,b,r){this.el.style.padding=`${t}px ${r}px ${b}px ${l}px`}
  layoutVertically(){this.el.className='st col';this.dir='col'} layoutHorizontally(){this.el.className='st row';this.dir='row'}
  centerAlignContent(){this.el.style.alignItems='center'} bottomAlignContent(){this.el.style.alignItems='flex-end'} topAlignContent(){this.el.style.alignItems='flex-start'}
  addStack(){const s=new Stack('row');this.el.appendChild(s.el);return s}
  addText(t){const sp=document.createElement('div');sp.className='tx';sp.textContent=t;this.el.appendChild(sp);const o={set font(f){sp.style.fontSize=f.s+'px';sp.style.fontWeight=f.w},set textColor(c){sp.style.color=c.css()},set lineLimit(n){sp.style.webkitLineClamp=n;if(n===1)sp.style.whiteSpace='nowrap'},set minimumScaleFactor(x){}};return o}
  addImage(i){const im=document.createElement('img');im.src=i.src;this.el.appendChild(im);return {set imageSize(s){im.style.width=s.width+'px';im.style.height=s.height+'px'}}}
  addSpacer(n){const d=document.createElement('div');if(n===undefined||n===null)d.style.flex='1';else{d.style.flex='none';d.style[this.dir==='col'?'height':'width']=n+'px'}this.el.appendChild(d)}}
class ListWidget extends Stack{constructor(){super('col');this.el.className='st col widget'} async presentMedium(){}}
const _P={bolt:'<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" fill="#000"/>',
plug:'<path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0V7zM12 17v5" stroke="#000" stroke-width="2.4" fill="none" stroke-linecap="round"/>',
batt:'<rect x="2" y="7" width="17" height="10" rx="2.5" stroke="#000" stroke-width="2" fill="none"/><path d="M22 10.5v3" stroke="#000" stroke-width="2"/><rect x="4.5" y="9.5" width="7" height="5" rx="1" fill="#000"/>',
full:'<rect x="2" y="7" width="17" height="10" rx="2.5" stroke="#000" stroke-width="2" fill="none"/><path d="M22 10.5v3" stroke="#000" stroke-width="2"/><path d="M11 8.5 7 13h3l-1 3 4-5h-3z" fill="#000"/>',
send:'<path d="M22 2 15 22l-4-9-9-4z" fill="#000"/>',
alert:'<path d="M12 2.5 1.5 21h21z" fill="#000"/><path d="M12 9.5v5M12 17.5v.5" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>',
clock:'<circle cx="12" cy="12" r="9" stroke="#000" stroke-width="2.4" fill="none"/><path d="M12 7v5l3 2" stroke="#000" stroke-width="2.4" fill="none" stroke-linecap="round"/>',
check:'<circle cx="12" cy="12" r="10" fill="#000"/><path d="m7.5 12.5 3 3 6-7" stroke="#fff" stroke-width="2.6" fill="none" stroke-linecap="round"/>',
xoct:'<path d="M8 1.5h8l6.5 6.5v8L16 22.5H8L1.5 16V8z" fill="#000"/><path d="m8.5 8.5 7 7M15.5 8.5l-7 7" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>',
phone:'<rect x="6" y="2" width="12" height="20" rx="2.5" stroke="#000" stroke-width="2.2" fill="none"/><path d="M3 3l18 18" stroke="#000" stroke-width="2.4"/>',
key:'<circle cx="7.5" cy="15.5" r="4.5" stroke="#000" stroke-width="2.6" fill="none"/><path d="m10.7 12.3 9.3-9.3M16.5 6.5l3 3" stroke="#000" stroke-width="2.6"/>',
thermo:'<path d="M14 14.8V4.5a2 2 0 1 0-4 0v10.3a4 4 0 1 0 4 0z" fill="#000"/>',
signal:'<path d="M5 12a7 7 0 0 1 14 0M8.5 12a3.5 3.5 0 0 1 7 0" stroke="#000" stroke-width="2.4" fill="none" stroke-linecap="round"/><circle cx="12" cy="13.5" r="2" fill="#000"/><path d="M12 15v6" stroke="#000" stroke-width="2.4"/>',
bars:'<rect x="3" y="12" width="4" height="9" rx="1" fill="#000"/><rect x="10" y="7" width="4" height="14" rx="1" fill="#000"/><rect x="17" y="3" width="4" height="18" rx="1" fill="#000"/>'};
function _sfKey(n){if(n.startsWith('battery.100.bolt'))return'full';if(n.startsWith('battery'))return'batt';if(n.includes('bolt'))return'bolt';if(n.includes('powerplug'))return'plug';if(n.includes('paperplane'))return'send';
 if(n.includes('exclamationmark'))return'alert';if(n.includes('clock'))return'clock';if(n.includes('checkmark')||n.includes('questionmark'))return'check';if(n.includes('xmark'))return'xoct';if(n.includes('iphone'))return'phone';
 if(n.includes('key'))return'key';if(n.includes('thermometer'))return'thermo';if(n.includes('antenna'))return'signal';if(n.includes('chart'))return'bars';return'check'}
const SFSymbol={named:n=>({applyFont(){},image:{src:'data:image/svg+xml;utf8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">'+_P[_sfKey(n)]+'</svg>'),sf:true}})};
Stack.prototype.addImage=function(i){const wrap=document.createElement('div');wrap.style.flex='none';const im=document.createElement('img');im.src=i.src;wrap.appendChild(im);this.el.appendChild(wrap);
 return {set imageSize(s){wrap.style.width=s.width+'px';wrap.style.height=s.height+'px';im.style.width=s.width+'px';im.style.height=s.height+'px'},
  set tintColor(c){if(!i.sf)return;im.style.display='none';wrap.style.background=c.css();wrap.style.webkitMask=`url("${i.src}") center/contain no-repeat`;wrap.style.mask=`url("${i.src}") center/contain no-repeat`},set resizable(x){}}};
