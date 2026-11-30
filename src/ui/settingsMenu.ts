import { settings, type Quality, type Settings } from '../settings/settings';

/**
 * Pause / settings overlay (Esc). Retro-terminal styling; built from plain DOM.
 * Milestone 1 stub: every control is wired to the settings store; audio volumes
 * are stored now and consumed once the audio engine exists (milestone 4).
 */
export class SettingsMenu {
  private root: HTMLDivElement;
  private open = false;
  onToggle?: (open: boolean) => void;
  /** in-game actions (hidden on the title screen) */
  inGame = false;
  onSave?: () => void;
  onExport?: () => void;
  onImport?: () => void;
  onQuit?: () => void;
  /** Esc is ignored while this returns true (e.g. the notebook handles it) */
  blocked: () => boolean = () => false;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ls-pause';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Settings');
    this.root.hidden = true;
    parent.appendChild(this.root);
    this.render();
    settings.subscribe(() => this.applyTextSize());
    this.applyTextSize();

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.blocked()) this.toggle();
    });
  }

  isOpen(): boolean {
    return this.open;
  }

  toggle(force?: boolean): void {
    this.open = force ?? !this.open;
    this.root.hidden = !this.open;
    if (this.open) this.render();
    this.onToggle?.(this.open);
  }

  private applyTextSize(): void {
    const scale = { small: 0.9, normal: 1, large: 1.18 }[settings.get().textSize];
    document.documentElement.style.setProperty('--ls-text-scale', String(scale));
  }

  private render(): void {
    const s = settings.get();
    this.root.innerHTML = `
      <div class="ls-pause__panel">
        <header class="ls-pause__head">
          <span class="ls-pause__title">STATION SETTINGS</span>
          <span class="ls-pause__hint">ESC to resume</span>
        </header>

        <section class="ls-pause__group">
          <h3>Display</h3>
          ${segmented('quality', 'Graphics', ['low', 'medium', 'high'], s.quality)}
          ${toggle('bloom', 'Bloom', s.bloom)}
          ${toggle('filmGrain', 'Film grain', s.filmGrain)}
          ${segmented('textSize', 'Text size', ['small', 'normal', 'large'], s.textSize)}
          ${segmented('console', 'Radio console', ['a', 'b'], s.console)}
        </section>

        <section class="ls-pause__group">
          <h3>Audio</h3>
          ${slider('volume.master', 'Master', s.volume.master)}
          ${slider('volume.music', 'Music', s.volume.music)}
          ${slider('volume.static', 'Static', s.volume.static)}
          ${slider('volume.wind', 'Wind', s.volume.wind)}
        </section>

        <section class="ls-pause__group">
          <h3>Controls</h3>
          <dl class="ls-keys">
            <dt><kbd>A</kbd> <kbd>D</kbd></dt><dd>look out the window and back</dd>
            <dt>drag empty space</dt><dd>look around (the view stays where you leave it) · right-drag works anywhere</dd>
            <dt>click &amp; drag</dt><dd>turn knobs (drag around them), move sliders</dd>
            <dt>click</dt><dd>flip switches · open the notebook · star chart · kettle and mug</dd>
            <dt>scroll</dt><dd>zoom (over a knob: turn it)</dd>
            <dt><kbd>Space</kbd></dt><dd>hold the morse key</dd>
            <dt><kbd>S</kbd> / <kbd>E</kbd></dt><dd>stand up · <kbd>E</kbd> sit back down</dd>
            <dt><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></dt><dd>walk (standing) · <kbd>Shift</kbd> hurry · click to look</dd>
            <dt><kbd>L</kbd></dt><dd>notebook (log)</dd>
            <dt><kbd>M</kbd></dt><dd>star map</dd>
            <dt><kbd>R</kbd></dt><dd>return to the relay exchange</dd>
            <dt><kbd>U</kbd></dt><dd>station workbench</dd>
            <dt><kbd>H</kbd></dt><dd>pin or put away the desk Morse card</dd>
            <dt><kbd>C</kbd></dt><dd>look at the corkboard or return to the desk</dd>
          </dl>
        </section>

        <section class="ls-pause__group">
          <h3>Systems</h3>
          ${toggle('systems.urgentSignals', 'Urgent signals', s.systems.urgentSignals)}
          ${toggle('systems.timedSignals', 'Timed signals', s.systems.timedSignals)}
          ${toggle('systems.skyEvents', 'Sky events', s.systems.skyEvents)}
          ${toggle('systems.weather', 'Weather', s.systems.weather)}
        </section>

        ${this.inGame ? `<section class="ls-pause__group">
          <h3>Log book</h3>
          <div class="ls-row ls-row--btns">
            <button type="button" data-action="save" class="ls-btn ls-btn--ghost">Save now</button>
            <button type="button" data-action="export" class="ls-btn ls-btn--ghost">Export save</button>
            <button type="button" data-action="import" class="ls-btn ls-btn--ghost">Import save</button>
          </div>
        </section>` : ''}

        <footer class="ls-pause__foot">
          <button type="button" data-action="reset" class="ls-btn ls-btn--ghost">Restore defaults</button>
          ${this.inGame ? '<button type="button" data-action="quit" class="ls-btn ls-btn--ghost">Save &amp; quit to title</button>' : ''}
          <button type="button" data-action="resume" class="ls-btn">${this.inGame ? 'Resume' : 'Back'}</button>
        </footer>
      </div>`;

    this.root.querySelectorAll<HTMLInputElement>('input[data-key]').forEach((el) => {
      el.addEventListener('input', () => {
        const key = el.dataset.key!;
        const value = el.type === 'checkbox' ? el.checked : Number(el.value);
        settings.update((d) => setPath(d, key, value));
        if (el.type === 'range') {
          const out = el.parentElement?.querySelector('output');
          if (out) out.textContent = `${Math.round(Number(el.value) * 100)}`;
        }
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('button[data-seg]').forEach((b) => {
      b.addEventListener('click', () => {
        const key = b.dataset.seg!;
        settings.update((d) => setPath(d, key, b.dataset.value!));
        this.render();
      });
    });
    this.root.querySelector('[data-action="reset"]')?.addEventListener('click', () => {
      settings.reset();
      this.render();
    });
    this.root.querySelector('[data-action="resume"]')?.addEventListener('click', () => this.toggle(false));
    this.root.querySelector('[data-action="save"]')?.addEventListener('click', () => this.onSave?.());
    this.root.querySelector('[data-action="export"]')?.addEventListener('click', () => this.onExport?.());
    this.root.querySelector('[data-action="import"]')?.addEventListener('click', () => this.onImport?.());
    this.root.querySelector('[data-action="quit"]')?.addEventListener('click', () => {
      this.toggle(false);
      this.onQuit?.();
    });
  }
}

function setPath(obj: Settings, path: string, value: unknown): void {
  const parts = path.split('.');
  let o = obj as unknown as Record<string, unknown>;
  for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]] as Record<string, unknown>;
  o[parts[parts.length - 1]] = value;
}

function toggle(key: string, label: string, on: boolean): string {
  return `<label class="ls-row"><span>${label}</span>
    <input type="checkbox" class="ls-switch" data-key="${key}" ${on ? 'checked' : ''} /></label>`;
}

function slider(key: string, label: string, v: number): string {
  return `<label class="ls-row"><span>${label}</span>
    <span class="ls-range"><input type="range" min="0" max="1" step="0.01" value="${v}" data-key="${key}" />
    <output>${Math.round(v * 100)}</output></span></label>`;
}

function segmented(key: string, label: string, options: (Quality | string)[], current: string): string {
  const btns = options
    .map(
      (o) =>
        `<button type="button" data-seg="${key}" data-value="${o}" class="${o === current ? 'is-on' : ''}" aria-pressed="${o === current}">${o}</button>`,
    )
    .join('');
  return `<div class="ls-row"><span>${label}</span><span class="ls-seg">${btns}</span></div>`;
}
