/* Clipzy World News Radar — Google News RSS via RSS2JSON */
(()=>{
  const $=id=>document.getElementById(id);
  const feeds=[
    {key:'world',label:'Мир',topic:'WORLD'},
    {key:'technology',label:'Технологии',topic:'TECHNOLOGY'},
    {key:'business',label:'Бизнес',topic:'BUSINESS'},
    {key:'science',label:'Наука',topic:'SCIENCE'}
  ];
  const state={items:[],filter:'all',query:'',loading:false,lastUpdated:0,failed:0};
  const endpoint='https://api.rss2json.com/v1/api.json?rss_url=';
  const feedUrl=topic=>'https://news.google.com/rss/headlines/section/topic/'+topic+'?hl=ru&gl=US&ceid=US:ru';
  const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const plain=value=>{
    const node=document.createElement('div');node.innerHTML=String(value||'');
    return (node.textContent||node.innerText||'').replace(/\s+/g,' ').trim();
  };
  const timeOf=value=>{const n=Date.parse(value||'');return Number.isFinite(n)?n:0};
  const timeLabel=value=>{
    const date=new Date(value),diff=Math.max(0,Date.now()-date.getTime());
    if(diff<60000)return 'только что';
    if(diff<3600000)return Math.floor(diff/60000)+' мин назад';
    if(diff<86400000)return Math.floor(diff/3600000)+' ч назад';
    return date.toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  };
  const sourceFrom=item=>{
    const author=plain(item.author||'');
    if(author&&author.length<70)return author;
    const title=plain(item.title||'');
    const parts=title.split(/\s[-–|]\s/);
    return parts.length>1?parts[parts.length-1]:'Google News';
  };
  const cleanTitle=item=>{
    const title=plain(item.title||'Без заголовка');
    const source=sourceFrom(item),suffix=' - '+source;
    return title.endsWith(suffix)?title.slice(0,-suffix.length):title;
  };
  const scoreItem=(item,category)=>{
    const text=(item.title+' '+item.description).toLocaleLowerCase('ru');
    let score=category==='world'?3:category==='technology'||category==='business'?2:1;
    const signals=[
      [/breaking|срочно|экстренно|urgent|just in|впервые в мире|first ever/gi,5],
      [/resign|resignation|ousted|fired|dismiss|уход[итя]? с поста|отставк|уволил|увольнен|увольнени|назначен.*гендиректор/gi,6],
      [/merger|acquisition|банкрот|банкротств|слияни|поглощени|объединени компаний/gi,5],
      [/launch|unveil|reveals|announces|представил|запустил|анонсировал|показал|презентовал/gi,3],
      [/breakthrough|discovery|first successful|прорыв|открыти[ея]|революционн|первый.*в мире/gi,4],
      [/explosion|crash|earthquake|war|attack|авари|катастроф|землетряс|взрыв|нападени|войн|теракт/gi,4],
      [/elon musk|маск|nvidia|гугл|google|openai|apple|microsoft|tesla|meta|amazon|трамп|путин|си цзиньпин/gi,2],
      [/billion|миллиард|million|миллион|global|мировой|worldwide|по всему миру/gi,2]
    ];
    signals.forEach(([pattern,points])=>{if(pattern.test(text))score+=points;pattern.lastIndex=0});
    const age=Math.max(0,Date.now()-timeOf(item.pubDate));
    score+=age<3600000?5:age<3*3600000?3:age<12*3600000?2:0;
    return Math.min(30,score);
  };
  const normalize=(item,feed)=>{
    const title=cleanTitle(item),description=plain(item.description||item.content||''),link=String(item.link||'');
    if(!title||!/^https?:\/\//i.test(link))return null;
    const date=timeOf(item.pubDate);
    if(!date||Date.now()-date>7*86400000||date>Date.now()+3600000)return null;
    const entry={title,description:description.slice(0,420),link,date,source:sourceFrom(item),category:feed.key,categoryLabel:feed.label};
    entry.score=scoreItem({title,description,pubDate:item.pubDate},feed.key);
    entry.breaking=entry.score>=14&&Date.now()-date<3*3600000;
    entry.key=title.toLocaleLowerCase('ru').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    return entry;
  };
  const render=()=>{
    const query=state.query.toLocaleLowerCase('ru');
    const items=state.items.filter(item=>(state.filter==='all'||item.category===state.filter)&&(!query||(item.title+' '+item.description+' '+item.source).toLocaleLowerCase('ru').includes(query)));
    const featured=$('news-featured'),list=$('news-list'),empty=$('news-empty');
    $('news-count').textContent=items.length+' новостей';
    const lead=items.find(item=>item.score>=10);
    featured.innerHTML=lead?'<article class="news-feature-card"><div class="news-feature-top"><span class="news-feature-tag">ГЛАВНОЕ</span><small>'+escapeHtml(lead.categoryLabel)+' · '+escapeHtml(timeLabel(lead.date))+'</small></div><h3>'+escapeHtml(lead.title)+'</h3><p>'+escapeHtml(lead.description||'Открой публикацию, чтобы прочитать подробности у первоисточника.')+'</p><a href="'+escapeHtml(lead.link)+'" target="_blank" rel="noopener noreferrer">Читать у источника ↗</a></article>':'';
    const rest=items.filter(item=>item!==lead);
    list.innerHTML=rest.slice(0,60).map((item,index)=>'<article class="news-item"><div class="news-item-rank">'+String(index+1).padStart(2,'0')+'</div><div class="news-item-copy"><div class="news-item-meta"><span class="news-category">'+escapeHtml(item.categoryLabel)+'</span><span>·</span><span>'+escapeHtml(item.source)+'</span><span>·</span><time>'+escapeHtml(timeLabel(item.date))+'</time>'+(item.breaking?'<span class="news-breaking">● ВАЖНО</span>':'')+'</div><h4>'+escapeHtml(item.title)+'</h4>'+(item.description?'<p>'+escapeHtml(item.description)+'</p>':'')+'<a href="'+escapeHtml(item.link)+'" target="_blank" rel="noopener noreferrer">Открыть публикацию ↗</a></div></article>').join('');
    empty.hidden=items.length>0;
    if(!items.length){featured.innerHTML='';list.innerHTML=''}
  };
  const setStatus=(message,online=true)=>{
    $('news-status').textContent=message;
    const dot=document.querySelector('.news-live i');
    if(dot){dot.style.background=online?'#48d597':'#ff858e';dot.style.boxShadow=online?'0 0 12px rgba(72,213,151,.55)':'0 0 12px rgba(255,133,142,.45)'}
  };
  const fetchFeed=async feed=>{
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),14000);
    try{
      const response=await fetch(endpoint+encodeURIComponent(feedUrl(feed.topic))+'&count=35',{signal:controller.signal,cache:'no-store'});
      if(!response.ok)throw new Error('HTTP '+response.status);
      const data=await response.json();
      if(data.status!=='ok'||!Array.isArray(data.items))throw new Error(data.message||'RSS недоступен');
      return data.items.map(item=>normalize(item,feed)).filter(Boolean);
    }finally{clearTimeout(timeout)}
  };
  const refresh=async()=>{
    if(state.loading)return;
    state.loading=true;
    const button=$('news-refresh');button.disabled=true;button.classList.add('is-loading');
    if(!state.items.length)$('news-list').innerHTML='<div class="news-skeleton"></div><div class="news-skeleton"></div><div class="news-skeleton"></div>';
    setStatus('Проверяем мировые новостные ленты…');
    const results=await Promise.allSettled(feeds.map(fetchFeed));
    const all=[];let failed=0;
    results.forEach(result=>{if(result.status==='fulfilled')all.push(...result.value);else{failed++;console.warn('Clipzy news feed unavailable:',result.reason)}});
    const unique=new Map();
    all.forEach(item=>{
      const old=unique.get(item.key);
      if(!old||item.score>old.score||item.date>old.date)unique.set(item.key,item);
    });
    state.items=[...unique.values()].sort((a,b)=>b.score-a.score||b.date-a.date);
    state.failed=failed;state.lastUpdated=Date.now();
    const stamp=new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
    $('news-updated').textContent='· обновлено '+stamp;
    setStatus(failed===feeds.length?'Источники временно недоступны':failed?'Часть лент обновлена':'Ленты обновлены · автообновление 3 мин',failed!==feeds.length);
    $('news-list').innerHTML='';
    render();
    if(failed===feeds.length&&!state.items.length)$('news-status').textContent='Не удалось подключиться к новостным лентам';
    button.disabled=false;button.classList.remove('is-loading');state.loading=false;
  };
  $('news-refresh').addEventListener('click',refresh);
  document.querySelectorAll('[data-news-retry]').forEach(button=>button.addEventListener('click',refresh));
  $('news-tabs').addEventListener('click',event=>{
    const button=event.target.closest('[data-news-filter]');if(!button)return;
    state.filter=button.dataset.newsFilter;
    $('news-tabs').querySelectorAll('button').forEach(item=>item.classList.toggle('active',item===button));
    render();
  });
  $('news-search').addEventListener('input',event=>{state.query=event.target.value.trim();render()});
  refresh();
  setInterval(()=>{if(document.visibilityState==='visible'&&$('news').classList.contains('active'))refresh()},180000);
})();