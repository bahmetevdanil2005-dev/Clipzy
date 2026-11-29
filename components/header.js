/* Компонент шапки: подставляет components/header.html во все страницы. */
window.mountClipzyHeaders = async function mountClipzyHeaders() {
  const response = await fetch('components/header.html');
  if (!response.ok) throw new Error('Не удалось загрузить components/header.html');
  const markup = await response.text();

  document.querySelectorAll('[data-page-header]').forEach((mount) => {
    const template = document.createElement('template');
    template.innerHTML = markup.trim();
    const header = template.content.firstElementChild;
    header.querySelector('[data-header-title]').textContent = mount.dataset.pageHeader || '';
    mount.replaceWith(header);
  });
};
