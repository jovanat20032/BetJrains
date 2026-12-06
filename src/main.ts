import './styles.css';
import './app/styles.css';
import { mountMobile } from './mobile/index.ts';
import { mountScreen } from './screen/index.ts';
import { registerServiceWorker } from './sw/register.ts';

const app = document.getElementById('app')!;
let activeCleanup: (() => void) | null = null;

async function mountRoute(): Promise<void> {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }

  const path = window.location.pathname.replace(/\/+$/, '') || '/';

  if (path === '/screen') {
    activeCleanup = mountScreen(app);
    return;
  }

  if (path === '/admin') {
    const mod = await import('./admin/index.ts');
    activeCleanup = mod.mountAdmin(app);
    return;
  }

  if (path === '/dev/game') {
    const mod = await import('./dev/game/index.ts');
    mod.mountDevGame(app);
    return;
  }

  if (path === '/dev/controls') {
    const mod = await import('./dev/controls/index.ts');
    activeCleanup = mod.createControlsDemo(app);
    return;
  }

  if (path === '/dev/track') {
    const mod = await import('./dev/track/index.ts');
    mod.createTrackPreview(app);
    return;
  }

  if (path === '/dev/tokens') {
    const mod = await import('./dev/tokens/index.ts');
    activeCleanup = mod.mountTokenShowcase(app);
    return;
  }

  activeCleanup = mountMobile(app);
}

window.addEventListener('popstate', () => void mountRoute());
void mountRoute();
registerServiceWorker();
