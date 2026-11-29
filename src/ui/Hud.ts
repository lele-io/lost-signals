/**
 * Quiet on-screen guidance: view-switch chips at the screen edges (clickable),
 * a context prompt at the bottom, a small "Esc · menu & controls" tag, and toasts.
 */
export class Hud {
  private root: HTMLDivElement;
  private left: HTMLButtonElement;
  private right: HTMLButtonElement;
  private prompt: HTMLDivElement;
  private esc: HTMLDivElement;
  private toasts: HTMLDivElement;
  private crosshair: HTMLDivElement;
  private conditions: HTMLDivElement;
  private lens: HTMLDivElement;
  private viewLeft: string | null = null;
  private viewRight: string | null = null;
  onLeft?: () => void;
  onRight?: () => void;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ls-hud';
    this.root.innerHTML = `
      <button type="button" class="ls-hud__nav ls-hud__nav--l" hidden></button>
      <button type="button" class="ls-hud__nav ls-hud__nav--r" hidden></button>
      <div class="ls-hud__prompt" hidden></div>
      <div class="ls-hud__esc"><kbd>Esc</kbd> menu &amp; controls</div>
      <div class="ls-hud__cross" hidden></div>
      <div class="ls-hud__lens" hidden><i></i><span></span></div>
      <div class="ls-hud__status">
        <div class="ls-hud__conditions" hidden></div>
        <div class="ls-hud__toasts" aria-live="polite"></div>
      </div>`;
    parent.appendChild(this.root);
    this.left = this.root.querySelector('.ls-hud__nav--l')!;
    this.right = this.root.querySelector('.ls-hud__nav--r')!;
    this.prompt = this.root.querySelector('.ls-hud__prompt')!;
    this.esc = this.root.querySelector('.ls-hud__esc')!;
    this.toasts = this.root.querySelector('.ls-hud__toasts')!;
    this.crosshair = this.root.querySelector('.ls-hud__cross')!;
    this.conditions = this.root.querySelector('.ls-hud__conditions')!;
    this.lens = this.root.querySelector('.ls-hud__lens')!;
    this.left.addEventListener('click', () => this.onLeft?.());
    this.right.addEventListener('click', () => this.onRight?.());
  }

  set visible(v: boolean) {
    this.root.hidden = !v;
  }

  /** Edge chips: null hides one. */
  nav(left: string | null, right: string | null) {
    if (this.viewLeft !== left) {
      this.viewLeft = left;
      this.left.hidden = !left;
      if (left) this.left.innerHTML = `<span class="ls-hud__arrow">◂</span><kbd>A</kbd> ${left}`;
    }
    if (this.viewRight !== right) {
      this.viewRight = right;
      this.right.hidden = !right;
      if (right) this.right.innerHTML = `${right} <kbd>D</kbd><span class="ls-hud__arrow">▸</span>`;
    }
  }

  /** Bottom prompt; accepts simple HTML (kbd tags). Empty string hides it. */
  say(html: string) {
    this.prompt.hidden = !html;
    if (this.prompt.innerHTML !== html) this.prompt.innerHTML = html;
  }

  set daily(text: string) {
    if (this.conditions.textContent !== text) this.conditions.textContent = text;
  }

  set showDaily(visible: boolean) {
    this.conditions.hidden = !visible || !this.conditions.textContent;
  }

  set observing(label: string | undefined) {
    this.lens.hidden = !label;
    const caption = this.lens.lastElementChild!;
    if (caption.textContent !== (label ?? '')) caption.textContent = label ?? '';
  }

  set cross(on: boolean) {
    this.crosshair.hidden = !on;
  }

  set escHint(on: boolean) {
    this.esc.hidden = !on;
  }

  toast(text: string, seconds = 3.5) {
    const el = document.createElement('div');
    el.className = 'ls-toast';
    el.textContent = text;
    this.toasts.appendChild(el);
    requestAnimationFrame(() => el.classList.add('is-on'));
    setTimeout(() => {
      el.classList.remove('is-on');
      setTimeout(() => el.remove(), 600);
    }, seconds * 1000);
  }
}
