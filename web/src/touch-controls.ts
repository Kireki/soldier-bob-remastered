import './touch-controls.css';

function button(name: string, label: string) {
  const control = document.createElement('button');
  control.id = 'touch-' + name;
  control.type = 'button';
  control.setAttribute('aria-label', label);
  control.setAttribute('aria-pressed', 'false');
  control.innerHTML = `<span aria-hidden="true">
    <svg viewBox="0 0 11 11" fill="currentColor">
      <path d="M0 5h1V4h1V3h1V2h1V1h2v3h5v3H6v3H4V9H3V8H2V7H1V6H0z"/>
    </svg>
    ${name === 'jump' ? 'Jump' : ''}
  </span>`;
  return control;
}

export class TouchControls {
  private readonly panel = document.createElement('div');
  private readonly left = button('left', 'Move left');
  private readonly right = button('right', 'Move right');
  private readonly jump = button('jump', 'Jump');
  private readonly fingers = new Map<number, HTMLButtonElement | null>();
  private direction = 0;
  private jumpQueued = false;

  constructor(parent: HTMLElement) {
    const panel = this.panel;
    panel.id = 'touch-controls';
    panel.hidden = true;
    panel.append(this.left, this.jump, this.right);
    parent.append(panel);

    panel.addEventListener('contextmenu', event => event.preventDefault());
    panel.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      panel.setPointerCapture(event.pointerId);
      this.track(event);
    });
    panel.addEventListener('pointermove', event => {
      if (this.fingers.has(event.pointerId)) this.track(event);
    });
    const release = (event: PointerEvent) => {
      if (this.fingers.delete(event.pointerId)) this.sync();
    };
    panel.addEventListener('pointerup', release);
    panel.addEventListener('pointercancel', release);
    panel.addEventListener('lostpointercapture', release);
  }

  private track(event: PointerEvent) {
    // Capture guarantees release outside the button. Hit-test the actual finger
    // position so it can also slide to another button or rest in a neutral area.
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const zone = target instanceof HTMLButtonElement && this.panel.contains(target) ? target : null;
    if (this.fingers.get(event.pointerId) === zone) return;
    this.fingers.set(event.pointerId, zone);
    this.sync();
  }

  private sync() {
    const held = new Set(this.fingers.values());
    this.direction = Number(held.has(this.right)) - Number(held.has(this.left));
    for (const control of [this.left, this.right, this.jump]) {
      const down = held.has(control);
      if (control === this.jump && down && control.getAttribute('aria-pressed') !== 'true') {
        this.jumpQueued = true;
      }
      control.setAttribute('aria-pressed', String(down));
    }
  }

  get move() { return this.direction; }

  consumeJump() {
    const queued = this.jumpQueued;
    this.jumpQueued = false;
    return queued;
  }

  reset() {
    for (const id of this.fingers.keys()) {
      if (this.panel.hasPointerCapture(id)) this.panel.releasePointerCapture(id);
    }
    this.fingers.clear();
    this.jumpQueued = false;
    this.sync();
  }

  setActive(active: boolean) {
    this.reset();
    this.panel.hidden = !active;
  }

  destroy() {
    this.reset();
    this.panel.remove();
  }
}
