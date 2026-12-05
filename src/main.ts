import './app/styles.css';
import { mountMobile } from './mobile/index.ts';
import { mountScreen } from './screen/index.ts';

type MountFn = (container: HTMLElement) => void | (() => void);
interface DevModule {
  default?: MountFn;
  mount?: MountFn;
}

// Auto-discover teammates' dev pages if they add them under src/dev/*.ts
const devPages = import.meta.glob<DevModule>('./dev/*.ts');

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

  if (path.startsWith('/dev/')) {
    const slug = path.slice('/dev/'.length);
    const loader = devPages[`./dev/${slug}.ts`];
    if (loader) {
      const mod = await loader();
      const fn = mod.mount ?? mod.default;
      if (fn) {
        const res = fn(app);
        activeCleanup = typeof res === 'function' ? res : null;
        return;
      }
    }
    app.innerHTML = `
      <div style="padding:32px;font-family:var(--font-mono)">
        <h2>BetJrains Dev Route: ${path}</h2>
        <p style="color:var(--text-secondary)">Čeka se modul <code>src/dev/${slug}.ts</code> sa exportovanom <code>mount(el)</code> funkcijom.</p>
        <p><a href="/" style="color:var(--accent-primary)">← Nazad na mobilnu aplikaciju</a> · <a href="/screen" style="color:var(--accent-primary)">Glavni ekran (/screen)</a></p>
      </div>
    `;
    return;
  }

  activeCleanup = mountMobile(app);
}

window.addEventListener('popstate', () => void mountRoute());
void mountRoute();
