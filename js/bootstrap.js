/* Загрузка HTML-страниц и подключение скриптов в правильном порядке. */
(async function bootClipzy() {
  const showBootError = (error) => {
    const box = document.getElementById('boot-error');
    if (!box) return;
    box.hidden = false;
    box.textContent = 'Не удалось запустить Clipzy: ' + (error && error.message ? error.message : error);
  };

  const loadText = async (path) => {
    const response = await fetch(path);
    if (!response.ok) throw new Error('Ошибка загрузки ' + path + ' (' + response.status + ')');
    return response.text();
  };

  const loadScript = (path) => new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = path;
    script.async = false;
    script.onload = resolve;
    script.onerror = () => reject(new Error('Не удалось подключить ' + path));
    document.body.appendChild(script);
  });

  try {
    const [createPage, libraryPage, settingsPage, newsPage, ideasPage] = await Promise.all([
      loadText('pages/create.html'),
      loadText('pages/library.html'),
      loadText('pages/settings.html'),
      loadText('pages/news.html'),
      loadText('pages/ideas.html')
    ]);

    document.getElementById('screens-root').innerHTML =
      createPage + '\n' + libraryPage + '\n' + settingsPage + '\n' + newsPage + '\n' + ideasPage;

    // Компоненты интерфейса монтируются до основного кода приложения.
    await loadScript('components/header.js');
    await loadScript('components/floating-island.js');
    await window.mountClipzyHeaders();
    await window.mountClipzyIsland();

    // Важно: это обычные скрипты, подключённые строго по порядку.
    // Они используют общие данные и функции ядра без дополнительной сборки.
    const scripts = [
      'js/core.js',
      'js/library/catalog.js',
      'js/video/engine.js',
      'js/ideas.js',
      'js/news.js',
      'js/library/media.js',
      'js/library/gallery.js',
      'js/library/scenes.js',
      'js/settings.js',
      'js/app-loop.js'
    ];

    for (const path of scripts) await loadScript(path);
  } catch (error) {
    console.error(error);
    showBootError(error);
  }
})();
