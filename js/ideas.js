/* Clipzy Ideas: projects, topics and uploads persisted in browser IndexedDB. */
(function () {
  'use strict';
  const DB_NAME = 'clipzy-library';
  const DB_VERSION = 1;
  let dbPromise = null;
  let currentProjectId = null;
  let currentFolder = null;
  let objectUrls = [];
  let saveTimer = null;

  const $i = id => document.getElementById(id);
  const uid = () => (window.crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : 'cz-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('Браузер не поддерживает IndexedDB'));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('projects')) {
          const s = db.createObjectStore('projects', { keyPath: 'id' });
          s.createIndex('updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('media')) {
          const s = db.createObjectStore('media', { keyPath: 'id' });
          s.createIndex('kind', 'kind');
          s.createIndex('createdAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('topics')) {
          const s = db.createObjectStore('topics', { keyPath: 'id' });
          s.createIndex('updatedAt', 'updatedAt');
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
      request.onerror = () => { dbPromise = null; reject(request.error); };
      request.onblocked = () => reject(new Error('Хранилище занято другой вкладкой Clipzy'));
    });
    return dbPromise;
  }

  async function dbRequest(storeName, mode, action) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const req = action(tx.objectStore(storeName));
      let result;
      req.onsuccess = () => { result = req.result; };
      req.onerror = () => reject(req.error || new Error('Ошибка IndexedDB'));
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error('Ошибка транзакции'));
      tx.onabort = () => reject(tx.error || new Error('Операция отменена'));
    });
  }

  const all = name => dbRequest(name, 'readonly', s => s.getAll());
  const get = (name, id) => dbRequest(name, 'readonly', s => s.get(id));
  const put = (name, value) => dbRequest(name, 'readwrite', s => s.put(value));
  const del = (name, id) => dbRequest(name, 'readwrite', s => s.delete(id));
  const norm = text => String(text || '').trim().toLowerCase().replace(/\\s+/g, ' ');

  function el(tag, cls, text) {
    const out = document.createElement(tag);
    if (cls) out.className = cls;
    if (text !== undefined) out.textContent = text;
    return out;
  }

  function date(value) {
    try {
      return new Date(value).toLocaleString('ru-RU', {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit'
      });
    } catch { return ''; }
  }

  function button(label, cls, fn) {
    const b = el('button', 'ideas-action' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }

  async function refreshCounts() {
    try {
      const [projects, media, topics] = await Promise.all([all('projects'), all('media'), all('topics')]);
      const counts = {
        projects: projects.length,
        photos: media.filter(x => x.kind === 'photo').length,
        videos: media.filter(x => x.kind === 'video').length,
        gifs: media.filter(x => x.kind === 'gif').length,
        topics: topics.length
      };
      Object.keys(counts).forEach(key => {
        const target = $i('ideas-count-' + key);
        if (target) target.textContent = String(counts[key]);
      });
    } catch (error) {
      console.warn('Clipzy Ideas: счётчики недоступны', error);
    }
  }

  async function saveTopic(text, projectId) {
    const value = String(text || '').trim();
    if (!value) return;
    const records = await all('topics');
    const existing = records.find(x => norm(x.text) === norm(value));
    const now = new Date().toISOString();
    if (existing) {
      existing.uses = (existing.uses || 1) + 1;
      existing.updatedAt = now;
      if (projectId) existing.lastProjectId = projectId;
      await put('topics', existing);
    } else {
      await put('topics', {
        id: uid(), text: value, uses: 1, projectId: projectId || null,
        createdAt: now, updatedAt: now
      });
    }
  }

  function snapshotSegments() {
    if (typeof S === 'undefined') return [];
    return S.segs.map(s => ({
      text: String(s.text || ''), rate: Number(s.rate) || 1, ad: !!s.ad,
      icon: s.icon || '', ui: s.ui || '', fx: s.fx || '',
      fxTitle: s.fxTitle || '',
      fxItems: Array.isArray(s.fxItems) ? s.fxItems.slice() : [],
      fxValues: Array.isArray(s.fxValues) ? s.fxValues.slice() : [],
      brands: Array.isArray(s.brands)
        ? s.brands.map(b => ({ name: b.name || '', domain: b.domain || '' }))
        : []
    }));
  }

  async function writeProject(id, prompt, old) {
    const now = new Date().toISOString();
    const mediaIds = (S.media || []).map(m => m.libraryId).filter(Boolean);
    const placements = (S.place || []).map(p => ({
      mediaId: p.m && p.m.libraryId,
      segmentIndex: S.segs.indexOf(p.sg),
      span: Number(p.span) || 1,
      mode: p.mode === 'full' ? 'full' : 'card',
      enter: p.enter || 'pop'
    })).filter(p => p.mediaId && p.segmentIndex >= 0);

    const record = {
      id,
      title: String(S.title || prompt || 'Без названия'),
      prompt: String(prompt || ''),
      segments: snapshotSegments(),
      background: Number(S.bg) || 0,
      speed: Number(S.speed) || 1,
      gap: Number(S.gap) || 0.15,
      tone: typeof CFG !== 'undefined' ? CFG.tone : '',
      seconds: typeof CFG !== 'undefined' ? Number(CFG.secs) : 0,
      ad: S.ad ? { name: S.ad.name || '', idea: S.ad.idea || '', link: S.ad.link || '' } : null,
      mediaIds: Array.from(new Set(mediaIds)),
      placements,
      createdAt: old && old.createdAt || now,
      updatedAt: now
    };
    await put('projects', record);
    return record;
  }

  async function startProject(prompt) {
    const id = uid();
    await writeProject(id, prompt, null);
    currentProjectId = id;
    try { await saveTopic(prompt, id); }
    catch (error) { console.warn('Clipzy Ideas: тема не сохранена', error); }
    await refreshCounts();
    return id;
  }

  async function updateCurrentProject() {
    if (!currentProjectId || typeof S === 'undefined') return;
    const old = await get('projects', currentProjectId);
    if (!old) return;
    await writeProject(currentProjectId, old.prompt, old);
    await refreshCounts();
  }

  function scheduleSave() {
    if (!currentProjectId) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      updateCurrentProject().catch(error => console.warn('Clipzy Ideas: автосохранение', error));
    }, 450);
  }

  async function saveUpload(file, options) {
    if (!file) return null;
    const opts = options || {};
    const kind = file.type === 'image/gif' ? 'gif'
      : file.type && file.type.startsWith('video/') ? 'video' : 'photo';
    const record = {
      id: uid(), kind, name: file.name || 'media',
      description: String(opts.description || file.name || '').trim(),
      mime: file.type || 'application/octet-stream',
      size: Number(file.size) || 0,
      duration: Number(opts.duration) || 0,
      blob: file,
      createdAt: new Date().toISOString()
    };
    await put('media', record);
    scheduleSave();
    await refreshCounts();
    return record.id;
  }

  function releaseUrls() {
    objectUrls.forEach(url => URL.revokeObjectURL(url));
    objectUrls = [];
  }

  function mediaCard(record) {
    const card = el('article', 'ideas-item');
    const url = URL.createObjectURL(record.blob);
    objectUrls.push(url);
    let preview;
    if (record.kind === 'video') {
      preview = el('video', 'ideas-media-preview');
      preview.src = url; preview.muted = true; preview.playsInline = true; preview.controls = true;
    } else {
      preview = el('img', 'ideas-media-preview');
      preview.src = url; preview.alt = record.name || 'Изображение';
    }
    const meta = el('div', 'ideas-item-meta');
    meta.append(
      el('span', 'ideas-tag', record.kind === 'video' ? 'ВИДЕО' : record.kind === 'gif' ? 'GIF' : 'ФОТО'),
      el('span', '', date(record.createdAt)),
      el('span', '', (record.size / 1048576).toFixed(2) + ' МБ')
    );
    const actions = el('div', 'ideas-item-actions');
    actions.appendChild(button('Удалить', 'danger', async () => {
      if (!confirm('Удалить файл из библиотеки Clipzy?')) return;
      await del('media', record.id);
      await renderFolder();
    }));
    card.append(preview, el('h4', '', record.name || 'Без названия'), meta,
      el('p', '', record.description || 'Без описания'), actions);
    return card;
  }

  function projectCard(project) {
    const card = el('article', 'ideas-item');
    const meta = el('div', 'ideas-item-meta');
    meta.append(
      el('span', 'ideas-tag', (project.segments || []).length + ' реплик'),
      el('span', '', date(project.updatedAt || project.createdAt))
    );
    const details = el('details', 'ideas-script');
    details.appendChild(el('summary', '', 'Показать сценарий'));
    const list = el('ol');
    (project.segments || []).forEach(s => list.appendChild(el('li', '', s.text || '')));
    details.appendChild(list);
    const actions = el('div', 'ideas-item-actions');
    actions.appendChild(button('Открыть в редакторе', 'primary', async () => {
      try { await restoreProject(project); }
      catch (error) { alert('Не удалось открыть проект: ' + error.message); }
    }));
    actions.appendChild(button('Удалить', 'danger', async () => {
      if (!confirm('Удалить проект?')) return;
      await del('projects', project.id);
      if (currentProjectId === project.id) currentProjectId = null;
      await renderFolder();
    }));
    card.append(
      el('h4', '', project.title || project.prompt || 'Без названия'),
      meta,
      el('p', '', project.prompt || 'Тема не указана'),
      details,
      actions
    );
    return card;
  }

  function topicCard(topic) {
    const card = el('article', 'ideas-item');
    const meta = el('div', 'ideas-item-meta');
    meta.append(
      el('span', 'ideas-tag', 'Использована ' + (topic.uses || 1) + ' раз'),
      el('span', '', date(topic.updatedAt || topic.createdAt))
    );
    const actions = el('div', 'ideas-item-actions');
    actions.appendChild(button('Вставить в создание', 'primary', () => {
      const input = document.getElementById('prompt');
      if (input) input.value = topic.text || '';
      const nav = document.querySelector('.nav[data-s="create"]');
      if (nav) nav.click();
    }));
    actions.appendChild(button('Удалить', 'danger', async () => {
      if (!confirm('Удалить тему?')) return;
      await del('topics', topic.id);
      await renderFolder();
    }));
    card.append(el('h4', '', topic.text || 'Без названия'), meta, actions);
    return card;
  }

  const folderMeta = {
    projects: ['Проекты', 'Сценарии, созданные в Clipzy.', 'Проектов пока нет', 'Создай первый сценарий — Clipzy сохранит его здесь автоматически.'],
    photos: ['Фото', 'Загруженные изображения и фотографии.', 'Фотографий пока нет', 'Добавляй изображения в редакторе — они будут храниться здесь.'],
    videos: ['Видео', 'Загруженные видеофайлы.', 'Видео пока нет', 'Загруженные видеоролики будут появляться в этой папке.'],
    gifs: ['GIF', 'Анимированные изображения GIF.', 'GIF пока нет', 'Загружай GIF через добавление собственных медиа.'],
    topics: ['Темы роликов', 'Темы, которые ты отправлял на создание сценария.', 'Тем пока нет', 'После создания сценария его тема автоматически появится здесь.']
  };

  async function openFolder(name) {
    currentFolder = name;
    const info = folderMeta[name];
    if (!info) return;
    $i('ideas-folders').hidden = true;
    $i('ideas-folder-view').hidden = false;
    $i('ideas-folder-title').textContent = info[0];
    $i('ideas-folder-desc').textContent = info[1];
    $i('ideas-search').value = '';
    $i('ideas-add-topic').hidden = name !== 'topics';
    await renderFolder();
  }

  async function renderFolder() {
    if (!currentFolder) return;
    const box = $i('ideas-items');
    const empty = $i('ideas-empty');
    const query = norm($i('ideas-search').value);
    box.replaceChildren();
    releaseUrls();

    let records = [];
    if (currentFolder === 'projects') {
      records = await all('projects');
      records.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    } else if (currentFolder === 'topics') {
      records = await all('topics');
      records.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    } else {
      const allMedia = await all('media');
      const kind = currentFolder === 'photos' ? 'photo' : currentFolder === 'videos' ? 'video' : 'gif';
      records = allMedia.filter(item => item.kind === kind);
      records.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    }

    records.filter(item => norm([
      item.title, item.prompt, item.text, item.name, item.description
    ].join(' ')).includes(query)).forEach(item => {
      box.appendChild(currentFolder === 'projects' ? projectCard(item)
        : currentFolder === 'topics' ? topicCard(item) : mediaCard(item));
    });

    const hasItems = box.childElementCount > 0;
    empty.hidden = hasItems;
    $i('ideas-empty-title').textContent = query ? 'Ничего не найдено' : folderMeta[currentFolder][2];
    $i('ideas-empty-text').textContent = query ? 'Измени поисковый запрос.' : folderMeta[currentFolder][3];
    await refreshCounts();
  }

  async function restoreProject(project) {
    for (const media of S.media || []) {
      if (media.type === 'video' && media.el) media.el.pause();
      if (media.url) URL.revokeObjectURL(media.url);
    }

    const restored = [];
    for (const id of project.mediaIds || []) {
      const record = await get('media', id);
      if (!record || !record.blob) continue;
      const url = URL.createObjectURL(record.blob);
      let mediaElement;
      if (record.kind === 'video') {
        mediaElement = document.createElement('video');
        mediaElement.muted = true; mediaElement.loop = true;
        mediaElement.playsInline = true; mediaElement.preload = 'auto';
        mediaElement.src = url;
        await new Promise((resolve, reject) => {
          mediaElement.onloadeddata = resolve;
          mediaElement.onerror = () => reject(new Error('Видео не открылось: ' + record.name));
        });
      } else {
        mediaElement = new Image();
        mediaElement.src = url;
        await mediaElement.decode();
      }
      restored.push({
        type: record.kind === 'video' ? 'video' : record.kind === 'gif' ? 'gif' : 'image',
        url, el: mediaElement, desc: record.description || record.name,
        dur: record.duration || 0, libraryId: record.id
      });
    }

    S.media = restored;
    S.segs = (project.segments || []).map(s => ({
      text: s.text || '', rate: Number(s.rate) || 1, buf: null, ad: !!s.ad,
      icon: s.icon || '', ui: s.ui || '', fx: s.fx || '',
      fxTitle: s.fxTitle || '',
      fxItems: Array.isArray(s.fxItems) ? s.fxItems.slice() : [],
      fxValues: Array.isArray(s.fxValues) ? s.fxValues.slice() : [],
      brands: Array.isArray(s.brands) ? s.brands.slice() : []
    }));
    S.place = (project.placements || []).map(p => {
      const m = restored.find(x => x.libraryId === p.mediaId);
      const sg = S.segs[p.segmentIndex];
      return m && sg ? { m, sg, span: p.span || 1, mode: p.mode || 'card', enter: p.enter || 'pop' } : null;
    }).filter(Boolean);

    S.title = project.title || '';
    S.bg = Number(project.background) || 0;
    S.speed = Number(project.speed) || 1;
    S.gap = Number(project.gap) || 0.15;
    S.ad = project.ad || null;
    S.hasTTS = false; S.pcm = null; S.logos = {};
    currentProjectId = project.id;

    $i('prompt').value = project.prompt || '';
    $i('vtitle').textContent = S.title;
    $i('result').hidden = false;
    if (typeof renderSegs === 'function') renderSegs();
    if (typeof renderMedia === 'function') renderMedia();
    if (typeof selectBg === 'function') selectBg(S.bg);
    if (typeof compute === 'function') compute();
    if (typeof loadLogos === 'function') loadLogos();

    const nav = document.querySelector('.nav[data-s="create"]');
    if (nav) nav.click();
    await updateCurrentProject();
  }

  async function addTopicManually() {
    const value = window.prompt('Тема будущего ролика:');
    if (!value || !value.trim()) return;
    await saveTopic(value.trim(), null);
    await renderFolder();
  }

  async function init() {
    if (!$i('ideas-folders')) return;
    $i('ideas-folders').addEventListener('click', event => {
      const folder = event.target.closest('[data-folder]');
      if (folder) openFolder(folder.dataset.folder).catch(error => alert(error.message));
    });
    $i('ideas-back').addEventListener('click', () => {
      currentFolder = null;
      $i('ideas-folder-view').hidden = true;
      $i('ideas-folders').hidden = false;
      releaseUrls();
    });
    $i('ideas-search').addEventListener('input', () => renderFolder().catch(console.warn));
    $i('ideas-add-topic').addEventListener('click', () => addTopicManually().catch(error => alert(error.message)));

    const segments = $i('segs');
    if (segments) {
      segments.addEventListener('input', scheduleSave);
      segments.addEventListener('change', scheduleSave);
      segments.addEventListener('click', scheduleSave);
    }
    const mediaList = $i('mlist');
    if (mediaList) {
      mediaList.addEventListener('change', scheduleSave);
      mediaList.addEventListener('click', () => setTimeout(scheduleSave, 0));
    }

    await openDB();
    await refreshCounts();
  }

  window.ClipzyIdeas = { init, saveUpload, startProject, updateCurrentProject, scheduleSave };
  init().catch(error => console.warn('Clipzy Ideas: init', error));
})();
