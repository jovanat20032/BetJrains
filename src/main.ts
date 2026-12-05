import './app/styles.css';
import { mountMobile } from './mobile/index.ts';
import { mountScreen } from './screen/index.ts';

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

  if (path === '/dev/game') {
    const mod = await import('./dev/game/index.ts');
    mod.mountDevGame(app);
    return;
  }

  if (path.startsWith('/dev/')) {
    app.innerHTML = `
      <div style="padding:32px;font-family:var(--font-mono)">
        <h2>BetJrains Dev Route: ${path}</h2>
        <p><a href="/" style="color:var(--accent-primary)">← Mobilna aplikacija</a> · <a href="/screen" style="color:var(--accent-primary)">/screen</a> · <a href="/dev/game" style="color:var(--accent-primary)">/dev/game</a></p>
      </div>
    `;
    return;
  }

  activeCleanup = mountMobile(app);
}

window.addEventListener('popstate', () => void mountRoute());
void mountRoute();
