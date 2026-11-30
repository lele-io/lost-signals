import { keyElements, MORSE, norm, pretty } from '../game/morse';
import { bookLetters, keywordDecode, readBookCode, shift, type LiveSignal } from '../game/signals';
import { almanac } from '../game/workbench';
import { morseTable } from './MorseCard';

const MESSAGE_TYPES = { morse: 'Morse code', coords: 'Sky position', cipher: 'Scrambled message', pattern: 'Repeating pattern', image: 'Hidden picture' };
import senders from '../data/senders.json';

export interface DecoderState {
  /** 0..1 of one full pass received while locked */
  progress: number;
  transcript: string;
  hintsUsed: number;
  complete: boolean;
  reply?: string;
  postscript?: string;
  decoderLevel?: number;
  morsePinned?: boolean;
  /** indices (see keyElements) of the dots and dashes heard so far, for the live tape */
  heard?: Set<number>;
}

/**
 * The cipher terminal (green CRT text). Shows what the receiver captured for the
 * locked signal (a morse tape, cipher text, pulse groups, or "watch the waterfall"),
 * tools for the signal type (shift wheel, keyword alphabet), a transcript field,
 * a check button and three progressive hints.
 */
export class Decoder {
  private root: HTMLDivElement;
  private open = false;
  private sig: LiveSignal | null = null;
  private st: DecoderState | null = null;
  private shiftK = 0;
  private keyword = '';
  onCheck?: (sig: LiveSignal, text: string) => { ok: boolean; words?: boolean[] };
  onHint?: (sig: LiveSignal) => string | null;
  onSavePartial?: (sig: LiveSignal, text: string) => void;
  onReply?: (sig: LiveSignal, option: string) => string | undefined;
  onToggleMorse?: () => boolean;
  onClose?: () => void;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ls-term';
    this.root.hidden = true;
    parent.appendChild(this.root);
    window.addEventListener('keydown', this.onKey, true);
  }

  private onKey = (e: KeyboardEvent) => {
    if (!this.open) return;
    if (e.key === 'Escape') {
      e.stopImmediatePropagation();
      e.preventDefault();
      this.close();
    }
    // Typing in the terminal must not move the camera or key the radio.
    e.stopPropagation();
  };

  dispose() {
    this.close();
    window.removeEventListener('keydown', this.onKey, true);
    this.root.remove();
  }

  get isOpen() {
    return this.open;
  }

  show(sig: LiveSignal, st: DecoderState) {
    this.sig = sig;
    this.st = st;
    this.open = true;
    this.root.hidden = false;
    this.shiftK = 0;
    this.keyword = '';
    this.render();
  }

  close() {
    if (!this.open) return;
    const input = this.root.querySelector<HTMLTextAreaElement>('.ls-term__in');
    if (input && this.sig && !this.st?.complete && input.value.trim()) this.onSavePartial?.(this.sig, input.value);
    this.open = false;
    this.root.hidden = true;
    this.onClose?.();
  }

  /** Live refresh while open (reception progress). */
  tick() {
    if (!this.open || !this.sig || !this.st) return;
    const bar = this.root.querySelector<HTMLElement>('.ls-term__bar i');
    const body = this.root.querySelector<HTMLElement>('.ls-term__rx');
    if (bar) bar.style.width = `${Math.round(this.st.progress * 100)}%`;
    const heard = String(this.st.heard?.size ?? 0);
    if (body && (body.dataset.full !== String(this.st.progress >= 1) || body.dataset.heard !== heard)) this.renderRx();
  }

  private renderRx() {
    const rx = this.root.querySelector<HTMLElement>('.ls-term__rx');
    if (!rx || !this.sig || !this.st) return;
    const full = this.st.progress >= 1;
    rx.dataset.full = String(full);
    rx.dataset.heard = String(this.st.heard?.size ?? 0);
    const d = this.sig.def;
    if (!full && (d.kind === 'morse' || d.kind === 'coords')) {
      // live tape: each dot and dash appears as it is sent; letters fill in left to right
      const k = this.sig.keying;
      const heard = this.st.heard ?? new Set<number>();
      const shown = k.letters.map((l) => [...l.code].map(() => false));
      keyElements(k).forEach((e, i) => {
        if (heard.has(i)) shown[e.letter][e.sym] = true;
      });
      const cells = k.letters.map((l, li) =>
        l.code
          ? `<span class="ls-term__sym${shown[li].every(Boolean) ? '' : ' is-partial'}">${[...l.code].map((c, si) => (shown[li][si] ? pretty(c) : '<i class="ls-term__miss">_</i>')).join('')}</span>`
          : '</span><span class="ls-term__gap">/</span><span class="ls-term__word">',
      );
      rx.innerHTML = `<span class="ls-term__word">${cells.join('')}</span>
        <div class="dim ls-term__live">${heard.size ? 'Receiving… keep the dial still. Gaps fill in on the next pass.' : 'Listening… the dots and dashes appear here as they are sent.'}</div>`;
      return;
    }
    if (!full && (d.kind === 'pattern' || d.kind === 'cipher')) {
      rx.innerHTML = `<div class="ls-term__ct">${this.liveTape(d)}</div>
        <div class="dim ls-term__live">${this.st.heard?.size ? 'Receiving… keep the dial still. Gaps fill in on the next pass.' : 'Listening… the message appears here as it is sent.'}</div>`;
      return;
    }
    if (!full) {
      rx.innerHTML = `<span class="dim">Listening… leave the dial where it is while the full message comes in.</span>`;
      return;
    }
    if (d.kind === 'morse' || d.kind === 'coords') {
      // tape: one cell per letter, words separated
      const words = d.text.toUpperCase().split(/\s+/);
      rx.innerHTML = words
        .map((w) => `<span class="ls-term__word">${[...w].map((c) => `<span class="ls-term__sym">${pretty(MORSE[c] ?? '')}</span>`).join('')}</span>`)
        .join('<span class="ls-term__gap">/</span>');
    } else if (d.kind === 'cipher') {
      rx.innerHTML = `<div class="ls-term__ct">${this.sig.received}</div>`;
    } else if (d.kind === 'pattern') {
      rx.innerHTML = `<div class="ls-term__ct">${this.sig.received}</div><div class="dim">${d.pattern?.question ?? ''}</div>`;
      if (this.st.decoderLevel && d.pattern?.mode === 'binary') {
        const analysis = document.createElement('div');
        analysis.textContent = 'Analyzer · ' + this.sig.received.split(/\s+/).map((group) => parseInt(group, 2)).join(' · ');
        rx.append(analysis);
      }
    } else {
      rx.innerHTML = `<span class="dim">This message draws a picture. Close this panel and watch the bottom half of the right screen.</span>`;
    }
  }

  /** Pattern pulses or cipher characters revealed as their key-downs are heard (see Session.heard). */
  private liveTape(d: LiveSignal['def']) {
    const heard = this.st!.heard ?? new Set<number>();
    const miss = '<i class="ls-term__miss">_</i>';
    if (d.kind === 'cipher') {
      // cipher bursts: three per character, in order
      return [...this.sig!.received].map((ch, i) => {
        if (ch === ' ') return ' ';
        return heard.has(i * 3) && heard.has(i * 3 + 1) && heard.has(i * 3 + 2) ? ch : miss;
      }).join('');
    }
    const p = d.pattern!;
    let m = 0;
    if (p.mode === 'sequence') {
      // pulse counts: one dot per pulse, groups apart
      return (p.groups ?? []).map((n) => {
        let out = '';
        for (let i = 0; i < n; i++, m++) out += heard.has(m) ? '•' : miss;
        return `<span class="ls-term__group">${out}</span>`;
      }).join('&nbsp;&nbsp;&nbsp;');
    }
    // binary: long pulse = 1, short = 0
    return this.sig!.received.split(/\s+/).filter(Boolean).map((g) => {
      let out = '';
      for (const b of g) out += heard.has(m++) ? b : miss;
      return out;
    }).join('&nbsp;&nbsp;');
  }

  private render() {
    const sig = this.sig!;
    const st = this.st!;
    const d = sig.def;
    const canPinMorse = d.kind === 'morse' || d.kind === 'coords';
    const who = (senders.senders as Record<string, { name: string }>)[st.complete ? d.sender : 'unknown']?.name ?? 'unknown';
    const tools =
      d.cipher?.type === 'book'
        ? `<div class="ls-term__tool"><div>Station almanac · line.letter (letters only)</div>
            <ol>${almanac.map((line) => `<li title="${bookLetters(line)}">${line}</li>`).join('')}</ol>
            <button type="button" class="ls-term__book">read indexed letters</button><div class="ls-term__preview"></div></div>`
        : d.kind === 'cipher'
        ? d.cipher?.type === 'shift'
          ? `<div class="ls-term__tool"><label>Move letters back <input type="range" min="0" max="25" value="0" class="ls-term__shift"><output>0</output></label>
             <div class="ls-term__preview"></div><button type="button" class="ls-term__use">use this reading</button></div>`
          : `<div class="ls-term__tool"><label>keyword <input type="text" class="ls-term__kw" maxlength="20" spellcheck="false" autocomplete="off"></label>
             <div class="ls-term__alpha"></div><div class="ls-term__preview"></div><button type="button" class="ls-term__use">use this reading</button></div>`
        : '';
    this.root.innerHTML = `
      <div class="ls-term__layout"><div class="ls-term__panel">
        <header><span>${MESSAGE_TYPES[d.kind]} · ${d.freq.toFixed(3)} MHz</span><span>from: ${who}</span></header>
        <div class="ls-term__bar"><i></i></div>
        <div class="ls-term__rx"></div>
        ${canPinMorse ? `<button class="ls-term__morse-toggle" type="button" aria-expanded="${!!st.morsePinned}">Morse card</button>` : ''}
        ${tools}
        <label class="ls-term__label" for="ls-message-answer">${st.complete ? 'Saved message' : d.kind === 'pattern' ? 'Your answer' : 'Type what the message says'}</label>
        <textarea id="ls-message-answer" class="ls-term__in" rows="2" spellcheck="false" ${st.complete ? 'readonly' : ''}></textarea>
        <div class="ls-term__result"></div>
        <div class="ls-term__reply" hidden></div>
        <div class="ls-term__hints">${d.hints.slice(0, st.hintsUsed).map((h, i) => `<div><b>hint ${i + 1}</b> ${h}</div>`).join('')}</div>
        <footer>
          <button type="button" class="ls-term__hint" ${st.hintsUsed >= 3 || st.complete ? 'disabled' : ''}>hint (${3 - st.hintsUsed} left)</button>
          <span class="grow"></span>
          <button type="button" class="ls-term__close">close <kbd>Esc</kbd></button>
          <button type="button" class="ls-term__check" ${st.complete ? 'disabled' : ''}>check</button>
        </footer>
      </div>${canPinMorse ? `<aside class="ls-morse-paper" ${st.morsePinned ? '' : 'hidden'}><h2>International Morse</h2>${morseTable()}</aside>` : ''}</div>`;
    this.renderRx();
    this.tick();
    const input = this.root.querySelector<HTMLTextAreaElement>('.ls-term__in')!;
    const morseToggle = this.root.querySelector<HTMLButtonElement>('.ls-term__morse-toggle');
    const morseCard = this.root.querySelector<HTMLElement>('.ls-morse-paper');
    morseToggle?.addEventListener('click', () => {
      st.morsePinned = this.onToggleMorse?.() ?? !st.morsePinned;
      if (morseCard) morseCard.hidden = !st.morsePinned;
      morseToggle.setAttribute('aria-expanded', String(st.morsePinned));
      if (!st.complete) input.focus();
    });
    input.value = st.transcript;
    const result = this.root.querySelector<HTMLElement>('.ls-term__result')!;
    if (st.complete) result.innerHTML = `<span class="ok">✓ logged</span> ${d.story}`;
    else setTimeout(() => input.focus(), 50);
    if (st.complete && st.postscript) {
      const note = document.createElement('p');
      note.textContent = st.postscript;
      result.appendChild(note);
    }
    if (st.complete && d.reply) {
      const panel = this.root.querySelector<HTMLElement>('.ls-term__reply')!;
      panel.hidden = false;
      const label = document.createElement('div');
      label.textContent = st.reply ?? d.reply.prompt;
      panel.appendChild(label);
      if (!st.reply) for (const option of d.reply.options) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = option.text;
        button.addEventListener('click', () => {
          st.reply = this.onReply?.(sig, option.id);
          if (st.reply) this.render();
        });
        panel.appendChild(button);
      }
    }

    const preview = this.root.querySelector<HTMLElement>('.ls-term__preview');
    const updatePreview = () => {
      if (!preview || d.cipher?.type === 'book') return;
      const ct = sig.received;
      preview.textContent =
        this.st!.progress < 1 ? '' : d.cipher?.type === 'shift' ? shift(ct, -this.shiftK) : this.keyword ? keywordDecode(ct, this.keyword) : ct;
    };
    const sh = this.root.querySelector<HTMLInputElement>('.ls-term__shift');
    sh?.addEventListener('input', () => {
      this.shiftK = Number(sh.value);
      sh.nextElementSibling!.textContent = sh.value;
      updatePreview();
    });
    const kw = this.root.querySelector<HTMLInputElement>('.ls-term__kw');
    kw?.addEventListener('input', () => {
      this.keyword = kw.value.toUpperCase().replace(/[^A-Z]/g, '');
      const al = this.root.querySelector<HTMLElement>('.ls-term__alpha');
      if (al) al.textContent = this.keyword ? `ABCDEFGHIJKLMNOPQRSTUVWXYZ\n${keywordAlphabetPreview(this.keyword)}` : '';
      updatePreview();
    });
    updatePreview();
    this.root.querySelector('.ls-term__book')?.addEventListener('click', () => {
      if (st.progress >= 1 && preview) preview.textContent = readBookCode(sig.received);
    });
    this.root.querySelector('.ls-term__use')?.addEventListener('click', () => {
      if (preview?.textContent) input.value = preview.textContent;
    });
    this.root.querySelector('.ls-term__close')?.addEventListener('click', () => this.close());
    this.root.querySelector('.ls-term__hint')?.addEventListener('click', () => {
      this.onHint?.(sig);
      this.st!.transcript = input.value;
      this.render();
    });
    this.root.querySelector('.ls-term__check')?.addEventListener('click', () => {
      if (this.st!.progress < 1) {
        result.innerHTML = '<span class="bad">nothing received yet.</span>';
        return;
      }
      const r = this.onCheck?.(sig, input.value);
      if (!r) return;
      if (r.ok) {
        this.st!.transcript = norm(input.value);
        this.render();
      } else if (r.words) {
        const words = norm(input.value).split(' ');
        result.innerHTML =
          '<span class="bad">not quite:</span> ' +
          words.map((w, i) => `<span class="${r.words![i] ? 'ok' : 'bad'}">${w || '·'}</span>`).join(' ') +
          (r.words.length > words.length ? ' <span class="bad">…missing words</span>' : '');
      } else result.innerHTML = '<span class="bad">that doesn’t fit.</span>';
    });
  }
}

function keywordAlphabetPreview(k: string) {
  const seen = new Set<string>();
  let out = '';
  for (const c of k + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    if (!seen.has(c)) {
      seen.add(c);
      out += c;
    }
  }
  return out;
}
