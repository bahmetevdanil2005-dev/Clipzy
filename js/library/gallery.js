/* Библиотека */
window.__clipzyElapsedTime=0;

// Единое управление удалением любых встроенных элементов Библиотеки.
const LIB_HIDDEN_KEY='clipzy-library-hidden-v1';
const libHidden=new Set(JSON.parse(localStorage.getItem(LIB_HIDDEN_KEY)||'[]'));
let libSelected=new Set(),libActiveContainer=null;
window.clipzyLibraryItemHidden=id=>libHidden.has(id);
window.clipzyRegisterLibraryItem=(el,id)=>{
  if(libHidden.has(id)){el.remove();return false}
  el.dataset.libId=id;
  const label=document.createElement('label');label.className='library-item-select';
  const check=document.createElement('input');check.type='checkbox';check.addEventListener('change',()=>{
    check.checked?libSelected.add(id):libSelected.delete(id);syncLibraryDelete();
  });
  label.append(check,document.createTextNode('Выбрать'));
  el.appendChild(label);return true;
};
function syncLibraryDelete(){
  const bar=$('library-catalog-selection');if(!bar)return;
  const boxes=[...document.querySelectorAll('#library-catalog-content [data-lib-id] .library-item-select input')];
  $('library-catalog-selected-count').textContent='Выбрано: '+libSelected.size;
  $('library-catalog-delete').disabled=!libSelected.size;
  $('library-catalog-select-all').checked=boxes.length>0&&boxes.every(x=>x.checked);
  $('library-catalog-select-all').indeterminate=boxes.some(x=>x.checked)&&!$('library-catalog-select-all').checked;
}
function setupLibraryDelete(){
  $('library-catalog-select-all').addEventListener('change',e=>{
    document.querySelectorAll('#library-catalog-content [data-lib-id]').forEach(el=>{
      const cb=el.querySelector('.library-item-select input');if(!cb)return;
      cb.checked=e.target.checked;e.target.checked?libSelected.add(el.dataset.libId):libSelected.delete(el.dataset.libId);
    });syncLibraryDelete();
  });
  $('library-catalog-delete').addEventListener('click',()=>{
    const ids=[...libSelected];if(!ids.length)return;
    if(!confirm('Удалить выбранные элементы Библиотеки ('+ids.length+')? Они исчезнут из каталога этого браузера. Продолжить?'))return;
    ids.forEach(id=>libHidden.add(id));
    localStorage.setItem(LIB_HIDDEN_KEY,JSON.stringify([...libHidden]));
    document.querySelectorAll('#library-catalog-content [data-lib-id]').forEach(el=>{if(libSelected.has(el.dataset.libId))el.remove()});
    libSelected.clear();syncLibraryDelete();
  });
}
setupLibraryDelete();

const VW=600,VH=800,grid=$('grid'),cards=[];
BACKGROUNDS.forEach((b,i)=>{
  const el=document.createElement('div');el.className='card'+(i===0?' sel':'');if(!window.clipzyRegisterLibraryItem(el,'bg:'+i))return;
  const cv=document.createElement('canvas');cv.width=240;cv.height=320;
  const lb=document.createElement('span');lb.textContent=b.name;el.append(cv,lb);grid.appendChild(el);
  const g=cv.getContext('2d',{alpha:false});g.fillStyle=BG;g.fillRect(0,0,240,320);
  const c={g,inst:b.create(VW,VH),visible:false};el._c=c;cards.push(c);
  el.onclick=()=>selectBg(i)});
const io=new IntersectionObserver(es=>es.forEach(e=>{e.target._c.visible=e.isIntersecting;if(e.isIntersecting)e.target._c.t0=window.__clipzyElapsedTime||0}),{rootMargin:'100px'});
grid.querySelectorAll('.card').forEach(el=>io.observe(el));

/* Библиотека анимаций текста */
const ANIM_WORDS=['Дыши','Свет','Пульс','Стекло','Ритм','Взлёт','Влево','Вправо','Флип','Ось','Неон','Фокус','Глитч','Центр','Контур','Прыжок','Вихрь','Глубина','Спираль','Вверх'];
const agrid=$('agrid'),acards=[];
function syncAnim(){agrid.querySelectorAll('.card').forEach((el,k)=>el.classList.toggle('sel',CFG.anim===String(k)))}
ANIMS.forEach((an,i)=>{
  const el=document.createElement('div');el.className='card acard';if(!window.clipzyRegisterLibraryItem(el,'anim:'+i))return;
  const cv=document.createElement('canvas');cv.width=576;cv.height=360;
  const lb=document.createElement('span');lb.textContent=String(i+1).padStart(2,'0')+' · '+an.n;el.append(cv,lb);agrid.appendChild(el);
  const c={g:cv.getContext('2d',{alpha:false}),i,word:ANIM_WORDS[i],visible:false,t0:0};el._c=c;acards.push(c);io.observe(el);
  el.onclick=()=>{CFG.anim=CFG.anim===String(i)?'rand':String(i);save();$('anim').value=CFG.anim;syncAnim()}});
/* Библиотека элементов кадра: инфографика и UI-сцены на холсте (то, что попадает в видео) */
const FX_SAMPLE={stat:{n:'Цифра',title:'87%',items:['зрителей досматривают до конца']},bars:{n:'Столбцы',title:'Просмотры',items:['Было','Стало'],vals:[40,100]},
  line:{n:'График',title:'Рост канала',vals:[3,4,3.5,5,6.5,8,11]},vs:{n:'Сравнение',items:['Раньше','Теперь']},list:{n:'Список',title:'Что важно',items:['Сильный хук','Свой стиль','Ритм']},
  steps:{n:'Шаги',title:'План',items:['Идея','Сценарий','Монтаж']},quote:{n:'Цитата',title:'Короткое видео решает всё',items:['Автор']},alert:{n:'Предупреждение',title:'Не делай так!'},
  question:{n:'Вопрос',title:'А ты знал это?'},ring:{n:'Кольцо',title:'73%',items:['довольны результатом']},emoji:{n:'Эмодзи',title:'🔥'}};
const UI_SAMPLE={crypto:['Крипто-биржа','BTC / USDT'],terminal:['Терминал','npm run dev'],code:['Код','app.js'],ai:['AI-чат','Как это работает?'],search:['Поиск','как купить биткоин'],
  dashboard:['Аналитика',''],bank:['Банк',''],prompt:['Промпт','Напиши пост про привычки'],feed:['Лента видео',''],editor:['Видеоредактор','']};
const elgrid=$('elgrid'),elcards=[];
function addElCard(label,ui,name,data){
  const W=464,H=ui?365:288,el=document.createElement('div');el.className='card acard';if(!window.clipzyRegisterLibraryItem(el,(ui?'ui:':'fx:')+name))return;el.style.aspectRatio=(W+40)+'/'+(H+40);
  const cv=document.createElement('canvas');cv.width=(W+40)*2;cv.height=(H+40)*2;const lb=document.createElement('span');lb.textContent=label;el.append(cv,lb);elgrid.appendChild(el);
  const c={g:cv.getContext('2d',{alpha:false}),ui,name,data,visible:false,t0:0};el._c=c;elcards.push(c);io.observe(el)}
Object.keys(FX).forEach((k,i)=>addElCard(String(i+1).padStart(2,'0')+' · '+(FX_SAMPLE[k]?FX_SAMPLE[k].n:k),false,k,FX_SAMPLE[k]||{}));
Object.keys(UI).forEach((k,i)=>addElCard('UI · '+(UI_SAMPLE[k]?UI_SAMPLE[k][0]:k),true,k,{title:UI_SAMPLE[k]?UI_SAMPLE[k][1]:''}));
function drawElCard(c,T){
  const g=c.g,W=464,H=c.ui?365:288,cw=W+40,ch=H+40;g.setTransform(2,0,0,2,0,0);g.globalAlpha=1;g.shadowBlur=0;g.fillStyle='#0a0c14';g.fillRect(0,0,cw,ch);
  const gr=g.createRadialGradient(cw/2,ch/2,0,cw/2,ch/2,cw*.6);gr.addColorStop(0,A(.14));gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(0,0,cw,ch);
  const cyc=c.ui?6.2:4.6,a=(((T-c.t0)%cyc)+cyc)%cyc;g.save();g.translate(cw/2,ch/2);g.textAlign='center';g.textBaseline='middle';g.globalAlpha=Math.min(1,(cyc-a)/.35);
  if(c.ui)UI[c.name](g,W,H,a,c.data.title);else FX[c.name](g,W,H,a,c.data);g.restore()}
document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('on',x===b));
  const t=b.dataset.t,mediaTab=['photos','videos','gifs'].includes(t);
  $('grid').hidden=t!=='bg';$('agrid').hidden=t!=='an';$('anote').hidden=t!=='an';$('ibox').hidden=t!=='ic';
  $('uigrid').hidden=t!=='ui';$('curgrid').hidden=t!=='cu';$('elgrid').hidden=t!=='el';
  $('elnote').hidden=t!=='el';$('unote').hidden=!(t==='ui'||t==='cu');
  $('library-media-panel').hidden=!mediaTab;
  if(t==='ic')replayIcons();
  if(mediaTab&&window.renderClipzyLibraryMedia)window.renderClipzyLibraryMedia(t);
});
const icat=$('icat'),igrid=$('igrid');
['Все',...Object.keys(ICON_SETS)].forEach(t=>{const c=document.createElement('div');c.className='chip'+(t==='Все'?' on':'');c.textContent=t;
  c.onclick=()=>{icat.querySelectorAll('.chip').forEach(x=>x.classList.toggle('on',x===c));igrid.querySelectorAll('.icard').forEach(e=>e.hidden=!(t==='Все'||e.dataset.t===t));replayIcons()};icat.appendChild(c)});
Object.entries(ICON_SETS).forEach(([t,l])=>l.forEach(([n,svg])=>{const e=document.createElement('div');e.className='icard';e.dataset.t=t;if(!window.clipzyRegisterLibraryItem(e,'icon:'+n))return;
  e.innerHTML=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${svg.replace(/<(path|circle|rect|line|ellipse)\b/g,'<$1 pathLength="1"')}</svg><span>${n}</span>`;
  e.onpointerenter=e.onclick=()=>{e.classList.remove('go');void e.offsetWidth;e.classList.add('go')};igrid.appendChild(e)}));
function replayIcons(){igrid.querySelectorAll('.icard:not([hidden])').forEach(e=>{e.classList.remove('go');void e.offsetWidth;e.classList.add('go')})}

