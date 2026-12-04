/* Состояние видео */
let VWd=540,VHt=960;
function applyVideoRatio(ratio){
  const dims=ratio==='16:9'?[960,540]:ratio==='1:1'?[720,720]:[540,960];
  [VWd,VHt]=dims;
  const canvas=document.getElementById('vc');
  if(canvas){canvas.width=VWd;canvas.height=VHt;canvas.style.aspectRatio=VWd+'/'+VHt}
  if(typeof vidInst!=='undefined'){vidInst=null;curBg=-1}
}
const S={segs:[],bg:0,speed:1,gap:.15,title:'',hasTTS:false,logos:{},people:{},peopleVisuals:[],promptGuides:[],media:[],place:[],sfx:[]};
const CREATE_LIB_HIDDEN_KEY='clipzy-library-hidden-v1';
function readHiddenLibraryItems(){try{return new Set(JSON.parse(localStorage.getItem(CREATE_LIB_HIDDEN_KEY)||'[]'))}catch{return new Set()}}
const hiddenLibraryItems=readHiddenLibraryItems();
const isLibraryItemHidden=id=>hiddenLibraryItems.has(id);
const availableIcons=()=>ICON_NAMES.filter(name=>!isLibraryItemHidden('icon:'+name));
const availableFx=()=>Object.keys(FX).filter(name=>!isLibraryItemHidden('fx:'+name));
const availableUi=()=>Object.keys(UI).filter(name=>!isLibraryItemHidden('ui:'+name));
const availableAnims=()=>ANIMS.map((_,i)=>i).filter(i=>!isLibraryItemHidden('anim:'+i));
window.addEventListener('clipzy-library-item-deleted',event=>{
  const id=event.detail&&event.detail.id;if(!id)return;
  hiddenLibraryItems.add(id);
  if(id.startsWith('bg:'))window.clipzyHideBackground?.(id);
  if(id.startsWith('anim:'))animSeq.length=0;
  if(id.startsWith('icon:')||id.startsWith('ui:')||id.startsWith('fx:')){
    S.segs.forEach(sg=>{
      if(id==='icon:'+sg.icon)sg.icon='';
      if(id==='ui:'+sg.ui)sg.ui='';
      if(id==='fx:'+sg.fx)sg.fx='';
      if(sg.vis&&((sg.vis.kind==='icon'&&id==='icon:'+sg.vis.name)||
        (sg.vis.kind==='ui'&&id==='ui:'+sg.vis.name)||
        (sg.vis.kind==='fx'&&id==='fx:'+sg.vis.name)))sg.vis=null;
    });
    compute();
  }
});
const AVAILABLE_BG_INDICES=BACKGROUNDS.map((_,i)=>i).filter(i=>!hiddenLibraryItems.has('bg:'+i));
function firstAvailableBg(){return AVAILABLE_BG_INDICES.length?AVAILABLE_BG_INDICES[0]:0}
window.clipzyHideBackground=(id)=>{const i=Number(String(id).slice(3));if(!Number.isInteger(i)||!AVAILABLE_BG_INDICES.includes(i))return;
  hiddenLibraryItems.add(id);localStorage.setItem(CREATE_LIB_HIDDEN_KEY,JSON.stringify([...hiddenLibraryItems]));
  const at=AVAILABLE_BG_INDICES.indexOf(i);if(at>=0)AVAILABLE_BG_INDICES.splice(at,1);
  if(S.bg===i){const next=AVAILABLE_BG_INDICES[0];if(next!==undefined)selectBg(next)}
}

let assetLoadPromise=Promise.resolve(),visualAssetsReady=true;
let vidInst=null,curBg=-1,total=0,pos=0,playing=false,t0=0,srcs=[],AC=null,exporting=false,offline=false;
const getAC=()=>{AC=AC||new(window.AudioContext||window.webkitAudioContext)();if(AC.state==='suspended')AC.resume();return AC};
const fmt=s=>{s=Math.max(0,s);return Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')};
const wc=t=>t.trim().split(/\s+/).filter(Boolean).length;
function showErr(m){const e=$('err');e.textContent=m;e.style.display=m?'block':'none';if(m)e.scrollIntoView({block:'center'})}

/* Тайминг: длительность реплики = длина реального аудио / темп. Без аудио оценка по словам */
function compute(){
  let t=0;
  S.segs.forEach(sg=>{
    const r=sg.rate*S.speed;
    sg.dur=sg.buf?sg.buf.duration/r:Math.max(1,wc(sg.text)*.4)/r;
    sg.start=t;t+=sg.dur+S.gap});
  let g0=0;S.segs.forEach(sg=>{sg.chunks=chunksOf(sg);sg.g0=g0;g0+=sg.chunks.length});
  S.segs.forEach(sg=>{sg.vis=null});let zi=0;
  S.place.forEach(pl=>{const hinted=Number.isInteger(pl.segmentIndex)?pl.segmentIndex:-1;const si=hinted>=0&&hinted<S.segs.length?hinted:S.segs.indexOf(pl.sg);if(si<0)return;const ei=Math.min(S.segs.length-1,si+pl.span-1);
    const v={kind:'media',m:pl.m,mode:pl.mode,enter:pl.enter,si,ei,zone:pl.mode==='full'?null:(zi++%2?'bottom':'top')};
    for(let i=si;i<=ei;i++)if(!S.segs[i].vis)S.segs[i].vis=v});
  if(S.ad){let i=0;while(i<S.segs.length){
    if(S.segs[i].ad&&!S.segs[i].vis){let j=i;while(j+1<S.segs.length&&S.segs[j+1].ad&&!S.segs[j+1].vis)j++;
      const v={kind:'logos',imgs:S.ad.img?[S.ad.img]:[],cta:S.ad.link||'',ctaAt:S.segs[j].start,mode:'card',enter:'pop',si:i,ei:j,zone:(zi++%2?'bottom':'top')};
      for(let k=i;k<=j;k++)S.segs[k].vis=v;i=j+1}else i++}}
  S.segs.forEach((sg,i)=>{if(sg.vis)return;const ok=(sg.brands||[]).map(b=>S.logos[brandKey(b)]).filter(l=>l&&l.state==='ok');
    if(ok.length)sg.vis={kind:'logos',imgs:ok.slice(0,3).map(l=>l.img),mode:'card',enter:LOGO_ENTER[i%LOGO_ENTER.length],si:i,ei:i,zone:(zi++%2?'bottom':'top')}});
  if(CFG.fx!=='0'||S.segs.some(sg=>sg.ui||sg.fx))S.segs.forEach((sg,i)=>{if((sg.vis&&!sg.ui&&!sg.fx)||sg.ad)return;const kind=sg.ui&&UI[sg.ui]?'ui':sg.fx&&FX[sg.fx]?'fx':'';if(!kind)return;
    const name=kind==='ui'?sg.ui:sg.fx;let ei=i;const minEnd=sg.start+UI_MIN_CYCLE;while(ei+1<S.segs.length){const nx=S.segs[ei+1];if(nx.vis||nx.ad||nx.ui||nx.fx)break;if((SPAN[name]||1)>1||kind==='ui'||kind==='fx'){ei++;if(S.segs[ei].start+S.segs[ei].dur>=minEnd)break}else break}   // UI и инфографика занимают свободные реплики, пока анимация не завершит цикл
    const v={kind,name,title:sg.fxTitle,items:sg.fxItems,vals:sg.fxValues,mode:'card',enter:kind==='ui'?(i%2?'slide-up':'pop'):FX_ENTER[name]||'pop',si:i,ei,zone:(zi++%2?'bottom':'top'),endAt:Math.max(minEnd,S.segs[ei].start+S.segs[ei].dur)};
    for(let k=i;k<=ei;k++)S.segs[k].vis=v});
  S.segs.forEach((sg,i)=>{if(!sg.vis&&sg.icon&&ICON_MAP[sg.icon])sg.vis={kind:'icon',name:sg.icon,mode:'card',enter:LOGO_ENTER[(i+3)%LOGO_ENTER.length],si:i,ei:i,zone:sg.iconPosition||((zi++%2)?'bottom':'top'),scale:Math.max(.5,Math.min(1.8,Number(sg.iconScale)||1)),editorX:Number(sg.iconX)||0,editorY:Number(sg.iconY)||0,editorScale:Number(sg.iconEditorScale)||1}});
  S.sfx=[];{const seen=new Set();S.segs.forEach((sg,i)=>{const v=sg.vis;
    if(v&&!seen.has(v)){seen.add(v);const nm=v.name;S.sfx.push({t:S.segs[v.si].start,type:v.kind==='fx'?(nm==='alert'?'impact':nm==='question'?'ding':'pop'):/slide|flip/.test(v.enter||'')?'whoosh':'pop'})}
    if(i>0&&planBg(i)!==planBg(i-1))S.sfx.push({t:sg.start,type:'swipe'})})}
  total=Math.max(0,t-S.gap);
  S.segs.forEach(sg=>{if(sg.vis&&(sg.vis.kind==='ui'||sg.vis.kind==='fx'))total=Math.max(total,sg.vis.endAt||sg.start+UI_MIN_CYCLE)});
  S.peopleVisuals=[];
  S.segs.forEach((sg,i)=>{
    if(!sg.people||!sg.people.length)return;
    sg.people.forEach(name=>{
      const person=S.people[personIdentityKey(name)];
      if(!person||person.state!=='ok')return;
      const fraction=spokenNameFraction(sg,name);
      if(fraction===null)return;
      const startAt=sg.start+fraction*sg.dur;
      S.peopleVisuals.push({
        kind:'people',persons:[person],mode:'card',
        enter:LOGO_ENTER[(i+2)%LOGO_ENTER.length],
        si:i,ei:i,zone:(zi++%2?'bottom':'top'),
        startAt,endAt:Math.min(total,startAt+1.7)
      });
    });
  });
  const shownPromptPeople=new Set(S.peopleVisuals.map(visual=>personIdentityKey(visual.persons&&visual.persons[0]&&visual.persons[0].name||'')));
  S.promptGuides.filter(guide=>guide.type==='person').forEach((guide,index)=>{
    const key=personIdentityKey(guide.name),person=S.people[key];
    if(!person||person.state!=='ok'||shownPromptPeople.has(key)||!S.segs.length)return;
    let targetIndex=S.segs.findIndex(sg=>spokenNameFraction(sg,guide.name)!==null);
    if(targetIndex<0)targetIndex=findPromptGuideSegment(guide,S.segs,index);
    const sg=S.segs[targetIndex];if(!sg)return;
    const fraction=spokenNameFraction(sg,guide.name);
    const startAt=sg.start+(fraction===null?Math.min(.12,sg.dur*.08):fraction*sg.dur);
    S.peopleVisuals.push({kind:'people',persons:[person],mode:'card',enter:LOGO_ENTER[(targetIndex+2)%LOGO_ENTER.length],
      si:targetIndex,ei:targetIndex,zone:(zi++%2?'bottom':'top'),startAt,endAt:Math.min(total,startAt+1.7)});
    shownPromptPeople.add(key);
  });
  S.promptGuides.filter(guide=>guide.type==='brand').forEach((guide,index)=>{
    const logo=S.logos[brandKey(guide.brand)];
    if(!logo||logo.state!=='ok')return;
    const targetIndex=findPromptGuideSegment(guide,S.segs,index),sg=S.segs[targetIndex];
    if(!sg)return;
    const startAt=sg.start+Math.min(.18,sg.dur*.08);
    S.peopleVisuals.push({kind:'logos',imgs:[logo.img],mode:'card',enter:LOGO_ENTER[(targetIndex+index)%LOGO_ENTER.length],
      si:targetIndex,ei:targetIndex,zone:(zi++%2?'bottom':'top'),startAt,endAt:Math.min(total,startAt+1.8)});
  });
  S.peopleVisuals.sort((a,b)=>a.startAt-b.startAt);
  S.peopleVisuals.forEach((visual,i)=>{
    const next=S.peopleVisuals[i+1];
    if(next&&visual.endAt>next.startAt-.08)visual.endAt=Math.max(visual.startAt+.22,next.startAt-.08);
  });
  $('seek').max=total||1;
  S.segs.forEach((sg,i)=>{const r=document.querySelector(`[data-i="${i}"]`);if(!r)return;
    r.querySelector('.d').textContent=sg.dur.toFixed(1)+' с'+(sg.buf?'':' ~');
    r.querySelector('.rv').textContent=sg.rate.toFixed(2)+'×';
    r.classList.toggle('stale',!sg.buf&&S.hasTTS)})
}
function renderSceneThumbs(row){
  if(row.dataset.thumbsReady==='1')return;
  row.dataset.thumbsReady='1';
  row.querySelectorAll('.bg-thumb').forEach(canvas=>{
    const idx=Number(canvas.closest('button').dataset.index),bg=BACKGROUNDS[idx],g=canvas.getContext('2d');
    try{bg.create(canvas.width,canvas.height).draw(g,0,canvas.width,canvas.height)}catch(err){g.fillStyle='#111827';g.fillRect(0,0,canvas.width,canvas.height)}
  });
  row.querySelectorAll('.anim-thumb').forEach(canvas=>{
    const idx=Number(canvas.closest('button').dataset.index);
    try{drawAnimCard({g:canvas.getContext('2d'),i:idx,word:'ПРИМЕР',t0:0},.72)}catch(err){}
  });
}
function renderTimeline(){
  const root=$('timeline');if(!root)return;
  root.innerHTML=S.segs.map((sg,i)=>{
    const media=S.place.find(p=>p.sg===sg),label=media?(media.m.desc||media.m.name||'Медиа'):'Перетащи сюда медиа';
    const active=pos>=sg.start&&pos<sg.start+sg.dur;
    return '<div class="clip-block '+(active?'is-active':'')+'" draggable="true" data-scene="'+i+'"><span class="clip-grip">⠿</span><b>Сцена '+(i+1)+'</b><small>'+escapeHtml(label).slice(0,42)+'</small><button type="button" data-timeline-action="seek" data-scene="'+i+'" aria-label="Перейти к сцене '+(i+1)+'">▶</button></div>';
  }).join('');
}
function renderSegs(){renderTimeline();compute();renderMedia()}
$('segs').addEventListener('input',e=>{
  if(e.target.tagName!=='TEXTAREA')return;const i=+e.target.closest('.seg').dataset.i;
  S.segs[i].text=e.target.value;S.segs[i].buf=null;compute()});
$('segs').addEventListener('change',e=>{
  if(e.target.tagName!=='TEXTAREA')return;
  const i=+e.target.closest('.seg').dataset.i,sg=S.segs[i];
  sg.people=segmentPeople(sg.people,sg.text).filter(name=>S.people[personIdentityKey(name)]?.state!=='not_person');
  sg.brands=segmentBrands(sg.brands,sg.text);
  assetLoadPromise=Promise.allSettled([assetLoadPromise,loadPeople(),loadLogos()]);
});
$('segs').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;const row=b.closest('.seg');if(!row)return;
  const i=+row.dataset.i,sg=S.segs[i];
  if(b.dataset.a==='bg-choice'){
    sg.bgIndex=Number(b.dataset.index);row.querySelectorAll('.bg-choice').forEach(el=>el.classList.toggle('is-selected',el===b));
    curBg=-1;compute();drawVideo(pos);if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave();return;
  }
  if(b.dataset.a==='anim-choice'){
    sg.textAnim=Number(b.dataset.index);row.querySelectorAll('.anim-choice').forEach(el=>el.classList.toggle('is-selected',el===b));
    compute();drawVideo(pos);if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave();return;
  }
  if(b.dataset.a==='anim-auto'){
    delete sg.textAnim;row.querySelectorAll('.anim-choice').forEach(el=>el.classList.remove('is-selected'));
    compute();drawVideo(pos);if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave();return;
  }
  if(b.dataset.a==='editor'){
    const panel=row.querySelector('.scene-editor'),open=panel.hidden;
    panel.hidden=!open;b.setAttribute('aria-expanded',String(open));b.textContent=open?'Скрыть редактор':'Открыть редактор сцены';if(open)renderSceneThumbs(row);return;
  }
  if(b.dataset.a==='ri'){sg.icon='';const sel=row.querySelector('[data-a="icon"]');if(sel)sel.value='';updateChips();compute();drawVideo(pos);if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave();return}
  if(b.dataset.a==='rb'){sg.brands.splice(+b.dataset.bi,1);updateChips();compute();return}
  if(b.dataset.a==='rppl'){sg.people.splice(+b.dataset.pi,1);updateChips();compute();return}
  if(b.dataset.a==='rm')sg.rate=Math.max(.6,+(sg.rate-.05).toFixed(2));
  if(b.dataset.a==='rp')sg.rate=Math.min(1.6,+(sg.rate+.05).toFixed(2));
  if(b.dataset.a==='go'){seekTo(sg.start);return}
  if(b.dataset.a==='bl'){shiftBoundary(i,-1200);return}
  if(b.dataset.a==='br'){shiftBoundary(i,1200);return}
  if(b.dataset.a==='del'){S.segs.splice(i,1);renderSegs();return}
  compute()});
$('segs').addEventListener('change',e=>{
  const row=e.target.closest('.seg');if(!row)return;const sg=S.segs[+row.dataset.i];
  if(e.target.dataset.a==='icon'){sg.icon=e.target.value;const preview=row.querySelector('[data-role="icon-preview"]');if(preview)preview.innerHTML=sg.icon&&ICON_MAP[sg.icon]?svgOf(sg.icon,'#00f0ff',52,1.8):'<span>Иконка не выбрана</span>';updateChips();compute();drawVideo(pos);if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave()}
  if(e.target.dataset.a==='icon-position'){sg.iconPosition=e.target.value==='auto'?'':e.target.value;compute();drawVideo(pos);if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave()}
  if(e.target.dataset.a==='scene-ui'){sg.ui=e.target.value; if(sg.ui)sg.fx='';const fx=row.querySelector('[data-a="scene-fx"]');if(fx)fx.value=sg.fx||'';compute();drawVideo(pos);if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave()}
  if(e.target.dataset.a==='scene-fx'){sg.fx=e.target.value; if(sg.fx)sg.ui='';const ui=row.querySelector('[data-a="scene-ui"]');if(ui)ui.value=sg.ui||'';compute();drawVideo(pos);if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave()}
});
$('segs').addEventListener('input',e=>{
  if(e.target.dataset.a!=='icon-scale')return;const row=e.target.closest('.seg');if(!row)return;
  const sg=S.segs[+row.dataset.i];sg.iconScale=Number(e.target.value)||1;
  const label=row.querySelector('[data-role="icon-scale-label"]');if(label)label.textContent=Math.round(sg.iconScale*100)+'%';
  compute();drawVideo(pos);if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave();
});

const toggleAllSegs=$('toggleAllSegs');
if(toggleAllSegs)toggleAllSegs.onclick=()=>{
  const list=$('segs'),hide=!list.hidden;list.hidden=hide;
  toggleAllSegs.setAttribute('aria-expanded',String(!hide));
  toggleAllSegs.textContent=hide?'Показать все реплики':'Скрыть все реплики';
};



const timelineRoot=$('timeline');
if(timelineRoot){
  let draggedScene=-1;
  timelineRoot.addEventListener('dragstart',e=>{const block=e.target.closest('.clip-block');if(!block)return;draggedScene=Number(block.dataset.scene);e.dataTransfer.effectAllowed='move'});
  timelineRoot.addEventListener('dragover',e=>{if(e.target.closest('.clip-block'))e.preventDefault()});
  timelineRoot.addEventListener('drop',e=>{
    const target=e.target.closest('.clip-block');if(!target)return;e.preventDefault();
    const to=Number(target.dataset.scene),payload=e.dataTransfer.getData('application/x-clipzy-media'),mediaIndex=payload===''?-1:Number(payload);
    if(Number.isInteger(mediaIndex)&&mediaIndex>=0&&S.media[mediaIndex]&&S.segs[to]){
      const m=S.media[mediaIndex];S.place=S.place.filter(p=>p.m!==m);S.place.push({m,sg:S.segs[to],span:1,mode:'card',enter:'pop'});
      compute();renderTimeline();renderMedia();drawVideo(pos);if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave();return;
    }
    const from=draggedScene;draggedScene=-1;if(!Number.isInteger(from)||from<0||from===to||!S.segs[from]||!S.segs[to])return;
    const moved=S.segs.splice(from,1)[0];S.segs.splice(to,0,moved);
    compute();renderSegs();drawVideo(pos);if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave();
  });
  timelineRoot.addEventListener('click',e=>{const b=e.target.closest('[data-timeline-action="seek"]');if(!b)return;const sg=S.segs[Number(b.dataset.scene)];if(sg)seekTo(sg.start)});
}
$('mlist').addEventListener('dragstart',e=>{const row=e.target.closest('.mrow');if(!row)return;e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData('application/x-clipzy-media',String(row.dataset.m))});
const previewCanvas=$('vc');
if(previewCanvas){
  let drag=null;
  const activeVisual=()=>{const si=curSeg(),sg=S.segs[si];if(!sg)return null;const person=S.peopleVisuals.find(item=>pos>=item.startAt&&pos<=item.endAt);const active=S.segs.find(item=>item.vis&&(item.vis.kind==='ui'||item.vis.kind==='fx')&&item.vis.si===S.segs.indexOf(item)&&pos>=item.start&&pos<=item.vis.endAt);const v=person||(active&&active.vis)||(sg&&sg.vis);return v&&!v.broken?v:null};
  const point=e=>{const r=previewCanvas.getBoundingClientRect();return{x:(e.clientX-r.left)*VWd/r.width,y:(e.clientY-r.top)*VHt/r.height}};
  previewCanvas.style.touchAction='none';
  previewCanvas.addEventListener('pointerdown',e=>{const v=activeVisual();if(!v||v.mode==='full')return;drag={v,p:point(e)};previewCanvas.setPointerCapture(e.pointerId);previewCanvas.classList.add('is-dragging-visual')});
  previewCanvas.addEventListener('pointermove',e=>{if(!drag)return;const p=point(e),dx=p.x-drag.p.x,dy=p.y-drag.p.y;drag.p=p;
    if(drag.v.kind==='media'){drag.v.m.editorX=(Number(drag.v.m.editorX)||0)+dx;drag.v.m.editorY=(Number(drag.v.m.editorY)||0)+dy}
    else if(drag.v.kind==='icon'){drag.v.editorX=(Number(drag.v.editorX)||0)+dx;drag.v.editorY=(Number(drag.v.editorY)||0)+dy;const sg=S.segs[curSeg()];if(sg){sg.iconX=drag.v.editorX;sg.iconY=drag.v.editorY}}
    drawVideo(pos);
  });
  const stopDrag=()=>{if(!drag)return;drag=null;previewCanvas.classList.remove('is-dragging-visual');if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave()};
  previewCanvas.addEventListener('pointerup',stopDrag);previewCanvas.addEventListener('pointercancel',stopDrag);
  previewCanvas.addEventListener('wheel',e=>{const v=activeVisual();if(!v||v.mode==='full')return;e.preventDefault();const delta=e.deltaY<0?1.06:.94;
    if(v.kind==='media')v.m.editorScale=Math.max(.35,Math.min(2.5,(Number(v.m.editorScale)||1)*delta));
    else if(v.kind==='icon'){v.editorScale=Math.max(.35,Math.min(2.5,(Number(v.editorScale)||1)*delta));const sg=S.segs[curSeg()];if(sg)sg.iconEditorScale=v.editorScale}
    drawVideo(pos);if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave();
  },{passive:false});
}

/* Воспроизведение */
function startAudio(dest,from){
  const base=AC.currentTime+.05;
  const lp=AC.createBiquadFilter();lp.type='lowpass';lp.frequency.value=9500;lp.Q.value=.7;lp.connect(dest);
  S.segs.forEach(sg=>{if(!sg.buf||sg.start+sg.dur<=from)return;
    const src=AC.createBufferSource();src.buffer=sg.buf;const r=sg.rate*S.speed;src.playbackRate.value=r;src.connect(lp);
    src.start(base+Math.max(0,sg.start-from),Math.max(0,from-sg.start)*r);srcs.push(src)});
  if(CFG.sfx!=='0')S.sfx.forEach(e=>{if(e.t>=from-.01)sfxPlay(AC,dest,e.type,base+Math.max(0,e.t-from)).forEach(n=>srcs.push(n))});
  return base}
function stopAudio(){srcs.forEach(s=>{try{s.stop()}catch(e){}});srcs=[]}
function play(){if(!total)return;getAC();if(pos>=total-.05)pos=0;const b=startAudio(AC.destination,pos);t0=b-pos;playing=true;$('pp').textContent='❚❚'}
function pause(){stopAudio();playing=false;$('pp').textContent='▶'}
function seekTo(t){pause();pos=Math.max(0,Math.min(total,t));play()}
$('pp').onclick=()=>playing?pause():play();
$('seek').oninput=e=>{const was=playing;pause();pos=+e.target.value;if(was)play()};

/* Субтитры: по 1–2 слова, разные места кадра, всегда внутри экрана */
const SLOTS=[{x:.5,y:.15,a:'c'},{x:0,y:.29,a:'l'},{x:1,y:.42,a:'r'},{x:.5,y:.52,a:'c'},{x:0,y:.64,a:'l'},{x:1,y:.76,a:'r'},{x:.5,y:.87,a:'c'}];
const ORDER=[3,0,5,1,6,2,4];
const chunkCache=new Map();
function chunksOf(sg){
  const key=sg.text+'|'+CFG.upper+'|'+CFG.chunk;let c=chunkCache.get(key);if(c)return c;
  const words=(CFG.upper==='1'?sg.text.toUpperCase():sg.text).trim().split(/\s+/).filter(Boolean),max=CFG.chunk==='1'?1:2;c=[];
  for(let i=0;i<words.length;){
    const grp=[words[i++]];
    if(isPrep(grp[0])){while(i<words.length&&grp.length<3){grp.push(words[i++]);if(!isPrep(grp[grp.length-1]))break}}   // предлог всегда идёт вместе со следующим словом
    else if(max===2&&i<words.length&&!/[.!?,;:—…]$/.test(grp[0])&&!isPrep(words[i])&&grp[0].length+words[i].length<=13)grp.push(words[i++]);
    c.push({words:grp})}
  const syllables=word=>{const m=word.toLocaleLowerCase('ru').match(/[аеёиоуыэюяaeiouy]+/g);return Math.max(1,m?m.length:Math.ceil(word.length/4))};
  let tot=0;c.forEach(x=>{x.wt=x.words.reduce((a,w)=>a+syllables(w)*1.7+Math.max(0,w.length-5)*.12,0)+.35;tot+=x.wt});
  let acc=0;c.forEach(x=>{x.t0=acc/tot;acc+=x.wt;x.t1=acc/tot});
  if(chunkCache.size>300)chunkCache.clear();chunkCache.set(key,c);return c}
/* ── Предлоги и союзы: не стоят в конце кусочка, а начинают новый вместе со следующим словом ── */
const PREP=new Set('в во на с со к ко по о об обо от ото до из изо за для при без безо под подо над надо про у не ни но а и или что как чем чтоб чтобы через между перед после ради кроме вне среди сквозь возле около the a an in on at to of for with by and or but'.split(' '));
const isPrep=w=>!/[.!?,;:—…»)]$/.test(w)&&PREP.has(w.toLowerCase().replace(/[«"'(]/g,''));

/* ── 20 анимаций появления по буквам (из присланного кода), переписаны на canvas ── */
const pw=(u,s)=>{if(u<=s[0][0])return s[0][1];for(let i=1;i<s.length;i++)if(u<=s[i][0]){const a=s[i-1],b=s[i];return a[1]+(b[1]-a[1])*(u-a[0])/(b[0]-a[0])}return s[s.length-1][1]};
const Lr=(a,b,u)=>a+(b-a)*u;
function bez(x1,y1,x2,y2){return x=>{if(x<=0)return 0;if(x>=1)return 1;let lo=0,hi=1,t=x;
  for(let i=0;i<24;i++){t=(lo+hi)/2;const cx=3*x1*t*(1-t)*(1-t)+3*x2*t*t*(1-t)+t*t*t;if(cx<x)lo=t;else hi=t}
  return 3*y1*t*(1-t)*(1-t)+3*y2*t*t*(1-t)+t*t*t}}
const E1=bez(.16,1,.3,1),E2=bez(.34,1.56,.64,1),EL=x=>x,STAG=.055,RAD=Math.PI/180;
const ANIMS=[
{n:'Stretch Y',d:.9,e:E1,f:u=>({a:pw(u,[[0,0],[.55,1],[1,1]]),ty:Lr(.35,0,u),sy:Lr(3,1,u),sx:Lr(.35,1,u),blur:pw(u,[[0,.1],[.55,0],[1,0]])})},
{n:'Glow In',d:1,e:E1,f:u=>({a:u,glow:(1-u)*.5,gc:'#9a7cff'})},
{n:'Pop',d:.6,e:E2,f:u=>{const k=pw(u,[[0,0],[.6,1.18],[1,1]]);return{a:pw(u,[[0,0],[.6,1],[1,1]]),sx:k,sy:k}}},
{n:'Glass',d:.8,e:E1,glass:true,f:u=>({a:u,ty:Lr(.25,0,u),sx:Lr(.8,1,u),sy:Lr(.8,1,u),blur:Lr(.05,0,u)})},
{n:'Drop Top',d:.7,e:E1,f:u=>({a:u,ty:Lr(-1.7,0,u)})},
{n:'Rise Bottom',d:.7,e:E1,f:u=>({a:u,ty:Lr(1.7,0,u)})},
{n:'Slide Left',d:.75,e:E1,f:u=>({a:u,txw:Lr(-2,0,u)})},
{n:'Slide Right',d:.75,e:E1,f:u=>({a:u,txw:Lr(2,0,u)})},
{n:'Flip Y 3D',d:.9,e:E1,f:u=>({a:u,sx:Math.abs(Math.cos(Lr(90,0,u)*RAD))})},
{n:'Flip X 3D',d:.9,e:E1,f:u=>({a:u,sy:Math.abs(Math.cos(Lr(90,0,u)*RAD))})},
{n:'Neon',d:1.2,e:EL,f:u=>({a:pw(u,[[0,0],[.08,1],[.11,0],[.17,1],[.2,.15],[.25,1],[.28,.45],[.35,1],[1,1]]),glow:Lr(.5,.35,u),gc:'#ff2e8b'})},
{n:'Blur Focus',d:1.1,e:E1,f:u=>({a:u,blur:Lr(.24,0,u),sx:Lr(1.35,1,u),sy:Lr(1.35,1,u)})},
{n:'RGB Glitch',d:.9,e:E2,f:u=>({a:pw(u,[[0,0],[.2,1],[1,1]]),tx:pw(u,[[0,-.06],[.2,.06],[.4,-.03],[.6,.02],[.8,-.01],[1,0]]),rgb:pw(u,[[0,-.1],[.2,.1],[.4,-.06],[.6,.04],[.8,-.02],[1,0]])})},
{n:'Clip Reveal',d:.8,e:E1,f:u=>({a:u,clip:u})},
{n:'Outline Fill',d:.9,e:E1,f:u=>({fa:u,sa:1-u,sx:Lr(1.12,1,u),sy:Lr(1.12,1,u),blur:Lr(.02,0,u)})},
{n:'Elastic',d:1,e:E2,f:u=>{const k=pw(u,[[0,.2],[.55,1.15],[.75,.95],[.9,1.03],[1,1]]);return{a:pw(u,[[0,0],[.55,1],[1,1]]),sx:k,sy:k}}},
{n:'Rotate 180',d:.9,e:E2,f:u=>({a:u,rot:Lr(-180,0,u),sx:Lr(.3,1,u),sy:Lr(.3,1,u)})},
{n:'Depth',d:1,e:E1,f:u=>({a:u,sx:Lr(.555,1,u),sy:Lr(.555,1,u)})},
{n:'Spin',d:1.1,e:E1,f:u=>({a:u,rot:Lr(-720,0,u),sx:Lr(.1,1,u),sy:Lr(.1,1,u)})},
{n:'Float Up',d:.85,e:E1,f:u=>({a:u,ty:Lr(.6,0,u),sx:Lr(.6,1,u),sy:Lr(.6,1,u)})}
];
const DEFP={a:1,tx:0,txw:0,ty:0,rot:0,sx:1,sy:1,blur:0,glow:0,gc:'#fff',rgb:0,clip:1,fa:1,sa:0};
const animTotal=(an,n)=>(n-1)*STAG+an.d+(an.glass?.15:0);

/* Случайный порядок без повторов: сначала проходим все 20, потом снова новая перемешанная колода */
const animSeq=[];
function animFor(gi){
  const allowed=availableAnims();if(!allowed.length)return 0;
  if(CFG.anim!=='rand'&&allowed.includes(+CFG.anim))return +CFG.anim;
  while(animSeq.length<=gi){const bag=[...allowed].sort(()=>Math.random()-.5);
    if(animSeq.length&&bag.length>1&&bag[0]===animSeq[animSeq.length-1])bag.push(bag.shift());animSeq.push(...bag)}
  return animSeq[gi%animSeq.length]??allowed[0]}

function drawLetter(g,c,x,y,wc,size,P,fill){
  const a=Math.max(0,Math.min(1,P.a));if(a<.004||!P.sx||!P.sy)return;
  g.save();g.translate(x+wc/2,y+.4*size);g.translate(P.tx*size+P.txw*wc,P.ty*size);g.rotate(P.rot*RAD);g.scale(P.sx,P.sy);g.translate(-wc/2,-.4*size);
  if(P.clip<1){g.beginPath();g.rect(-size*.3,-.7*size*P.clip,wc+size*.6,1.4*size*P.clip);g.clip()}
  const put=(al,col,stroke)=>{g.globalAlpha=al;g.fillStyle=col;g.strokeStyle=col;stroke?g.strokeText(c,0,0):g.fillText(c,0,0)};
  const body=al=>{if(P.sa>0){g.lineWidth=Math.max(1,size*.03);put(al*P.sa,fill,true)}if(P.fa>0)put(al*P.fa,fill,false)};
  if(P.rgb){const o=P.rgb*size;g.save();g.translate(o,0);put(a*.9,'#ff0040',false);g.restore();g.save();g.translate(-o,0);put(a*.9,'#00d4ff',false);g.restore()}
  if(P.glow>0){g.shadowColor=P.gc;g.shadowBlur=P.glow*size}
  const R=P.blur*size;
  if(R>.6){   // мягкое размытие без canvas filter (работает и в Safari): несколько полупрозрачных копий по кругу
    for(let i=0;i<8;i++){g.save();g.translate(Math.cos(i*Math.PI/4)*R*.55,Math.sin(i*Math.PI/4)*R*.55);body(a*.24);g.restore()}
    body(a*.24)}
  else body(a);
  g.restore()}

function renderText(g,lines,al,bw,bh,lh,size,an,t,colorOf){
  const spw=g.measureText(' ').width;let k=0,wi=0;
  lines.forEach((ln,li)=>{
    const lw=g.measureText(ln.join(' ')).width,y=-bh/2+lh*(li+.5);
    let x=al==='l'?-bw/2:al==='r'?bw/2-lw:-lw/2;
    ln.forEach(wd=>{const col=colorOf(wi);
      for(let ci=0;ci<wd.length;ci++){
        const c=wd[ci],cx=x+g.measureText(wd.slice(0,ci)).width,wc=g.measureText(c).width;
        const u=an.e(Math.max(0,Math.min(1,(t-k*STAG-(an.glass?.15:0))/an.d)));
        drawLetter(g,c,cx,y,wc,size,Object.assign({},DEFP,an.f(u)),col);k++}
      x+=g.measureText(wd).width+spw;wi++})})}

function glassPanel(g,bw,bh,size,t){
  const u=E1(Math.max(0,Math.min(1,t/.9)));if(u<=.003)return;
  const px=size*.26,py=size*.14,x=-bw/2-px,y=-bh/2-py,w=bw+2*px,hh=bh+2*py,r=Math.min(hh/2,size*.6);
  g.save();g.globalAlpha=u;g.scale(.85+.15*u,.85+.15*u);g.beginPath();
  if(g.roundRect)g.roundRect(x,y,w,hh,r);else g.rect(x,y,w,hh);
  g.fillStyle='rgba(255,255,255,.12)';g.fill();g.lineWidth=1.5;g.strokeStyle='rgba(255,255,255,.28)';g.stroke();g.restore()}

const ZL={top:[5,4,6],bottom:[0,1,2]};   // если сверху/снизу занято логотипом или медиа, текст уходит в свободную половину
function drawChunk(g,w,h,ch,gi,age,p,cdur,zone,animOverride){
  if(!availableAnims().length)return;
  const chosen=Number.isInteger(animOverride)&&availableAnims().includes(animOverride)?animOverride:animFor(gi);
  const an=ANIMS[chosen];
  const slot=zone?SLOTS[ZL[zone][gi%3]]:CFG.layout==='auto'?SLOTS[ORDER[gi%ORDER.length]]:SLOTS[{top:0,center:3,bottom:6}[CFG.layout]];
  const M=w*.07+(an.glass?w*.04:0),maxW=w-2*M;
  g.save();g.textBaseline='middle';g.textAlign='left';g.shadowBlur=0;
  let size=CFG.size;const setF=s=>g.font=`800 ${s}px "${CFG.font}",sans-serif`;setF(size);
  let lines=[ch.words];
  const wid=ls=>Math.max(...ls.map(l=>g.measureText(l.join(' ')).width));
  if(wid(lines)>maxW&&ch.words.length>1&&!isPrep(ch.words[0]))lines=ch.words.map(x=>[x]);   // не влезло в строку — слова друг под другом (но предлог не отрываем от слова)
  let bw=wid(lines);if(bw>maxW){size=Math.max(24,Math.floor(size*maxW/bw));setF(size);bw=wid(lines)}
  const lh=size*1.2,bh=lines.length*lh,pad=M+size*.1;
  const xc=slot.a==='c'?w/2:slot.a==='l'?M+bw/2:w-M-bw/2;
  const yc=Math.min(h-pad-bh/2,Math.max(pad+bh/2,slot.y*h));
  const nL=ch.words.reduce((a,x)=>a+x.length,0),ts=Math.max(1,animTotal(an,nL)/Math.max(.25,cdur*.7));   // быстрые кусочки — анимация ускоряется
  const pc=(p-ch.t0)/Math.max(1e-6,ch.t1-ch.t0),tot=ch.words.reduce((a,x)=>a+x.length+1,0);
  let acc=0,act=ch.words.length-1;for(let i=0;i<ch.words.length;i++){acc+=ch.words[i].length+1;if(pc*tot<acc){act=i;break}}
  g.translate(xc,yc);const t=age*ts;
  if(an.glass)glassPanel(g,bw,bh,size,t);
  renderText(g,lines,slot.a,bw,bh,lh,size,an,t,wi=>CFG.karaoke==='1'&&wi===act?HI():CFG.acc2);
  g.restore()}

/* Превью анимации в библиотеке: слово зацикленно появляется на тёмной карточке */
function drawAnimCard(c,T){
  const g=c.g,an=ANIMS[c.i],W=288,H=180,size=44;
  g.setTransform(2,0,0,2,0,0);g.globalAlpha=1;g.shadowBlur=0;g.fillStyle='#0a0c14';g.fillRect(0,0,W,H);
  const gr=g.createRadialGradient(W/2,H/2,0,W/2,H/2,W*.6);gr.addColorStop(0,A(.14));gr.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=gr;g.fillRect(0,0,W,H);
  const word=c.word.toUpperCase(),tot=animTotal(an,word.length),t=((T-c.t0)%(tot+1.5)+(tot+1.5))%(tot+1.5);
  g.save();g.font=`800 ${size}px "${CFG.font}",sans-serif`;g.textBaseline='middle';g.textAlign='left';g.translate(W/2,H/2);
  const bw=g.measureText(word).width,bh=size*1.2;
  if(an.glass)glassPanel(g,bw,bh,size,t);
  renderText(g,[[word]],'c',bw,bh,bh,size,an,t,()=>CFG.acc2);g.restore()}

/* ── Логотипы компаний и свои медиа ── */
const ENTERS=['pop','slide-up','slide-left','slide-right','zoom','flip','blur'],LOGO_ENTER=['pop','slide-up','zoom','slide-left','flip','slide-right','blur'];
const BRAND_CATALOG=[
  {name:'ВКонтакте',domain:'vk.com',aliases:['вконтакте','в контакте','vk','vk.com'],pattern:/(?:вконтакт|в контакте)|(?<![\p{L}\p{N}])vk(?:\.com)?(?![\p{L}\p{N}])/iu},
  {name:'Telegram',domain:'telegram.org',aliases:['telegram','телеграм','телеграмм','telegram.org'],pattern:/(?:telegram|телеграмм?)/iu},
  {name:'YouTube',domain:'youtube.com',aliases:['youtube','ютуб','youtube.com'],pattern:/(?:youtube|ютуб)/iu},
  {name:'Instagram',domain:'instagram.com',aliases:['instagram','инстаграм','instagram.com'],pattern:/(?:instagram|инстаграм)/iu},
  {name:'TikTok',domain:'tiktok.com',aliases:['tiktok','тикток','tiktok.com'],pattern:/(?:tiktok|тикток)/iu},
  {name:'Facebook',domain:'facebook.com',aliases:['facebook','фейсбук','facebook.com'],pattern:/(?:facebook|фейсбук)/iu},
  {name:'WhatsApp',domain:'whatsapp.com',aliases:['whatsapp','ватсап','whatsapp.com'],pattern:/(?:whatsapp|ватсап|вотсап)/iu},
  {name:'Google',domain:'google.com',aliases:['google','гугл','google.com'],pattern:/(?:google|гугл)/iu},
  {name:'Apple',domain:'apple.com',aliases:['apple','эпл','apple.com'],pattern:/(?:apple|эпл)/iu},
  {name:'Microsoft',domain:'microsoft.com',aliases:['microsoft','майкрософт','microsoft.com'],pattern:/(?:microsoft|майкрософт)/iu},
  {name:'OpenAI',domain:'openai.com',aliases:['openai','open ai','опенаи','openai.com'],pattern:/(?:open\s?ai|опенаи)/iu},
  {name:'ChatGPT',domain:'chatgpt.com',aliases:['chatgpt','чатгпт','chatgpt.com'],pattern:/(?:chat\s?gpt|чатгпт)/iu},
  {name:'Spotify',domain:'spotify.com',aliases:['spotify','спотифай','spotify.com'],pattern:/(?:spotify|спотифай)/iu},
  {name:'Netflix',domain:'netflix.com',aliases:['netflix','нетфликс','netflix.com'],pattern:/(?:netflix|нетфликс)/iu},
  {name:'Discord',domain:'discord.com',aliases:['discord','дискорд','discord.com'],pattern:/(?:discord|дискорд)/iu},
  {name:'Twitch',domain:'twitch.tv',aliases:['twitch','твич','twitch.tv'],pattern:/(?:twitch|твич)/iu},
  {name:'Amazon',domain:'amazon.com',aliases:['amazon','амазон','amazon.com'],pattern:/(?:amazon|амазон)/iu},
  {name:'Яндекс',domain:'yandex.ru',aliases:['яндекс','yandex','yandex.ru'],pattern:/(?:яндекс|yandex)/iu},
  {name:'Сбер',domain:'sber.ru',aliases:['сбер','сбербанк','sber','sber.ru'],pattern:/(?:сбербанк|\bсбер\b|sber)/iu},
  {name:'Tesla',domain:'tesla.com',aliases:['tesla','тесла','tesla.com'],pattern:/(?:tesla|тесла)/iu},
  {name:'SpaceX',domain:'spacex.com',aliases:['spacex','спейс икс','spacex.com'],pattern:/(?:spacex|спейс\s?икс)/iu}
];
const compactBrandText=value=>String(value||'').toLocaleLowerCase().replace(/ё/g,'е').replace(/^https?:\/\//,'').replace(/^www\./,'').replace(/\/.*$/,'').trim();
function normalizeBrand(raw){
  const name=typeof raw==='string'?raw:String(raw&& (raw.name||raw.brand||raw.company)||'').trim();
  const domain=typeof raw==='object'&&raw?String(raw.domain||raw.website||'').trim():'';
  const values=[compactBrandText(name),compactBrandText(domain)];
  const known=BRAND_CATALOG.find(item=>item.aliases.some(alias=>values.some(value=>value===compactBrandText(alias)||(compactBrandText(alias).length>4&&value.includes(compactBrandText(alias))))));
  if(known)return {name:known.name,domain:known.domain};
  return name?{name,domain:domain.replace(/^https?:\/\//,'').replace(/^www\./,'').replace(/\/.*$/,'')} : null;
}
const brandKey=b=>{
  const normalized=normalizeBrand(b);
  return compactBrandText(normalized&&(normalized.domain||normalized.name)||'');
};
const personKey=name=>String(name||'').trim().toLocaleLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ');
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const safeMediaUrl=value=>{try{const u=new URL(String(value||''));return u.protocol==='https:'&&['commons.wikimedia.org','creativecommons.org','www.creativecommons.org'].includes(u.hostname)?u.href:''}catch(e){return ''}};
const PERSON_STOP=new Set(['сегодня','например','представьте','возможно','однако','сейчас','именно','важно','поэтому','потом','далее','наконец','кстати','сначала','вдруг','вместе','также','просто','впрочем','смотрите','в','на','и','а','но','это','этот','эта','эти','он','она','они','мы','вы','я','его','ее','её','для','после','перед','когда','если','потому','ведь','так','вот','россия','россии','россию','россией','российский','российская','российское','изгнанник','изгнанника','изгнанный','основатель','основателя','создатель','создателя','основал','владелец','владельца','компания','компании','мессенджер','мессенджера','платформа','платформы','приложение','приложения','сервис','сервиса','популярный','известный','бывший','бывшая','предприниматель','предпринимателя','бизнесмен','миллиардер','президент','министр','директор','генеральный','телеграм','telegram','вконтакте','youtube','instagram','facebook','google','tiktok','сбер']);
function spokenWordKey(word){
  return String(word||'').toLocaleLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]/gu,'');
}
function spokenNameFraction(sg,name){
  const wanted=String(name||'').trim().split(/\s+/).map(spokenWordKey).filter(Boolean);
  if(!wanted.length||!sg.chunks||!sg.chunks.length)return null;
  let globalOffset=0;
  for(const chunk of sg.chunks){
    const words=chunk.words||[];
    const keys=words.map(spokenWordKey);
    for(let i=0;i<=keys.length-wanted.length;i++){
      const matched=wanted.every((word,k)=>sameSpokenNameWord(word,keys[i+k]));
      if(!matched)continue;
      const before=words.slice(0,i).reduce((sum,word)=>sum+word.length+1,0);
      const inChunk=words.reduce((sum,word)=>sum+word.length+1,0)||1;
      return Math.max(0,Math.min(.995,chunk.t0+(before/inChunk)*(chunk.t1-chunk.t0)));
    }
    globalOffset+=chunk.t1-chunk.t0;
  }
  if(personIdentityKey(name)===personIdentityKey('Павел Дуров')){
    const family=wanted[wanted.length-1];
    for(const chunk of sg.chunks){
      const words=chunk.words||[];
      for(let i=0;i<words.length;i++){
        if(!sameSpokenNameWord(family,spokenWordKey(words[i])))continue;
        const before=words.slice(0,i).reduce((sum,word)=>sum+word.length+1,0);
        const inChunk=words.reduce((sum,word)=>sum+word.length+1,0)||1;
        return Math.max(0,Math.min(.995,chunk.t0+(before/inChunk)*(chunk.t1-chunk.t0)));
      }
    }
  }
  return null;
}
function sameSpokenNameWord(a,b){
  if(!a||!b)return false;
  if(a===b)return true;
  if(!/^[а-яё]+$/i.test(a)||!/^[а-яё]+$/i.test(b))return false;
  let i=0;while(i<Math.min(a.length,b.length)&&a[i]===b[i])i++;
  return i>=3&&Math.abs(a.length-b.length)<=3;
}
function isBrandPersonToken(word){
  const key=compactBrandText(word);
  return BRAND_CATALOG.some(brand=>brand.aliases.some(alias=>alias.split(/[\s.]+/).some(part=>compactBrandText(part)===key)));
}
function normalizePersonCandidate(value){
  let words=String(value||'').match(/[\p{L}]+(?:[-’'][\p{L}]+)?/gu)||[];
  words=words.filter(word=>!PERSON_STOP.has(word.toLocaleLowerCase())&&!isBrandPersonToken(word));
  while(words.length&&PERSON_STOP.has(words[0].toLocaleLowerCase()))words.shift();
  while(words.length&&PERSON_STOP.has(words[words.length-1].toLocaleLowerCase()))words.pop();
  if(words.length<2)return '';
  if(words.length>2)words=[words[0],words[words.length-1]];
  return canonicalRussianName(words.join(' '));
}
function candidateAppearsInText(text,name){
  const wanted=String(name||'').split(/\s+/).map(spokenWordKey).filter(Boolean);
  const words=(String(text||'').match(/[\p{L}\d]+/gu)||[]).map(spokenWordKey);
  if(wanted.length<2)return false;
  for(let i=0;i<words.length;i++){
    if(!sameSpokenNameWord(wanted[0],words[i]))continue;
    let at=i,matched=true;
    for(let k=1;k<wanted.length;k++){
      let next=-1;
      for(let j=at+1;j<Math.min(words.length,at+4);j++){
        if(sameSpokenNameWord(wanted[k],words[j])){next=j;break}
      }
      if(next<0){matched=false;break}
      at=next;
    }
    if(matched)return true;
  }
  if(personIdentityKey(name)===personIdentityKey('Павел Дуров')&&words.some(word=>sameSpokenNameWord('дуров',word)))return true;
  return false;
}
function detectPeople(text){
  const found=[],value=String(text||'');
  const re=/[\p{Lu}][\p{Ll}]+(?:[-’'][\p{L}]+)?(?:\s+[\p{Lu}][\p{Ll}]+(?:[-’'][\p{L}]+)?){1,3}/gu;
  for(const match of value.matchAll(re)){
    const name=normalizePersonCandidate(match[0]);
    if(name&&candidateAppearsInText(value,name)&&!found.some(x=>personIdentityKey(x)===personIdentityKey(name)))found.push(name);
  }
  if(/(?:пав(?:е|ё)л[а-яё]*\s+дуров[а-яё]*|дуров[а-яё]*|pavel\s+durov)/iu.test(value)){
    if(!found.some(x=>personIdentityKey(x)===personIdentityKey('Павел Дуров')))found.push('Павел Дуров');
  }
  return found.slice(0,2);
}
function segmentPeople(raw,text){
  const supplied=(Array.isArray(raw)?raw:raw?[raw]:[]).map(item=>{
    if(typeof item==='string')return item;
    return item&&typeof item==='object'?(item.name||item.fullName||item.person||''):'';
  }).filter(Boolean);
  const unique=new Map();
  [...supplied,...detectPeople(text)].forEach(rawName=>{
    const name=normalizePersonCandidate(rawName);
    if(!name||!candidateAppearsInText(text,name))return;
    const key=personIdentityKey(name);
    if(key&&!unique.has(key))unique.set(key,name);
  });
  return [...unique.values()].slice(0,2);
}
function detectBrands(text){
  const value=String(text||'');
  return BRAND_CATALOG.filter(item=>item.pattern.test(value)).map(item=>({name:item.name,domain:item.domain}));
}
function segmentBrands(raw,text){
  const supplied=(Array.isArray(raw)?raw:raw?[raw]:[]).map(normalizeBrand).filter(Boolean);
  const detected=detectBrands(text);
  const unique=new Map();
  [...supplied,...detected].forEach(brand=>{
    const key=brandKey(brand);
    if(key&&!unique.has(key))unique.set(key,brand);
  });
  return [...unique.values()].slice(0,5);
}
function updateChips(){
  document.querySelectorAll('#segs .seg').forEach(r=>{
    const sg=S.segs[+r.dataset.i],box=r.querySelector('.brands');if(!sg||!box)return;
    sg.brands=segmentBrands(sg.brands,sg.text);
    sg.people=segmentPeople(sg.people,sg.text).filter(name=>S.people[personIdentityKey(name)]?.state!=='not_person');
    const brands=(sg.brands||[]).map((b,bi)=>{
      const l=S.logos[brandKey(b)],st=!l||l.state==='loading'?'⏳':l.state==='ok'?'✓':'логотип не найден';
      return '<span class="bchip" title="'+escapeHtml(l&&l.err||'')+'">'+escapeHtml(b.name)+' '+st+'<button data-a="rb" data-bi="'+bi+'" aria-label="Убрать логотип">✕</button></span>';
    }).join('');
    const people=(sg.people||[]).map((name,pi)=>{
      const p=S.people[personIdentityKey(name)],status=!p||p.state==='loading'?'ищу фото…':p.state==='ok'?'фото найдено':p.state==='lookup_error'?'поиск временно недоступен':'портрет не найден';
      const hint=p&&(p.state==='fail'||p.state==='lookup_error')?(p.err||'Не удалось выполнить поиск'):'';
      return '<span class="bchip person-chip" title="'+escapeHtml(hint)+'">👤 '+escapeHtml(name)+' · '+status+'<button data-a="rppl" data-pi="'+pi+'" aria-label="Убрать человека">✕</button></span>';
    }).join('');
    box.innerHTML=(sg.ad?'<span class="bchip ad-chip">реклама</span>':'')+
      (sg.icon&&!sg.ad?'<span class="bchip">иконка: '+escapeHtml(sg.icon)+'<button data-a="ri" aria-label="Убрать иконку">✕</button></span>':'')+brands+people;
  });
  renderPromptGuides(S.promptGuides,true);
}
function normalizePromptPerson(value){
  const normalized=normalizePersonCandidate(value);
  if(normalized)return normalized;
  const words=String(value||'').match(/[\p{L}]+/gu)||[];
  return words.length===1?words[0].charAt(0).toLocaleUpperCase()+words[0].slice(1):'';
}
function parsePromptGuides(source){
  const guides=[],seen=new Set(),matches=String(source||'').matchAll(/\[([^\[\]\n]{1,120})\]/g);
  for(const match of matches){
    const raw=String(match[1]||'').trim();if(!raw)continue;
    const prefix=raw.match(/^(brand|бренд|компания|logo|логотип|person|персона|человек|лицо|photo|фото|visual|визуал|сцена|scene|кадр|shot|место|локация|объект|тема)\s*:\s*(.+)$/iu);
    const value=(prefix?prefix[2]:raw).trim();if(!value)continue;
    const keyPrefix=prefix?prefix[1].toLocaleLowerCase():'';
    let type='';
    if(/^(?:brand|бренд|компания|logo|логотип)$/iu.test(keyPrefix))type='brand';
    else if(/^(?:person|персона|человек|лицо|photo|фото)$/iu.test(keyPrefix))type='person';
    else if(prefix)type='visual';
    const normalizedBrand=normalizeBrand(value);
    const isCatalogBrand=!!normalizedBrand&&BRAND_CATALOG.some(item=>item.domain===normalizedBrand.domain);
    if(!type&&isCatalogBrand)type='brand';
    const words=value.match(/[\p{L}]+/gu)||[];
    const titleCaseName=words.length>=2&&words.every(word=>/^[\p{Lu}][\p{Ll}]+(?:[-’'][\p{L}]+)?$/u.test(word)||/^[\p{Lu}]{2,}$/u.test(word));
    if(!type&&titleCaseName&&normalizePromptPerson(value))type='person';
    if(!type)type='visual';
    const guide={type,value};
    if(type==='brand'){guide.brand=normalizedBrand||normalizeBrand(value);guide.value=guide.brand.name}
    if(type==='person'){guide.name=normalizePromptPerson(value);if(!guide.name){guide.type='visual';guide.value=value}}
    const key=guide.type==='person'?personIdentityKey(guide.name):guide.type==='brand'?brandKey(guide.brand):compactBrandText(guide.value);
    const uniqueKey=guide.type+':'+key;
    if(!key||seen.has(uniqueKey))continue;
    seen.add(uniqueKey);guides.push(guide);
    if(guides.length>=15)break;
  }
  return guides;
}
function findPromptGuideSegment(guide,segs,fallbackIndex){
  if(!segs||!segs.length)return 0;
  const target=String(guide.value||guide.name||(guide.brand&&guide.brand.name)||'').toLocaleLowerCase();
  const tokens=(target.match(/[\p{L}\d]+/gu)||[]).filter(word=>word.length>2);
  let bestIndex=-1,bestScore=0;
  segs.forEach((sg,index)=>{
    const text=String(sg.text||'').toLocaleLowerCase();
    let score=tokens.reduce((sum,word)=>sum+(text.includes(word)?3:0),0);
    if(guide.type==='person'&&candidateAppearsInText(sg.text,guide.name))score+=10;
    if(score>bestScore){bestScore=score;bestIndex=index}
  });
  return bestIndex>=0?bestIndex:Math.max(0,Math.min(segs.length-1,Number(fallbackIndex)||0));
}
function renderPromptGuides(guides,showSearchStatus){
  const host=$('promptGuides');if(!host)return;
  if(!guides||!guides.length){host.innerHTML='';return}
  host.innerHTML=guides.map(guide=>{
    const labels={person:'ЛИЦО',brand:'БРЕНД',visual:'ВИЗУАЛ'};
    let status='будет учтено';
    if(showSearchStatus&&guide.type==='person'){
      const person=S.people[personIdentityKey(guide.name)];
      status=!person||person.state==='loading'?'ищу фото':person.state==='ok'?'фото найдено':person.state==='lookup_error'?'поиск недоступен':'портрет не найден';
    }else if(showSearchStatus&&guide.type==='brand'){
      const logo=S.logos[brandKey(guide.brand)];
      status=!logo||logo.state==='loading'?'ищу логотип':logo.state==='ok'?'логотип найден':'логотип не найден';
    }else if(guide.type==='visual'&&showSearchStatus)status='учтём в сценарии';
    return '<span class="prompt-guide-chip '+guide.type+'"><b>'+labels[guide.type]+'</b><span>'+escapeHtml(guide.value)+'</span><small>'+status+'</small></span>';
  }).join('');
}
function buildPromptForApi(originalPrompt,guides){
  const clean=String(originalPrompt||'').replace(/\[([^\[\]]+)\]/g,'$1').trim();
  const lines=(guides||[]).map(guide=>{
    if(guide.type==='person')return '- ПЕРСОНА: '+guide.name+'. Используй реальный портрет; не выдумывай биографические факты.';
    if(guide.type==='brand')return '- БРЕНД: '+guide.value+'. Учти его в подходящем фрагменте и предусмотрите логотип.';
    return '- ВИЗУАЛЬНЫЙ ОРИЕНТИР: '+guide.value+'. Используй как ключевую сцену, локацию, предмет или образ.';
  });
  const duration=Math.max(5,Math.min(3600,Math.round(Number(CFG.secs)||45)));
  const words=Math.round(duration*2.15);
  const storytelling=[
    'СТИЛЬ И КАЧЕСТВО СЦЕНАРИЯ — ОБЯЗАТЕЛЬНО:',
    'Пиши как увлекательный авторский новостной разбор: сильный хук с первой фразы, затем связное развитие истории, напряжение и естественные переходы. Не делай нарезку из сухих заголовков.',
    'Не торопись и не пытайся уместить слишком много новостей. Лучше раскрыть одну тему глубоко или максимум 2–3 связанные истории, чем поверхностно перечислить пять.',
    'Каждую важную мысль объясняй простыми словами: что произошло, как именно это работает, почему это важно и к чему приводит в реальной жизни. Не оставляй термины, имена, цифры и причинно-следственные связи без короткого пояснения.',
    'Используй конкретные подтверждённые детали, примеры и цифры, но не выдумывай факты ради драматизма. Если данных нет или они спорные — обозначь это.',
    'Переходы должны связывать части истории. Разговорная подача допустима: «смотри», «но вот что важно», «а теперь представь». Избегай повторов, воды и искусственного нагнетания.',
    'Финал должен завершать мысль сильным выводом или вопросом, а не обрываться.',
    'Темп речи спокойный и понятный: ориентир около 2.15 русских слова в секунду. Целевая длина — примерно '+words+' слов на '+duration+' секунд; не ускоряй подачу ради количества фактов. Сохраняй запрошенную длительность.'
  ].join('\n');
  return clean+'\n\n'+storytelling+(lines.length?'\n\nОБЯЗАТЕЛЬНЫЕ ОРИЕНТИРЫ:\n'+lines.join('\n'):'')+
    '\nНе произноси служебные инструкции вслух. Верни структурированный сценарий в требуемом JSON-формате.';
}
function syncPromptEditor(){
  const field=$('prompt'),layer=$('promptHighlight');if(!field||!layer)return;
  const text=field.value,style=getComputedStyle(field);
  const previousMarks=new Set([...layer.querySelectorAll('.prompt-mark')].map(mark=>mark.textContent));
  ['fontFamily','fontSize','fontWeight','fontStyle','lineHeight','letterSpacing','wordSpacing','textIndent','textTransform','tabSize','paddingTop','paddingRight','paddingBottom','paddingLeft'].forEach(key=>{
    layer.style[key]=style[key];
  });
  layer.style.textAlign=style.textAlign;
  layer.innerHTML=escapeHtml(text).replace(/\[[^\[\]\n]*\]/g,token=>{
    const className=previousMarks.has(token)?'prompt-mark':'prompt-mark prompt-mark-enter';
    return '<span class="'+className+'">'+token+'</span>';
  });
  layer.scrollTop=field.scrollTop;layer.scrollLeft=field.scrollLeft;
  renderPromptGuides(parsePromptGuides(text),false);
}
$('prompt').addEventListener('input',syncPromptEditor);
$('prompt').addEventListener('scroll',()=>{const layer=$('promptHighlight');if(layer){layer.scrollTop=$('prompt').scrollTop;layer.scrollLeft=$('prompt').scrollLeft}});
syncPromptEditor();

const CURATED_BRAND_FILES={
  'vk.com':['VK Full Logo (2021-present).svg','VK Compact Logo (2021-present).svg']
};
async function curatedBrandImage(brand){
  const files=CURATED_BRAND_FILES[brandKey(brand)]||[];
  for(const file of files){
    try{
      const photo=await commonsFileByTitle(file);
      if(!photo||!photo.thumb)continue;
      const img=await loadCorsImage(photo.thumb);
      return {img,source:photo.source,license:photo.license,licenseUrl:photo.licenseUrl,artist:photo.artist};
    }catch(error){console.warn('Curated brand logo failed:',file,error)}
  }
  return null;
}
function commonsBrandScore(page,brand){
  const meta=page.imageinfo&&page.imageinfo[0]&&page.imageinfo[0].extmetadata||{};
  const description=[
    cleanMeta(meta.ImageDescription&&meta.ImageDescription.value),
    cleanMeta(meta.ObjectName&&meta.ObjectName.value),
    cleanMeta(info.description),cleanMeta(info.objectName)
  ].filter(Boolean).join(' ');
  const title=String(page.title||'').replace(/^File:/,'');
  const combined=wikiWords(title+' '+description);
  const tokens=[brand.name,brand.domain];
  const known=BRAND_CATALOG.find(item=>item.domain===brand.domain);
  if(known)tokens.push(...known.aliases);
  const match=tokens.map(value=>wikiWords(value)).flat().filter(word=>word.length>1&&combined.includes(word)).length;
  if(!match)return 0;
  const logo=/logo|logotype|brand|иконк|логотип/i.test(title+' '+description);
  const photo=/portrait|photograph|photo of|screenshot|скриншот/i.test(title+' '+description);
  return match*5+(logo?8:0)-(photo?12:0);
}
async function searchCommonsBrand(brand){
  const known=BRAND_CATALOG.find(item=>item.domain===brand.domain);
  const aliases=known?known.aliases:[brand.name,brand.domain];
  const terms=[brand.name+' logo',brand.domain+' logo',...aliases.slice(0,2).map(value=>value+' logo')];
  for(const term of [...new Set(terms)]){
    try{
      const query=new URLSearchParams({
        action:'query',generator:'search',gsrsearch:term,
        gsrnamespace:'6',gsrlimit:'12',prop:'imageinfo',iiprop:'url|extmetadata',
        iiurlwidth:'720',format:'json',origin:'*'
      });
      const data=await fetchJsonRetry('https://commons.wikimedia.org/w/api.php?'+query.toString(),{},2);
      const pages=Object.values(data.query&&data.query.pages||{});
      pages.sort((a,b)=>commonsBrandScore(b,brand)-commonsBrandScore(a,brand));
      for(const page of pages){
        if(commonsBrandScore(page,brand)<8)continue;
        const photo=normalizeCommonsImage(page.imageinfo&&page.imageinfo[0]);
        if(!photo||!photo.thumb)continue;
        try{
          const img=await loadCorsImage(photo.thumb);
          return {img,source:photo.source,license:photo.license,licenseUrl:photo.licenseUrl,artist:photo.artist};
        }catch(error){console.warn('Commons logo image failed:',page.title,error)}
      }
    }catch(error){console.warn('Commons brand search failed:',term,error)}
  }
  return null;
}
async function workerBrandImage(brand){
  let lastError=null;
  for(let attempt=0;attempt<3;attempt++){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),7000);
    try{
      const data=await api('/logo',{name:brand.name,domain:brand.domain},{signal:controller.signal});
      if(!data||typeof data.b64!=='string'||!data.b64.trim())throw new Error('Воркер не вернул изображение логотипа');
      const mime=String(data.mime||'image/png');
      if(!/^image\/[a-z0-9.+-]+$/i.test(mime))throw new Error('Воркер вернул неподдерживаемый тип изображения');
      const img=new Image();img.src='data:'+mime+';base64,'+data.b64;await img.decode();
      return {img,source:'worker:'+brand.domain,license:'',licenseUrl:'',artist:''};
    }catch(error){
      lastError=error;
      if(attempt<2)await new Promise(resolve=>setTimeout(resolve,300*(attempt+1)));
    }finally{clearTimeout(timer)}
  }
  throw lastError||new Error('Не удалось получить логотип от воркера');
}
async function resolveBrandLogo(brand){
  if(brand.domain==='vk.com'){
    const curated=await curatedBrandImage(brand);
    if(curated)return curated;
  }
  let workerError=null;
  try{return await workerBrandImage(brand)}catch(error){workerError=error}
  const commons=await searchCommonsBrand(brand);
  if(commons)return commons;
  if(workerError)throw workerError;
  throw new Error('Не найдено подходящее изображение логотипа');
}
async function loadLogos(){
  const todo=[],unique=new Map();
  S.segs.forEach(sg=>{
    sg.brands=segmentBrands(sg.brands,sg.text);
    if(sg.ad&&S.ad&&S.ad.img)return;
    (sg.brands||[]).forEach(raw=>{
      const brand=normalizeBrand(raw),key=brandKey(brand);
      if(key&&!unique.has(key))unique.set(key,brand);
    });
  });
  unique.forEach((brand,key)=>{
    const existing=S.logos[key];
    if(!existing||existing.state==='fail'){
      delete S.logos[key];
      S.logos[key]={state:'loading',name:brand.name};
      todo.push([key,brand]);
    }
  });
  updateChips();let next=0;
  const work=async()=>{
    while(next<todo.length){
      const [key,brand]=todo[next++];
      try{
        const result=await resolveBrandLogo(brand);
        S.logos[key]={state:'ok',name:brand.name,...result};
      }catch(error){
        S.logos[key]={state:'fail',name:brand.name,err:error&&error.message||'Ошибка поиска логотипа'};
      }
      updateChips();compute();
    }
  };
  await Promise.all([work(),work()]);
}

/* Поиск публичных персон: Wikipedia подтверждает биографическую статью,
   Wikimedia Commons возвращает изображение и метаданные открытой лицензии. */
const PERSON_DESCRIPTION=/(?:предпринимател|бизнесмен|бизнесвумен|бизнес-магнат|business magnate|business executive|technology entrepreneur|entrepreneur|software developer|programmer|media personality|television personality|internet personality|socialite|public figure|record producer|comedian|dancer|youtuber|streamer|инфлюенсер|стример|ютубер|тиктокер|телеведущ|шоумен|комик|танцовщик|танцовщица|продюсер|акт[её]р|актриса|певец|певица|музыкант|композитор|политик|президент|министр|король|королева|император|царь|спортсмен|футболист|баскетболист|теннисист|бокс[её]р|писатель|поэт|художник|уч[её]ный|изобретатель|инженер|журналист|ведущий|блогер|основатель|миллиардер|экономист|философ|режисс[её]р|модель|дизайнер|генерал|врач|astronaut|actor|actress|singer|rapper|musician|composer|politician|president|minister|king|queen|monarch|athlete|footballer|basketball player|tennis player|boxer|writer|poet|artist|scientist|inventor|engineer|journalist|presenter|blogger|founder|billionaire|economist|philosopher|director|model|designer|doctor|physician)/i;
const cleanMeta=value=>{
  const box=document.createElement('div');box.innerHTML=String(value||'');
  return (box.textContent||box.innerText||'').replace(/\s+/g,' ').trim();
};
const wikiWords=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().replace(/ё/g,'е').match(/[\p{L}\d]+/gu)||[];
function sameWikiWord(a,b){
  if(a===b)return true;
  if(!/^[а-яё]+$/i.test(a)||!/^[а-яё]+$/i.test(b))return false;
  let i=0;while(i<Math.min(a.length,b.length)&&a[i]===b[i])i++;
  return i>=3&&Math.abs(a.length-b.length)<=3;
}
const RU_FIRST_CANON={
  'павла':'Павел','павлу':'Павел','павле':'Павел','павлом':'Павел',
  'илона':'Илон','илону':'Илон','илоне':'Илон','илоном':'Илон',
  'стива':'Стив','стиву':'Стив','стивом':'Стив',
  'билла':'Билл','биллу':'Билл','биллом':'Билл',
  'марка':'Марк','марку':'Марк','марком':'Марк',
  'джобса':'Джобс','джобсу':'Джобс','джобсом':'Джобс'
};
function canonicalRussianName(name){
  const words=String(name||'').trim().split(/\s+/).filter(Boolean);
  if(!words.length)return '';
  words[0]=RU_FIRST_CANON[words[0].toLocaleLowerCase()]||words[0];
  for(let i=1;i<words.length;i++){
    let word=words[i],low=word.toLocaleLowerCase(),canon=word;
    if(/(?:ова|ёва)$/i.test(word))canon=word.replace(/(?:ова|ёва)$/i,'ов');
    else if(/ева$/i.test(word))canon=word.replace(/ева$/i,'ев');
    else if(/ина$/i.test(word))canon=word.replace(/ина$/i,'ин');
    else if(/ого$/i.test(word))canon=word.replace(/ого$/i,'ый');
    else if(/его$/i.test(word))canon=word.replace(/его$/i,'ий');
    else if(/[а-яё]{4,}[ауыеом]$/i.test(word))canon=word.slice(0,-1);
    words[i]=canon;
  }
  return words.join(' ');
}
const RU_TO_LATIN={а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'yo',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'kh',ц:'ts',ч:'ch',ш:'sh',щ:'shch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya'};
function transliterateRussian(value){
  return String(value||'').split('').map(ch=>{
    const low=ch.toLocaleLowerCase(),out=RU_TO_LATIN[low];
    return out===undefined?ch:(ch===low?out:out.charAt(0).toUpperCase()+out.slice(1));
  }).join('');
}
function personSearchTerms(name){
  const canonical=canonicalRussianName(name);
  return [...new Set([String(name||'').trim(),canonical,transliterateRussian(canonical)].filter(Boolean))];
}
function personIdentityKey(name){
  return transliterateRussian(canonicalRussianName(name)).toLocaleLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').trim();
}
async function fetchJsonRetry(url,options={},attempts=3){
  let lastError;
  for(let attempt=0;attempt<attempts;attempt++){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
    try{
      const response=await fetch(url,{...options,signal:controller.signal});
      if(!response.ok)throw new Error('HTTP '+response.status);
      return await response.json();
    }catch(error){
      lastError=error;
      if(attempt+1<attempts)await new Promise(resolve=>setTimeout(resolve,300*(attempt+1)));
    }finally{clearTimeout(timer)}
  }
  throw lastError||new Error('Не удалось получить ответ от источника');
}
async function searchWikiPerson(name){
  const candidates=[],terms=personSearchTerms(name);
  const ruTerms=[terms[0],terms[1]].filter(Boolean);
  const enTerms=[terms[2],terms[0]].filter(Boolean).filter(term=>/[a-z]/i.test(term));
  let successfulQueries=0,failedQueries=0,lastError=null;
  for(const [lang,queries] of [['ru',ruTerms],['en',enTerms]]){
    for(const searchTerm of [...new Set(queries)]){
      try{
        const query=new URLSearchParams({q:searchTerm,limit:'6'});
        const data=await fetchJsonRetry('https://'+lang+'.wikipedia.org/w/rest.php/v1/search/page?'+query.toString(),{headers:{Accept:'application/json'}},2);
        successfulQueries++;
        const pages=Array.isArray(data.pages)?data.pages:[];
        const nameWords=wikiWords(searchTerm);
        pages.forEach(page=>{
          const title=String(page.title||''),description=String(page.description||'');
          if(!title||!PERSON_DESCRIPTION.test(description)||/fictional|вымышленн|персонаж/i.test(description))return;
          const titleWords=wikiWords(title),matches=nameWords.filter(word=>titleWords.some(candidate=>sameWikiWord(word,candidate))).length;
          if(nameWords.length<2||matches<nameWords.length)return;
          const key=(lang+':'+(page.key||title)).toLowerCase();
          if(candidates.some(item=>item.key.toLowerCase()===key))return;
          candidates.push({title,description,lang,key:page.key||title,thumbnail:page.thumbnail&&page.thumbnail.url||'',aliases:terms,searchTerms:terms,score:matches*3+(page.thumbnail?1:0)+(lang==='en'?1:0)});
        });
      }catch(error){failedQueries++;lastError=error}
    }
  }
  if(!candidates.length&&failedQueries)throw lastError||new Error('Wikipedia временно недоступна');
  candidates.sort((a,b)=>b.score-a.score);
  return candidates;
}
function isCommonsThumbnail(url){
  try{return new URL(url).pathname.includes('/wikipedia/commons/')}catch(e){return false}
}
function commonsFileFromThumb(url){
  try{
    const parts=decodeURIComponent(new URL(url).pathname).split('/');
    const ti=parts.indexOf('thumb');
    return ti>=0?parts[ti+3]||'':parts[parts.length-1]||'';
  }catch(e){return ''}
}
function licenseAllowed(label){
  return /^(?:CC0(?:\s|$)|CC BY(?:-SA)?(?:\s|$)|Public domain(?:\s|$)|PD(?:-|\s|$)|GFDL(?:\s|$))/i.test(String(label||'').trim());
}
function normalizeCommonsImage(info){
  const meta=info&&info.extmetadata||{};
  const license=cleanMeta(meta.LicenseShortName&&meta.LicenseShortName.value);
  if(!licenseAllowed(license))return null;
  const artist=cleanMeta(meta.Artist&&meta.Artist.value)||cleanMeta(meta.Credit&&meta.Credit.value)||'Автор не указан';
  return {
    thumb:info.thumburl||info.url||'',source:info.descriptionurl||'',
    license,licenseUrl:cleanMeta(meta.LicenseUrl&&meta.LicenseUrl.value),artist,
    description:cleanMeta(meta.ImageDescription&&meta.ImageDescription.value),
    objectName:cleanMeta(meta.ObjectName&&meta.ObjectName.value),
    width:Number(info.width)||0,height:Number(info.height)||0,
    mime:String(info.mime||''),size:Number(info.size)||0
  };
}
async function commonsFileByTitle(fileTitle){
  if(!fileTitle)return null;
  const query=new URLSearchParams({action:'query',titles:'File:'+fileTitle,prop:'imageinfo',iiprop:'url|extmetadata',iiurlwidth:'720',format:'json',origin:'*'});
  const data=await fetchJsonRetry('https://commons.wikimedia.org/w/api.php?'+query.toString(),{},2);
  const page=Object.values(data.query&&data.query.pages||{})[0],info=page&&page.imageinfo&&page.imageinfo[0];
  const photo=normalizeCommonsImage(info);
  return photo?{...photo,fileTitle:String(fileTitle).replace(/^File:/i,'')}:null;
}
function commonsMatchScore(page,articleTitle,aliases=[],requestedName=''){
  const info=page.imageinfo&&page.imageinfo[0]||{};
  const meta=info.extmetadata||{};
  const description=cleanMeta(meta.ImageDescription&&meta.ImageDescription.value)+' '+cleanMeta(meta.ObjectName&&meta.ObjectName.value);
  const title=String(page.title||'').replace(/^File:/,'');
  const text=title+' '+description;
  const lower=text.toLocaleLowerCase();
  // Не берём мемы, скриншоты, монтажи, иллюстрации и кадры из роликов вместо фотографии.
  if(/(?:meme|reaction image|screenshot|screen capture|video still|film still|youtube thumbnail|thumbnail of|collage|montage|caricature|cartoon|fan art|deepfake|мем|скриншот|коллаж|карикатур|мультяш|фан-арт)/i.test(lower))return 0;
  if(info.mime&&/^image\/(?:svg|gif)/i.test(info.mime))return 0;
  const combined=wikiWords(text);
  const names=[articleTitle,requestedName,...aliases].filter(Boolean);
  let bestCoverage=0,bestTitleCoverage=0,completeMatch=false;
  names.forEach(name=>{
    const words=[...new Set(wikiWords(name).filter(word=>word.length>2))];
    if(!words.length)return;
    const matched=words.filter(word=>combined.includes(word)).length;
    const titleWords=wikiWords(title);
    const titleMatched=words.filter(word=>titleWords.includes(word)).length;
    const coverage=matched/words.length;
    if(coverage>bestCoverage){bestCoverage=coverage;bestTitleCoverage=titleMatched/words.length}
    if(words.length>=2&&matched===words.length)completeMatch=true;
  });
  if(bestCoverage<.75)return 0;
  const portrait=/\b(?:portrait|headshot|official photo|press photo|profile photo|photograph of|photo of)\b|портрет|фотографи[яи] человека/i.test(lower);
  const event=/\b(?:conference|keynote|on stage|speaking at|interview|summit|panel discussion|speech at)\b|конференци|выступлени|интервью|саммит/i.test(lower);
  const closeUp=/\b(?:extreme close.?up|close.?up|face close.?up)\b|крупный план лица|очень крупный план/i.test(lower);
  const official=/\b(?:official|press|profile|portrait)\b|официальн/i.test(lower);
  const width=Number(info.width)||0,height=Number(info.height)||0;
  const ratio=width&&height?width/height:0;
  if(width&&height&&Math.min(width,height)<260)return 0;
  if(width&&height&&ratio>2.25)return 0;
  let score=bestCoverage*10+bestTitleCoverage*5+(completeMatch?6:0);
  if(portrait)score+=9;
  if(official)score+=5;
  if(event)score-=5;
  if(closeUp)score-=7;
  if(width&&height){
    if(Math.min(width,height)>=700)score+=4;
    else if(Math.min(width,height)<420)score-=5;
    if(ratio>=.52&&ratio<=1.12)score+=5;
    else if(ratio>1.12&&ratio<=1.48)score+=2;
    else if(ratio>1.75)score-=7;
    else if(ratio<.42)score-=4;
  }
  return Math.max(0,score);
}
async function searchCommonsPortrait(article,requestedName=''){
  const aliases=[...(article.aliases||[]),...personSearchTerms(requestedName)];
  const terms=[article.title+' official portrait',article.title+' portrait',article.title,...aliases.slice(0,3).map(value=>'"'+value+'" portrait')];
  const candidates=new Map();
  for(const term of [...new Set(terms)]){
    try{
      const query=new URLSearchParams({
        action:'query',generator:'search',gsrsearch:term,
        gsrnamespace:'6',gsrlimit:'18',prop:'imageinfo',iiprop:'url|extmetadata',
        iiurlwidth:'900',format:'json',origin:'*'
      });
      const data=await fetchJsonRetry('https://commons.wikimedia.org/w/api.php?'+query.toString(),{},2);
      const pages=Object.values(data.query&&data.query.pages||{});
      pages.forEach(page=>{
        const score=commonsMatchScore(page,article.title,aliases,requestedName);
        if(score<15)return;
        const key=String(page.title||'').toLocaleLowerCase();
        if(!key)return;
        const existing=candidates.get(key);
        if(!existing||score>existing.score)candidates.set(key,{page,score});
      });
    }catch(error){console.warn('Commons portrait search failed:',term,error)}
  }
  const ranked=[...candidates.values()].sort((a,b)=>b.score-a.score);
  for(const candidate of ranked.slice(0,12)){
    const info=candidate.page.imageinfo&&candidate.page.imageinfo[0];
    const normalized=normalizeCommonsImage(info);
    if(!normalized||!normalized.thumb)continue;
    return {...normalized,fileTitle:String(candidate.page.title||'').replace(/^File:/,''),
      qualityScore:candidate.score};
  }
  return null;
}
async function englishWikiTitle(article){
  try{
    const params=new URLSearchParams({action:'query',prop:'pageprops',titles:article.title,format:'json',origin:'*'});
    const pageResponse=await fetch('https://'+article.lang+'.wikipedia.org/w/api.php?'+params.toString());
    if(!pageResponse.ok)return '';
    const pageData=await pageResponse.json(),page=Object.values(pageData.query&&pageData.query.pages||{})[0];
    const qid=page&&page.pageprops&&page.pageprops.wikibase_item;
    if(!qid)return '';
    const entityParams=new URLSearchParams({action:'wbgetentities',ids:qid,props:'sitelinks',format:'json',origin:'*'});
    const entityResponse=await fetch('https://www.wikidata.org/w/api.php?'+entityParams.toString());
    if(!entityResponse.ok)return '';
    const entityData=await entityResponse.json();
    return entityData.entities&&entityData.entities[qid]&&entityData.entities[qid].sitelinks&&entityData.entities[qid].sitelinks.enwiki&&entityData.entities[qid].sitelinks.enwiki.title||'';
  }catch(error){return ''}
}
const CURATED_PERSON_FILES={
  'павел дуров':['Pavel Durov sitting portrait (cropped).jpg','Pavel Durov sitting portrait.jpg','Pavel Durov (2012).jpg'],
  'pavel durov':['Pavel Durov sitting portrait (cropped).jpg','Pavel Durov sitting portrait.jpg','Pavel Durov (2012).jpg']
};
async function curatedPersonImage(name){
  const key=personKey(canonicalRussianName(name));
  const isPavelDurov=/(?:^|\s)(?:павел|павла|pavel)(?:\s|$)/i.test(key)&&/(?:^|\s)(?:дуров\w*|durov)(?:\s|$)/i.test(key);
  const files=CURATED_PERSON_FILES[key]||(isPavelDurov?CURATED_PERSON_FILES['павел дуров']:[]);
  for(const file of files){
    try{
      const photo=await commonsFileByTitle(file);
      if(!photo||!photo.thumb)continue;
      try{
        const img=await loadCorsImage(photo.thumb);
        return {photo,img,title:canonicalRussianName(name)||name};
      }catch(error){console.warn('Curated Commons portrait failed:',file,error)}
    }catch(error){console.warn('Curated Commons metadata failed:',file,error)}
  }
  return null;
}
async function fetchPersonImage(article,requestedName=''){
  const candidates=[];
  if(article.thumbnail&&isCommonsThumbnail(article.thumbnail)){
    const file=commonsFileFromThumb(article.thumbnail);
    try{
      const featured=await commonsFileByTitle(file);
      if(featured&&featured.thumb){
        const score=commonsMatchScore({title:'File:'+file,imageinfo:[featured]},article.title,article.aliases||[],requestedName);
        if(score>=15)candidates.push({...featured,qualityScore:score});
      }
    }catch(error){console.warn('Wikipedia portrait candidate could not be verified:',error)}
  }
  const localMatch=await searchCommonsPortrait(article,requestedName);
  if(localMatch)candidates.push(localMatch);
  const englishTitle=await englishWikiTitle(article);
  if(englishTitle&&englishTitle!==article.title){
    const englishMatch=await searchCommonsPortrait({...article,title:englishTitle},requestedName);
    if(englishMatch)candidates.push(englishMatch);
  }
  candidates.sort((a,b)=>(b.qualityScore||0)-(a.qualityScore||0));
  return candidates[0]||null;
}
function loadCorsImage(url){
  return new Promise((resolve,reject)=>{
    const image=new Image();let settled=false;
    const finish=error=>{
      if(settled)return;settled=true;clearTimeout(timer);
      error?reject(error):resolve(image);
    };
    const timer=setTimeout(()=>{image.src='';finish(new Error('Истёк тайм-аут загрузки изображения'))},10000);
    image.crossOrigin='anonymous';
    image.onload=()=>finish();
    image.onerror=()=>finish(new Error('Браузер не смог загрузить изображение'));
    image.src=url;
  });
}
async function loadPeople(){
  const todo=[],unique=new Map();
  S.segs.forEach(sg=>{
    sg.people=segmentPeople(sg.people,sg.text).filter(name=>S.people[personIdentityKey(name)]?.state!=='not_person');
    (sg.people||[]).forEach(name=>{
      const key=personIdentityKey(name);
      if(key&&!unique.has(key))unique.set(key,name);
    });
  });
  S.promptGuides.filter(guide=>guide.type==='person').forEach(guide=>{
    const key=personIdentityKey(guide.name);
    if(key&&!unique.has(key))unique.set(key,guide.name);
  });
  unique.forEach((name,key)=>{
    if(!S.people[key]||S.people[key].state==='fail'||S.people[key].state==='lookup_error'){
      delete S.people[key];
      S.people[key]={state:'loading',name};
      todo.push({key,name});
    }
  });
  updateChips();let next=0;
  const work=async()=>{
    while(next<todo.length){
      const item=todo[next++];
      let verified=false;
      try{
        let found=null;
        const curated=await curatedPersonImage(item.name);
        if(curated){
          verified=true;
          found={state:'ok',name:item.name,title:curated.title,description:'Портрет из Wikimedia Commons',
            articleUrl:curated.photo.source,img:curated.img,source:curated.photo.source,
            license:curated.photo.license,licenseUrl:curated.photo.licenseUrl,artist:curated.photo.artist};
        }
        if(!found){
          const articles=await searchWikiPerson(item.name);
          if(!articles.length){
            S.people[item.key]={state:'not_person',name:item.name};
            S.segs.forEach(sg=>{sg.people=(sg.people||[]).filter(name=>personIdentityKey(name)!==item.key)});
            updateChips();compute();
            continue;
          }
          verified=true;
          for(const article of articles){
            try{
              const photo=await fetchPersonImage(article,item.name);
              if(!photo)continue;
              const img=await loadCorsImage(photo.thumb);
              found={state:'ok',name:item.name,title:article.title,description:article.description,
                articleUrl:'https://'+article.lang+'.wikipedia.org/wiki/'+encodeURIComponent(article.key.replace(/ /g,'_')),
                img,source:photo.source,license:photo.license,licenseUrl:photo.licenseUrl,artist:photo.artist};
              break;
            }catch(error){console.warn('Person image candidate failed:',article.title,error)}
          }
        }
        if(!found)throw new Error('Персона подтверждена, но подходящий портрет не найден');
        S.people[item.key]=found;
      }catch(error){
        S.people[item.key]={state:verified?'fail':'lookup_error',name:item.name,err:error&&error.message||'Не удалось выполнить поиск'};
      }
      updateChips();compute();
    }
  };
  await Promise.all([work(),work()]);
}
function renderMedia(){
  $('mlist').innerHTML=S.media.map((m,i)=>{const pl=S.place.find(p=>p.m===m),si=pl?S.segs.indexOf(pl.sg):-1;
    const th=m.type==='video'?`<video src="${m.url}" muted playsinline></video>`:`<img src="${m.url}" alt="">`;
    return `<div class="mrow" data-m="${i}" draggable="true"><div class="th">${th}</div><div class="mi"><b></b><small>${m.type==='video'?'видео':m.type==='gif'?'GIF':'фото'}</small>
      <div class="two"><select data-f="seg"><option value="-1">не показывать</option>${S.segs.map((s,k)=>`<option value="${k}"${k===si?' selected':''}>реплика ${k+1}</option>`).join('')}</select>
      <select data-f="mode"><option value="card"${pl&&pl.mode==='card'?' selected':''}>Карточка</option><option value="full"${pl&&pl.mode==='full'?' selected':''}>На весь кадр</option></select></div><small class="media-credit"></small></div>
      <button class="btn sm ghost" data-a="rmm">✕</button></div>`}).join('');
  [...$('mlist').querySelectorAll('.mrow')].forEach((r,i)=>{
    r.querySelector('b').textContent=S.media[i].desc;
    const m=S.media[i],credit=r.querySelector('.media-credit');
    if(m.sourceUrl){const a=document.createElement('a');a.href=m.sourceUrl;a.target='_blank';a.rel='noopener noreferrer';a.textContent=m.newsSource?'Источник: новость':'Источник: Wikimedia Commons';credit.append(a);
      if(m.license){const lic=document.createElement('span');lic.textContent=' · '+m.license;credit.append(lic)}
      if(m.artist){const artist=document.createElement('span');artist.textContent=' · '+m.artist;credit.append(artist)}}
  })}
$('mlist').addEventListener('change',e=>{
  const t=e.target,r=t.closest('.mrow');if(!r)return;const m=S.media[+r.dataset.m],pl=S.place.find(p=>p.m===m);
  if(t.dataset.f==='seg'){const k=+t.value;S.place=S.place.filter(p=>p.m!==m);if(k>=0)S.place.push({m,sg:S.segs[k],span:1,mode:pl?pl.mode:'card',enter:pl?pl.enter:'pop'})}
  if(t.dataset.f==='mode'&&pl)pl.mode=t.value;
  compute()});
$('mlist').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||b.dataset.a!=='rmm')return;const i=+b.closest('.mrow').dataset.m,m=S.media[i];
  if(m.type==='video')m.el.pause();URL.revokeObjectURL(m.url);S.place=S.place.filter(p=>p.m!==m);S.media.splice(i,1);renderMedia();compute()});
async function placeMedia(){
  const fresh=S.media.filter(m=>!S.place.some(p=>p.m===m));if(!fresh.length||!S.segs.length)return;
  const st=$('mstat');st.textContent='Нейросеть выбирает кадр и оформление…';
  try{
    const busy=[...new Set(S.place.flatMap(p=>{const si=S.segs.indexOf(p.sg);return si<0?[]:Array.from({length:p.span},(_,k)=>si+k)}))];
    const d=await api('/place',{segments:S.segs.map(x=>x.text),busy,media:fresh.map(m=>({type:m.type,desc:m.desc,dur:m.dur}))});
    const used=new Set(busy);
    (d.placements||[]).forEach(p=>{const m=fresh[p.media];if(!m||S.place.some(x=>x.m===m))return;
      let si=Math.max(0,Math.min(S.segs.length-1,+p.segment||0));while(used.has(si)&&si<S.segs.length-1)si++;if(used.has(si))return;
      const span=Math.max(1,Math.min(3,+p.span||1));for(let k=0;k<span&&si+k<S.segs.length;k++)used.add(si+k);
      S.place.push({m,sg:S.segs[si],span,mode:p.mode==='full'?'full':'card',enter:ENTERS.includes(p.enter)?p.enter:'pop'})});
    st.textContent='Медиа расставлены. Если кадр или оформление не подошли, поменяй их в списке ниже.';
  }catch(e){st.textContent='';showErr('Не удалось расставить медиа: '+e.message)}
  renderMedia();compute();if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave()}
/* Поиск реальных фотографий для реплик — Serper Images через Cloudflare Worker */
function photoSearchTerms(text){
  const stop=new Set('это этот эта эти как что чтобы если когда тогда также уже ещё или для при про над под без после перед между потому очень можно будет были быть есть его её они она оно мы вы ты я их мне нас вам ваш свой такой же где кто чем почему который которая которые одного одной'.split(' '));
  return String(text||'').replace(/https?:\/\/\S+/g,' ')
    .replace(/\[[^\]]*\]/g,' $& ')
    .replace(/[^а-яёa-z0-9\s-]/gi,' ').toLocaleLowerCase('ru')
    .split(/\s+/).filter(w=>w.length>2&&!stop.has(w)).slice(0,9).join(' ');
}
function commonsMetaValue(meta,key){
  const value=meta&&meta[key]&&meta[key].value||'';
  return String(value).replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&#0?39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim().slice(0,500);
}
function photoSearchWords(value){
  return String(value||'').toLocaleLowerCase('ru').replace(/[^а-яёa-z0-9]+/gi,' ')
    .split(/\s+/).filter(w=>w.length>2);
}
function scoreCommonsPhoto(page,terms){
  const info=page.imageinfo&&page.imageinfo[0]||{},meta=info.extmetadata||{};
  const title=String(page.title||'').replace(/^File:/,' ');
  const description=[commonsMetaValue(meta,'ImageDescription'),commonsMetaValue(meta,'ObjectName'),
    commonsMetaValue(meta,'Categories'),commonsMetaValue(meta,'Credit')].join(' ');
  const haystack=photoSearchWords(title+' '+description);
  const unique=[...new Set(photoSearchWords(terms))];
  if(!unique.length)return 0;
  const matches=unique.filter(word=>haystack.some(item=>item===word||item.startsWith(word)||word.startsWith(item)));
  const titleWords=photoSearchWords(title);
  const titleMatches=unique.filter(word=>titleWords.some(item=>item===word||item.startsWith(word)||word.startsWith(item)));
  const ratio=matches.length/unique.length;
  let score=ratio*70+(titleMatches.length/unique.length)*35;
  if(matches.length>=2)score+=8;
  if(/photograph|photo of|portrait|press photo|event|conference|interview|building|office|hospital|laboratory|factory|robot|city|street/i.test(title+' '+description))score+=8;
  if(/logo|logotype|icon|symbol|flag|coat of arms|diagram|chart|map|drawing|illustration|render|clipart|screenshot|poster/i.test(title+' '+description))score-=24;
  if(/artificial intelligence|machine learning|computer-generated|cgi/i.test(description)&&!unique.some(w=>/ии|ai|робот|искусствен|intelligence|robot/.test(w)))score-=10;
  const area=(Number(info.width)||0)*(Number(info.height)||0);
  score+=Math.min(8,Math.log10(Math.max(1,area))*1.15);
  return score;
}
async function translatePhotoQuery(text){
  const source=String(text||'').trim();
  if(!source)return '';
  try{
    const url='https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q='+encodeURIComponent(source);
    const response=await fetch(url);
    if(!response.ok)throw new Error('translation HTTP '+response.status);
    const data=await response.json();
    return Array.isArray(data[0])?data[0].map(part=>part&&part[0]||'').join(' ').trim():source;
  }catch(error){console.warn('Photo query translation unavailable:',error);return source}
}
async function searchInternetPhotos(segment,index){
  const translated=await translatePhotoQuery(String(segment.text||'').slice(0,420));
  const terms=photoSearchTerms(translated)||photoSearchTerms(segment.text);
  if(!terms)return [];
  const response=await fetch(API+'/photos',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({query:terms,num:8,gl:'us',hl:'en'})
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok||data.error)throw new Error(data.error||'Ошибка поиска изображений: HTTP '+response.status);
  const loaded=[];
  for(const item of Array.isArray(data.images)?data.images:[]){
    const url=item.imageUrl||item.thumbnailUrl;
    if(!String(url).startsWith('http'))continue;
    try{
      const image=await loadCorsImage(url);
      loaded.push({el:image,url,desc:item.title||terms,sourceUrl:item.sourceUrl||'',source:item.source||'',width:item.width||image.naturalWidth,height:item.height||image.naturalHeight});
      if(loaded.length>=3)break;
    }catch(error){console.warn('Image result skipped:',url,error)}
  }
  return loaded;
}
$('photoSearch').onclick=async()=>{
  const button=$('photoSearch'),note=$('photoSearchNote');
  if(!S.segs.length){note.textContent='Сначала создай сценарий.';return}
  button.disabled=true;button.textContent='Ищу фотографии…';
  const targets=S.segs.map((sg,i)=>({sg,i,terms:photoSearchTerms(sg.text)})).filter(x=>x.terms);
  const existing=new Set(S.media.filter(m=>m.external&&Number.isInteger(m.segmentIndex)).map(m=>m.segmentIndex));
  const queue=targets.filter(x=>!existing.has(x.i));
  let added=0,failed=0,next=0,lastError='';
  note.textContent='Ищу фотографии в Google Картинках для '+queue.length+' сцен…';
  const worker=async()=>{
    while(next<queue.length){
      const target=queue[next++];
      try{
        const photos=await searchInternetPhotos(target.sg,target.i);
        if(!photos.length){failed++;continue}
        const media={type:'image',url:photos[0].url,el:photos[0].el,gallery:photos,desc:photos[0].desc,dur:0,external:true,segmentIndex:target.i,sourceUrl:photos[0].sourceUrl};
        S.media.push(media);
        S.place.push({m:media,sg:target.sg,segmentIndex:target.i,span:1,mode:'card',enter:'pop'});
        added++;note.textContent='Найдено сцен: '+added+' из '+queue.length+'…';
        renderMedia();compute();
      }catch(error){failed++;lastError=error&&error.message||String(error);console.warn('Internet image search failed:',error)}
    }
  };
  await Promise.all([worker(),worker(),worker()]);
  renderMedia();compute();
  note.textContent=added
    ?'Добавлено фотоподборок: '+added+' из '+queue.length+' сцен. В каждой подборке до 3 фотографий из Google Картинок.'+(failed?' Не удалось подобрать фото для '+failed+' сцен.':'')
    :lastError?'Поиск не выполнен: '+lastError+'. Проверь секрет SERPER_API_KEY в Cloudflare и попробуй ещё раз.':'По этим репликам не нашлось фотографий. Уточни названия людей, компаний или событий.';
  button.disabled=false;button.textContent='Найти реальные фотографии в интернете';
  if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave();
};

$('madd').onclick=async()=>{
  showErr('');const f=$('mfile').files[0];if(!f){showErr('Выбери фото или видео.');return}
  const kind=f.type==='image/gif'?'gif':f.type.startsWith('video')?'video':'photo',type=kind==='video'?'video':kind==='gif'?'gif':'image',url=URL.createObjectURL(f);let el;
  try{
    if(type==='video'){el=document.createElement('video');el.muted=true;el.loop=true;el.playsInline=true;el.preload='auto';el.src=url;
      await new Promise((ok,no)=>{el.onloadeddata=ok;el.onerror=()=>no(new Error('браузер не открыл это видео'))})}
    else{el=new Image();el.src=url;await el.decode()}
  }catch(e){URL.revokeObjectURL(url);showErr('Не удалось добавить файл: '+e.message);return}
  const mediaItem={type,url,el,desc:$('mdesc').value.trim()||f.name,dur:type==='video'?el.duration:0,libraryId:null};
  S.media.push(mediaItem);
  if(window.ClipzyIdeas){try{mediaItem.libraryId=await window.ClipzyIdeas.saveUpload(f,{description:mediaItem.desc,duration:mediaItem.dur})}catch(storageError){console.warn('Не удалось сохранить медиа в библиотеку Clipzy:',storageError);$('mstat').textContent='Файл добавлен в текущий проект, но не сохранён в «Идеи»: '+storageError.message}}
  $('mfile').value='';$('mdesc').value='';renderMedia();placeMedia()};

/* Добавление фотографии из новостной ленты без ручного скачивания. */
window.clipzyAddNewsImage=async function(imageUrl,description,sourceUrl){
  const parsed=new URL(String(imageUrl||''));if(parsed.protocol!=='https:')throw new Error('Разрешены только HTTPS-изображения');
  const response=await fetch(parsed.href,{mode:'cors',credentials:'omit',cache:'no-store'});if(!response.ok)throw new Error('Источник изображения ответил HTTP '+response.status);
  const blob=await response.blob();if(!blob.type.startsWith('image/'))throw new Error('Источник не вернул изображение');if(blob.size>20*1024*1024)throw new Error('Изображение больше 20 МБ');
  const file=new File([blob],'clipzy-news-image.'+((blob.type.split('/')[1]||'jpg').replace('jpeg','jpg')),{type:blob.type});
  const url=URL.createObjectURL(blob),el=new Image();el.src=url;
  try{await el.decode()}catch(error){URL.revokeObjectURL(url);throw new Error('Браузер не смог открыть изображение')}
  const mediaItem={type:'image',url,el,desc:String(description||'Фото из новости'),dur:0,libraryId:null,sourceUrl:String(sourceUrl||''),newsSource:true};
  S.media.push(mediaItem);
  if(window.ClipzyIdeas){try{mediaItem.libraryId=await window.ClipzyIdeas.saveUpload(file,{description:mediaItem.desc})}catch(error){console.warn('Новостное фото не сохранено в библиотеку:',error)}}
  renderMedia();await placeMedia();compute();drawVideo(pos);if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave();
  return true;
};

/* Появление логотипов и медиа в кадре */
function arcSafe(g,x,y,r,start,end,anticlockwise){if(!Number.isFinite(r)||r<0)return false;g.arc(x,y,r,start,end,!!anticlockwise);return true}
function rr(g,x,y,w,h,r){g.beginPath();r=Math.max(0,Number.isFinite(r)?r:0);if(g.roundRect)g.roundRect(x,y,w,h,r);else g.rect(x,y,w,h)}
const natSize=el=>el.tagName==='VIDEO'?[el.videoWidth,el.videoHeight]:[el.naturalWidth,el.naturalHeight];
function enterP(style,age,w,h){
  const eu=E1(Math.max(0,Math.min(1,age/.7))),eo=E2(Math.max(0,Math.min(1,age/.8))),P={a:eu,tx:0,ty:0,s:1,sx:1};
  if(style==='pop'){P.s=.4+.6*eo;P.a=Math.min(1,age/.15)}
  else if(style==='slide-up')P.ty=(1-eu)*h*.18;
  else if(style==='slide-left')P.tx=-(1-eu)*w*.6;
  else if(style==='slide-right')P.tx=(1-eu)*w*.6;
  else if(style==='zoom')P.s=1.45-.45*eu;
  else if(style==='flip')P.sx=Math.max(.001,Math.abs(Math.cos((1-eu)*Math.PI/2)));
  else P.s=1.12-.12*eu;
  return P}
function syncVideo(el,t){if(offline)return;const d=el.duration||1,want=t%d;if(Math.abs(el.currentTime-want)>.35){try{el.currentTime=want}catch(e){}}
  if(playing){if(el.paused)el.play().catch(()=>{})}else if(!el.paused)el.pause()}
function logoInfo(im){   // определяем, есть ли у логотипа собственный фон и насколько он тёмный
  if(im._li)return im._li;let li={opaque:false,lum:.5};
  try{const c=document.createElement('canvas');c.width=c.height=40;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(im,0,0,40,40);
    const d=x.getImageData(0,0,40,40).data;let ca=0;[[0,0],[39,0],[0,39],[39,39],[1,1],[38,1],[1,38],[38,38]].forEach(([px,py])=>{ca+=d[(py*40+px)*4+3]});
    let L=0,n=0;for(let i=0;i<d.length;i+=4){if(d[i+3]<128)continue;L+=(.2126*d[i]+.7152*d[i+1]+.0722*d[i+2])/255;n++}
    li={opaque:ca/(8*255)>.9,lum:n?L/n:.5}}catch(e){}
  return im._li=li}
function drawPeopleVisual(g,w,h,v,P){
  const persons=(v.persons||[]).filter(p=>p&&p.img);if(!persons.length)return;
  const count=persons.length,gap=16,maxW=count===1?w*.76:w*.43,maxH=h*.36;
  const items=persons.map(person=>{
    const img=person.img,iw=img.naturalWidth||img.width,ih=img.naturalHeight||img.height;
    const scale=Math.min(maxW/Math.max(1,iw),maxH/Math.max(1,ih));
    return {img,dw:iw*scale,dh:ih*scale};
  });
  const totalW=items.reduce((sum,item)=>sum+item.dw,0)+gap*(items.length-1);
  const cy=v.zone==='bottom'?h*.73:h*.27;
  g.save();g.translate(w/2+P.tx,cy+P.ty);g.scale(P.s*P.sx,P.s);
  let left=-totalW/2;
  items.forEach(item=>{
    const {img,dw,dh}=item,x=left,y=-dh/2,r=Math.min(22,Math.min(dw,dh)*.08);
    g.save();g.shadowColor='rgba(0,0,0,.62)';g.shadowBlur=30;g.shadowOffsetY=12;
    rr(g,x,y,dw,dh,r);g.fillStyle='#08090c';g.fill();g.shadowBlur=0;g.shadowOffsetY=0;
    g.save();rr(g,x,y,dw,dh,r);g.clip();
    // Сохраняем пропорции исходной фотографии: никаких принудительных кропов лица.
    g.drawImage(img,x,y,dw,dh);
    g.restore();
    rr(g,x,y,dw,dh,r);g.lineWidth=2;g.strokeStyle='rgba(255,255,255,.36)';g.stroke();
    g.restore();left+=dw+gap;
  });
  g.restore();
}
function drawVisual(g,w,h,v,pos){
  if((v.kind==='icon'&&isLibraryItemHidden('icon:'+v.name))||
     (v.kind==='ui'&&isLibraryItemHidden('ui:'+v.name))||
     (v.kind==='fx'&&isLibraryItemHidden('fx:'+v.name)))return;
  const s0=S.segs[v.si],s1=S.segs[v.ei];if(!s0||!s1)return;
  const timed=Number.isFinite(v.startAt)&&Number.isFinite(v.endAt);
  if(timed&&(pos<v.startAt||pos>v.endAt))return;
  const visualStart=timed?v.startAt:s0.start;
  const visualEnd=timed?v.endAt:(v.endAt||Math.max(s1.start+s1.dur,(v.kind==='ui'||v.kind==='fx')?visualStart+UI_MIN_CYCLE:0));
  const age=Math.max(0,pos-visualStart),out=Math.max(0,Math.min(1,(visualEnd-pos)/.25)),P=enterP(v.mode==='full'?'zoom':v.enter,age,w,h);
  g.save();g.globalAlpha=Math.max(0,Math.min(1,P.a))*out;
  if(v.kind==='media'){
    const gallery=Array.isArray(v.m.gallery)?v.m.gallery.filter(item=>item&&item.el):[];
    if(gallery.length>1&&v.mode!=='full'){
      const count=Math.min(3,gallery.length),cy=v.zone==='bottom'?h*.73:h*.27;
      const gap=12,dw=Math.min(w*.27,(w*.84-gap*(count-1))/count),dh=Math.min(h*.25,dw*1.22),r=Math.min(22,dh*.09);
      g.translate(w/2+P.tx,cy+P.ty);g.scale(P.s*P.sx,P.s);
      const totalW=count*dw+(count-1)*gap;
      gallery.slice(0,count).forEach((item,i)=>{
        const x=-totalW/2+i*(dw+gap),y=-dh/2,el=item.el,[iw,ih]=natSize(el);
        if(!iw||!ih)return;
        g.save();g.shadowColor='rgba(0,0,0,.55)';g.shadowBlur=24;rr(g,x,y,dw,dh,r);g.fillStyle='#000';g.fill();g.shadowBlur=0;
        g.save();rr(g,x,y,dw,dh,r);g.clip();const sc=Math.max(dw/iw,dh/ih);g.drawImage(el,x+(dw-iw*sc)/2,y+(dh-ih*sc)/2,iw*sc,ih*sc);g.restore();
        rr(g,x,y,dw,dh,r);g.lineWidth=2;g.strokeStyle='rgba(255,255,255,.35)';g.stroke();g.restore();
      });
      g.restore();return;
    }
    const el=v.m.el;if(el.tagName==='VIDEO')syncVideo(el,pos-s0.start);
    const [iw,ih]=natSize(el);if(!iw){g.restore();return}
    if(v.mode==='full'){const sc=Math.max(w/iw,h/ih)*(1+.06*Math.min(1,age/6));
      g.drawImage(el,w/2-iw*sc/2,h/2-ih*sc/2,iw*sc,ih*sc);g.fillStyle='rgba(0,0,0,.38)';g.fillRect(0,0,w,h);g.restore();return}
    const cy=v.zone==='bottom'?h*.73:h*.27,sc=Math.min(w*.84/iw,h*.34/ih),dw=iw*sc,dh=ih*sc,r=Math.min(30,dh*.1);
    g.translate(w/2+P.tx+(Number(v.m.editorX)||0),cy+P.ty+(Number(v.m.editorY)||0));g.scale(P.s*P.sx*(Number(v.m.editorScale)||1),P.s*(Number(v.m.editorScale)||1));
    g.shadowColor='rgba(0,0,0,.55)';g.shadowBlur=34;g.fillStyle='#000';rr(g,-dw/2,-dh/2,dw,dh,r);g.fill();g.shadowBlur=0;
    g.save();rr(g,-dw/2,-dh/2,dw,dh,r);g.clip();g.drawImage(el,-dw/2,-dh/2,dw,dh);g.restore();
    rr(g,-dw/2,-dh/2,dw,dh,r);g.lineWidth=2;g.strokeStyle='rgba(255,255,255,.35)';g.stroke()
  }else if(v.kind==='people'){drawPeopleVisual(g,w,h,v,P)}else if(v.kind==='ui'||v.kind==='fx'){
    drawScene(g,w,h,v,P,age)
  }else if(v.kind==='icon'){
    const col=HI(),im=iconImg(v.name,col);if(!im){g.restore();return}
    const cy=v.zone==='bottom'?h*.73:h*.27,sz=Math.min(w*.46,h*.26)*(v.scale||1)*(Number(v.editorScale)||1),[r,gg,b]=hex2rgb(col);
    g.translate(w/2+P.tx+(Number(v.editorX)||0),cy+P.ty+(Number(v.editorY)||0)+Math.sin(pos*2.2)*6);g.scale(P.s*P.sx,P.s);
    const gr=g.createRadialGradient(0,0,0,0,0,sz*.85);gr.addColorStop(0,`rgba(${r},${gg},${b},.26)`);gr.addColorStop(1,`rgba(${r},${gg},${b},0)`);
    g.fillStyle=gr;g.beginPath();arcSafe(g,0,0,sz*.85,0,Math.PI*2);g.fill();
    g.shadowColor=col;g.shadowBlur=26;g.drawImage(im,-sz/2,-sz/2,sz,sz)
  }else{
    const base=g.globalAlpha,n=v.imgs.length,gap=20,plw=Math.min(w*.56,(w*.84-(n-1)*gap)/n),plh=Math.min(h*.25,plw*.85),cy=v.zone==='bottom'?h*.73:h*.27;
    g.translate(w/2+P.tx,cy+P.ty);g.scale(P.s*P.sx,P.s);
    v.imgs.forEach((im,i)=>{
      const li=logoInfo(im),cx=-(n*plw+(n-1)*gap)/2+i*(plw+gap)+plw/2,k=Math.min(plw*.92/im.naturalWidth,plh*.92/im.naturalHeight),dw=im.naturalWidth*k,dh=im.naturalHeight*k;
      g.save();g.shadowColor='rgba(0,0,0,.55)';g.shadowBlur=30;
      if(li.opaque){   // логотип с фоном (квадратная иконка): показываем как есть, со скруглением по форме, без лишней рамки
        const wide=Math.max(dw,dh)/Math.min(dw,dh)>1.6,r=Math.min(dw,dh)*(wide?.14:.22);
        rr(g,cx-dw/2,-dh/2,dw,dh,r);g.fillStyle='#000';g.fill();g.shadowBlur=0;
        g.save();rr(g,cx-dw/2,-dh/2,dw,dh,r);g.clip();g.drawImage(im,cx-dw/2,-dh/2,dw,dh);g.restore()
      }else if(li.lum<.45){   // тёмный логотип на прозрачном фоне: светлая плашка точно по размеру логотипа
        const pad=Math.min(dw,dh)*.22,pw2=dw+pad*2,ph2=dh+pad*2;
        rr(g,cx-pw2/2,-ph2/2,pw2,ph2,Math.min(pw2,ph2)*.26);g.fillStyle='#fff';g.fill();g.shadowBlur=0;g.drawImage(im,cx-dw/2,-dh/2,dw,dh)
      }else g.drawImage(im,cx-dw/2,-dh/2,dw,dh);   // светлый или цветной на прозрачном фоне: без плашки, с мягкой тенью
      g.restore()});
    if(v.cta&&pos>=v.ctaAt-.001){   // ссылка или тег плавно появляется в последней рекламной реплике
      g.globalAlpha=base*Math.min(1,(pos-v.ctaAt)/.35);let fs=Math.min(46,w*.07);const t=v.cta;
      g.font=`800 ${fs}px "${CFG.font}",sans-serif`;g.textAlign='center';g.textBaseline='middle';
      while(g.measureText(t).width>w*.84-fs*1.4&&fs>18){fs-=2;g.font=`800 ${fs}px "${CFG.font}",sans-serif`}
      const tw=g.measureText(t).width+fs*1.4,py=n?plh/2+fs*1.4:0;
      rr(g,-tw/2,py-fs*.9,tw,fs*1.8,fs*.9);g.fillStyle='rgba(10,12,20,.85)';g.fill();g.lineWidth=2;g.strokeStyle=HI();g.stroke();
      g.fillStyle='#fff';g.fillText(t,0,py+2)}}
  g.restore()}

/* ── UI-сцены и инфографика, нарисованные на холсте: их видно и в предпросмотре, и в скачанном видео ── */
const clamp01=x=>Math.max(0,Math.min(1,x)),eo3=x=>1-Math.pow(1-clamp01(x),3),sr=s=>{s=Math.sin(s*127.1)*43758.5453;return s-Math.floor(s)};
const FT=(s,wt)=>`${wt||700} ${s}px "${CFG.font}",system-ui,sans-serif`,MONO=s=>`600 ${s}px ui-monospace,Menlo,Consolas,monospace`;
const GREEN='#2ecb8f',RED='#ff5d6c',lerpPt=(a,b,u)=>[a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u];
function wrapTxt(g,text,maxW){const out=[];let line='';String(text).split(/\s+/).filter(Boolean).forEach(wd=>{const t=line?line+' '+wd:wd;if(line&&g.measureText(t).width>maxW){out.push(line);line=wd}else line=t});if(line)out.push(line);return out}
function panel(g,W,H,r,fill){g.save();g.shadowColor='rgba(0,0,0,.55)';g.shadowBlur=30;rr(g,-W/2,-H/2,W,H,r);g.fillStyle=fill||'rgba(10,14,25,.93)';g.fill();g.restore();rr(g,-W/2,-H/2,W,H,r);g.lineWidth=2;g.strokeStyle=A(.55);g.stroke()}
function winBar(g,W,H,title){panel(g,W,H,22);['#ff5f57','#febc2e','#28c840'].forEach((c,i)=>{g.fillStyle=c;g.beginPath();arcSafe(g,-W/2+26+i*20,-H/2+24,6,0,TAU);g.fill()});
  g.fillStyle='rgba(255,255,255,.55)';g.font=FT(18,600);g.textAlign='center';g.textBaseline='middle';g.fillText(title,0,-H/2+24)}
function pointer(g,x,y,click){if(click>0){g.strokeStyle=A(1-click);g.lineWidth=3;g.beginPath();arcSafe(g,x,y,6+click*30,0,TAU);g.stroke()}
  g.save();g.translate(x,y);g.scale(1.25,1.25);g.fillStyle='#fff';g.strokeStyle='#111827';g.lineWidth=1.6;g.beginPath();g.moveTo(0,0);g.lineTo(0,18);g.lineTo(4.6,13.8);g.lineTo(7.8,21);g.lineTo(10.6,19.7);g.lineTo(7.5,12.8);g.lineTo(13.5,12.6);g.closePath();g.fill();g.stroke();g.restore()}
function cursorPath(g,pts,times,a){let p=pts[0];for(let i=1;i<pts.length;i++)if(a>=times[i-1])p=a>=times[i]?pts[i]:lerpPt(pts[i-1],pts[i],eo3((a-times[i-1])/(times[i]-times[i-1])));
  const tc=times[times.length-1];pointer(g,p[0],p[1],a>tc&&a<tc+.5?(a-tc)/.5:0)}
const CANDLES=(()=>{let p=.45;const r=[];for(let i=0;i<32;i++){const o=p;p=Math.min(.9,Math.max(.1,p+(sr(i+3)-.42)*.13));r.push([o,p,Math.max(o,p)+sr(i+9)*.07,Math.min(o,p)-sr(i+17)*.07])}return r})();
const money=n=>n.replace(/\B(?=(\d{3})+(?!\d))/g,' ');
const UI={
crypto:(g,W,H,a,t)=>{winBar(g,W,H,'Exchange');const L=-W/2+24,T=-H/2+60;g.textBaseline='middle';g.font=FT(28,800);g.fillStyle='#fff';g.textAlign='left';g.fillText(String(t||'BTC / USDT').slice(0,16),L,T+8);
  const mv=Math.sin(a*2.1),price=67428.5+mv*38+(a>1.4?Math.sin(a*5)*12:0);g.textAlign='right';g.fillStyle=mv>=-.2?GREEN:RED;g.fillText('$'+price.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g,','),W/2-24,T+8);
  ['1H','4H','1D'].forEach((s,i)=>{const on=i===(a>1.7?1:0);rr(g,L+i*62,T+34,52,26,13);g.fillStyle=on?A(.9):'rgba(255,255,255,.08)';g.fill();g.fillStyle=on?'#001014':'#aab4c5';g.font=FT(15,700);g.textAlign='center';g.fillText(s,L+i*62+26,T+47)});
  const cy0=T+78,ch=H-236,n=32,cw=(W-48)/n,rev=eo3(a/1.6),y=v=>cy0+ch*(1-v);
  for(let i=0;i<n&&i/n<rev;i++){const c=CANDLES[i],x=L+i*cw+cw/2;let cl=c[1];if(i===n-1&&a>1.8)cl+=Math.sin(a*6)*.03;const col=cl>=c[0]?GREEN:RED;
    g.strokeStyle=col;g.lineWidth=2;g.beginPath();g.moveTo(x,y(c[2]));g.lineTo(x,y(c[3]));g.stroke();g.fillStyle=col;g.fillRect(x-cw*.32,Math.min(y(c[0]),y(cl)),cw*.64,Math.max(3,Math.abs(y(c[0])-y(cl))))}
  [['Купить',GREEN],['Продать',RED]].forEach(([s,c],i)=>{const bw=(W-64)/2,x=L+i*(bw+16),yy=H/2-62,pr=i===0&&a>2.2&&a<2.45?.94:1;g.save();g.translate(x+bw/2,yy+22);g.scale(pr,pr);rr(g,-bw/2,-22,bw,44,12);g.fillStyle=c;g.fill();g.fillStyle='#04120c';g.font=FT(20,800);g.textAlign='center';g.fillText(s,0,0);g.restore()});
  cursorPath(g,[[W*.12,-H*.05],[L+(W-64)/4,H/2-40]],[.3,2.2],a)},
terminal:(g,W,H,a,t)=>{winBar(g,W,H,'zsh');const L=-W/2+26,T=-H/2+72,cmd=String(t||'npm run dev').slice(0,28);g.textAlign='left';g.textBaseline='middle';g.font=MONO(24);
  const typed=cmd.slice(0,Math.floor(Math.max(0,a-.4)*16));g.fillStyle=GREEN;g.fillText('dev@app',L,T);let x=L+g.measureText('dev@app ').width;g.fillStyle='#7aa2ff';g.fillText('~ %',x,T);x+=g.measureText('~ % ').width;g.fillStyle='#e6edf7';g.fillText(typed,x,T);
  if(Math.floor(a*2)%2===0&&typed.length<cmd.length+4)g.fillRect(x+g.measureText(typed).width+2,T-13,12,26);
  ['Starting development server…','Ready in 842ms','Local: http://localhost:3000','Compiled successfully'].forEach((s,i)=>{const u=eo3((a-1.5-i*.4)/.3);if(u<=0)return;g.save();g.globalAlpha*=u;g.font=MONO(21);
    if(i!==2){g.fillStyle=GREEN;g.fillText('✓',L,T+52+i*40)}g.fillStyle=i===2?'#83b7ff':'#d7dfeb';g.fillText(s,L+(i===2?0:34),T+52+i*40);g.restore()})},
code:(g,W,H,a,t)=>{winBar(g,W,H,String(t||'app.js').slice(0,20));const L=-W/2+26,T=-H/2+70,lh=40,
  ls=[[['const ','#c792ea'],['ask ','#82aaff'],['= ','#89ddff'],['async ','#c792ea'],['(q) => {','#d0d8e8']],[['  const ','#c792ea'],['res ','#82aaff'],['= await ','#c792ea'],['ai','#ffcb6b'],['.ask(q)','#d0d8e8']],[['  if ','#c792ea'],['(!res.ok) ','#d0d8e8'],['throw ','#c792ea'],["'error'",'#c3e88d']],[['  return ','#c792ea'],['res.text','#d0d8e8']],[['}','#d0d8e8']]];
  g.textAlign='left';g.textBaseline='middle';g.font=MONO(20);if(a>1.2){g.fillStyle=A(.2*eo3((a-1.2)/.4));g.fillRect(-W/2+14,T+lh-18,W-28,36)}
  ls.forEach((ln,i)=>{const u=eo3((a-.3-i*.22)/.3);if(u<=0)return;g.save();g.globalAlpha*=u;g.translate((1-u)*-14,0);let x=L;g.fillStyle='#546178';g.fillText(String(i+1),x,T+i*lh);x+=40;ln.forEach(([s,c])=>{g.fillStyle=c;g.fillText(s,x,T+i*lh);x+=g.measureText(s).width});g.restore()});
  if(Math.floor(a*2)%2===0){g.fillStyle='#fff';g.fillRect(L+40+g.measureText('}').width+4,T+4*lh-13,3,26)}},
ai:(g,W,H,a,t)=>{winBar(g,W,H,'AI Assistant');const L=-W/2+24,R=W/2-24,T=-H/2+64;g.textBaseline='middle';g.font=FT(22,600);
  const q=String(t||'Объясни простыми словами').slice(0,44),typed=q.slice(0,Math.floor(Math.max(0,a-.3)*22)),qw=Math.min(W-60,g.measureText(q).width+40);
  g.save();g.globalAlpha*=eo3(a/.3);rr(g,R-qw,T,qw,48,24);g.fillStyle=A(.9);g.fill();g.fillStyle='#001014';g.textAlign='left';g.fillText(typed,R-qw+20,T+24);g.restore();
  if(a>1.3&&a<2.3)for(let i=0;i<3;i++){g.fillStyle=`rgba(255,255,255,${.35+.5*Math.max(0,Math.sin(a*8-i))})`;g.beginPath();arcSafe(g,L+22+i*18,T+90,5,0,TAU);g.fill()}
  if(a>2.3)['Вот самое важное:','• Начни с простого','• Проверь результат','• Улучшай шаг за шагом'].forEach((s,i)=>{const u=eo3((a-2.3-i*.35)/.3);if(u<=0)return;g.save();g.globalAlpha*=u;g.fillStyle=i?'#c9d3e4':'#fff';g.font=FT(i?22:24,i?500:800);g.textAlign='left';g.fillText(s,L+4,T+84+i*40);g.restore()})},
search:(g,W,H,a,t)=>{winBar(g,W,H,'Browser');const L=-W/2+24,T=-H/2+60,q=String(t||'как это работает').slice(0,30);rr(g,L,T,W-48,50,25);g.fillStyle='rgba(255,255,255,.1)';g.fill();g.strokeStyle=A(.7);g.lineWidth=2;g.stroke();
  g.textAlign='left';g.textBaseline='middle';g.font=FT(22,600);g.fillStyle='#fff';g.fillText('🔍 '+q.slice(0,Math.floor(Math.max(0,a-.3)*18)),L+18,T+26);
  for(let i=0;i<3;i++){const u=eo3((a-1.6-i*.3)/.35);if(u<=0)continue;g.save();g.globalAlpha*=u;g.translate((1-u)*30,0);const y=T+80+i*80;g.fillStyle='#7aa2ff';g.font=FT(21,700);g.fillText(['Что это такое и как работает','Полное руководство 2026','Частые ошибки и советы'][i],L+6,y);g.fillStyle='rgba(255,255,255,.25)';rr(g,L+6,y+18,W-70,9,4);g.fill();rr(g,L+6,y+34,(W-70)*.7,9,4);g.fill();g.restore()}
  cursorPath(g,[[W*.2,H*.3],[L+120,T+80]],[1.2,2.6],a)},
dashboard:(g,W,H,a)=>{winBar(g,W,H,'Analytics');const L=-W/2+24,T=-H/2+58,tw=(W-48-24)/3;
  [['12.4K','Визиты'],['+38%','Рост'],['4.8','Рейтинг']].forEach(([v,s],i)=>{g.save();g.globalAlpha*=eo3((a-.3-i*.15)/.4);const x=L+i*(tw+12);rr(g,x,T,tw,86,14);g.fillStyle='rgba(255,255,255,.07)';g.fill();g.fillStyle='#fff';g.font=FT(28,800);g.textAlign='left';g.textBaseline='middle';g.fillText(v,x+14,T+34);g.fillStyle='#8f9bb0';g.font=FT(16,600);g.fillText(s,x+14,T+64);g.restore()});
  const by=T+112,bh=H-250,n=10,bw=(W-48)/n;for(let i=0;i<n;i++){const hv=(.25+.7*sr(i+5))*bh*eo3((a-.7-i*.06)/.5);g.fillStyle=i===n-1?A(1):A(.5);rr(g,L+i*bw+4,by+bh-hv,bw-8,Math.max(2,hv),6);g.fill()}
  cursorPath(g,[[W*.3,H*.2],[L+9*bw+bw/2,by+bh*.4]],[1.2,2.5],a)},
bank:(g,W,H,a)=>{winBar(g,W,H,'Bank');const L=-W/2+24,T=-H/2+60,cw=W-48;rr(g,L,T,cw,150,20);const gr=g.createLinearGradient(L,T,L+cw,T+150);gr.addColorStop(0,'#172b55');gr.addColorStop(1,'#3a6fd0');g.fillStyle=gr;g.fill();
  g.fillStyle='rgba(255,255,255,.7)';g.font=FT(17,600);g.textAlign='left';g.textBaseline='middle';g.fillText('Основной счёт',L+20,T+30);
  g.fillStyle='#fff';g.font=FT(40,800);g.fillText('₽ '+money((248560.4*eo3(a/1.2)).toFixed(2)).replace('.',','),L+20,T+86);
  if(a>.5&&a<1.9){g.save();rr(g,L,T,cw,150,20);g.clip();g.fillStyle='rgba(255,255,255,.18)';g.fillRect(L+(a-.5)/1.4*cw*1.4-cw*.2,T,70,150);g.restore()}
  [['Магазин','−1 240 ₽',RED],['Перевод','+5 000 ₽',GREEN]].forEach(([s,v,c],i)=>{const u=eo3((a-1.4-i*.3)/.35);if(u<=0)return;g.save();g.globalAlpha*=u;g.translate((1-u)*-24,0);const y=T+190+i*56;g.fillStyle='#d7dfeb';g.font=FT(22,600);g.textAlign='left';g.fillText(s,L+6,y);g.fillStyle=c;g.textAlign='right';g.fillText(v,L+cw-6,y);g.restore()})},
prompt:(g,W,H,a,t)=>{winBar(g,W,H,'Prompt');const L=-W/2+26,T=-H/2+72,txt=String(t||'Напиши пост про привычки').slice(0,44);g.textAlign='left';g.textBaseline='middle';let fs=28;g.font=FT(fs,700);while(g.measureText(txt).width>W-52&&fs>14){fs-=2;g.font=FT(fs,700)}
  const full=g.measureText(txt).width,sel=eo3((a-1)/.9);g.fillStyle=A(.35);g.fillRect(L,T-22,full*sel,44);g.fillStyle=sel>.5?'#fff':'#9aa6bb';g.fillText(txt,L,T);
  const u=eo3((a-1.9)/.4);if(u>0){g.save();g.globalAlpha*=u;rr(g,L,T+50,250,46,23);g.fillStyle=A(.85+.15*Math.sin(a*6));g.fill();g.fillStyle='#001014';g.font=FT(20,800);g.fillText('✨ Улучшить промпт',L+20,T+73);g.restore()}
  if(a>2.7)['Ты — эксперт по привычкам.','Напиши цепляющий пост на 5 строк,','добавь пример и призыв к действию.'].forEach((s,i)=>{g.save();g.globalAlpha*=eo3((a-2.7-i*.3)/.3);g.fillStyle='#d7dfeb';g.font=FT(22,500);g.fillText(s,L,T+140+i*36);g.restore()});
  cursorPath(g,[[W*.4,H*.3],[L+100,T+73]],[1.5,2.4],a)},
feed:(g,W,H,a)=>{panel(g,W,H,26);const pw=Math.min(W*.5,H*.34),ph=H-60;rr(g,-pw/2,-ph/2,pw,ph,26);const gr=g.createLinearGradient(0,-ph/2,0,ph/2);gr.addColorStop(0,A(.55));gr.addColorStop(1,'#0a0f1c');g.fillStyle=gr;g.fill();g.strokeStyle=A(.8);g.lineWidth=2.5;g.stroke();
  g.save();const pc=1+.06*Math.sin(a*4);g.scale(pc,pc);g.fillStyle='rgba(255,255,255,.9)';g.beginPath();g.moveTo(-14,-22);g.lineTo(26,0);g.lineTo(-14,22);g.closePath();g.fill();g.restore();
  const ix=pw/2+46;[['❤','12.4K'],['💬','842'],['↗','1.2K']].forEach(([e,s],i)=>{const k=i===0?1+.25*Math.max(0,Math.sin(a*3.2)):1;g.save();g.translate(ix,-70+i*78);g.scale(k,k);g.font=FT(32,800);g.textAlign='center';g.textBaseline='middle';g.fillStyle=i===0?RED:'#fff';g.fillText(e,0,0);g.font=FT(16,700);g.fillStyle='#e6edf7';g.fillText(s,0,32);g.restore()});
  [0,1,2].forEach(i=>{const p=(a*.5+i/3)%1;g.save();g.globalAlpha*=Math.sin(p*Math.PI);g.font=FT(24,700);g.textAlign='center';g.fillText(['🔥','😍','👏'][i],-pw/2-40-(i%2)*16,ph/2-40-p*ph*.6);g.restore()})},
editor:(g,W,H,a)=>{winBar(g,W,H,'Video Editor');const L=-W/2+24,T=-H/2+58,pw=W-48,ph=H*.3;rr(g,L,T,pw,ph,14);const gr=g.createLinearGradient(L,T,L+pw,T);gr.addColorStop(0,'#10203f');gr.addColorStop(1,A(.4));g.fillStyle=gr;g.fill();
  g.save();g.globalAlpha*=eo3((a-.8)/.6);g.fillStyle='#fff';g.font=FT(32,800);g.textAlign='center';g.textBaseline='middle';g.fillText('ВАШ ЗАГОЛОВОК',L+pw/2,T+ph/2);g.restore();
  const ty=T+ph+24;[['#3978f6',0,.45],[A(.9),.2,.8],['#9b59f6',.5,.95]].forEach(([c,s,e],i)=>{const y=ty+i*42;g.fillStyle='rgba(255,255,255,.06)';rr(g,L,y,pw,34,10);g.fill();g.fillStyle=c;rr(g,L+pw*s,y,Math.max(2,pw*(e-s)*eo3((a-.4-i*.2)/.5)),34,10);g.fill()});
  const px=L+pw*((a*.18)%1);g.strokeStyle='#fff';g.lineWidth=3;g.beginPath();g.moveTo(px,ty-8);g.lineTo(px,ty+3*42);g.stroke();cursorPath(g,[[W*.3,H*.2],[L+pw*.65,ty+42*2+17]],[1.2,2.4],a)}
};
const FX={
stat:(g,W,H,a,v)=>{panel(g,W,H,28);const s=String(v.title||'87%').slice(0,14),m=/^([^\d-]*)(-?\d[\d\s.,]*)(.*)$/.exec(s);let txt=s;
  if(m){const raw=m[2].replace(/\s/g,'').replace(',','.'),num=parseFloat(raw),dec=(raw.split('.')[1]||'').length;let n=(num*eo3(a/1.2)).toFixed(dec);if(/,/.test(m[2]))n=n.replace('.',',');if(/\d\s\d/.test(m[2])||Math.abs(num)>=10000)n=money(n);txt=m[1]+n+m[3]}
  let fs=Math.min(H*.48,170);g.font=FT(fs,800);while(g.measureText(txt).width>W-60&&fs>30){fs-=6;g.font=FT(fs,800)}
  g.textAlign='center';g.textBaseline='middle';g.save();g.fillStyle=HI();g.shadowColor=HI();g.shadowBlur=24;g.fillText(txt,0,-H*.08);g.restore();
  g.fillStyle='rgba(255,255,255,.9)';g.font=FT(30,700);wrapTxt(g,(v.items&&v.items[0])||'',W-70).slice(0,2).forEach((l,i)=>g.fillText(l,0,H*.24+i*36));
  const bw=W*.4*eo3((a-.5)/.6);g.fillStyle=A(.9);rr(g,-bw/2,H*.42-3,bw,6,3);g.fill()},
bars:(g,W,H,a,v)=>{panel(g,W,H,28);const it=(v.items||[]).slice(0,4),vals=(v.vals||[]).slice(0,4),n=Math.max(1,Math.min(Math.max(it.length,vals.length),4)),mx=Math.max(...vals,1),best=vals.indexOf(Math.max(...vals));
  g.textAlign='center';g.textBaseline='middle';if(v.title){g.fillStyle='#fff';g.font=FT(26,800);g.fillText(String(v.title).slice(0,34),0,-H/2+34)}
  const bw=(W-80)/n,base=H/2-56,top=-H/2+84;for(let i=0;i<n;i++){const k=((vals[i]===undefined?1:vals[i])/mx)*eo3((a-.2-i*.15)/.6),bh=Math.max(3,(base-top)*k),x=-W/2+40+i*bw+bw*.18;
    g.fillStyle=i===best?HI():A(.75);rr(g,x,base-bh,bw*.64,bh,10);g.fill();g.fillStyle='#fff';g.font=FT(22,800);g.fillText(String(vals[i]===undefined?'':vals[i]),x+bw*.32,base-bh-16);g.fillStyle='#aab4c5';g.font=FT(18,600);g.fillText(String(it[i]||'').slice(0,12),x+bw*.32,base+22)}},
line:(g,W,H,a,v)=>{panel(g,W,H,28);let vals=(v.vals&&v.vals.length>=2?v.vals:[3,4,3.5,5,6,8]).slice(0,10);const n=vals.length,mn=Math.min(...vals),mx=Math.max(...vals),up=vals[n-1]>=vals[0],col=up?GREEN:RED;
  g.textAlign='left';g.textBaseline='middle';g.fillStyle='#fff';g.font=FT(26,800);g.fillText(String(v.title||'').slice(0,24),-W/2+28,-H/2+36);
  const L=-W/2+36,Rr=W/2-36,T=-H/2+84,B=H/2-40,pts=vals.map((x,i)=>[L+(Rr-L)*i/(n-1),B-(B-T)*((x-mn)/((mx-mn)||1))]),p=eo3(a/1.3);
  g.save();g.beginPath();g.rect(L-30,-H/2,(Rr-L+60)*p,H);g.clip();const ar=g.createLinearGradient(0,T,0,B);ar.addColorStop(0,up?'rgba(46,203,143,.35)':'rgba(255,93,108,.35)');ar.addColorStop(1,'rgba(0,0,0,0)');
  poly(g,pts);g.lineTo(pts[n-1][0],B);g.lineTo(pts[0][0],B);g.closePath();g.fillStyle=ar;g.fill();g.strokeStyle=col;g.lineWidth=5;g.lineJoin='round';poly(g,pts);g.stroke();g.restore();
  const f=p*(n-1),i=Math.min(n-2,Math.floor(f)),q=lerpPt(pts[i],pts[i+1],f-i);g.fillStyle=col;g.beginPath();arcSafe(g,q[0],q[1],8+3*Math.sin(a*7),0,TAU);g.fill();
  if(p>.9&&vals[0]){const ch=Math.round((vals[n-1]/vals[0]-1)*100);g.font=FT(28,800);g.textAlign='right';g.fillStyle=col;g.fillText((ch>=0?'▲ +':'▼ −')+Math.abs(ch)+'%',W/2-28,-H/2+36)}},
vs:(g,W,H,a,v)=>{panel(g,W,H,28);const it=v.items||['A','B'];g.textAlign='center';g.textBaseline='middle';
  [[-1,it[0],eo3(a/.5)],[1,it[1],eo3((a-.15)/.5)]].forEach(([s,tx,u],i)=>{g.save();g.globalAlpha*=u;g.translate(s*(1-u)*70,0);let fs=40;g.font=FT(fs,900);let ls=wrapTxt(g,String(tx||''),W/2-50);while((ls.length*fs*1.2>H-70||ls.some(l=>g.measureText(l).width>W/2-40))&&fs>18){fs-=3;g.font=FT(fs,900);ls=wrapTxt(g,String(tx||''),W/2-50)}
    g.fillStyle=i?HI():'#fff';ls.slice(0,4).forEach((l,k,arr)=>g.fillText(l,s*W*.25,(k-(arr.length-1)/2)*fs*1.2));g.restore()});
  g.strokeStyle='rgba(255,255,255,.2)';g.lineWidth=2;g.beginPath();g.moveTo(0,-H/2+30);g.lineTo(0,H/2-30);g.stroke();const vb=eo3((a-.5)/.3);g.fillStyle=A(1);g.beginPath();arcSafe(g,0,0,34*vb,0,TAU);g.fill();g.fillStyle='#001014';g.font=FT(26*vb+1,900);g.fillText('VS',0,2)},
list:(g,W,H,a,v,num)=>{panel(g,W,H,28);const it=(v.items||[]).slice(0,4);g.textAlign='left';g.textBaseline='middle';let y0=-H/2+40;if(v.title){g.fillStyle=HI();g.font=FT(26,800);g.fillText(String(v.title).slice(0,30),-W/2+30,y0);y0+=22}
  const rs=Math.min(64,(H/2-y0-26)/Math.max(it.length,1));it.forEach((s,i)=>{const u=eo3((a-.3-i*.45)/.3);if(u<=0)return;const y=y0+rs*(i+.6);g.save();g.globalAlpha*=u;g.translate((1-u)*-30,0);
    g.fillStyle=A(.95);g.beginPath();arcSafe(g,-W/2+54,y,19,0,TAU);g.fill();g.fillStyle='#001014';g.font=FT(22,900);g.textAlign='center';g.fillText(num?String(i+1):'✓',-W/2+54,y+1);
    let fs=32;g.font=FT(fs,700);while(g.measureText(s).width>W-130&&fs>16){fs-=2;g.font=FT(fs,700)}g.textAlign='left';g.fillStyle='#fff';g.fillText(s,-W/2+88,y);g.restore()})},
steps:(g,W,H,a,v)=>FX.list(g,W,H,a,v,true),
quote:(g,W,H,a,v)=>{panel(g,W,H,28);g.fillStyle=A(.9);g.font=FT(120,900);g.textAlign='left';g.textBaseline='top';g.fillText('“',-W/2+24,-H/2-4);
  const txt=String(v.title||'').slice(0,130);g.font=FT(32,700);const ls=wrapTxt(g,txt,W-90).slice(0,5);let left=Math.floor(Math.max(0,a-.2)*38);g.fillStyle='#fff';g.textBaseline='middle';
  ls.forEach((l,i)=>{const sh=l.slice(0,Math.max(0,left));left-=l.length+1;g.fillText(sh,-W/2+40,-H*.05+(i-(ls.length-1)/2)*42+12)});
  if(v.items&&v.items[0]&&a>txt.length/38+.3){g.save();g.globalAlpha*=eo3((a-txt.length/38-.3)/.3);g.fillStyle=HI();g.font=FT(24,700);g.textAlign='right';g.fillText('— '+String(v.items[0]).slice(0,30),W/2-32,H/2-36);g.restore()}},
alert:(g,W,H,a,v)=>{g.save();g.translate(a<.5?Math.sin(a*60)*8*(1-a/.5):0,0);panel(g,W,H,28,'rgba(24,6,10,.95)');
  g.save();rr(g,-W/2,-H/2,W,H,28);g.clip();g.fillStyle='#ff4d5e';g.fillRect(-W/2,-H/2,W,46);g.fillStyle='rgba(0,0,0,.28)';for(let x=-W/2-40+(a*30)%40;x<W/2+40;x+=40){g.beginPath();g.moveTo(x,-H/2);g.lineTo(x+20,-H/2);g.lineTo(x,-H/2+46);g.lineTo(x-20,-H/2+46);g.closePath();g.fill()}g.restore();
  g.fillStyle='#fff';g.font=FT(22,900);g.textAlign='center';g.textBaseline='middle';g.fillText('⚠ ВНИМАНИЕ',0,-H/2+24);
  let fs=52;g.font=FT(fs,900);const txt=String(v.title||'Осторожно!');let ls=wrapTxt(g,txt,W-70);while(ls.length*fs*1.15>H-110&&fs>22){fs-=4;g.font=FT(fs,900);ls=wrapTxt(g,txt,W-70)}
  g.save();g.shadowColor='#ff4d5e';g.shadowBlur=18;g.fillStyle='#fff';ls.forEach((l,i)=>g.fillText(l,0,28+(i-(ls.length-1)/2)*fs*1.15));g.restore();
  rr(g,-W/2,-H/2,W,H,28);g.strokeStyle=`rgba(255,77,94,${.5+.5*Math.sin(a*8)})`;g.lineWidth=5;g.stroke();g.restore()},
question:(g,W,H,a,v)=>{panel(g,W,H,28);g.save();g.globalAlpha*=.14;g.fillStyle=HI();g.font=FT(H*1.1,900);g.textAlign='center';g.textBaseline='middle';g.fillText('?',W*.28,0);g.restore();
  let fs=48;g.font=FT(fs,900);const txt=String(v.title||'А ты знал?');let ls=wrapTxt(g,txt,W-80);while(ls.length*fs*1.15>H-60&&fs>22){fs-=4;g.font=FT(fs,900);ls=wrapTxt(g,txt,W-80)}
  const b=(.9+.1*eo3(a/.4))*(1+.03*Math.sin(a*5));g.save();g.scale(b,b);g.fillStyle='#fff';ls.forEach((l,i)=>g.fillText(l,0,(i-(ls.length-1)/2)*fs*1.15));g.restore()},
ring:(g,W,H,a,v)=>{panel(g,W,H,28);const s=String(v.title||'73%').slice(0,8),num=parseFloat(s.replace(',','.'))||0,pct=Math.min(1,Math.max(0,num/100)),R=Math.min(H*.34,W*.2),cx=-W*.2,k=eo3(a/1.3);
  g.lineWidth=18;g.lineCap='round';g.strokeStyle='rgba(255,255,255,.1)';g.beginPath();arcSafe(g,cx,0,R,0,TAU);g.stroke();g.save();g.strokeStyle=HI();g.shadowColor=HI();g.shadowBlur=14;g.beginPath();arcSafe(g,cx,0,R,-Math.PI/2,-Math.PI/2+TAU*pct*k);g.stroke();g.restore();g.lineCap='butt';
  g.fillStyle='#fff';g.font=FT(R*.62,900);g.textAlign='center';g.textBaseline='middle';g.fillText(Math.round(num*k)+(/%/.test(s)?'%':''),cx,0);
  g.textAlign='left';g.fillStyle='#e6edf7';g.font=FT(32,800);wrapTxt(g,(v.items&&v.items[0])||'',W*.4).slice(0,3).forEach((l,i,arr)=>g.fillText(l,cx+R+36,(i-(arr.length-1)/2)*40))},
emoji:(g,W,H,a,v)=>{const e=Array.from(String(v.title||'🔥')).slice(0,3).join(''),u=eo3(a/.45),k=a<.45?.3+.9*u:1+.06*Math.sin(a*5),s=Math.min(H*.7,W*.38),ff='"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",system-ui,sans-serif';
  g.textAlign='center';g.textBaseline='middle';for(let i=0;i<9;i++){const p=(a*.6+i/9)%1;g.save();g.globalAlpha*=Math.sin(p*Math.PI)*.85;g.font=`${44+sr(i)*26}px ${ff}`;g.fillText(e.slice(0,2),(sr(i+1)-.5)*W*.95,H*.42-p*H*.95);g.restore()}
  g.save();g.scale(k,k);g.font=`${s}px ${ff}`;g.fillText(e,0,0);g.restore()}
};
const FX_ENTER={stat:'pop',bars:'slide-up',line:'slide-left',vs:'zoom',list:'slide-right',steps:'slide-up',quote:'blur',alert:'zoom',question:'pop',ring:'flip',emoji:'zoom'};
const SPAN={ui:2,list:2,steps:2,quote:2};
const UI_MIN_CYCLE=4.5; // минимальное время, чтобы UI-анимация успела пройти полный сценарий
function drawScene(g,w,h,v,P,age){const W=w*.86,H=v.kind==='ui'?h*.38:h*.3,cy=v.zone==='bottom'?h*.73:h*.27;
  g.translate(w/2+P.tx,cy+P.ty);g.scale(P.s*P.sx,P.s);g.save();g.textAlign='center';g.textBaseline='middle';
  if(v.kind==='ui')UI[v.name](g,W,H,age,v.title);else FX[v.name](g,W,H,age,v);g.restore()}

/* Звуковые эффекты: синтезируются на лету, без файлов */
const noiseBufs=new WeakMap();
function noiseBuf(ctx){let b=noiseBufs.get(ctx);if(!b){b=ctx.createBuffer(1,Math.floor(ctx.sampleRate*.6),ctx.sampleRate);const d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;noiseBufs.set(ctx,b)}return b}
function sfxPlay(ctx,dest,type,when){
  const out=[],gn=ctx.createGain(),V=.32;gn.connect(dest);
  const env=(at,peak,dur)=>{gn.gain.setValueAtTime(.0001,when);gn.gain.linearRampToValueAtTime(peak,when+at);gn.gain.exponentialRampToValueAtTime(.0005,when+dur)};
  if(type==='whoosh'||type==='swipe'){const n=ctx.createBufferSource();n.buffer=noiseBuf(ctx);const bp=ctx.createBiquadFilter();bp.type='bandpass';bp.Q.value=.8;
    bp.frequency.setValueAtTime(type==='swipe'?900:350,when);bp.frequency.exponentialRampToValueAtTime(type==='swipe'?6000:4200,when+.3);env(.07,V*(type==='swipe'?.7:1),.36);n.connect(bp);bp.connect(gn);n.start(when);n.stop(when+.4);out.push(n)}
  else if(type==='impact'){const o=ctx.createOscillator();o.type='sine';o.frequency.setValueAtTime(130,when);o.frequency.exponentialRampToValueAtTime(38,when+.35);env(.005,V*1.6,.5);o.connect(gn);o.start(when);o.stop(when+.55);out.push(o)}
  else if(type==='ding'){[880,1318].forEach((f,i)=>{const o=ctx.createOscillator(),g2=ctx.createGain();o.type='sine';o.frequency.value=f;g2.gain.setValueAtTime(.0001,when);g2.gain.linearRampToValueAtTime(V*(i?.4:.7),when+.01);g2.gain.exponentialRampToValueAtTime(.0005,when+.7);o.connect(g2);g2.connect(dest);o.start(when);o.stop(when+.75);out.push(o)})}
  else{const o=ctx.createOscillator();o.type='sine';o.frequency.setValueAtTime(760,when);o.frequency.exponentialRampToValueAtTime(300,when+.1);env(.004,V,.16);o.connect(gn);o.start(when);o.stop(when+.2);out.push(o)}
  return out}

const vc=$('vc'),vg=vc.getContext('2d',{alpha:false});
applyVideoRatio(CFG.ratio||'9:16');
$('videoRatio').value=CFG.ratio||'9:16';
$('videoSeconds').value=CFG.secs||45;
$('videoRatio').addEventListener('change',()=>{CFG.ratio=$('videoRatio').value;save();applyVideoRatio(CFG.ratio);drawVideo(pos,vg,1,1)});
$('videoSeconds').addEventListener('change',()=>{const n=Math.max(5,Math.min(3600,Math.round(Number($('videoSeconds').value)||45)));CFG.secs=String(n);$('videoSeconds').value=n;save()});
function curSeg(){let si=-1;S.segs.forEach((s,i)=>{if(pos>=s.start&&pos<s.start+s.dur+S.gap+.001)si=i});return si<0?(S.segs.length&&pos>=total?S.segs.length-1:0):si}
// Фон меняется только на границе реплик: номер фона зависит от номера реплики
function planBg(si){const scene=S.segs[si];if(scene&&Number.isInteger(scene.bgIndex)&&AVAILABLE_BG_INDICES.includes(scene.bgIndex))return scene.bgIndex;return AVAILABLE_BG_INDICES.includes(S.bg)?S.bg:firstAvailableBg()}
const seenErr=new Set();
function reportErr(e,what){console.error(what,e);const m='Ошибка отрисовки ('+what+'): '+(e&&e.message||e)+'. Продолжаю без этого элемента.';
  if(seenErr.has(m))return;seenErr.add(m);const el=$('err');el.textContent=m;el.style.display='block'}
function safe(g,K,fn,what,obj){   // изолируем сбой слоя: не очищаем холст, чтобы не было вспышки пустого кадра
  g.save();
  try{fn();return true}
  catch(e){reportErr(e,what);if(obj)obj.broken=true;return false}
  finally{g.restore()}}
window.addEventListener('error',e=>reportErr(e.error||e,'скрипт'));window.addEventListener('unhandledrejection',e=>reportErr(e.reason,'запрос'));
function drawVideo(T,g=vg,K=1,steps=1){   // g — холст, K — масштаб (для экспорта в 720p/1080p), steps — сколько раз «шагнуть» фон за кадр
  // Каждый кадр начинаем с чистого состояния Canvas: эффекты предыдущего слоя не протекают в следующий.
  g.globalAlpha=1;g.globalCompositeOperation='source-over';g.filter='none';g.shadowBlur=0;g.setLineDash([]);g.lineDashOffset=0;
  const si=curSeg(),sg=S.segs[si],b=planBg(Math.max(0,si));
  if(!vidInst||b!==curBg){curBg=b;vidInst=BACKGROUNDS[b].create(VWd,VHt)}
  g.setTransform(K,0,0,K,0,0);g.globalAlpha=1;g.shadowBlur=0;
  const age0=sg?Math.max(0,pos-sg.start):9,punch=CFG.punch!=='0'?1+.045*Math.max(0,1-age0/.2):1;   // «удар» зумом в начале каждой фразы
  g.translate(VWd/2,VHt/2);g.scale(punch,punch);g.translate(-VWd/2,-VHt/2);
  safe(g,K,()=>{for(let k=0;k<steps;k++)vidInst.draw(g,T+k/60,VWd,VHt)},'фон «'+BACKGROUNDS[curBg].name+'»');
  g.shadowBlur=0;g.globalAlpha=1;
  const personVisual=S.peopleVisuals.find(item=>pos>=item.startAt&&pos<=item.endAt);
  const activeScene=S.segs.find(item=>{const scene=item.vis;if(!scene||(scene.kind!=='ui'&&scene.kind!=='fx')||scene.si!==S.segs.indexOf(item))return false;return pos>=S.segs[scene.si].start&&pos<=scene.endAt});
  const v=visualAssetsReady?(personVisual||(activeScene&&activeScene.vis)||(sg&&sg.vis)):null,full=v&&v.mode==='full'&&v.kind==='media';
  if(!full&&+CFG.dim>0){g.fillStyle='rgba(0,0,0,'+(CFG.dim/100)+')';g.fillRect(0,0,VWd,VHt)}   // затемнение фона для читаемости текста
  S.media.forEach(m=>{if(m.type==='video'&&(!v||v.m!==m)&&!m.el.paused)m.el.pause()});
  if(v&&!v.broken)safe(g,K,()=>drawVisual(g,VWd,VHt,v,pos),'элемент «'+(v.name||v.kind)+'»',v);
  if(sg&&sg.icon&&ICON_MAP[sg.icon]&&v&&v.kind!=='icon'){
    const manualIcon={kind:'icon',name:sg.icon,mode:'card',enter:LOGO_ENTER[(si+3)%LOGO_ENTER.length],si,ei:si,zone:sg.iconPosition||'top',scale:Math.max(.5,Math.min(1.8,Number(sg.iconScale)||1)),editorX:Number(sg.iconX)||0,editorY:Number(sg.iconY)||0,editorScale:Number(sg.iconEditorScale)||1};
    safe(g,K,()=>drawVisual(g,VWd,VHt,manualIcon,pos),'иконка сцены');
  }
  if(sg&&sg.chunks&&sg.chunks.length&&pos>=sg.start-.001){
    const p=Math.min(.9999,Math.max(0,(pos-sg.start)/sg.dur)),ci=Math.max(0,sg.chunks.findIndex(c=>p<c.t1)),ch=sg.chunks[ci];
    const reservedZone=sg.icon?(sg.iconPosition==='bottom'?'bottom':'top'):v&&v.zone;
    const subtitleZone=reservedZone?(reservedZone==='top'?'bottom':'top'):null;
    safe(g,K,()=>drawChunk(g,VWd,VHt,ch,sg.g0+ci,Math.max(0,(p-ch.t0)*sg.dur),p,(ch.t1-ch.t0)*sg.dur,subtitleZone,sg.textAnim),'субтитры')}
  if(g===vg){$('tm').textContent=fmt(pos)+' / '+fmt(total);document.querySelectorAll('#timeline .clip-block').forEach((el,i)=>el.classList.toggle('is-active',i===si))}}

/* Выбор и удаление фонов: единый список скрытых элементов с Библиотекой. */
function selectBg(i){if(!AVAILABLE_BG_INDICES.includes(i))i=firstAvailableBg();S.bg=i;curBg=-1;
  document.querySelectorAll('#grid .card').forEach((c)=>c.classList.toggle('sel',Number(c.dataset.bgIndex)===i));
  if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave()}


/* Gemini через Worker */
async function api(path,body,options={}){
  let r;try{r=await fetch(API+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:options.signal})}
  catch(e){throw new Error(e&&e.name==='AbortError'?'Воркер не ответил вовремя.': 'Воркер недоступен (сеть или CORS). Проверь, что worker.js задеплоен по этому адресу.')}
  let d;try{d=await r.json()}catch(e){throw new Error('Воркер вернул не JSON (код '+r.status+'). Нужен код из worker.js.')}
  if(!r.ok||d.error)throw new Error((d.error||'Ошибка запроса')+' (HTTP '+r.status+')');return d}

/* ── Подбор визуальных элементов по тексту: работает без запросов к Gemini (запасной вариант и режим «без квоты») ── */
const LV={
 ui:[['crypto',/биткоин|bitcoin|btc|крипт|бирж|трейд|токен|эфир|блокчейн|майнинг|акци[ийя]/i],['terminal',/терминал|консол|деплой|linux|bash|npm|командн[аоуы]/i],
  ['code',/(^|[^а-яё])код([^а-яё]|$)|программ|разработ|python|скрипт|алгоритм|(^|[^а-яё])баг|github/i],['ai',/нейросет|искусственн|chatgpt|gpt|gemini|claude|ассистент|(^|[^а-яё])ии([^а-яё]|$)|чат-бот/i],
  ['search',/поиск|гугл|google|яндекс|найти|найд[её]шь/i],['dashboard',/аналитик|статистик|метрик|показател|отч[её]т|kpi/i],['bank',/банк|платеж|платёж|перевод|кредит|вклад|сбер|тинькофф|зарплат|банковск/i],
  ['prompt',/промпт|prompt/i],['feed',/тикток|tiktok|reels|рилс|shorts|соцсет|инстаграм|instagram|подписчик|лайк|ютуб|youtube|блогер/i],['editor',/монтаж|редактор|ролик|клип/i]],
 alert:[[/взлом|хакер/i,'Это взлом!'],[/мошенн|обман|скам/i,'Это обман!'],[/утечк|слив/i,'Данные утекают!'],[/опасн|угроз|вирус|фишинг/i,'Опасность!'],[/осторожн|внимани/i,'Будь осторожен!'],[/риск|штраф|блокиров/i,'Это риск!']],
 emoji:[[/деньг|доход|заработ|прибыл/i,'💰'],[/шок|невероят|удивит|внезапн/i,'😱'],[/огонь|горяч|взрыв|вирусн/i,'🔥'],[/успех|побед|лучш|топ/i,'🏆'],[/быстр|скорост|мгновенн/i,'⚡'],[/идея|придум|секрет/i,'💡'],[/ошибк|провал|потер/i,'❌'],[/защит|безопасн/i,'🛡️'],[/люд|друз|семь/i,'👥']],
 icon:[[/впн|vpn|анонимн|приватн/i,'lock-keyhole'],[/безопасн|защит|надёжн|надежн/i,'shield-check'],[/интернет|сайт|сет[ьи]|онлайн/i,'globe'],[/wi-?fi|вайфай|роутер/i,'wifi'],[/политик|власт|депутат|государств|правительств/i,'landmark'],
  [/выбор|голосован/i,'vote'],[/закон|суд|прав[оа]/i,'gavel'],[/нейросет|искусственн/i,'brain-circuit'],[/технолог|гаджет|процессор|чип/i,'cpu'],[/взлом|угроз|вирус/i,'bug'],[/биткоин|крипт|bitcoin/i,'bitcoin'],
  [/данные|сервер|хранил/i,'server'],[/спутник|космос/i,'satellite'],[/ракет|запуск/i,'rocket'],[/пароль|ключ|шифр/i,'key-round'],[/слежк|наблюд|камер/i,'eye'],[/новост|сми/i,'newspaper'],[/почт|письм/i,'mail'],[/смартфон|телефон/i,'smartphone'],[/идея/i,'lightbulb'],[/общество|граждан/i,'users']]};
function localVisuals(segs){
  const n=segs.length,items=[],occ=new Set(),num=x=>parseFloat(String(x).replace(/\s/g,'').replace(',','.')),
    label=(t,m)=>t.replace(m,'').replace(/\s+/g,' ').replace(/^[\s,.:;!—-]+|[\s,.:;!—-]+$/g,'').slice(0,60),cap=x=>x.charAt(0).toUpperCase()+x.slice(1);
  const build=(t,prev)=>{const c=[];let m;
    if(m=t.match(/с\s+(\d[\d\s.,]*)\s*([^\s\d]{0,10}\s+)?до\s+(\d[\d\s.,]*)/i)){const a=num(m[1]),b=num(m[3]);if(isFinite(a)&&isFinite(b)&&a!==b)c.push(['bars',{fx:'bars',fxTitle:'Динамика',fxItems:['Было','Стало'],fxValues:[a,b]}])}
    if(m=t.match(/(\d[\d\s]*[.,]?\d*)\s?(%|процент\w*)/i)){const v=m[1].replace(/\s+$/,'');const kind=prev==='stat'?'ring':'stat';c.push([kind,{fx:kind,fxTitle:v+'%',fxItems:[label(t,m[0])]}])}
    else if(m=t.match(/(\d[\d\s]*[.,]?\d*)\s?(млрд|млн|тыс\.?|тысяч\w*|₽|руб\w*|\$|долл\w*|евро|€)/i)){const u=m[2].toLowerCase(),sfx=u==='млрд'||u==='млн'?u:/тыс/.test(u)?'тыс.':/руб|₽/.test(u)?'₽':/долл|\$/.test(u)?'$':'€';c.push(['stat',{fx:'stat',fxTitle:(m[1].trim()+' '+sfx).slice(0,14),fxItems:[label(t,m[0])]}])}
    else if(m=t.match(/в\s+(\d+)\s+раз/i))c.push(['stat',{fx:'stat',fxTitle:'×'+m[1],fxItems:[label(t,m[0])]}]);
    for(const [re,title] of LV.alert)if(re.test(t)){c.push(['alert',{fx:'alert',fxTitle:title}]);break}
    for(const [name,re] of LV.ui)if(re.test(t)){const ttl={crypto:/эфир/i.test(t)&&!/биткоин|bitcoin|btc/i.test(t)?'ETH / USDT':'BTC / USDT',terminal:'npm run dev',code:'app.js',ai:'Объясни простыми словами',search:'как это работает',prompt:'Напиши пост про привычки'}[name]||'';c.push(['ui',{ui:name,fxTitle:ttl}]);break}
    if(m=t.match(/([^,.!?:]{2,40}?)\s+(?:или|против|vs)\s+([^,.!?]{2,40})/i)){const L=m[1].trim().split(/\s+/).slice(-3).join(' '),R=m[2].trim().split(/\s+/).slice(0,3).join(' ');if(L&&R)c.push(['vs',{fx:'vs',fxItems:[cap(L),cap(R)]}])}
    if(m=t.match(/:\s*([^:]+)$/)){const parts=m[1].split(/,|;| и /).map(x=>x.trim().replace(/[.!?]+$/,'')).filter(x=>x&&x.split(/\s+/).length<=5);if(parts.length>=3)c.push(['list',{fx:'list',fxItems:parts.slice(0,4)}])}
    if(m=t.match(/[«"“](.{8,120}?)[»"”]/))c.push(['quote',{fx:'quote',fxTitle:m[1],fxItems:['']}]);
    if(/\?\s*$/.test(t.trim()))c.push(['question',{fx:'question',fxTitle:t.trim().slice(0,70)}]);
    return c};
  const filler=(t,k)=>{for(const [re,name] of LV.icon)if(re.test(t)&&ICON_MAP[name]&&!isLibraryItemHidden('icon:'+name))return{icon:name};
    for(const [re,e] of LV.emoji)if(re.test(t))return{fx:'emoji',fxTitle:e};return {fx:'emoji',fxTitle:['🔥','💡','👀','⚡'][k%4]}};
  const free=i=>i>=0&&i<n&&!segs[i].ad&&!(segs[i].brands&&segs[i].brands.length);
  let last=-9,lastKind='';
  segs.forEach((s,i)=>{if(!free(i)||occ.has(i))return;const t=String(s.text||''),c=build(t,lastKind);
    if(i===0){const h=c.find(x=>x[0]==='alert'||x[0]==='question');if(h){items.push({i,...h[1]});occ.add(i);last=i;lastKind=h[0]}return}
    if(i-last<2)return;const pick=c.find(x=>x[0]!==lastKind);if(!pick)return;
    items.push({i,...pick[1]});occ.add(i);last=i;lastKind=pick[0];if(pick[0]==='ui'&&free(i+1)){occ.add(i+1);last=i+1}});
  // добивка: если визуалов мало, добавляем иконки и эмодзи в свободные места (не подряд)
  let k=0;if(items.length<Math.ceil(n*.35))for(let i=1;i<n;i++){if(!free(i)||occ.has(i)||occ.has(i-1)||occ.has(i+1))continue;items.push({i,...filler(String(segs[i].text||''),k++)});occ.add(i);if(items.length>=Math.ceil(n*.45))break}
  return items}
function setVisNote(msg){const e=$('vnote');if(e)e.textContent=msg}
function applyVisuals(items){
  S.segs.forEach(s=>{s.icon='';s.ui='';s.fx='';s.fxTitle='';s.fxItems=[];s.fxValues=[]});
  items.forEach(it=>{const s=S.segs[it.i];if(!s)return;s.icon=ICON_MAP[it.icon]&&!isLibraryItemHidden('icon:'+it.icon)?it.icon:'';s.ui=UI[it.ui]&&!isLibraryItemHidden('ui:'+it.ui)?it.ui:'';s.fx=FX[it.fx]&&!isLibraryItemHidden('fx:'+it.fx)?it.fx:'';s.fxTitle=String(it.fxTitle||'').slice(0,140);
    s.fxItems=(Array.isArray(it.fxItems)?it.fxItems:[]).map(x=>String(x).slice(0,60)).slice(0,5);s.fxValues=(Array.isArray(it.fxValues)?it.fxValues:[]).map(Number).filter(isFinite).slice(0,10)})}
$('vbtn').onclick=async()=>{const b=$('vbtn');b.disabled=true;b.textContent='Подбираю…';showErr('');$('vnote').textContent='';
  try{const d=await api('/visuals',{segments:S.segs.map(s=>({text:s.text,ad:!!s.ad,brands:(s.brands||[]).map(x=>x.name)})),icons:CFG.icons==='0'?[]:availableIcons()});
    applyVisuals(d.items||[]);updateChips();compute();$('vnote').textContent='Визуальные элементы подобраны заново.'}
  catch(e){applyVisuals(localVisuals(S.segs));updateChips();compute();setVisNote('Нейросеть недоступна ('+(/429|квот/i.test(e.message)?'лимит ключа Gemini':'ошибка запроса')+'), поэтому визуальные элементы подобраны по тексту.')}
  b.disabled=false;b.textContent='Подобрать нейросетью'};
$('vbtn2').onclick=()=>{applyVisuals(localVisuals(S.segs));updateChips();compute();setVisNote('Визуальные элементы подобраны по тексту, без запросов к нейросети.')};
const adPanel=$('adBox');
const syncAdPanel=()=>{
  const open=$('adOn').checked;
  adPanel.hidden=false;
  adPanel.classList.toggle('is-open',open);
  adPanel.inert=!open;
  adPanel.setAttribute('aria-hidden',String(!open));
};
$('adOn').addEventListener('change',syncAdPanel);
syncAdPanel();
$('adLogo').onchange=async e=>{S.adImg=null;const f=e.target.files[0];if(!f)return;
  if(window.ClipzyIdeas)window.ClipzyIdeas.saveUpload(f,{description:'Логотип рекламы'}).catch(err=>console.warn('Не удалось сохранить логотип в «Идеи»:',err));
  const img=new Image();img.src=URL.createObjectURL(f);
  try{await img.decode();S.adImg=img}catch(err){showErr('Не удалось открыть логотип. Попробуй PNG или JPG.')}};
$('gen').onclick=async()=>{
  const prompt=$('prompt').value.trim();if(!prompt){showErr('Напиши, о чём должно быть видео.');return}
  showErr('');pause();
  let ad=null;if($('adOn').checked){ad={name:$('adName').value.trim(),idea:$('adIdea').value.trim(),link:$('adLink').value.trim()};
    if(!ad.name||!ad.idea){showErr('Для рекламы заполни название и идею.');return}}
  S.promptGuides=parsePromptGuides(prompt);renderPromptGuides(S.promptGuides,false);
  const b=$('gen');b.disabled=true;b.textContent='Пишу сценарий…';
  try{
    const d=await api('/script',{prompt:buildPromptForApi(prompt,S.promptGuides),tone:CFG.tone,seconds:+CFG.secs,ratio:CFG.ratio||'9:16',bgs:AVAILABLE_BG_INDICES.map(i=>BACKGROUNDS[i].name),ad,icons:CFG.icons==='0'?[]:availableIcons(),visuals:CFG.fx!=='0'&&CFG.vis!=='local'});
    Object.keys(S.people).forEach(key=>{if(S.people[key]&&['fail','not_person'].includes(S.people[key].state))delete S.people[key]});
    S.ad=ad?{...ad,img:S.adImg||null}:null;
    S.segs=d.segments.map(s=>({text:String(s.text).trim(),rate:1,buf:null,ad:!!(ad&&s.ad),icon:ICON_MAP[s.icon]&&!isLibraryItemHidden('icon:'+s.icon)?s.icon:'',ui:UI[s.ui]&&!isLibraryItemHidden('ui:'+s.ui)?s.ui:'',fx:FX[s.fx]&&!isLibraryItemHidden('fx:'+s.fx)?s.fx:'',fxTitle:String(s.fxTitle||'').slice(0,140),fxItems:(Array.isArray(s.fxItems)?s.fxItems:[]).map(x=>String(x).slice(0,60)).slice(0,5),fxValues:(Array.isArray(s.fxValues)?s.fxValues:[]).map(Number).filter(isFinite).slice(0,10),brands:segmentBrands(s.brands,s.text),people:segmentPeople(s.people,s.text)}));
    S.promptGuides.filter(guide=>guide.type==='brand').forEach((guide,index)=>{
      const targetIndex=findPromptGuideSegment(guide,S.segs,index),target=S.segs[targetIndex];
      if(target)target.brands=segmentBrands([...(target.brands||[]),guide.brand],target.text);
    });
    S.place=[];S.hasTTS=false;S.title=d.title||'';animSeq.length=0;
    $('vtitle').textContent=S.title;$('result').hidden=false;
    const bi=AVAILABLE_BG_INDICES.find(i=>BACKGROUNDS[i].name===d.background);selectBg(bi!==undefined?bi:S.bg);
    pos=0;renderSegs();visualAssetsReady=false;
    if(window.ClipzyIdeas){try{await window.ClipzyIdeas.startProject(prompt)}catch(storageError){console.warn('Сценарий создан, но не сохранён в папку «Идеи»:',storageError)}}
    $('result').scrollIntoView({behavior:'smooth'});assetLoadPromise=Promise.allSettled([loadLogos(),loadPeople()]);
    await Promise.all([assetLoadPromise,placeMedia()]);compute();visualAssetsReady=true;
    if(CFG.fx!=='0'){const none=!S.segs.some(s=>s.ui||s.fx||s.icon);
      if(CFG.vis==='local'||d.visualsError||none){applyVisuals(localVisuals(S.segs));updateChips();compute();
        setVisNote(CFG.vis==='local'?'Визуальные элементы подобраны по тексту, без запроса к нейросети.':'Нейросеть не успела подобрать визуальные элементы ('+(/429|квот/i.test(d.visualsError||'')?'лимит ключа Gemini':'ошибка запроса')+'), поэтому я подобрал их по тексту. Кнопка «Подобрать нейросетью» повторит попытку.')}
      else setVisNote('')}
  }catch(e){showErr('Не удалось создать сценарий: '+e.message)}
  b.disabled=false;b.textContent='Создать сценарий'};


/* AI-редактирование уже созданного видео */
$('aiEditApply').onclick=async()=>{
  const instruction=$('aiEditPrompt').value.trim();
  if(!instruction){$('aiEditNote').textContent='Сначала опиши, что нужно изменить.';return}
  if(!S.segs.length)return;
  const btn=$('aiEditApply'),note=$('aiEditNote');
  btn.disabled=true;btn.textContent='Вношу правки…';note.textContent='Нейросеть редактирует сценарий. Текущая версия останется, если запрос завершится ошибкой.';
  pause();
  const previous=S.segs.map(sg=>({text:sg.text,rate:sg.rate,buf:sg.buf}));
  const context=S.segs.map((sg,i)=>({
    n:i+1,text:sg.text,ad:!!sg.ad,ui:sg.ui||'',fx:sg.fx||'',
    fxTitle:sg.fxTitle||'',fxItems:sg.fxItems||[],fxValues:sg.fxValues||[],
    icon:sg.icon||'',brands:(sg.brands||[]),people:(sg.people||[])
  }));
  const request=[
    'Ты редактируешь уже существующий сценарий короткого видео по просьбе пользователя.',
    'Верни полностью обновлённый сценарий в том же JSON-формате, что и при создании: title, background, segments.',
    'Сохрани всё, что пользователь не просил менять. Внеси все перечисленные правки, не ограничивайся советами.',
    'Не добавляй пояснений вне JSON. Сохраняй факты и смысл исходного материала, не выдумывай факты.',
    'Текущая версия сценария: '+JSON.stringify({title:S.title,segments:context}),
    'Новые правки пользователя: '+instruction
  ].join('\n\n');
  try{
    const d=await api('/script',{
      prompt:request,tone:CFG.tone,seconds:+CFG.secs,ratio:CFG.ratio||'9:16',
      bgs:AVAILABLE_BG_INDICES.map(i=>BACKGROUNDS[i].name),
      ad:S.ad?{name:S.ad.name,idea:S.ad.idea,link:S.ad.link}:null,
      icons:CFG.icons==='0'?[]:availableIcons(),
      visuals:CFG.fx!=='0'&&CFG.vis!=='local'
    });
    if(!Array.isArray(d.segments)||!d.segments.length)throw new Error('Нейросеть не вернула обновлённые реплики.');
    const next=d.segments.map((x,i)=>{
      const text=String(x.text||'').trim();
      const old=previous.find(v=>v.text.trim()===text);
      return {text,rate:old?old.rate:1,buf:old?old.buf:null,
        ad:!!(S.ad&&x.ad),icon:ICON_MAP[x.icon]?x.icon:'',
        ui:UI[x.ui]?x.ui:'',fx:FX[x.fx]?x.fx:'',
        fxTitle:String(x.fxTitle||'').slice(0,140),
        fxItems:(Array.isArray(x.fxItems)?x.fxItems:[]).map(v=>String(v).slice(0,60)).slice(0,5),
        fxValues:(Array.isArray(x.fxValues)?x.fxValues:[]).map(Number).filter(Number.isFinite).slice(0,10),
        brands:segmentBrands(x.brands,text),people:segmentPeople(x.people,text)};
    });
    S.segs=next;S.title=String(d.title||S.title);S.place=[];S.hasTTS=next.some(x=>!!x.buf);
    animSeq.length=0;$('vtitle').textContent=S.title;
    const bi=AVAILABLE_BG_INDICES.find(i=>BACKGROUNDS[i].name===d.background);
    if(bi!==undefined)selectBg(bi);
    renderSegs();pos=0;
    visualAssetsReady=false;assetLoadPromise=Promise.allSettled([loadLogos(),loadPeople()]);
    await assetLoadPromise;compute();visualAssetsReady=true;
    if(CFG.fx!=='0'&&(CFG.vis==='local'||d.visualsError||!next.some(x=>x.ui||x.fx||x.icon))){
      applyVisuals(localVisuals(S.segs));updateChips();compute();
    }else{updateChips();compute()}
    placeMedia();
    if(window.ClipzyIdeas)window.ClipzyIdeas.scheduleSave();
    note.textContent='Правки применены. Изменённые реплики нужно озвучить заново; неизменённые сохранили прежнюю озвучку.';
    $('aiEditPrompt').value='';
  }catch(e){note.textContent='Не удалось применить правки: '+e.message}
  finally{btn.disabled=false;btn.textContent='Применить правки'}
};

/* Озвучка: длинный текст делится на допустимые для Gemini фрагменты, затем режется по паузам */
function decodePCM(b64){
  const bin=atob(b64),n=bin.length>>1,f=new Float32Array(n);
  for(let i=0;i<n;i++){let v=bin.charCodeAt(2*i)|(bin.charCodeAt(2*i+1)<<8);if(v>=32768)v-=65536;f[i]=v/32768}
  return f}
function splitTTSChunks(text,maxLength=6000){
  const chunks=[];let rest=String(text||'').trim();
  while(rest.length>maxLength){
    let cut=Math.max(rest.lastIndexOf('\n',maxLength),rest.lastIndexOf(' ',maxLength));
    if(cut<maxLength*.6)cut=maxLength;
    chunks.push(rest.slice(0,cut).trim());rest=rest.slice(cut).trim();
  }
  if(rest)chunks.push(rest);
  return chunks;
}
async function synthesizeSpeech(text,voice,onProgress){
  const chunks=splitTTSChunks(text),audio=[];
  for(let i=0;i<chunks.length;i++){
    const d=await api('/tts',{text:chunks[i],voice});
    audio.push(decodePCM(d.pcm));
    if(onProgress)onProgress(i+1,chunks.length);
  }
  const length=audio.reduce((sum,part)=>sum+part.length,0),joined=new Float32Array(length);
  let offset=0;for(const part of audio){joined.set(part,offset);offset+=part.length}
  return joined;
}
function splitSpeech(f,segs){
  const W=240,n=Math.floor(f.length/W),E=new Float32Array(n);
  for(let j=0;j<n;j++){let q=0;for(let k=j*W;k<(j+1)*W;k++)q+=f[k]*f[k];E[j]=Math.sqrt(q/W)}
  const sorted=Array.from(E).sort((x,y)=>x-y),th=Math.max(.01,(sorted[Math.floor(n*.9)]||.1)*.06);
  let first=0;while(first<n&&E[first]<th)first++;let last=n-1;while(last>first&&E[last]<th)last--;
  const span=Math.max(1,last-first),N=segs.length;
  const C=[];for(let j=first;j<=last;){if(E[j]<th){let k=j;while(k<=last&&E[k]<th)k++;if(k-j>=3)C.push({c:(j+k)/2,L:k-j});j=k}else j++}
  const wts=segs.map(x=>x.text.length+8),tot=wts.reduce((x,y)=>x+y,0),exp=[];let cum=0;
  for(let i=0;i<N-1;i++){cum+=wts[i];exp.push(first+cum/tot*span)}
  let cuts=null,approx=false;
  if(N===1)cuts=[];
  else if(C.length>=N-1){   // выбираем N-1 пауз по порядку: длиннее и ближе к ожидаемой позиции — лучше
    const M=C.length,sc=(k,i)=>Math.min(C[i].L,50)/50-3*Math.abs(C[i].c-exp[k])/span;
    const dp=Array.from({length:N-1},()=>new Float64Array(M).fill(-1e9)),bk=Array.from({length:N-1},()=>new Int16Array(M).fill(-1));
    for(let i=0;i<M;i++)dp[0][i]=sc(0,i);
    for(let k=1;k<N-1;k++){let best=-1e9,bi=-1;
      for(let i=0;i<M;i++){if(i>0&&dp[k-1][i-1]>best){best=dp[k-1][i-1];bi=i-1}if(bi>=0){dp[k][i]=best+sc(k,i);bk[k][i]=bi}}}
    let bi=-1,bv=-1e8;for(let i=0;i<M;i++)if(dp[N-2][i]>bv){bv=dp[N-2][i];bi=i}
    if(bi>=0){cuts=[];for(let k=N-2;k>=0;k--){cuts[k]=C[bi].c;bi=bk[k][bi]}}
  }
  if(!cuts){approx=true;cuts=exp.map(p=>{let bj=Math.round(p),bv=1e9;const r=Math.max(2,Math.round(span*.03));
    for(let j=Math.max(first,Math.round(p)-r);j<=Math.min(last,Math.round(p)+r);j++)if(E[j]<bv){bv=E[j];bj=j}return bj})}
  segs.forEach((sg,i)=>{
    let a=i===0?first:Math.round(cuts[i-1]),b=i===N-1?last+1:Math.round(cuts[i]);
    while(a<b-1&&E[a]<th)a++;while(b>a+1&&E[b-1]<th)b--;       // обрезаем тишину и шум по краям
    sg.a=Math.max(0,a*W-480);sg.b=Math.min(f.length,b*W+720)});
  return {approx}}
function makeSlice(sg){
  const o=S.pcm.slice(sg.a,sg.b),L=o.length,fi=Math.min(120,L>>2),fo=Math.min(960,L>>1);   // плавное начало и конец без щелчков и шипения
  for(let i=0;i<fi;i++)o[i]*=.5-.5*Math.cos(Math.PI*i/fi);
  for(let i=0;i<fo;i++)o[L-1-i]*=.5-.5*Math.cos(Math.PI*i/fo);
  const buf=getAC().createBuffer(1,L,24000);buf.copyToChannel(o,0);sg.buf=buf}
function shiftBoundary(i,d){   // сдвиг границы между репликой i и следующей
  const sg=S.segs[i],nx=S.segs[i+1];if(!S.pcm||!sg||!sg.buf)return;
  if(nx&&nx.buf){if(nx.a+d>=nx.b-2400||sg.b+d<=sg.a+2400)return;nx.a+=d;sg.b+=d;makeSlice(nx)}
  else{if(sg.b+d<=sg.a+2400||sg.b+d>S.pcm.length)return;sg.b+=d}
  makeSlice(sg);compute()}

$('tts').onclick=async()=>{
  showErr('');pause();getAC();const b=$('tts'),bar=$('ttsBar');
  if(S.segs.some(s=>!s.text.trim())){S.segs=S.segs.filter(s=>s.text.trim());renderSegs()}
  const segs=S.segs;if(!segs.length){showErr('Нет текста для озвучки.');return}
  b.disabled=true;b.textContent='Озвучиваю весь сценарий…';bar.style.display='block';bar.firstChild.style.width='70%';
  try{
    const text=segs.map(x=>{const t=x.text.trim();return /[.!?…]$/.test(t)?t:t+'.'}).join('\n\n');
    S.pcm=await synthesizeSpeech(text,CFG.voice,(done,total)=>{bar.firstChild.style.width=(70+done/total*25)+'%';b.textContent=total>1?'Озвучиваю фрагмент '+done+' из '+total+'…':'Озвучиваю весь сценарий…'});S.hasTTS=true;
    const r=splitSpeech(S.pcm,segs);segs.forEach(makeSlice);compute();
    $('ttsNote').textContent=r.approx
      ?'Озвучено одним запросом. Паузы между фразами в записи неочевидны, поэтому границы поставлены приблизительно. Проверь на слух и подвинь кнопками ‹ › у реплики, если слова ушли в соседнюю.'
      :'Весь сценарий озвучен одним запросом, границы фраз найдены по паузам. Если какое-то слово ушло в соседнюю реплику, подвинь границу кнопками ‹ › у реплики.';
  }catch(e){showErr('Ошибка озвучки: '+e.message)}
  b.disabled=false;b.textContent='Озвучить весь сценарий';setTimeout(()=>{bar.style.display='none';bar.firstChild.style.width='0'},600);compute()};

/* Запасной экспорт: запись холста и звука в реальном времени (может подтормаживать) */
async function waitForVisualAssets(){
  const pending=assetLoadPromise;
  if(pending)await pending;
  compute();
}
async function exportRealtime(){
  showErr('');if(!total){showErr('Сначала создай сценарий.');return}
  if(!S.segs.some(s=>s.buf)&&!confirm('Озвучки нет, видео будет без звука. Продолжить?'))return;
  if(!window.MediaRecorder){showErr('Этот браузер не умеет записывать видео. Открой Clipzy в Chrome или Safari.');return}
  $('expNote').textContent='Загружаю фотографии и логотипы для видео…';
  await waitForVisualAssets();
  const want=$('fmt').value;
  const cand={mp4:['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4'],webm:['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm']};
  let mime=cand[want].find(m=>MediaRecorder.isTypeSupported(m));
  $('expNote').textContent='Видео записывается в реальном времени, не сворачивай вкладку, пока идёт запись.';
  if(!mime&&want==='mp4'){mime=cand.webm.find(m=>MediaRecorder.isTypeSupported(m));if(mime)$('expNote').textContent='Браузер не умеет писать MP4, сохраняю WebM. В свежих Chrome и Safari MP4 доступен.'}
  if(!mime){showErr('Не нашёл поддерживаемый формат записи.');return}
  pause();getAC();pos=0;exporting=true;$('exp').disabled=true;$('exp').textContent='Запись…';$('expBar').style.display='block';
  const dest=AC.createMediaStreamDestination(),stream=vc.captureStream(30);dest.stream.getAudioTracks().forEach(t=>stream.addTrack(t));
  const rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:6e6}),chunks=[];
  rec.ondataavailable=e=>e.data.size&&chunks.push(e.data);
  rec.onstop=()=>{const ext=mime.startsWith('video/mp4')?'mp4':'webm',url=URL.createObjectURL(new Blob(chunks,{type:mime})),a=document.createElement('a');
    a.href=url;a.download=(S.title||'clipzy').replace(/[^\p{L}\p{N}]+/gu,'_').slice(0,40)+'.'+ext;document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),10000);exporting=false;pause();pos=0;$('exp').disabled=false;$('exp').textContent='Скачать видео';$('expBar').style.display='none'};
  const b=startAudio(dest,0);t0=b;playing=true;rec.start(250);
  const end=()=>{if(pos>=total+.4){rec.stop();return}$('expBar').firstChild.style.width=Math.min(100,pos/total*100)+'%';requestAnimationFrame(end)};end()}
/* Основной экспорт: кадры рисуются по одному (ровно 30 к/с) и кодируются в MP4 или WebM, звук сводится отдельно.
   Скорость устройства не влияет на плавность и синхронизацию, в отличие от записи в реальном времени. */
let MB=null;
async function loadMB(){
  if(MB)return MB;
  for(const u of ['https://cdn.jsdelivr.net/npm/mediabunny@1.66.5/dist/bundles/mediabunny.min.mjs','https://unpkg.com/mediabunny@1.66.5/dist/bundles/mediabunny.min.mjs']){
    try{MB=await import(u);return MB}catch(e){}}
  return null}
async function renderAudio(){
  const sr=48000,oc=new OfflineAudioContext(2,Math.ceil((total+.6)*sr),sr);
  const lp=oc.createBiquadFilter();lp.type='lowpass';lp.frequency.value=9500;lp.Q.value=.7;lp.connect(oc.destination);
  S.segs.forEach(sg=>{if(!sg.buf)return;const src=oc.createBufferSource();src.buffer=sg.buf;src.playbackRate.value=sg.rate*S.speed;src.connect(lp);src.start(sg.start)});
  if(CFG.sfx!=='0')S.sfx.forEach(e=>sfxPlay(oc,oc.destination,e.type,e.t));
  return oc.startRendering()}
const seekVideo=(el,t)=>new Promise(res=>{if(Math.abs(el.currentTime-t)<.012)return res();
  const done=()=>{el.removeEventListener('seeked',done);res()};el.addEventListener('seeked',done);el.currentTime=t;setTimeout(done,900)});
$('exp').onclick=async()=>{
  showErr('');if(!total){showErr('Сначала создай сценарий.');return}
  const hasVoice=S.segs.some(s=>s.buf),hasAudio=hasVoice||(CFG.sfx!=='0'&&S.sfx.length>0);
  if(!hasVoice&&!confirm('Озвучки нет, голоса в видео не будет. Продолжить?'))return;
  const btn=$('exp'),bar=$('expBar').firstChild,note=$('expNote');
  btn.disabled=true;btn.textContent='Подготовка…';
  note.textContent='Загружаю фотографии и логотипы перед экспортом…';
  await waitForVisualAssets();
  const mb=await loadMB();
  if(!mb||!window.VideoEncoder||!window.AudioEncoder||!window.OfflineAudioContext){
    btn.disabled=false;btn.textContent='Скачать видео';
    note.textContent='Точный покадровый рендер недоступен (нужен свежий Chrome, Edge или Safari и доступ к cdn.jsdelivr.net). Запись идёт в реальном времени, поэтому видео может подтормаживать.';
    return exportRealtime()}
  const K={540:1,720:4/3,1080:2}[$('qual').value]||4/3,W=Math.round(VWd*K),H=Math.round(VHt*K),FPS=30,vbr=K>=2?12e6:K>1?8e6:5e6,abr=160000;
  const fo=$('fmt').value==='webm'?new mb.WebMOutputFormat():new mb.Mp4OutputFormat();
  const vcodec=await mb.getFirstEncodableVideoCodec(fo.getSupportedVideoCodecs(),{width:W,height:H,bitrate:vbr});
  const acodec=hasAudio?await mb.getFirstEncodableAudioCodec(fo.getSupportedAudioCodecs(),{numberOfChannels:2,sampleRate:48000,bitrate:abr}):null;
  if(!vcodec||(hasAudio&&!acodec)){btn.disabled=false;btn.textContent='Скачать видео';
    showErr('Браузер не умеет кодировать '+(!vcodec?'видео в этом разрешении или формате':'звук в этом формате')+'. Выбери 540p или формат WebM, либо открой Clipzy в Chrome.');return}
  note.textContent='Видео собирается покадрово: может занять 1–3 минуты, не закрывай вкладку. Зато картинка плавная, а звук точно совпадает с кадрами.';
  pause();getAC();offline=true;exporting=true;$('expBar').style.display='block';bar.style.width='0';
  try{
    await document.fonts.load(`800 40px "${CFG.font}"`,'Аа');
    S.segs.forEach(sg=>{if(sg.icon&&ICON_MAP[sg.icon])iconImg(sg.icon,HI())});
    await Promise.all([...iconCache.values()].map(im=>im.decode().catch(()=>0)));
    S.media.forEach(m=>{if(m.type==='video')m.el.pause()});
    const ec=document.createElement('canvas');ec.width=W;ec.height=H;const eg=ec.getContext('2d',{alpha:false});
    const output=new mb.Output({format:fo,target:new mb.BufferTarget()});
    const vsrc=new mb.CanvasSource(ec,{codec:vcodec,bitrate:vbr,keyFrameInterval:2});output.addVideoTrack(vsrc,{frameRate:FPS});
    let asrc=null;if(acodec){asrc=new mb.AudioBufferSource({codec:acodec,bitrate:abr});output.addAudioTrack(asrc)}
    await output.start();
    if(asrc){btn.textContent='Сведение звука…';await asrc.add(await renderAudio())}
    const N=Math.ceil(total*FPS)+Math.round(.4*FPS);curBg=-1;vidInst=null;
    for(let f=0;f<N;f++){
      pos=Math.min(total,f/FPS);
      const sg=S.segs[curSeg()],v=sg&&sg.vis;
      if(v&&v.kind==='media'&&v.m.type==='video')await seekVideo(v.m.el,(pos-S.segs[v.si].start)%(v.m.el.duration||1));
      drawVideo(f/FPS,eg,K,2);
      await vsrc.add(f/FPS,1/FPS);
      if(f%6===0){bar.style.width=(f/N*100)+'%';btn.textContent='Рендер '+Math.round(f/N*100)+'%';await new Promise(r=>setTimeout(r))}}
    vsrc.close();if(asrc)asrc.close();
    btn.textContent='Сохранение…';await output.finalize();
    const url=URL.createObjectURL(new Blob([output.target.buffer],{type:fo.mimeType})),a=document.createElement('a');
    a.href=url;a.download=(S.title||'clipzy').replace(/[^\p{L}\p{N}]+/gu,'_').slice(0,40)+fo.fileExtension;
    document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);
    note.textContent='Готово: '+W+'×'+H+', '+FPS+' к/с, '+(vcodec==='avc'?'H.264':vcodec.toUpperCase())+(acodec?' + '+acodec.toUpperCase():'')+'.';
  }catch(e){showErr('Не удалось собрать видео: '+e.message)}
  finally{offline=false;exporting=false;pos=0;curBg=-1;vidInst=null;btn.disabled=false;btn.textContent='Скачать видео';$('expBar').style.display='none'}};


