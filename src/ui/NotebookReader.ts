import notebook from '../data/notebook.json';
import type { LogEntry } from '../save/SaveStore';
import senders from '../data/senders.json';

interface Page {
  tab: string;
  title: string;
  html: string;
}

const TABS = ['Guide', 'Morse', 'Ciphers', 'Patterns', 'Stars', 'Log'];

/**
 * The operator's notebook as a hand-written two-page spread. Reference pages come
 * from src/data/notebook.json; the Log section is built from the save's log.
 * ← / → (or A / D, or the page corners) flip pages; Esc or the ribbon closes it.
 */
export class NotebookReader {
  private root: HTMLDivElement;
  private open = false;
  private spread = 0; // index of the left page
  private pages: Page[] = [];
  getLog: () => LogEntry[] = () => [];
  private sort: 'date' | 'sender' = 'date';
  onClose?: () => void;
  onPage?: (page: number) => void;
  onPinMorse?: () => void;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ls-book';
    this.root.hidden = true;
    parent.appendChild(this.root);
    window.addEventListener('keydown', (e) => {
      if (!this.open) return;
      const k = e.key.toLowerCase();
      if (k === 'arrowright' || k === 'd') this.flip(1);
      else if (k === 'arrowleft' || k === 'a') this.flip(-1);
      else if (k === 'escape' || k === 'l') {
        e.stopImmediatePropagation();
        this.close();
      } else return;
      e.preventDefault();
    }, true);
  }

  get isOpen() {
    return this.open;
  }

  show(atTab?: string, page?: number) {
    this.build();
    this.open = true;
    this.root.hidden = false;
    if (atTab) this.goTab(atTab);
    else if (page !== undefined) this.spread = Math.max(0, Math.min(page - (page % 2), this.pages.length - 1));
    this.render();
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.root.hidden = true;
    this.onClose?.();
  }

  private build() {
    const ref = (notebook.pages as Page[]).slice();
    const names = senders.senders as Record<string, { name: string }>;
    const raw = this.getLog();
    const log =
      this.sort === 'date'
        ? [...raw].sort((a, b) => (a.decodedAt ?? a.receivedAt).localeCompare(b.decodedAt ?? b.receivedAt))
        : [...raw].sort((a, b) => a.sender.localeCompare(b.sender) || a.receivedAt.localeCompare(b.receivedAt));
    // open threads: senders with decoded messages, and how many are unfinished
    const threads = Object.entries(
      raw.reduce<Record<string, { done: number; open: number }>>((acc, e) => {
        const k = e.sender;
        acc[k] ??= { done: 0, open: 0 };
        if (e.complete) acc[k].done++;
        else acc[k].open++;
        return acc;
      }, {}),
    )
      .map(([k, v]) => `${names[k]?.name ?? k}: ${v.done} decoded${v.open ? `, ${v.open} unfinished` : ''}`)
      .join(' · ');
    const bar = `<div class="ls-logbar">sort by <button type="button" data-sort="date" class="${this.sort === 'date' ? 'is-on' : ''}">date</button><button type="button" data-sort="sender" class="${this.sort === 'sender' ? 'is-on' : ''}">sender</button></div>${threads ? `<div class="ls-threads">${threads}</div>` : ''}`;
    const logPages: Page[] = [];
    if (!log.length) {
      logPages.push({ tab: 'Log', title: 'Log', html: "<p class='note'>Nothing logged yet. Lock onto a signal and decode it; it'll be written down here.</p>" });
    } else {
      const per = 3;
      // the first page also carries the sort bar
      for (let i = 0; i < log.length; i += per) {
        const html = log
          .slice(i, i + per)
          .map((e) => {
            const who = names[e.sender]?.name ?? 'unknown sender';
            const when = new Date(e.decodedAt ?? e.receivedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
            return `<div class="ls-entry ${e.complete ? '' : 'is-partial'}">
              <div class="ls-entry__h">${when} · ${e.freq.toFixed(3)} MHz · ${e.kind}</div>
              <div class="ls-entry__who">${who}${e.located ? ' · located ✦' : ''}</div>
              <div class="ls-entry__t">${escapeHtml(e.transcript || '…')}${e.complete ? '' : ' <i>(unfinished)</i>'}</div>
            </div>`;
          })
          .join('');
        logPages.push({ tab: 'Log', title: i === 0 ? 'Log' : 'Log, cont.', html: i === 0 ? bar + html : html });
      }
    }
    this.pages = [...ref, ...logPages];
    if (this.pages.length % 2) this.pages.push({ tab: 'Log', title: '', html: '' });
  }

  private goTab(tab: string) {
    const i = this.pages.findIndex((p) => p.tab === tab);
    if (i >= 0) this.spread = i - (i % 2);
  }

  private flip(dir: number) {
    const next = this.spread + dir * 2;
    if (next < 0 || next >= this.pages.length) return;
    this.spread = next;
    this.render(dir);
  }

  private render(dir = 0) {
    const L = this.pages[this.spread];
    const R = this.pages[this.spread + 1];
    const cur = L?.tab;
    const page = (p: Page | undefined, n: number) =>
      p ? `<section class="ls-book__page"><h3>${p.title}</h3>
        ${p.tab === 'Morse' && p === L ? '<button class="ls-book__pin-morse" type="button">Keep Morse card on desk</button>' : ''}
        ${p.html}<span class="ls-book__num">${n}</span></section>` : '<section class="ls-book__page"></section>';
    this.root.innerHTML = `
      <div class="ls-book__wrap ${dir ? (dir > 0 ? 'turn-next' : 'turn-prev') : ''}">
        <nav class="ls-book__tabs">${TABS.map((t) => `<button type="button" data-tab="${t}" class="${t === cur ? 'is-on' : ''}">${t}</button>`).join('')}</nav>
        <div class="ls-book__spread">
          ${page(L, this.spread + 1)}
          ${page(R, this.spread + 2)}
          <button type="button" class="ls-book__corner ls-book__corner--l" aria-label="Previous page" ${this.spread === 0 ? 'hidden' : ''}></button>
          <button type="button" class="ls-book__corner ls-book__corner--r" aria-label="Next page" ${this.spread + 2 >= this.pages.length ? 'hidden' : ''}></button>
        </div>
        <div class="ls-book__foot"><kbd>←</kbd><kbd>→</kbd> turn pages · <kbd>Esc</kbd> close</div>
        <button type="button" class="ls-book__close" aria-label="Close notebook">close</button>
      </div>`;
    this.root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        this.goTab(b.dataset.tab!);
        this.render(0);
      }),
    );
    this.root.querySelector('.ls-book__corner--l')?.addEventListener('click', () => this.flip(-1));
    this.root.querySelector('.ls-book__corner--r')?.addEventListener('click', () => this.flip(1));
    this.root.querySelector('.ls-book__close')?.addEventListener('click', () => this.close());
    this.root.querySelector('.ls-book__pin-morse')?.addEventListener('click', () => this.onPinMorse?.());
    this.root.querySelectorAll<HTMLButtonElement>('[data-sort]').forEach((b) =>
      b.addEventListener('click', () => {
        this.sort = b.dataset.sort as 'date' | 'sender';
        this.build();
        this.goTab('Log');
        this.render(0);
      }),
    );
    this.onPage?.(this.spread);
  }
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
