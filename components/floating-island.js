/* Компонент плавающего острова навигации. */
window.mountClipzyIsland = async function mountClipzyIsland() {
  const response = await fetch('components/floating-island.html');
  if (!response.ok) throw new Error('Не удалось загрузить components/floating-island.html');
  const markup = await response.text();
  const mount = document.getElementById('floating-island-root');
  if (!mount) throw new Error('Не найден #floating-island-root');
  mount.innerHTML = markup;
};
