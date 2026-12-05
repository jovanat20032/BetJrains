import './style.css';

const app = document.getElementById('app');
if (!app) {
  throw new Error('Missing #app root element');
}

function renderPlaceholder(title: string, subtitle: string): void {
  app!.innerHTML = `
    <main style="
      display:flex;
      flex-direction:column;
      align-items:center;
      justify-content:center;
      height:100%;
      gap:16px;
      padding:24px;
      text-align:center;
      background:linear-gradient(160deg,#121826 0%,#0b0f17 100%);
    ">
      <h1 style="font-size:28px;letter-spacing:0.5px;">${title}</h1>
      <p style="color:#9aa6bd;max-width:420px;line-height:1.5;">${subtitle}</p>
      <nav style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:8px;">
        <a href="/" style="color:#7dd3fc;">/ (Mobile)</a>
        <a href="/screen" style="color:#7dd3fc;">/screen (Booth)</a>
        <a href="/dev/game" style="color:#86efac;">/dev/game (Osoba 1)</a>
        <a href="/dev/controls" style="color:#fcd34d;">/dev/controls (Osoba 2)</a>
        <a href="/dev/track" style="color:#fcd34d;">/dev/track (Osoba 2)</a>
      </nav>
    </main>
  `;
}

async function mountRoute(): Promise<void> {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';

  if (path === '/dev/game') {
    const mod = await import('./dev/game/index');
    mod.mountDevGame(app!);
    return;
  }

  if (path === '/dev/controls') {
    await import('./styles.css');
    const mod = await import('./dev/controls/index');
    mod.createControlsDemo(app!);
    return;
  }

  if (path === '/dev/track') {
    await import('./styles.css');
    const mod = await import('./dev/track/index');
    mod.createTrackPreview(app!);
    return;
  }

  if (path === '/screen') {
    renderPlaceholder('BetJrains — /screen', 'Glavni ekran na štandu (vlasnik: Osoba 3 — src/screen/).');
    return;
  }

  renderPlaceholder('BetJrains', 'Mobilni tok aplikacije (vlasnik: Osoba 3 — src/mobile/).');
}

void mountRoute();
