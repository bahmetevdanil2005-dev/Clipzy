# Clipzy — разложенная по файлам версия

Проект разбит на отдельные HTML-компоненты, страницы, стили и JavaScript-файлы. Внутреннюю логику генерации, озвучки, предпросмотра, библиотеки и экспорта я сохранил из исходного файла; вынес её по назначению, не переписывая алгоритмы.

## Структура

```text
clipzy_split/
├── index.html
├── components/
│   ├── header.html
│   ├── header.js
│   ├── floating-island.html
│   └── floating-island.js
├── pages/
│   ├── create.html
│   ├── library.html
│   └── settings.html
├── styles/
│   ├── app.css
│   ├── header.css
│   └── floating-island.css
└── js/
    ├── bootstrap.js
    ├── core.js
    ├── settings.js
    ├── app-loop.js
    ├── video/
    │   └── engine.js
    └── library/
        ├── catalog.js
        ├── gallery.js
        └── scenes.js
```

## Что где менять

- **Шапка:** `components/header.html`, `components/header.js`, `styles/header.css`.
- **Плавающий остров:** `components/floating-island.html`, `components/floating-island.js`, `styles/floating-island.css`.
- **Страница создания:** `pages/create.html`; её логика, рендер, Gemini TTS и экспорт — `js/video/engine.js`.
- **Библиотека:** разметка — `pages/library.html`; каталог фонов и иконок — `js/library/catalog.js`; карточки/анимации и фильтры — `js/library/gallery.js`; HTML/CSS UI-сцен и курсоров — `js/library/scenes.js`.
- **Настройки:** разметка — `pages/settings.html`; поведение — `js/settings.js`; сохранение и общие цвета — `js/core.js`.
- **Общие стили:** `styles/app.css`.
- **Порядок запуска и связи файлов:** `js/bootstrap.js`.

## Запуск

Проект использует `fetch()` для загрузки HTML-фрагментов, поэтому открывай его через локальный HTTP-сервер или размещай на хостинге, а не через `file://`.

Например, из папки `clipzy_split`:

```bash
python -m http.server 8000
```

Затем открой `http://localhost:8000`.

## Внешние зависимости

- Google Fonts загружаются из Google Fonts, как и в исходнике.
- API Worker оставлен с исходным адресом в `js/core.js` / `js/video/engine.js` без изменения.
- Кодек Mediabunny подгружается во время экспорта из CDN, как и в исходнике.
- Работа генерации сценария и озвучки по-прежнему зависит от доступности исходного API Worker.

## Важное про порядок скриптов

`js/bootstrap.js` загружает файлы по очереди. Не меняй порядок подключения без проверки зависимостей: `core.js` → каталог → движок видео → интерфейс библиотеки → UI-сцены → настройки → главный цикл.
