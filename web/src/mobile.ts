import './mobile.css';

// iPadOS can request desktop sites with a Macintosh user agent.
export const isMobile = /Android|iPhone|iPad|iPod|Mobile|Tablet|Silk\//i.test(navigator.userAgent)
  || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export class LandscapePrompt {
  private readonly portrait = window.matchMedia('(orientation: portrait)');
  private readonly dialog = document.createElement('dialog');

  constructor(private readonly onPortrait: () => void) {
    const dialog = this.dialog;
    dialog.id = 'landscape-prompt';
    dialog.className = 'panel';
    dialog.setAttribute('closedby', 'none');
    dialog.setAttribute('aria-labelledby', 'landscape-title');
    dialog.setAttribute('aria-describedby', 'landscape-hint');
    dialog.innerHTML = `
      <svg aria-hidden="true" viewBox="0 0 32 26" shape-rendering="crispEdges">
        <path fill="#f3bb5f" d="M7 8V5h1V3h2V2h2V1h8V0h1v1h1v1h1v1h1v1h-1v1h-1v1h-1v1h-1V5h-8v1h-2v2z"/>
        <path fill="#fff0bd" d="M2 10h28v1h1v13h-1v1H2v-1H1V11h1z"/>
        <path fill="#102328" d="M4 11h23v13H4zM28 16h2v3h-2z"/>
        <path fill="#ffb77a" d="M5 12h21v11H5z"/>
        <path fill="#71894a" d="M5 21h21v2H5z"/>
        <image href="${import.meta.env.BASE_URL}favicon.png" x="10" y="12" width="10" height="10"/>
      </svg>
      <h2 id="landscape-title">Landscape required</h2>
      <p id="landscape-hint">Rotate your device to play.</p>`;
    dialog.addEventListener('cancel', event => event.preventDefault());
    document.body.append(dialog);
    this.portrait.addEventListener('change', this.sync);
    this.sync();
  }

  get blocked() { return this.dialog.open; }

  private sync = () => {
    if (this.portrait.matches) {
      // Pause first so closing the modal returns focus to Resume or the open menu.
      this.onPortrait();
      this.dialog.showModal();
    } else {
      this.dialog.close();
    }
  };

  destroy() {
    this.portrait.removeEventListener('change', this.sync);
    this.dialog.close();
    this.dialog.remove();
  }
}
