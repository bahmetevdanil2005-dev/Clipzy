/* Clipzy Ideas: projects, topics and uploads persisted in browser IndexedDB. */
(function () {
  'use strict';
  const DB_NAME = 'clipzy-library';
  const DB_VERSION = 1;
  let dbPromise = null;
  let currentProjectId = null;
  let currentFolder = null;
  let saveTimer = null;
  const selectedRecords = new Set();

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
      const [projects, topics] = await Promise.all([all('projects'), all('topics')]);
      const counts = {
        projects: projects.length,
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
      bgIndex: Number.isInteger(s.bgIndex) ? s.bgIndex : null,
      textAnim: Number.isInteger(s.textAnim) ? s.textAnim : null,
      iconPosition: s.iconPosition || '',
      iconX: Number(s.iconX)||0, iconY: Number(s.iconY)||0, iconEditorScale: Number(s.iconEditorScale)||1,
      iconScale: Number(s.iconScale) || 1,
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
      enter: p.enter || 'pop',
      editorX: Number(p.m && p.m.editorX) || 0,
      editorY: Number(p.m && p.m.editorY) || 0,
      editorScale: Number(p.m && p.m.editorScale) || 1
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

  function projectCard(project) {
    const card = el('article', 'ideas-item');
    card.dataset.recordId = project.id;
    card.dataset.recordType = 'project';
    const select = el('label', 'ideas-select-label');
    const checkbox = el('input'); checkbox.type = 'checkbox'; checkbox.className = 'ideas-record-select'; checkbox.checked = selectedRecords.has('project:'+project.id);
    checkbox.addEventListener('change', () => { checkbox.checked ? selectedRecords.add('project:'+project.id) : selectedRecords.delete('project:'+project.id); syncSelectionToolbar(); });
    select.append(checkbox, el('span', '', 'Выбрать'));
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
      select,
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
    card.dataset.recordId = topic.id;
    card.dataset.recordType = 'topic';
    const select = el('label', 'ideas-select-label');
    const checkbox = el('input'); checkbox.type = 'checkbox'; checkbox.className = 'ideas-record-select'; checkbox.checked = selectedRecords.has('topic:'+topic.id);
    checkbox.addEventListener('change', () => { checkbox.checked ? selectedRecords.add('topic:'+topic.id) : selectedRecords.delete('topic:'+topic.id); syncSelectionToolbar(); });
    select.append(checkbox, el('span', '', 'Выбрать'));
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
    card.append(select, el('h4', '', topic.text || 'Без названия'), meta, actions);
    return card;
  }

  const folderMeta = {
    projects: ['Проекты', 'Сценарии, созданные в Clipzy.', 'Проектов пока нет', 'Создай первый сценарий — Clipzy сохранит его здесь автоматически.'],
    topics: ['Темы роликов', 'Темы, которые ты отправлял на создание сценария.', 'Тем пока нет', 'После создания сценария его тема автоматически появится здесь.'],
    analytics: ['Аналитика тем роликов', 'Будущая статистика и результаты по темам видеороликов.', 'Аналитика скоро появится', 'Этот раздел пока заглушка. Позже здесь будут собираться результаты и статистика тем роликов.']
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

  function syncSelectionToolbar() {
    const toolbar=$i('ideas-selection-toolbar'); if(!toolbar)return;
    const count=selectedRecords.size;
    toolbar.hidden=false;
    $i('ideas-selected-count').textContent='Выбрано: '+count;
    $i('ideas-delete-selected').disabled=!count;
    const boxes=[...$i('ideas-items').querySelectorAll('.ideas-record-select')];
    $i('ideas-select-all').checked=boxes.length>0&&boxes.every(box=>box.checked);
    $i('ideas-select-all').indeterminate=boxes.some(box=>box.checked)&&!$i('ideas-select-all').checked;
  }
  async function deleteSelectedRecords() {
    const entries=[...selectedRecords];
    if(!entries.length)return;
    if(!confirm('Удалить выбранные элементы ('+entries.length+')? Это действие нельзя отменить.'))return;
    for(const entry of entries){
      const split=entry.indexOf(':'),type=entry.slice(0,split),id=entry.slice(split+1);
      await del(type==='project'?'projects':'topics',id);
      if(type==='project'&&currentProjectId===id)currentProjectId=null;
      selectedRecords.delete(entry);
    }
    await renderFolder();
  }

  async function renderFolder() {
    if (!currentFolder) return;
    const box = $i('ideas-items');
    const empty = $i('ideas-empty');
    const query = norm($i('ideas-search').value);
    box.replaceChildren();
    selectedRecords.clear();

    let records = [];
    if (currentFolder === 'projects') {
      records = await all('projects');
      records.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    } else if (currentFolder === 'topics') {
      records = await all('topics');
      records.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    }
    // Аналитика тем пока намеренно является заглушкой.

    records.filter(item => norm([
      item.title, item.prompt, item.text, item.name
    ].join(' ')).includes(query)).forEach(item => {
      box.appendChild(currentFolder === 'projects' ? projectCard(item) : topicCard(item));
    });

    const hasItems = box.childElementCount > 0;
    syncSelectionToolbar();
    empty.hidden = hasItems;
    $i('ideas-empty-title').textContent = query
      ? 'Ничего не найдено'
      : folderMeta[currentFolder][2];
    $i('ideas-empty-text').textContent = query
      ? 'Измени поисковый запрос.'
      : folderMeta[currentFolder][3];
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
        dur: record.duration || 0, libraryId: record.id,
        editorX: Number((project.placements || []).find(p=>p.mediaId===record.id)?.editorX)||0,
        editorY: Number((project.placements || []).find(p=>p.mediaId===record.id)?.editorY)||0,
        editorScale: Number((project.placements || []).find(p=>p.mediaId===record.id)?.editorScale)||1
      });
    }

    S.media = restored;
    S.segs = (project.segments || []).map(s => ({
      text: s.text || '', rate: Number(s.rate) || 1, buf: null, ad: !!s.ad,
      icon: s.icon || '', ui: s.ui || '', fx: s.fx || '',
      fxTitle: s.fxTitle || '',
      fxItems: Array.isArray(s.fxItems) ? s.fxItems.slice() : [],
      fxValues: Array.isArray(s.fxValues) ? s.fxValues.slice() : [],
      bgIndex: Number.isInteger(s.bgIndex) ? s.bgIndex : undefined,
      textAnim: Number.isInteger(s.textAnim) ? s.textAnim : undefined,
      iconPosition: s.iconPosition || '',
      iconX: Number(s.iconX)||0, iconY: Number(s.iconY)||0, iconEditorScale: Number(s.iconEditorScale)||1,
      iconScale: Number(s.iconScale) || 1,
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
    });
    $i('ideas-search').addEventListener('input', () => renderFolder().catch(console.warn));
    $i('ideas-add-topic').addEventListener('click', () => addTopicManually().catch(error => alert(error.message)));
    $i('ideas-delete-selected').addEventListener('click', () => deleteSelectedRecords().catch(error => alert('Не удалось удалить: '+error.message)));
    $i('ideas-select-all').addEventListener('change', event => { $i('ideas-items').querySelectorAll('.ideas-record-select').forEach(box => { box.checked=event.target.checked; const card=box.closest('[data-record-id]'); if(card){const key=card.dataset.recordType+':'+card.dataset.recordId; event.target.checked?selectedRecords.add(key):selectedRecords.delete(key);} }); syncSelectionToolbar(); });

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

  async function listMedia(kind) {
    const records = await all('media');
    return records
      .filter(record => !kind || record.kind === kind)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }

  async function deleteMedia(id) {
    const projects = await all('projects');
    for (const project of projects) {
      const ids = Array.isArray(project.mediaIds) ? project.mediaIds : [];
      if (ids.includes(id)) {
        project.mediaIds = ids.filter(value => value !== id);
        project.placements = (project.placements || []).filter(item => item.mediaId !== id);
        project.updatedAt = new Date().toISOString();
        await put('projects', project);
      }
    }
    await del('media', id);
    await refreshCounts();
  }

  window.ClipzyIdeas = {
    init, saveUpload, startProject, updateCurrentProject, scheduleSave,
    listMedia, deleteMedia
  };
  init().catch(error => console.warn('Clipzy Ideas: init', error));
})();
