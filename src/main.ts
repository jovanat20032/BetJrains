// Router skeleton: / (mobile), /screen (booth), /dev/game, /dev/controls, /dev/track.
// Owners of each route replace the placeholder with their module's mount function.
const app = document.getElementById('app')!;
const path = window.location.pathname.replace(/\/+$/, '') || '/';

app.textContent = `BetJrains: ${path} (placeholder)`;
