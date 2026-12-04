/* Clipzy World News Radar — Google News RSS via RSS2JSON */
(()=>{
  const $=id=>document.getElementById(id);
  const feeds=[
    {key:'world',label:'Мир',topic:'WORLD'},
    {key:'technology',label:'Технологии',topic:'TECHNOLOGY'},
    {key:'business',label:'Бизнес',topic:'BUSINESS'},
    {key:'science',label:'Наука',topic:'SCIENCE'}
  ];
  const state={items:[],filter:'all',query:'',loading:false,lastUpdated:0,failed:0,ideaLoading:false,ideaSource:null,sort:'newest',period:'30',from:'',to:'',visible:40};
  const feedQueries={
    world:'world news OR international news',
    technology:'technology OR artificial intelligence OR cybersecurity OR gadgets',
    business:'business OR economy OR markets OR companies',
    science:'science OR research OR space OR medicine'
  };
  const dateKey=date=>{const d=new Date(date);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
  const feedUrl=feed=>{
    const days=state.period==='all'?3650:Number(state.period)||30;
    const after=new Date(Date.now()-days*86400000);
    const query=(feedQueries[feed.key]||feedQueries.world)+' after:'+(state.from||dateKey(after))+(state.to?' before:'+dateKey(new Date(new Date(state.to+'T00:00:00').getTime()+86400000)):'');
    return 'https://news.google.com/rss/search?q='+encodeURIComponent(query)+'&hl=ru&gl=US&ceid=US:ru';
  };
  const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const plain=value=>{
    const node=document.createElement('div');node.innerHTML=String(value||'');
    return (node.textContent||node.innerText||'').replace(/\s+/g,' ').trim();
  };
  const timeOf=value=>{const n=Date.parse(value||'');return Number.isFinite(n)?n:0};
  const imageFrom=item=>{
    const candidates=[item&&item.thumbnail,item&&item.enclosure&&item.enclosure.link,item&&item.enclosure&&item.enclosure.url,item&&item.image,item&&item.image_url];
    for(const value of candidates){const url=typeof value==='string'?value:value&&typeof value.url==='string'?value.url:'';if(/^https?:\/\//i.test(url))return url}
    const html=String(item&& (item.description||item.content||'')||'');
    const doc=new DOMParser().parseFromString(html,'text/html');
    const image=doc.querySelector('img[src],img[data-src],meta[property="og:image"]');
    const raw=image&&(image.getAttribute('src')||image.getAttribute('data-src')||image.getAttribute('content'))||'';
    try{const url=new URL(raw,item&&item.link||location.href);return /^https?:$/.test(url.protocol)?url.href:''}catch(error){return ''}
  };
  const pageImage=async url=>{
    const proxies=[
      'https://api.allorigins.win/raw?url='+encodeURIComponent(url),
      'https://corsproxy.io/?url='+encodeURIComponent(url)
    ];
    for(const proxy of proxies){
      try{
        const response=await fetch(proxy,{signal:AbortSignal.timeout(9000),cache:'no-store'});
        if(!response.ok)continue;
        const html=await response.text();
        const doc=new DOMParser().parseFromString(html,'text/html');
        const node=doc.querySelector('meta[property="og:image"],meta[name="twitter:image"],meta[property="twitter:image"],link[rel="image_src"]');
        const raw=node&&(node.getAttribute('content')||node.getAttribute('href'))||'';
        if(raw){const image=new URL(raw,url);if(/^https:$/.test(image.protocol))return image.href}
        const img=doc.querySelector('article img[src],main img[src],img[src]');
        if(img){const image=new URL(img.getAttribute('src'),url);if(/^https:$/.test(image.protocol))return image.href}
      }catch(error){}
    }
    return '';
  };
  const enrichImages=async items=>{
    const missing=items.filter(item=>!item.image).slice(0,48);
    let cursor=0;
    const workers=Array.from({length:4},async()=>{
      while(cursor<missing.length){
        const item=missing[cursor++];
        item.image=await pageImage(item.link);
      }
    });
    await Promise.all(workers);
  };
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
    score+=age<3600000?10:age<3*3600000?8:age<12*3600000?5:age<24*3600000?3:age<48*3600000?1:0;
    return Math.min(30,score);
  };
  const normalize=(item,feed)=>{
    const title=cleanTitle(item),description=plain(item.description||item.content||''),link=String(item.link||'');
    if(!title||!/^https?:\/\//i.test(link))return null;
    const date=timeOf(item.pubDate);
    if(!date||date>Date.now()+3600000)return null;
    const entry={title,description:description.slice(0,420),link,date,source:sourceFrom(item),image:imageFrom(item),category:feed.key,categoryLabel:feed.label};
    entry.score=scoreItem({title,description,pubDate:item.pubDate},feed.key);
    entry.breaking=entry.score>=14&&Date.now()-date<3*3600000;
    entry.key=title.toLocaleLowerCase('ru').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    return entry;
  };
  const render=()=>{
    const query=state.query.toLocaleLowerCase('ru');
    const now=new Date(),start=state.from?new Date(state.from+'T00:00:00').getTime():state.period==='all'?0:Date.now()-(Number(state.period)||30)*86400000;
    const end=state.to?new Date(state.to+'T23:59:59').getTime():Infinity;
    const items=state.items.filter(item=>(state.filter==='all'||item.category===state.filter)&&item.date>=start&&item.date<=end&&(!query||(item.title+' '+item.description+' '+item.source).toLocaleLowerCase('ru').includes(query)));
    items.sort((a,b)=>state.sort==='oldest'?a.date-b.date:state.sort==='relevance'?b.score-a.score||b.date-a.date:b.date-a.date);
    const featured=$('news-featured'),list=$('news-list'),empty=$('news-empty');
    $('news-count').textContent=items.length+' новостей';
    const lead=items.find(item=>item.score>=10);
    featured.innerHTML=lead?'<article class="news-feature-card"><div class="news-feature-top"><span class="news-feature-tag">ГЛАВНОЕ</span><small>'+escapeHtml(lead.categoryLabel)+' · '+escapeHtml(timeLabel(lead.date))+'</small></div><h3>'+escapeHtml(lead.title)+'</h3>'+(lead.image?'<img class="news-source-image news-source-image-feature" src="'+escapeHtml(lead.image)+'" alt="Иллюстрация к новости" loading="lazy" referrerpolicy="no-referrer"><button type="button" class="news-add-image" data-news-add-image="'+escapeHtml(lead.key)+'">Добавить фото в видео</button>':'')+'<p>'+escapeHtml(lead.description||'Открой публикацию, чтобы прочитать подробности у первоисточника.')+'</p><a href="'+escapeHtml(lead.link)+'" target="_blank" rel="noopener noreferrer">Читать у источника ↗</a></article>':'';
    const rest=items.filter(item=>item!==lead);
    list.innerHTML=rest.slice(0,state.visible).map((item,index)=>'<article class="news-item"><div class="news-item-rank">'+String(index+1).padStart(2,'0')+'</div><div class="news-item-copy"><div class="news-item-meta"><span class="news-category">'+escapeHtml(item.categoryLabel)+'</span><span>·</span><span>'+escapeHtml(item.source)+'</span><span>·</span><time>'+escapeHtml(timeLabel(item.date))+'</time>'+(item.breaking?'<span class="news-breaking">● ВАЖНО</span>':'')+'</div><h4>'+escapeHtml(item.title)+'</h4>'+(item.image?'<img class="news-source-image" src="'+escapeHtml(item.image)+'" alt="Иллюстрация к новости" loading="lazy" referrerpolicy="no-referrer"><button type="button" class="news-add-image" data-news-add-image="'+escapeHtml(item.key)+'">Добавить фото в видео</button>':'')+(item.description?'<p>'+escapeHtml(item.description)+'</p>':'')+'<div class="news-item-actions"><a href="'+escapeHtml(item.link)+'" target="_blank" rel="noopener noreferrer">Открыть публикацию ↗</a><button type="button" class="news-idea-copy" data-news-idea="'+escapeHtml(item.key)+'">Идея ролика по новости</button></div></div></article>').join('');
    empty.hidden=items.length>0;
    let more=$('news-load-more');
    if(more)more.hidden=rest.length<=state.visible;
    if(more)more.textContent='Показать ещё ('+(rest.length-state.visible)+')';
    if(!items.length){featured.innerHTML='';list.innerHTML=''} 
  };
  const setStatus=(message,online=true)=>{
    $('news-status').textContent=message;
    const dot=document.querySelector('.news-live i');
    if(dot){dot.style.background=online?'#48d597':'#ff858e';dot.style.boxShadow=online?'0 0 12px rgba(72,213,151,.55)':'0 0 12px rgba(255,133,142,.45)'}
  };
  const fetchFeed=async feed=>{
    const rss=feedUrl(feed);
    const attempts=[
      async()=>{
        const response=await fetch('https://api.rss2json.com/v1/api.json?rss_url='+encodeURIComponent(rss)+'&count=100',{cache:'no-store'});
        if(!response.ok)throw new Error('RSS2JSON HTTP '+response.status);
        const data=await response.json();
        if(data.status!=='ok'||!Array.isArray(data.items))throw new Error(data.message||'RSS2JSON не вернул новости');
        return data.items.map(item=>normalize(item,feed)).filter(Boolean);
      },
      async()=>{
        const response=await fetch('https://api.allorigins.win/raw?url='+encodeURIComponent(rss),{cache:'no-store'});
        if(!response.ok)throw new Error('AllOrigins HTTP '+response.status);
        return parseRss(await response.text(),feed);
      },
      async()=>{
        const response=await fetch('https://corsproxy.io/?url='+encodeURIComponent(rss),{cache:'no-store'});
        if(!response.ok)throw new Error('CORS proxy HTTP '+response.status);
        return parseRss(await response.text(),feed);
      }
    ];
    let lastError;
    for(const attempt of attempts){
      try{
        const items=await attempt();
        if(items.length)return items;
        throw new Error('Лента не содержит свежих публикаций');
      }catch(error){lastError=error}
    }
    throw lastError||new Error('Не удалось получить RSS');
  };
  const parseRss=(source,feed)=>{
    const xml=new DOMParser().parseFromString(source,'application/xml');
    if(xml.querySelector('parsererror'))throw new Error('Некорректный RSS/XML');
    return [...xml.querySelectorAll('item, entry')].map(entry=>{
      const text=selector=>entry.querySelector(selector)?.textContent?.trim()||'';
      const linkNode=entry.querySelector('link[rel="alternate"]')||entry.querySelector('link');
      const imageNode=[...entry.getElementsByTagNameNS('*','thumbnail'),...entry.getElementsByTagNameNS('*','content')].find(node=>/^https:\/\//i.test(node.getAttribute('url')||''));
      const enclosure=entry.querySelector('enclosure');
      return {
        thumbnail:imageNode?imageNode.getAttribute('url'):'',
        enclosure:enclosure?{url:enclosure.getAttribute('url'),link:enclosure.getAttribute('url')}:null,
        title:text('title'),
        link:linkNode?.getAttribute('href')||linkNode?.textContent?.trim()||'',
        pubDate:text('pubDate')||text('published')||text('updated'),
        author:text('author')||text('creator'),
        description:text('description')||text('summary')||text('content')
      };
    }).map(item=>normalize(item,feed)).filter(Boolean);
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
    const merged=[...unique.values()].sort((a,b)=>b.date-a.date);\n    await enrichImages(merged);\n    state.items=merged;
    state.visible=40;
    state.failed=failed;state.lastUpdated=Date.now();
    const stamp=new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
    $('news-updated').textContent='· обновлено '+stamp;
    setStatus(failed===feeds.length?'Источники временно недоступны':failed?'Часть лент обновлена':'Архив за '+(state.period==='all'?'всё время':state.period+' дней')+' · автообновление 3 мин',failed!==feeds.length);
    $('news-list').innerHTML='';
    render();
    if(failed===feeds.length&&!state.items.length)$('news-status').textContent='Не удалось подключиться к новостным лентам';
    button.disabled=false;button.classList.remove('is-loading');state.loading=false;
  };
  const ideaCategory=()=>feeds.find(feed=>feed.key===state.filter)?.label||'Главные мировые события';
  const showIdeaError=message=>{
    const error=$('news-idea-error');error.textContent=message;error.hidden=!message;
  };
  const generateIdea=async(source=null)=>{
    if(state.ideaLoading)return;
    state.ideaLoading=true;state.ideaSource=source;
    const button=$('news-idea-generate');button.disabled=true;
    button.innerHTML='<span>✦</span> Ищу интересный ракурс…';
    $('news-idea-result').hidden=true;showIdeaError('');
    const category=ideaCategory();
    const context=(source?[source]:state.items.filter(item=>state.filter==='all'||item.category===state.filter).slice(0,12))
      .map((item,index)=>(index+1)+'. '+item.title+' [Источник: '+item.source+'; '+timeLabel(item.date)+']'+(item.description?' — '+item.description.slice(0,240):''))
      .join('\n');
    const prompt=[
      'Ты — редактор вирусного научно-популярного и новостного видеоканала. Твоя задача — предложить ОДНУ сильную тему для короткого ролика на основе свежих новостей.',
      'Выбранная категория: '+category+'.',
      source?'Пользователь выбрал конкретную новость: '+source.title+'. Используй именно её как основу.':'Выбери самую перспективную и обсуждаемую историю из свежих новостей этой категории.',
      'Свежие публикации:\n'+(context||'Свежих публикаций пока нет. Предложи актуальный угол в выбранной категории, не выдумывая факты.'),
      'Требования: тема должна вызывать любопытство с первых слов, иметь конкретный объект/событие и понятный конфликт, неожиданность или масштаб. Не повторяй заголовок новости дословно — найди более интригующий, но честный угол. Не выдавай слухи за факты.',
      'Дополнительно напиши краткую концепцию подачи: 2–3 предложения, как раскрыть эту новость интересно для зрителя, с какого неожиданного факта или контраста начать, на чём сделать акцент и почему зрителю захочется досмотреть ролик. Это описание идеи, НЕ сценарий.',
      'Верни строго JSON-объект без Markdown и без текста вокруг: {"topic":"короткое название темы, максимум 15 слов","description":"2–3 коротких предложения о том, как интересно подать новость"}. В description дай именно концепцию подачи, а не реплики диктора. Не добавляй сценарий, таймкоды, полный план или несколько вариантов.'
    ].join('\n\n');
    try{
      const response=await fetch(API+'/idea',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({prompt})
      });
      let data={};try{data=await response.json()}catch(error){throw new Error('ИИ вернул некорректный ответ')}
      if(!response.ok||data.error)throw new Error(data.error||'Не удалось получить идею от ИИ');
      let payload=data;
      const raw=String(data.result||data.output||data.text||data.script||data.content||'').trim();
      if(!payload.topic&&raw){
        const json=raw.replace(/^\s*```(?:json)?\s*/i,'').replace(/\s*```\s*$/,'');
        try{payload=JSON.parse(json)}catch(error){
          const topicMatch=json.match(/"topic"\s*:\s*"((?:\\.|[^"\\])*)"/);
          const descriptionMatch=json.match(/"description"\s*:\s*"((?:\\.|[^"\\])*)"/);
          if(topicMatch)payload={topic:JSON.parse('"'+topicMatch[1]+'"'),description:descriptionMatch?JSON.parse('"'+descriptionMatch[1]+'"'):''};
          else payload={topic:json,description:''};
        }
      }
      let idea=String(payload.topic||payload.idea||payload.title||'').trim();
      idea=idea.replace(/^["«]|["»]$/g,'').replace(/^(?:тема(?: ролика)?|идея(?: ролика)?)\s*[:—-]\s*/i,'').trim();
      const segmentDescription=Array.isArray(data.segments)?data.segments.map(segment=>String(segment?.text||segment?.description||'').trim()).filter(Boolean).join(' '):'';
      const aiDescription=String(payload.description||payload.approach||payload.concept||payload.presentation||data.description||segmentDescription||'').trim();
      const reference=source||state.items.find(item=>state.filter==='all'||item.category===state.filter);
      const fallbackDescription=reference
        ?'Начни с самого неожиданного факта из новости: '+(reference.description||reference.title)+'. Затем объясни, почему это событие важно и к чему оно может привести — так зритель увидит не просто заголовок, а масштаб происходящего.'
        :'Начни с самого заметного события в категории «'+category+'», объясни, что в нём необычного и почему это может повлиять на людей или индустрию. Сделай акцент на последствиях, а не на пересказе заголовка.';
      const description=aiDescription||fallbackDescription;
      if(!idea)throw new Error('ИИ не вернул название темы. Попробуй ещё раз.');
      const result=$('news-idea-result');
      result.innerHTML='<small>✦ ИДЕЯ CLIPZY AI · '+escapeHtml(source?'ПО ВЫБРАННОЙ НОВОСТИ':category.toLocaleUpperCase('ru'))+'</small><strong>'+escapeHtml(idea)+'</strong>'+(description?'<div class="news-idea-description"><span>КАК ПОДАТЬ ВИДЕО</span><p>'+escapeHtml(description)+'</p></div>':'')+'<div class="news-idea-result-actions"><button type="button" class="news-idea-copy" id="news-idea-copy">Скопировать тему и описание</button></div>';
      result.hidden=false;
      $('news-idea-copy').addEventListener('click',async()=>{
        try{await navigator.clipboard.writeText(idea+(description?'\n\nКак подать видео: '+description:''));$('news-idea-copy').textContent='Скопировано ✓'}
        catch(error){$('news-idea-copy').textContent='Не удалось скопировать'}
      });
    }catch(error){showIdeaError(error.message||'Ошибка генерации темы')}
    finally{state.ideaLoading=false;button.disabled=false;button.innerHTML='<span>✦</span> Предложить тему'}
  };
  $('news-refresh').addEventListener('click',refresh);
  document.querySelectorAll('[data-news-retry]').forEach(button=>button.addEventListener('click',refresh));
  $('news-tabs').addEventListener('click',event=>{
    const button=event.target.closest('[data-news-filter]');if(!button)return;
    state.filter=button.dataset.newsFilter;
    $('news-tabs').querySelectorAll('button').forEach(item=>item.classList.toggle('active',item===button));
    render();
  });
  $('news-search').addEventListener('input',event=>{state.query=event.target.value.trim();state.visible=40;render()});
  $('news-sort').addEventListener('change',event=>{state.sort=event.target.value;render()});
  $('news-period').addEventListener('change',event=>{state.period=event.target.value;state.from='';state.to='';$('news-from').value='';$('news-to').value='';refresh()});
  $('news-from').addEventListener('change',event=>{state.from=event.target.value;state.period='custom';$('news-period').value='custom';refresh()});
  $('news-to').addEventListener('change',event=>{state.to=event.target.value;state.period='custom';$('news-period').value='custom';refresh()});
  $('news-load-more').addEventListener('click',()=>{state.visible+=40;render()});
  $('news-idea-generate').addEventListener('click',()=>generateIdea());
  const addNewsImage=async event=>{const button=event.target.closest('[data-news-add-image]');if(!button)return;const item=state.items.find(entry=>entry.key===button.dataset.newsAddImage);if(!item||!item.image)return;if(typeof window.clipzyAddNewsImage!=='function'){alert('Открой раздел «Создать», чтобы добавить фото в видео.');return}button.disabled=true;button.textContent='Загружаю фото…';try{await window.clipzyAddNewsImage(item.image,item.title+' — '+item.source,item.link);button.textContent='Добавлено в видео ✓'}catch(error){button.disabled=false;button.textContent='Не удалось добавить — повторить';button.title=error.message||'Ошибка загрузки'}};
  $('news-featured').addEventListener('click',addNewsImage);
  $('news-list').addEventListener('click',event=>{addNewsImage(event);
    const button=event.target.closest('[data-news-idea]');if(!button)return;
    const item=state.items.find(entry=>entry.key===button.dataset.newsIdea);
    if(item){generateIdea(item);$('news-idea-result').scrollIntoView({behavior:'smooth',block:'nearest'})}
  });

  $('news-period').value=state.period;
  refresh();
  setInterval(()=>{if(document.visibilityState==='visible'&&$('news').classList.contains('active'))refresh()},180000);
})();