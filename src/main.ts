import './styles.css';
import { createControlsDemo } from './dev/controls';
import { createTrackPreview } from './dev/track';

const pages = {
  '/': 'BetJrains — mobilna igra',
  '/screen': 'Ekran štanda',
  '/dev/game': 'Probni prikaz igre',
  '/dev/controls': 'Probni prikaz kontrola',
  '/dev/track': 'Probni prikaz staze',
};

const app = document.querySelector<HTMLDivElement>('#app');

if (!app) {
  throw new Error('Nedostaje #app element.');
}

const appRoot = app;

function renderNavigation(): HTMLElement {
  const navigation = document.createElement('nav');
  for (const [path, label] of Object.entries(pages)) {
    const link = document.createElement('a');
    link.href = path;
    link.textContent = label;
    navigation.append(link);
  }
  return navigation;
}

const currentPath = window.location.pathname;
if (currentPath === '/dev/controls') {
  createControlsDemo(appRoot);
  appRoot.append(renderNavigation());
} else if (currentPath === '/dev/track') {
  createTrackPreview(appRoot);
  appRoot.append(renderNavigation());
} else {
  const title = pages[currentPath as keyof typeof pages] ?? 'BetJrains';
  const heading = document.createElement('h1');
  heading.textContent = title;

  const message = document.createElement('p');
  message.textContent = 'Zajednički Vite/TypeScript scaffold je spreman.';
  appRoot.replaceChildren(heading, message, renderNavigation());
}