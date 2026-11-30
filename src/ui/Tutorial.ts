import type { RadioState } from '../radio/RadioState';
import type { Session } from '../game/Session';
import radioCfg from '../data/radio.json';

/** What the tutorial can see of the game each frame. */
export interface TutorialView {
  radio: RadioState;
  session: Session | null;
  /** the player has dragged the view at least once since the step began */
  looked: boolean;
  /** seated at the desk view, with no overlay open */
  atDesk: boolean;
  /** a message has been heard all the way through (kept even if the lock drifts afterwards) */
  heard: boolean;
}

interface Step {
  title: string;
  text: string;
  /** console part to light up while the step is active */
  target?: string;
  /** the step completes on its own once this is true; without it, a Next button shows */
  done?: (v: TutorialView) => boolean;
  /** the control to light right now, when it depends on what the player is doing */
  liveTarget?: (v: TutorialView) => string;
  /** live readout under the text (HTML), refreshed every frame */
  status?: (v: TutorialView) => string;
}

const LOCK = radioCfg.lock;

/** 0..1 as a little bar of 10 cells, with a mark where `need` is */
function meter(value: number, need?: number) {
  const n = Math.round(Math.max(0, Math.min(1, value)) * 10);
  const m = need === undefined ? -1 : Math.round(need * 10);
  let s = '';
  for (let i = 0; i < 10; i++) s += `<i class="${i < n ? 'on' : ''}${i === m ? ' need' : ''}"></i>`;
  return `<span class="ls-tutor__meter">${s}</span>`;
}

/** How close the dial is to the nearest signal, 0..1, readable from far away. */
function closeness(v: TutorialView) {
  const s = v.radio.nearest;
  if (!s) return 0;
  // log scale, so the bar starts moving from hundreds of kHz away
  return Math.max(0, Math.min(1, 1 - Math.log10(1 + v.radio.offsetKhz / s.bandwidthKhz) / 2.6));
}

function found(v: TutorialView) {
  const s = v.radio.nearest;
  return v.radio.switches.power && !!s && v.radio.offsetKhz < s.bandwidthKhz * 1.3;
}

const STEPS: Step[] = [
  {
    title: 'Your listening station',
    text: 'Signals reach this mountaintop from somewhere out in the sky. Your job is to find them on the radio, clean them up, and write down what they say.',
  },
  {
    title: 'Look around',
    text: 'Hold the left mouse button on an empty spot and drag to look around. The view stays where you leave it. Right-drag works anywhere, even over the radio.',
    done: (v) => v.looked,
  },
  {
    title: 'Turn the radio on',
    text: 'The radio starts switched off. Click the <b class="gold">gold-glowing PWR switch</b>, the first toggle on the bottom row, to turn it on.',
    target: 'Switch_1',
    done: (v) => v.radio.switches.power,
  },
  {
    title: 'Morse Sound',
    text: 'Most signals are Morse code. Click <b class="gold">BFO (Morse Sound)</b>, the gold-glowing switch beside PWR. It turns the dots and dashes into beeps you can hear.',
    target: 'Switch_2',
    done: (v) => v.radio.switches.bfo,
  },
  {
    title: 'Find a signal',
    text: 'Click and drag in a circle around the <b class="gold">big gold-glowing dial</b> to tune (clockwise goes up). The <b>right-hand screen</b> shows the whole band: each bright spike is a signal, and the thin line is where your dial is. Move the line onto a spike.',
    target: 'Dial_Frequency',
    done: (v) => found(v) || !!v.radio.locked,
    status: (v) => {
      const s = v.radio.nearest;
      const dir = s ? (s.freq > v.radio.freq ? 'turn clockwise ↻' : 'turn counter-clockwise ↺') : '';
      return `Dial <b>${v.radio.freq.toFixed(3)} MHz</b> · nearest signal ≈ ${s ? s.freq.toFixed(2) : '—'} MHz<br>
        Getting close ${meter(closeness(v))} <span class="ls-tutor__tip">${dir}</span>`;
    },
  },
  {
    title: 'Lock on',
    text: 'Tidy it up. Turn the small <b class="gold">Fine tune</b> knob (glowing gold), and the <b class="gold">Gain</b> knob beside it if the sound is too soft or harsh, until the small red lamp glows steadily. A steady lamp means the signal is locked.',
    target: 'Knob_FineTune',
    liveTarget: (v) => (!found(v) ? 'Dial_Frequency' : v.radio.strength < LOCK.strength ? 'Knob_Gain' : 'Knob_FineTune'),
    done: (v) => !!v.radio.locked,
    status: (v) => {
      const r = v.radio;
      const tip = !found(v)
        ? 'You drifted off the signal: nudge the big dial back.'
        : r.strength < LOCK.strength
          ? 'Too weak: turn <b>Gain</b> (the knob right of Fine tune) up a little.'
          : r.clarity < LOCK.clarity
            ? 'Too noisy: turn <b>Fine tune</b> slowly until the beeps sound clean. Too much Gain adds hiss.'
            : 'Hold still… locking on.';
      return `Strength ${meter(r.strength, LOCK.strength)}<br>Clean&nbsp;&nbsp;&nbsp; ${meter(r.clarity, LOCK.clarity)}<br>
        Lock&nbsp;&nbsp;&nbsp;&nbsp; ${meter(r.lockProgress)}<br><span class="ls-tutor__tip">${tip}</span>`;
    },
  },
  {
    title: 'Hear the whole message',
    text: 'Leave the dial where it is and let the message play once from start to finish. A note appears when the full message has been received.',
    done: (v) => v.heard,
    status: (v) => {
      const r = v.radio;
      const got = r.locked && v.session ? v.session.reception(r.locked.id) : 0;
      return r.locked
        ? `Received ${meter(got)} ${Math.round(got * 100)}%`
        : '<span class="ls-tutor__tip">The lock slipped (the lamp went out). Nudge Fine tune back until the lamp is steady.</span>';
    },
  },
  {
    title: 'Open the decoder',
    text: 'Press <kbd>Enter</kbd> to open the decoder for the signal you are locked on.',
    done: (v) => !!v.session?.decoderOpen || !!v.session?.data.log.some((l) => l.complete),
  },
  {
    title: 'Write it down',
    text: 'Type the letters you heard and press <b>check</b>. The Morse card button (or <kbd>H</kbd>) shows the code for each letter. If you get stuck, the <b>hint</b> button gives clues. The first call is a classic: CQ means “anyone listening?”',
    done: (v) => !!v.session?.data.log.some((l) => l.complete),
  },
  {
    title: 'Logged',
    text: 'Every logged message earns parts. Spend them at the workbench (<kbd>U</kbd>). Some messages carry coordinates. Plot those on the star map (<kbd>M</kbd>) and point the roof dish at them. <kbd>L</kbd> opens your log. That is the loop: <b>power, tune, lock, listen, decode</b>. New signals arrive each day.',
  },
];

/**
 * Step-by-step coach for the tutorial session (main menu → Tutorial). Each step
 * watches the game and advances by itself; the console part it is about glows.
 */
export class Tutorial {
  private root = document.createElement('aside');
  private index = -1;
  private looked = false;
  private heard = false;
  private lastStatus = '';
  private lastTarget: string | null = null;
  onTarget?: (partName: string | null) => void;
  onFinish?: (startNewGame: boolean) => void;

  constructor(parent: HTMLElement) {
    this.root.className = 'ls-tutor';
    this.root.setAttribute('aria-live', 'polite');
    this.root.hidden = true;
    parent.appendChild(this.root);
  }

  get active() {
    return this.index >= 0;
  }

  start() {
    this.heard = false;
    this.go(0);
    this.root.hidden = false;
  }

  stop() {
    this.index = -1;
    this.root.hidden = true;
    this.onTarget?.(null);
  }

  /** Re-light the current step's control (after the console model is swapped). */
  refreshTarget() {
    if (this.index >= 0) this.onTarget?.(this.lastTarget);
  }

  /** The player dragged the view. */
  noteLook() {
    this.looked = true;
  }

  private go(i: number) {
    this.index = i;
    this.looked = false;
    const step = STEPS[i];
    const last = i === STEPS.length - 1;
    this.root.innerHTML = `
      <div class="ls-tutor__count">Tutorial · ${i + 1} / ${STEPS.length}</div>
      <h2 class="ls-tutor__title">${step.title}</h2>
      <p class="ls-tutor__text">${step.text}</p>
      <div class="ls-tutor__status"${step.status ? '' : ' hidden'}></div>
      <div class="ls-tutor__btns">
        ${last
          ? '<button type="button" data-act="new" class="is-main">Start a new game</button><button type="button" data-act="title">Back to title</button>'
          : `${step.done ? '<span class="ls-tutor__wait">do this step to continue…</span>' : '<button type="button" data-act="next" class="is-main">Next</button>'}
             <button type="button" data-act="end" class="is-quiet">end tutorial</button>`}
      </div>`;
    this.root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) =>
      b.addEventListener('click', () => {
        b.blur();
        const act = b.dataset.act;
        if (act === 'next') this.go(Math.min(STEPS.length - 1, this.index + 1));
        else if (act === 'new') this.finish(true);
        else this.finish(false);
      }),
    );
    this.lastTarget = step.target ?? null;
    this.onTarget?.(this.lastTarget);
  }

  private finish(startNewGame: boolean) {
    this.stop();
    this.onFinish?.(startNewGame);
  }

  update(view: Omit<TutorialView, 'looked' | 'heard'>) {
    if (this.index < 0) return;
    const step = STEPS[this.index];
    this.root.classList.toggle('is-dim', !view.atDesk);
    if (step.status) {
      const el = this.root.querySelector('.ls-tutor__status');
      const html = step.status({ ...view, looked: this.looked, heard: this.heard });
      if (el && html !== this.lastStatus) {
        el.innerHTML = html;
        this.lastStatus = html;
      }
    }
    if (step.liveTarget) {
      const want = step.liveTarget({ ...view, looked: this.looked, heard: this.heard });
      if (want !== this.lastTarget) {
        this.lastTarget = want;
        this.onTarget?.(want);
      }
    }
    const locked = view.radio.locked;
    if (locked && view.session && view.session.reception(locked.id) >= 1) this.heard = true;
    // only the current step's own check moves the tutorial on
    if (step.done?.({ ...view, looked: this.looked, heard: this.heard })) {
      this.root.classList.add('is-done');
      setTimeout(() => this.root.classList.remove('is-done'), 500);
      this.go(this.index + 1);
    }
  }
}
