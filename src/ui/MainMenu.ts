import { describeSave, saves, SLOT_COUNT, type SaveData } from '../save/SaveStore';

/**
 * Title screen over the live sky: Continue / New game / Load / Tutorial / Settings.
 * Three save slots; starting a new game in a used slot asks before overwriting.
 */
export class MainMenu {
  private root: HTMLDivElement;
  private open = false;
  onStart?: (slot: number, isNew: boolean) => void;
  onSettings?: () => void;
  onTutorial?: () => void;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ls-title';
    this.root.hidden = true;
    parent.appendChild(this.root);
  }

  get isOpen() {
    return this.open;
  }

  show() {
    this.open = true;
    this.root.hidden = false;
    this.home();
  }

  /** Open straight on the new-game slot picker (end of the tutorial). */
  showNewGame() {
    this.show();
    this.slots('new');
  }

  hide() {
    this.open = false;
    this.root.hidden = true;
  }

  private frame(body: string) {
    this.root.innerHTML = `
      <div class="ls-title__panel">
        <h1 class="ls-title__name">Lost Signals</h1>
        <p class="ls-title__tag">a listening station at the edge of the sky</p>
        ${body}
      </div>`;
  }

  private home() {
    const last = saves.lastSlot();
    const lastSave = last ? saves.read(last) : null;
    this.frame(`
      <nav class="ls-title__menu">
        ${lastSave ? `<button type="button" data-act="continue" class="ls-title__btn is-main">Continue<small>slot ${last} · ${describeSave(lastSave)}</small></button>` : ''}
        <button type="button" data-act="new" class="ls-title__btn ${lastSave ? '' : 'is-main'}">New game</button>
        <button type="button" data-act="load" class="ls-title__btn">Load game</button>
        <button type="button" data-act="tutorial" class="ls-title__btn">Tutorial<small>learn to find and decode a signal · not saved</small></button>
        <button type="button" data-act="settings" class="ls-title__btn">Settings</button>
      </nav>`);
    this.wire({
      continue: () => last && this.start(last, false),
      new: () => this.slots('new'),
      load: () => this.slots('load'),
      tutorial: () => {
        this.hide();
        this.onTutorial?.();
      },
      settings: () => this.onSettings?.(),
    });
  }

  private slots(mode: 'new' | 'load') {
    const all = saves.all();
    const rows = all
      .map((s, i) => this.slotRow(i + 1, s, mode))
      .join('');
    this.frame(`
      <h2 class="ls-title__h2">${mode === 'new' ? 'Choose a slot for your new log' : 'Load a log'}</h2>
      <div class="ls-title__slots">${rows}</div>
      <button type="button" data-act="back" class="ls-title__btn is-ghost">Back</button>`);
    const acts: Record<string, () => void> = { back: () => this.home() };
    for (let i = 1; i <= SLOT_COUNT; i++) {
      const s = all[i - 1];
      acts[`slot${i}`] = () => {
        if (mode === 'load') {
          if (s) this.start(i, false);
        } else if (!s) this.start(i, true);
        else this.confirmOverwrite(i);
      };
      acts[`del${i}`] = () => this.confirmDelete(i, mode);
    }
    this.wire(acts);
  }

  private slotRow(i: number, s: SaveData | null, mode: 'new' | 'load') {
    const disabled = mode === 'load' && !s;
    return `<div class="ls-slot ${s ? '' : 'is-empty'}">
      <button type="button" data-act="slot${i}" class="ls-slot__main" ${disabled ? 'disabled' : ''}>
        <span class="ls-slot__n">Slot ${i}</span>
        <span class="ls-slot__d">${s ? describeSave(s) : 'empty'}</span>
      </button>
      ${s ? `<button type="button" data-act="del${i}" class="ls-slot__del" aria-label="Delete slot ${i}">✕</button>` : ''}
    </div>`;
  }

  private confirmOverwrite(i: number) {
    this.frame(`
      <h2 class="ls-title__h2">Slot ${i} already has a log.</h2>
      <p class="ls-title__p">Start over? Everything in that slot will be lost.</p>
      <nav class="ls-title__menu">
        <button type="button" data-act="yes" class="ls-title__btn is-warn">Start over in slot ${i}</button>
        <button type="button" data-act="no" class="ls-title__btn is-ghost">Cancel</button>
      </nav>`);
    this.wire({ yes: () => this.start(i, true), no: () => this.slots('new') });
  }

  private confirmDelete(i: number, mode: 'new' | 'load') {
    this.frame(`
      <h2 class="ls-title__h2">Delete slot ${i}?</h2>
      <p class="ls-title__p">This can't be undone. (Export it from the in-game menu first if you want a copy.)</p>
      <nav class="ls-title__menu">
        <button type="button" data-act="yes" class="ls-title__btn is-warn">Delete</button>
        <button type="button" data-act="no" class="ls-title__btn is-ghost">Cancel</button>
      </nav>`);
    this.wire({
      yes: () => {
        saves.remove(i);
        this.slots(mode);
      },
      no: () => this.slots(mode),
    });
  }

  private start(slot: number, isNew: boolean) {
    this.hide();
    this.onStart?.(slot, isNew);
  }

  private wire(acts: Record<string, () => void>) {
    this.root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => {
      b.addEventListener('click', () => acts[b.dataset.act!]?.());
    });
    this.root.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
  }
}
