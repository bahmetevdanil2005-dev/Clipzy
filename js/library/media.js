/* Clipzy Library — user media tabs: Photos, Videos, GIF. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const defs = {
    photos: { kind: 'photo', title: 'Фото', accept: 'image/*', empty: 'Фотографий пока нет' },
    videos: { kind: 'video', title: 'Видео', accept: 'video/*', empty: 'Видео пока нет' },
    gifs: { kind: 'gif', title: 'GIF', accept: 'image/gif', empty: 'GIF пока нет' }
  };
  let activeTab = 'photos';
  let urls = [];
  const selectedMedia = new Set();

  function clearUrls() {
    urls.forEach(url => URL.revokeObjectURL(url));
    urls = [];
  }

  function make(tag, cls, value) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (value !== undefined) n.textContent = value;
    return n;
  }

  function prettyDate(value) {
    try {
      return new Date(value).toLocaleString('ru-RU', {
        day: '2-digit', month: 'short', year: 'numeric'
      });
    } catch { return ''; }
  }

  function sizeLabel(bytes) {
    const n = Number(bytes) || 0;
    return n >= 1048576 ? (n / 1048576).toFixed(1) + ' МБ' : Math.max(1, Math.round(n / 1024)) + ' КБ';
  }

  async function render(tab) {
    if (!defs[tab] || !window.ClipzyIdeas) return;
    activeTab = tab;
    const def = defs[tab];
    $('library-media-title').textContent = def.title;
    $('library-media-description').textContent = 'Файлы хранятся в библиотеке этого браузера и доступны для новых проектов.';
    $('library-media-input').accept = def.accept;
    $('library-media-input').value = '';

    const grid = $('library-media-grid');
    const empty = $('library-media-empty');
    grid.replaceChildren();
    selectedMedia.clear();
    clearUrls();

    const records = await window.ClipzyIdeas.listMedia(def.kind);
    for (const record of records) {
      const card = make('article', 'library-media-card');
      card.dataset.mediaId = record.id;
      const url = URL.createObjectURL(record.blob);
      urls.push(url);

      let preview;
      if (record.kind === 'video') {
        preview = make('video', 'library-media-preview');
        preview.src = url;
        preview.controls = true;
        preview.playsInline = true;
        preview.preload = 'metadata';
      } else {
        preview = make('img', 'library-media-preview');
        preview.src = url;
        preview.alt = record.name || def.title;
      }

      const kindLabel = record.kind === 'video' ? 'ВИДЕО' : record.kind === 'gif' ? 'GIF' : 'ФОТО';
      const meta = make('div', 'library-media-meta');
      meta.append(make('span', 'library-media-tag', kindLabel), make('span', '', prettyDate(record.createdAt)), make('span', '', sizeLabel(record.size)));

      const select = make('label', 'library-media-select');
      const checkbox = make('input'); checkbox.type='checkbox'; checkbox.addEventListener('change',()=>{checkbox.checked?selectedMedia.add(record.id):selectedMedia.delete(record.id);syncMediaSelection();});
      select.append(checkbox,make('span','','Выбрать'));
      const actions = make('div', 'library-media-actions');
      const download = make('a', '', 'Скачать');
      download.href = url;
      download.download = record.name || 'clipzy-media';
      actions.appendChild(download);

      const remove = make('button', 'delete', 'Удалить');
      remove.type = 'button';
      remove.addEventListener('click', async () => {
        if (!confirm('Удалить файл из Библиотеки? Он также будет удалён из привязок проектов.')) return;
        try {
          await window.ClipzyIdeas.deleteMedia(record.id);
          await render(activeTab);
        } catch (error) {
          alert('Не удалось удалить файл: ' + error.message);
        }
      });
      actions.appendChild(remove);

      card.append(
        select,
        preview,
        make('h4', '', record.name || 'Без названия'),
        meta,
        make('p', 'library-media-description', record.description || 'Без описания'),
        actions
      );
      grid.appendChild(card);
    }

    const hasRecords = records.length > 0;
    syncMediaSelection();
    empty.hidden = hasRecords;
    $('library-media-empty-title').textContent = def.empty;
    $('library-media-empty-text').textContent = 'Нажми «Добавить», чтобы сохранить файл в эту папку.';
  }

  function syncMediaSelection(){
    const toolbar=$('library-media-selection');if(!toolbar)return;
    const boxes=[...$('library-media-grid').querySelectorAll('.library-media-select input')];
    toolbar.hidden=false;
    $('library-media-selected-count').textContent='Выбрано: '+selectedMedia.size;
    $('library-media-delete-selected').disabled=!selectedMedia.size;
    $('library-media-select-all').checked=boxes.length>0&&boxes.every(box=>box.checked);
    $('library-media-select-all').indeterminate=boxes.some(box=>box.checked)&&!$('library-media-select-all').checked;
  }
  async function deleteSelectedMedia(){
    const ids=[...selectedMedia];if(!ids.length)return;
    if(!confirm('Удалить выбранные файлы ('+ids.length+') из Библиотеки? Они также будут удалены из привязок проектов.'))return;
    for(const id of ids)await window.ClipzyIdeas.deleteMedia(id);
    selectedMedia.clear();await render(activeTab);
  }
  async function upload(file) {
    if (!file || !window.ClipzyIdeas) return;
    const actualTab = file.type === 'image/gif' ? 'gifs'
      : file.type && file.type.startsWith('video/') ? 'videos'
      : file.type && file.type.startsWith('image/') ? 'photos'
      : null;

    if (!actualTab) {
      alert('Поддерживаются изображения, GIF и видеофайлы.');
      return;
    }

    try {
      await window.ClipzyIdeas.saveUpload(file, { description: file.name });
      if (actualTab !== activeTab) {
        const tabButton = document.querySelector('.tab[data-t="' + actualTab + '"]');
        if (tabButton) tabButton.click();
        else await render(actualTab);
      } else {
        await render(activeTab);
      }
    } catch (error) {
      alert('Не удалось сохранить файл: ' + error.message);
    }
  }

  function init() {
    const input = $('library-media-input');
    if (!input) return;
    $('library-media-delete-selected').addEventListener('click',()=>deleteSelectedMedia().catch(error=>alert('Не удалось удалить файлы: '+error.message)));
    $('library-media-select-all').addEventListener('change',event=>{$('library-media-grid').querySelectorAll('.library-media-select input').forEach(box=>{box.checked=event.target.checked;const card=box.closest('[data-media-id]');if(card){event.target.checked?selectedMedia.add(card.dataset.mediaId):selectedMedia.delete(card.dataset.mediaId)}});syncMediaSelection();});
    input.addEventListener('change', async event => {
      const file = event.target.files && event.target.files[0];
      if (file) await upload(file);
      input.value = '';
    });
  }

  window.renderClipzyLibraryMedia = render;
  init();
})();
