const API='https://video-radar-api.bahmetevdanil2005.workers.dev';
const $=id=>document.getElementById(id);

/* Навигация */
document.querySelectorAll('.nav').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('.nav').forEach(x=>x.classList.toggle('active',x===b));
  document.querySelectorAll('.screen').forEach(s=>s.classList.toggle('active',s.id===b.dataset.s));
});

/* Настройки (хранятся в браузере) */
const FONTS=['Montserrat','Inter','Oswald','Rubik','Playfair Display','Unbounded','Russo One'];
const VOICES=['Kore','Puck','Charon','Fenrir','Aoede','Zephyr','Orus','Leda','Algenib','Sulafat'];
const DEF={theme:'dark',acc:'#f4f4f4',acc2:'#ffffff',font:'Montserrat',size:58,layout:'auto',anim:'rand',hiAuto:'1',hi:'#ffe14d',dim:'25',icons:'1',fx:'1',vis:'ai',sfx:'1',punch:'1',chunk:'2',bgmode:'3',look:'outline',upper:'1',karaoke:'1',tone:'Дерзкий',secs:'45',ratio:'9:16',voice:'Kore'};
let CFG={...DEF};
try{Object.assign(CFG,JSON.parse(localStorage.getItem('clipzy')||'{}'))}catch(e){}
const save=()=>{try{localStorage.setItem('clipzy',JSON.stringify(CFG))}catch(e){}};
// Обновляем старый стандартный бирюзовый акцент до новой палитры Clipzy.
if(CFG.acc==='#00f0ff'||CFG.acc==='#a78bfa'){CFG.acc=DEF.acc;save();}
CFG.theme=CFG.theme==='light'?'light':'dark';
const setClipzyTheme=(mode,persist=true)=>{
 CFG.theme=mode==='light'?'light':'dark';
 document.documentElement.dataset.theme=CFG.theme;
 document.documentElement.style.colorScheme=CFG.theme;
 document.documentElement.style.setProperty('--pri',CFG.theme==='light'?'#171719':'#f4f4f4');
 document.querySelectorAll('[data-theme-choice]').forEach(button=>{
  const active=button.dataset.themeChoice===CFG.theme;
  button.classList.toggle('active',active);
  button.setAttribute('aria-pressed',String(active));
 });
 if(persist)save();
 return CFG.theme;
};
window.setClipzyTheme=setClipzyTheme;
setClipzyTheme(CFG.theme,false);

/* Акцентный цвет */
let PRI=CFG.acc,ACC=[167,139,250];
const hex2rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
const rgb2hex=c=>'#'+c.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
const A=a=>`rgba(${ACC[0]},${ACC[1]},${ACC[2]},${a})`;
/* Цвет выделенного слова: авто = противоположный акценту фона по тону, чтобы текст не сливался с фоном */
function HI(){
  if(CFG.hiAuto!=='1')return CFG.hi;
  const [r,g,b]=ACC.map(v=>v/255),mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn;if(d<.08)return '#ffe14d';
  let h=mx===r?((g-b)/d)%6:mx===g?(b-r)/d+2:(r-g)/d+4;h=((h*60+360)%360+180)%360;
  const l=.58,c=(1-Math.abs(2*l-1)),x=c*(1-Math.abs((h/60)%2-1)),m=l-c/2,k=Math.floor(h/60);
  const v=[[c,x,0],[x,c,0],[0,c,x],[0,x,c],[x,0,c],[c,0,x]][k%6];return rgb2hex(v.map(t=>(t+m)*255))}
function refreshHi(){const e=$('sampleHi');if(e)e.style.color=HI()}
function setAcc(h){CFG.acc=h;PRI=h;ACC=hex2rgb(h);document.documentElement.style.setProperty('--pri',CFG.theme==='light'?'#171719':'#f4f4f4');$('acc').value=h;const colorLabel=$('accValue');if(colorLabel)colorLabel.textContent=h.toUpperCase();refreshHi();save();
  document.querySelectorAll('#sw div').forEach(d=>d.classList.toggle('on',d.dataset.c===h))}

/* Perlin noise */
const perm=new Uint8Array(512);
(()=>{const p=new Uint8Array(256).map((_,i)=>i);
  for(let i=255;i>0;i--){const j=Math.floor(Math.random()*(i+1));[p[i],p[j]]=[p[j],p[i]]}
  for(let i=0;i<512;i++)perm[i]=p[i&255]})();
const fade=t=>t*t*t*(t*(t*6-15)+10),lerp=(a,b,t)=>a+t*(b-a),grad=(h,x,y)=>((h&1)?x:-x)+((h&2)?y:-y);
function noise2(x,y){const X=Math.floor(x)&255,Y=Math.floor(y)&255;x-=Math.floor(x);y-=Math.floor(y);
  const u=fade(x),v=fade(y),a=perm[X]+Y,b=perm[X+1]+Y;
  return lerp(lerp(grad(perm[a],x,y),grad(perm[b],x-1,y),u),lerp(grad(perm[a+1],x,y-1),grad(perm[b+1],x-1,y-1),u),v)}

