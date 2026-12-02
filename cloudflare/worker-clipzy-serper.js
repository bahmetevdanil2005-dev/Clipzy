// Clipzy Worker — Gemini: сценарий (/script) и озвучка (/tts)
// Секрет: GEMINI_API_KEY (Settings → Variables and Secrets → Secret)
// Необязательно: SCRIPT_MODEL / TTS_MODEL — модель, которую пробовать первой.
//
// Надёжность: у каждой модели своя «очередь» в Google. Если первая перегружена (503),
// воркер сам переходит на следующую по цепочке, пока не получит ответ.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
const json = (o, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });

const G = 'https://generativelanguage.googleapis.com/v1beta/models/';

// Сценарий: от самой сильной к запасным
// Сначала лёгкая модель: на практике она часто отвечает, когда 3.8 перегружена.
// 3.7 убрана: Gemini Developer API маршрутизирует её запросы на 3.8,
// поэтому это не независимый резерв.
const SCRIPT_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];
// Озвучка
const TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.1-flash-tts-preview'];

const chain = (first, list) => [...new Set(first ? [first, ...list] : list)].filter(Boolean);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Google иногда возвращает RetryInfo с задержкой вида "2s" или "500ms".
function retryDelayMs(value) {
  const m = String(value || '').trim().match(/^(\d+(?:\.\d+)?)\s*(ms|s)?$/i);
  if (!m) return 0;
  return Number(m[1]) * (m[2]?.toLowerCase() === 'ms' ? 1 : 1000);
}

/*
 * Быстрый failover между моделями.
 * В старой версии на КАЖДУЮ попытку давалось 75–100 секунд, а весь цикл
 * ограничивался 140–160 секундами. В итоге до запасных моделей почти
 * никогда не доходило. Теперь у одного запроса есть общий бюджет и
 * небольшой таймаут на отдельную модель.
 */
async function gemini(models, body, env, validate, options = {}) {
  const {
    timeoutMs = 18000,
    totalBudgetMs = 55000,
    maxRetries = 1,
    retry429MaxMs = 2500,
  } = options;

  const deadline = Date.now() + totalBudgetMs;
  const log = [];
  let quota = false;

  for (const m of models) {
    let retries = 0;

    while (true) {
      const remaining = deadline - Date.now();
      if (remaining <= 250) throw new Error(fail(log, quota, true));

      const requestTimeout = Math.max(250, Math.min(timeoutMs, remaining));
      let status = 0;
      let msg = '';
      let requestedWait = 0;

      try {
        const r = await fetch(G + m + ':generateContent', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': env.GEMINI_API_KEY,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(requestTimeout),
        });

        status = r.status;
        const d = await r.json().catch(() => ({}));

        if (r.ok) {
          if (!validate || validate(d)) {
            d._model = m;
            return d;
          }
          msg = 'пустой или неподходящий ответ';
        } else {
          msg = d.error?.message || 'ошибка Gemini';
          const retryInfo = (d.error?.details || []).find(x =>
            String(x['@type'] || '').includes('RetryInfo')
          );
          requestedWait = retryDelayMs(retryInfo?.retryDelay);
        }
      } catch (e) {
        const isTimeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
        status = isTimeout ? 524 : 0;
        msg = isTimeout
          ? `таймаут через ${Math.round(requestTimeout / 1000)} с`
          : `сетевая ошибка: ${String(e?.message || e).slice(0, 60)}`;
      }

      log.push(`${m}: ${status || 'NET'} ${String(msg).slice(0, 90)}`);

      if (status === 401 || status === 403) {
        throw new Error('Gemini отклонил API-ключ (' + status + '): ' + msg);
      }

      // 429 может быть как кратковременным лимитом, так и исчерпанной квотой.
      if (status === 429) {
        quota = true;
        if (retries < maxRetries && requestedWait > 0 && requestedWait <= retry429MaxMs) {
          const wait = Math.min(requestedWait + Math.random() * 250, deadline - Date.now() - 250);
          if (wait > 0) {
            retries++;
            await sleep(wait);
            continue;
          }
        }
        break;
      }

      // При перегрузке повторяем один раз быстро, затем сразу пробуем другую модель.
      const transient = [408, 500, 502, 503, 504].includes(status);
      if (transient && retries < maxRetries) {
        retries++;
        const backoff = Math.min(700 * (2 ** (retries - 1)) + Math.random() * 400,
          deadline - Date.now() - 250);
        if (backoff > 0) {
          await sleep(backoff);
          continue;
        }
      }

      // Таймаут / 4xx / вторая 5xx — не держим пользователя на этой модели.
      break;
    }
  }

  throw new Error(fail(log, quota, Date.now() >= deadline));
}

function fail(log, quota, late) {
  const title = quota
    ? 'Gemini вернул 429: достигнут лимит запросов или квота ключа.'
    : late
      ? 'Истекло общее время ожидания Gemini.'
      : 'Все проверенные модели Gemini сейчас недоступны.';
  return title + ' Попытки: ' + (log.join('; ') || 'не было успешных ответов');
}

const AD_RULES = `

РЕКЛАМНАЯ ИНТЕГРАЦИЯ (в запросе есть блок «Реклама»). Вплети рекламу так, чтобы зритель не почувствовал шва:
1. Не ставь рекламу в первые 3 реплики (там хук) и не в самую последнюю. Лучше во второй половине, сразу после сильного момента удержания.
2. Найди логичный мостик между темой видео и рекламируемым: последняя реплика перед рекламой подводит к нему (проблема или мысль из темы → решение), реклама продолжает ту же мысль в том же тоне. Никаких «а сейчас реклама» и резких поворотов.
3. Реклама — 2–4 реплики подряд, у них ad=true (у остальных ad=false). Назови продукт по имени, дай одну конкретную пользу, связанную с темой видео. Без штампов («лучший на рынке», «уникальный»). Идею автора используй как основу и не выдумывай цены, скидки, обещания и факты, которых в ней нет.
4. После рекламы верни разговор к теме одной связующей репликой и закончи сильным финалом по теме видео, а не рекламой.
5. Ссылку и тег не зачитывай по буквам: скажи «ссылка закреплена в описании» или назови имя («ищи нас в телеграме»). Точную ссылку приложение покажет на экране само.
6. Общий объём по времени (с рекламой) остаётся около seconds секунд.`;

const ICON_RULES = `

ИКОНКИ: в запросе есть список иконок. Для реплик, где уместен образ (понятие, действие, угроза, технология: «защита данных», «выборы», «нейросеть»), в поле icon укажи ОДНО название строго из списка, которое точнее всего иллюстрирует смысл. Делай это примерно для трети реплик, не ставь иконки на две реплики подряд и не повторяй одну иконку. У реплик с названной компанией и у рекламных реплик icon оставляй пустой строкой. Если подходящей иконки нет, icon — пустая строка.`;

const VIS_RULES = `

ВИЗУАЛЬНЫЕ ЭЛЕМЕНТЫ (чтобы видео не было скучным и не выглядело как сделанное ИИ). Примерно в каждой второй реплике добавь один визуал: либо ui, либо fx.
ui — интерфейс, если тема или реплика напрямую о нём: crypto (биржа, трейдинг, крипта), terminal (команды, разработка), code (программирование), ai (нейросети, чат-боты), search (поиск в интернете), dashboard (аналитика, метрики), bank (деньги, банк, платежи), prompt (промпты), feed (соцсети, короткие видео), editor (монтаж, видео). В fxTitle для некоторых ui — короткий текст: search — поисковый запрос, ai — вопрос пользователя, terminal — команда, crypto — пара вроде BTC/USDT, prompt — фраза промпта.
fx — инфографика: stat (одна цифра: fxTitle="87%", fxItems=["подпись"]), bars (2–4 столбца: fxItems — названия, fxValues — числа), line (рост или падение: fxValues — 5–8 точек, fxTitle — подпись), vs (сравнение: fxItems=[левое, правое]), list (до 4 пунктов в fxItems), steps (до 4 шагов в fxItems), quote (fxTitle — короткая цитата, fxItems[0] — автор), alert (fxTitle — предупреждение до 6 слов), question (fxTitle — вопрос зрителю), ring (fxTitle — процент "73%", fxItems[0] — подпись), emoji (fxTitle — 1–2 эмодзи по эмоции реплики).
Правила: у реплики только один визуал (ui, fx, иконка или логотип); не повторяй один и тот же вид подряд; на первой реплике (хук) допустимы только alert и question. Числа и факты — только проверяемые: если не уверен в цифре, выбирай list, steps, question, alert, quote или emoji. У реплик с названной компанией и у рекламных реплик ui и fx оставляй пустыми. Остальные поля, которые не нужны, оставляй пустыми.`;

const SYSTEM = `Ты — опытный автор документальных YouTube-разборов и сценарист коротких видео. Твоя задача — не пересказать заголовки, а понятно и увлекательно раскрыть тему так, чтобы зритель захотел досмотреть и действительно понял происходящее.
Пиши на языке запроса пользователя. Стиль — живой, разговорный, умный, с напряжением и ясной драматургией, но без крикливого кликбейта.

ГЛАВНЫЙ ПРИНЦИП: ГЛУБИНА ВАЖНЕЕ КОЛИЧЕСТВА ФАКТОВ.
1. Выбери одну главную историю или максимум 2–3 тесно связанные истории. Не превращай ролик в перечисление новостей.
2. Начни с конкретной интриги, конфликта, неожиданного последствия или вопроса. Не начинай с приветствия и фразы «сегодня расскажу». Хук должен обещать тему, которую сценарий действительно раскроет.
3. Развивай мысль последовательно: что произошло → кто и что сделал → как это работает → почему это случилось → кому и чем это грозит → что будет дальше. Выбирай подходящую структуру, не вставляй механически все пункты.
4. Объясняй незнакомые имена, термины, технологии и причинно-следственные связи. Не предполагай, что зритель уже в теме. Если называешь уязвимость, компанию, закон, технологию или цифру — коротко объясни, что это означает на практике.
5. Каждый важный факт должен продвигать историю или помогать понять её. Не добавляй цифры и детали только ради плотности. Не выдумывай факты, цитаты, мотивы, даты, статистику и последствия. Неуверенные сведения обозначай как неподтверждённые.
6. Пиши естественными фразами разной длины. Обычно реплика содержит примерно 8–22 слова, иногда можно длиннее, если так понятнее. Не дроби каждую мысль на телеграфные обрывки. Не делай искусственный крючок каждые две реплики.
7. Используй плавные переходы и развитие интриги: контраст, уточнение, неожиданный поворот, вопрос, который получает ответ дальше. Обращения к зрителю допустимы, но не в каждой реплике.
8. Избегай воды, повторов, общих фраз, рекламного пафоса и шаблонов вроде «но это ещё не всё», если за ними нет реального поворота.
9. Финал должен дать ясный вывод, показать реальное значение истории или оставить содержательный вопрос. Не обрывай рассказ и не заканчивай пустым призывом подписаться.
10. ДЛИТЕЛЬНОСТЬ: используй значение seconds из запроса. Ориентир озвучки — примерно 1.9–2.1 русских слова в секунду. Рассчитай объём под указанное время: не пытайся втиснуть лишние темы и не ускоряй речь. Для 60 секунд ориентир около 115–125 слов; для 30 секунд — около 55–65 слов; для 90 секунд — около 170–190 слов. Это ориентиры, ясность важнее механического подсчёта.
11. Реплики должны быть пригодны для озвучки: без эмодзи, хештегов, скобок, режиссёрских ремарок и служебных инструкций. Числа пиши так, чтобы их было удобно произнести вслух.
12. Выбери из списка фонов тот, что лучше всего подходит настроению темы.
13. Если в реплике прямо названа известная компания, сервис или бренд (YouTube, Ozon, Wildberries, Сбербанк, Apple…), добавь её в brands этой реплики: name — общепринятое название (латиницей для международных брендов, кириллицей для российских), domain — основной сайт. Не придумывай бренды, которых нет в тексте реплики. Если брендов нет — пустой массив.

ФОРМАТ РЕЗУЛЬТАТА: верни валидный JSON по переданной схеме. Не добавляй markdown и пояснения вне JSON.`;

function parseScript(d) {
  const raw = d.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
  try {
    const o = JSON.parse(raw.replace(/^```json|```$/g, '').trim());
    return Array.isArray(o.segments) && o.segments.length >= 3 ? o : null;
  } catch { return null; }
}

// Сценарий пишется отдельным лёгким запросом (быстро и надёжно), а визуальные элементы подбираются вторым запросом.
// Если второй запрос не удался, сценарий всё равно возвращается, а в ответе будет visualsError.
async function script(b, env) {
  const prompt = String(b.prompt || '').trim();
  if (!prompt) throw new Error('Пустой запрос');
  const bgs = Array.isArray(b.bgs) ? b.bgs : [];
  const ad = b.ad && b.ad.name ? b.ad : null;
  const text = `Тема: ${prompt}\nТон: ${b.tone || 'дерзкий'}\nseconds: ${b.seconds || 40}\nСписок фонов: ${bgs.join(', ')}` +
    (ad ? `\n\nРеклама:\nНазвание: ${ad.name}\nИдея: ${String(ad.idea || '').slice(0, 1200)}\nСсылка или тег: ${ad.link || 'не указана'}` : '');
  const d = await gemini(chain(env.SCRIPT_MODEL, SCRIPT_MODELS), {
    systemInstruction: { parts: [{ text: SYSTEM + (ad ? AD_RULES : '') }] },
    contents: [{ role: 'user', parts: [{ text }] }],
    generationConfig: {
      temperature: 1,
      maxOutputTokens: 8192,
      thinkingConfig: { thinkingLevel: 'medium' },
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          background: { type: 'STRING' },
          segments: { type: 'ARRAY', items: { type: 'OBJECT', properties: { text: { type: 'STRING' }, ad: { type: 'BOOLEAN' }, brands: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, domain: { type: 'STRING' } }, required: ['name', 'domain'] } } }, required: ['text'] } },
        },
        required: ['title', 'background', 'segments'],
      },
    },
  }, env, parseScript, { timeoutMs: 22000, totalBudgetMs: 70000, maxRetries: 1 });
  const out = parseScript(d);
  out.model = d._model;
  if (b.visuals !== false) {
    try {
      const v = await visuals({
        segments: out.segments.map(s => ({ text: s.text, ad: !!s.ad, brands: (s.brands || []).map(x => x.name) })),
        icons: b.icons,
      }, env);
      (v.items || []).forEach(it => {
        const s = out.segments[it.i];
        if (s) Object.assign(s, { icon: it.icon || '', ui: it.ui || '', fx: it.fx || '', fxTitle: it.fxTitle || '', fxItems: it.fxItems || [], fxValues: it.fxValues || [] });
      });
    } catch (e) { out.visualsError = String(e.message || e).slice(0, 180); }
  }
  return out;
}


/* ───────── Поиск фотографий через Google Images / Serper (/photos) ───────── */
async function photos(b, env) {
  if (!env.SERPER_API_KEY) throw new Error('В Cloudflare не задан секрет SERPER_API_KEY');
  const query = String(b.query || '').trim().slice(0, 240);
  if (!query) throw new Error('Не передан поисковый запрос');
  const r = await fetch('https://google.serper.dev/images', {
    method: 'POST',
    headers: { 'X-API-KEY': env.SERPER_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: query, num: Math.min(10, Math.max(1, Number(b.num) || 8)), gl: b.gl || 'us', hl: b.hl || 'en' }),
    signal: AbortSignal.timeout(18000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.message || data.error || ('Serper HTTP ' + r.status));
  const images = (Array.isArray(data.images) ? data.images : []).map(item => ({
    title: String(item.title || '').slice(0, 180),
    imageUrl: String(item.imageUrl || ''),
    thumbnailUrl: String(item.thumbnailUrl || item.imageUrl || ''),
    sourceUrl: String(item.link || ''),
    source: String(item.source || ''),
    width: Number(item.imageWidth) || 0,
    height: Number(item.imageHeight) || 0,
  })).filter(item => /^https?:\/\//i.test(item.thumbnailUrl) && /^https?:\/\//i.test(item.imageUrl));
  return { images };
}

/* ───────── Идея по новости (/idea) ───────── */
async function idea(b, env) {
  const prompt = String(b.prompt || '').trim();
  if (!prompt) throw new Error('Пустой запрос');
  const parse = d => {
    const raw = d.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    try {
      const value = JSON.parse(raw.replace(/^```json|```$/g, '').trim());
      return typeof value.topic === 'string' && value.topic.trim() && typeof value.description === 'string'
        ? { topic: value.topic.trim(), description: value.description.trim() }
        : null;
    } catch { return null; }
  };
  const d = await gemini(chain(env.SCRIPT_MODEL, SCRIPT_MODELS), {
    systemInstruction: { parts: [{ text: 'Ты — редактор новостного видеоканала. На основе переданного контекста предложи одну сильную, честную идею короткого ролика. Не выдумывай факты и не выдавай предположения за подтверждённые сведения. Верни строго JSON с полями topic (короткое название до 15 слов) и description (2–3 предложения о том, как подать историю зрителю). Не пиши сценарий и не добавляй Markdown.' }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.8,
      maxOutputTokens: 1200,
      thinkingConfig: { thinkingLevel: 'low' },
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: { topic: { type: 'STRING' }, description: { type: 'STRING' } },
        required: ['topic', 'description'],
      },
    },
  }, env, parse, { timeoutMs: 22000, totalBudgetMs: 70000, maxRetries: 1 });
  const out = parse(d);
  out.model = d._model;
  return out;
}

/* ───────── Подбор визуальных элементов (/visuals) ───────── */
const VIS_SYSTEM = `Ты — монтажёр коротких вертикальных видео. По репликам сценария реши, какой визуальный элемент показать на экране, чтобы видео не было скучным. В ответе перечисляй только реплики, у которых есть визуал: поле i — номер реплики из списка.`;
async function visuals(b, env) {
  const segs = Array.isArray(b.segments) ? b.segments : [];
  if (!segs.length) return { items: [] };
  const icons = Array.isArray(b.icons) ? b.icons.filter(x => typeof x === 'string').slice(0, 400) : [];
  const text = 'Реплики:\n' + segs.map((s, i) => `${i}: ${s.text}${s.ad ? ' [РЕКЛАМА]' : ''}${s.brands && s.brands.length ? ' [бренд: ' + s.brands.join(', ') + ']' : ''}`).join('\n') +
    (icons.length ? '\n\nСписок иконок (icons): ' + icons.join(', ') : '');
  const parse = d => { try { const o = JSON.parse((d.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('')); return Array.isArray(o.items) ? o : null; } catch { return null; } };
  const d = await gemini(chain(env.SCRIPT_MODEL, SCRIPT_MODELS).slice(0, 2), {
    systemInstruction: { parts: [{ text: VIS_SYSTEM + VIS_RULES + (icons.length ? ICON_RULES : '') }] },
    contents: [{ role: 'user', parts: [{ text }] }],
    generationConfig: {
      temperature: .8,
      maxOutputTokens: 2048,
      thinkingConfig: { thinkingLevel: 'low' },
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
          i: { type: 'INTEGER' }, icon: { type: 'STRING' }, ui: { type: 'STRING' }, fx: { type: 'STRING' }, fxTitle: { type: 'STRING' },
          fxItems: { type: 'ARRAY', items: { type: 'STRING' } }, fxValues: { type: 'ARRAY', items: { type: 'NUMBER' } } }, required: ['i'] } } },
        required: ['items'],
      },
    },
  }, env, parse, { timeoutMs: 9000, totalBudgetMs: 18000, maxRetries: 0 });
  const o = parse(d); o.model = d._model; return o;
}

async function tts(b, env) {
  const text = String(b.text || '').trim();
  if (!text) throw new Error('Пустой текст для озвучки');
  const find = d => d.candidates?.[0]?.content?.parts?.find(p => p.inlineData)?.inlineData?.data;
  const d = await gemini(chain(env.TTS_MODEL, TTS_MODELS), {
    contents: [{ parts: [{ text }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: b.voice || 'Kore' } } },
    },
  }, env, find, { timeoutMs: 75000, totalBudgetMs: 145000, maxRetries: 1 }); // TTS дольше обычного текста
  return { pcm: find(d), sampleRate: 24000, model: d._model }; // PCM 16-bit LE, моно
}

/* ───────── Логотипы компаний (/logo) ─────────
   1) официальный логотип с Wikidata/Wikimedia Commons (проверяем, что сайт сущности совпадает с доменом),
   2) иконка сайта бренда (apple-touch-icon), 3) иконка через сервис favicon Google. */
const UA = { 'User-Agent': 'ClipzyBot/1.0 (video generator)' };
function b64(buf) {
  let s = ''; const u = new Uint8Array(buf);
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
async function getImg(url, ms = 9000) {
  const r = await fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const mime = (r.headers.get('content-type') || '').split(';')[0];
  if (!mime.startsWith('image/') || mime.includes('svg') || mime.includes('x-icon')) throw new Error('не растровое изображение (' + mime + ')');
  const buf = await r.arrayBuffer();
  if (buf.byteLength < 400 || buf.byteLength > 3e6) throw new Error('странный размер файла');
  return { mime, b64: b64(buf) };
}
async function jget(url) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
const root = h => String(h || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].split('.').slice(-2).join('.');
async function wikiLogo(name, domain) {
  const ids = [];
  for (const lang of ['ru', 'en']) {
    const s = await jget(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(name)}&language=${lang}&uselang=${lang}&type=item&limit=5&format=json`);
    (s.search || []).forEach(x => { if (!ids.includes(x.id)) ids.push(x.id); });
  }
  if (!ids.length) return null;
  const e = await jget(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.slice(0, 10).join('|')}&props=claims&format=json`);
  for (const id of ids) {
    const c = e.entities?.[id]?.claims || {};
    const file = c.P154?.[0]?.mainsnak?.datavalue?.value;     // P154 — файл логотипа
    if (!file) continue;
    const sites = (c.P856 || []).map(x => root(x.mainsnak?.datavalue?.value)); // P856 — официальный сайт
    if (domain && !sites.includes(root(domain))) continue;     // без подтверждения сайтом не берём: можно получить чужой логотип
    try { return await getImg(`https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=600`); } catch (err) { /* следующий кандидат */ }
  }
  return null;
}
async function siteIcon(domain) {
  const r = await fetch('https://' + domain, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(8000) });
  const html = await r.text();
  const links = [...html.matchAll(/<link[^>]+>/gi)].map(m => m[0]).filter(t => /rel=["'][^"']*(apple-touch-icon|icon)[^"']*["']/i.test(t));
  links.sort((a, b) => (/apple-touch/i.test(b) ? 1 : 0) - (/apple-touch/i.test(a) ? 1 : 0));
  for (const t of links) {
    const h = t.match(/href=["']([^"']+)["']/i)?.[1];
    if (!h) continue;
    try { return await getImg(new URL(h, r.url).href); } catch (e) { /* дальше */ }
  }
  return null;
}
async function logo(b) {
  const name = String(b.name || '').trim();
  const domain = String(b.domain || '').trim().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  if (!name && !domain) throw new Error('нет названия компании');
  const why = [];
  const steps = [
    ['wikimedia', () => name && wikiLogo(name, domain)],
    ['site', () => domain && siteIcon(domain)],
    ['favicon', () => domain && getImg(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=256`)],
  ];
  for (const [src, fn] of steps) {
    try { const r = await fn(); if (r) return { ...r, source: src }; } catch (e) { why.push(src + ': ' + e.message); }
  }
  throw new Error('логотип не найден (' + why.join('; ') + ')');
}

/* ───────── Расстановка своих медиа по кадрам (/place) ───────── */
const PLACE_SYSTEM = `Ты — монтажёр коротких вертикальных видео. Даны реплики сценария (с номерами с 0) и медиа, которые добавил автор, с его описанием.
Для КАЖДОГО медиа выбери реплику, к смыслу которой оно подходит лучше всего. Если автор прямо указал момент в описании — следуй ему.
Оформление: mode = "card" (карточка над или под текстом, по умолчанию) или "full" (на весь кадр под затемнением — только для самых эффектных кадров, не больше одного на видео); span — сколько реплик подряд держать медиа (1–3; для видео ориентируйся на его длину ≈ 2.5 секунды на реплику); enter — вид появления, один из: pop, slide-up, slide-left, slide-right, zoom, flip, blur (для разных медиа выбирай разные).
Не ставь медиа на реплики из списка занятых и не ставь два медиа на одну реплику.`;
async function place(b, env) {
  const segs = Array.isArray(b.segments) ? b.segments : [], media = Array.isArray(b.media) ? b.media : [], busy = Array.isArray(b.busy) ? b.busy : [];
  if (!media.length || !segs.length) return { placements: [] };
  const text = 'Реплики:\n' + segs.map((t, i) => i + ': ' + t).join('\n') + '\n\nЗанятые реплики: ' + (busy.join(', ') || 'нет') +
    '\n\nМедиа:\n' + media.map((m, i) => `${i}: ${m.type === 'video' ? 'видео' : 'фото'}${m.dur ? ' (' + Math.round(m.dur) + ' с)' : ''} — ${m.desc}`).join('\n');
  const parse = d => { try { const o = JSON.parse((d.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('')); return Array.isArray(o.placements) ? o : null; } catch { return null; } };
  const d = await gemini(chain(env.SCRIPT_MODEL, SCRIPT_MODELS), {
    systemInstruction: { parts: [{ text: PLACE_SYSTEM }] },
    contents: [{ role: 'user', parts: [{ text }] }],
    generationConfig: {
      temperature: .6,
      maxOutputTokens: 1024,
      thinkingConfig: { thinkingLevel: 'low' },
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: { placements: { type: 'ARRAY', items: { type: 'OBJECT',
          properties: { media: { type: 'INTEGER' }, segment: { type: 'INTEGER' }, mode: { type: 'STRING' }, span: { type: 'INTEGER' }, enter: { type: 'STRING' } },
          required: ['media', 'segment', 'mode', 'span', 'enter'] } } },
        required: ['placements'],
      },
    },
  }, env, parse, { timeoutMs: 18000, totalBudgetMs: 35000, maxRetries: 0 });
  const o = parse(d); o.model = d._model; return o;
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const u = new URL(req.url);
    try {
      if (u.pathname === '/health') return json({ ok: true, key: !!env.GEMINI_API_KEY });
      if (u.pathname === '/photos' && req.method === 'POST') { const b = await req.json(); return json(await photos(b, env)); }
      if (!env.GEMINI_API_KEY) return json({ error: 'В воркере не задан секрет GEMINI_API_KEY' }, 500);
      if (req.method !== 'POST') return json({ error: 'Только POST' }, 405);
      const b = await req.json();
      if (u.pathname === '/script') return json(await script(b, env));
      if (u.pathname === '/idea') return json(await idea(b, env));
      if (u.pathname === '/tts') return json(await tts(b, env));
      if (u.pathname === '/logo') return json(await logo(b));
      if (u.pathname === '/place') return json(await place(b, env));
      if (u.pathname === '/visuals') return json(await visuals(b, env));
      return json({ error: 'Неизвестный маршрут' }, 404);
    } catch (e) {
      return json({ error: String(e.message || e) }, 500);
    }
  },
};