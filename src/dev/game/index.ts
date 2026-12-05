export function mountDevGame(container: HTMLElement): void {
  container.innerHTML = `
    <div style="
      display:flex;
      flex-direction:column;
      align-items:center;
      justify-content:center;
      height:100%;
      gap:12px;
      background:#0d1017;
      color:#f4f6fb;
    ">
      <h1>/dev/game</h1>
      <p style="color:#9aa6bd;">Milestone 0 scaffold ready. Phase 1 game engine coming next.</p>
    </div>
  `;
}
