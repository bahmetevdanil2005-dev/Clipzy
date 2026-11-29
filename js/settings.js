/* Палитра из фото */
function palette(img){
  const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d');x.drawImage(img,0,0,64,64);
  const d=x.getImageData(0,0,64,64).data,m={};
  for(let i=0;i<d.length;i+=4){const r=d[i],g=d[i+1],b=d[i+2],mx=Math.max(r,g,b),mn=Math.min(r,g,b),s=mx?(mx-mn)/mx:0;if(mx<60||s<.28)continue;
    const k=(r>>5)+','+(g>>5)+','+(b>>5),e=m[k]||(m[k]={n:0,r:0,g:0,b:0,s:0});e.n++;e.r+=r;e.g+=g;e.b+=b;e.s+=s}
  const arr=Object.values(m).map(e=>({w:e.n*(e.s/e.n+.4),c:[e.r/e.n,e.g/e.n,e.b/e.n]})).sort((a,b)=>b.w-a.w),out=[];
  for(const e of arr){if(out.every(o=>Math.hypot(o[0]-e.c[0],o[1]-e.c[1],o[2]-e.c[2])>80))out.push(e.c);if(out.length>=5)break}
  return out.map(c=>{const mx=Math.max(...c),k=mx<190?190/mx:1;return rgb2hex(c.map(v=>Math.min(255,v*k)))})}
$('photo').onchange=e=>{const f=e.target.files[0];if(!f)return;
  if(window.ClipzyIdeas)window.ClipzyIdeas.saveUpload(f,{description:'Фото для палитры'}).catch(err=>console.warn('Не удалось сохранить фото в «Идеи»:',err));
  const img=new Image();
  img.onload=()=>{const p=palette(img);$('sw').innerHTML='';
    if(!p.length){$('swNote').textContent='На фото не нашлось ярких цветов, выбери акцент вручную.';return}
    p.forEach(h=>{const d=document.createElement('div');d.style.background=h;d.dataset.c=h;d.onclick=()=>setAcc(h);$('sw').appendChild(d)});
    $('swNote').textContent='Нажми на цвет, и он станет акцентом фонов, подсветки слов и интерфейса.';setAcc(p[0]);URL.revokeObjectURL(img.src)};
  img.src=URL.createObjectURL(f)};
/* Переключатель темы приложения */
document.querySelectorAll('[data-theme-choice]').forEach(button=>{
  button.addEventListener('click',()=>window.setClipzyTheme(button.dataset.themeChoice));
});
const updateColorValue=(id,output)=>{
  const input=$(id),label=$(output);
  if(input&&label)label.textContent=input.value.toUpperCase();
};
['acc','acc2','hi'].forEach(id=>{
  $(id).addEventListener('input',()=>updateColorValue(id,id+'Value'));
});
/* Привязка настроек */
FONTS.forEach(f=>{const o=document.createElement('option');o.textContent=f;$('font').appendChild(o)});
VOICES.forEach(v=>{const o=document.createElement('option');o.textContent=v;$('voice').appendChild(o)});
const bind=(id,key,fn)=>{const el=$(id);el.value=CFG[key];el.addEventListener('input',()=>{CFG[key]=key==='size'?+el.value:el.value;save();fn&&fn()})};
const fontLoad=()=>{document.fonts.load(`800 40px "${CFG.font}"`,'Аа');const s=$('sample').style;s.fontFamily=`"${CFG.font}",sans-serif`;s.fontWeight=800;s.color=CFG.acc2;
  s.fontSize=Math.round(CFG.size*.55)+'px';$('szv').textContent=CFG.size+' px'};
bind('font','font',fontLoad);bind('size','size',fontLoad);bind('layout','layout');bind('upper','upper',compute);bind('chunk','chunk',compute);bind('bgmode','bgmode');bind('karaoke','karaoke');
bind('tone','tone');bind('secs','secs');bind('voice','voice');
$('anim').innerHTML='<option value="rand">Случайная, без повторов</option>'+ANIMS.map((a,i)=>`<option value="${i}">${String(i+1).padStart(2,'0')} · ${a.n}</option>`).join('');
bind('anim','anim',syncAnim);syncAnim();
bind('hiAuto','hiAuto',refreshHi);bind('icons','icons',compute);bind('fx','fx',compute);bind('vis','vis');bind('sfx','sfx',compute);bind('punch','punch');bind('hi','hi',refreshHi);bind('dim','dim',()=>{$('dimv').textContent=CFG.dim+'%'});$('dimv').textContent=CFG.dim+'%';refreshHi();
$('acc').oninput=e=>setAcc(e.target.value);
$('acc2').value=CFG.acc2;$('acc2').oninput=e=>{CFG.acc2=e.target.value;updateColorValue('acc2','acc2Value');save();fontLoad()};
$('sp').oninput=e=>{S.speed=+e.target.value;$('spv').textContent=S.speed.toFixed(2)+'×';compute()};
$('gp').oninput=e=>{S.gap=+e.target.value;$('gpv').textContent=S.gap.toFixed(2)+' с';compute()};
setAcc(CFG.acc);updateColorValue('acc2','acc2Value');updateColorValue('hi','hiValue');fontLoad();FONTS.forEach(f=>document.fonts.load(`800 40px "${f}"`,'Аа'));

