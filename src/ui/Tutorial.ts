import type { RadioState } from '../radio/RadioState';
import type { Session } from '../game/Session';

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
    text: 'Click and drag in a circle around the <b class="gold">big gold-glowing dial</b> to tune. Watch the <b>right-hand screen</b>: a bright bump marks a signal. Turn toward it until you hear beeps and the meter needle climbs.',
    target: 'Dial_Frequency',
    done: (v) => v.radio.strength > 0.4 || !!v.radio.locked,
  },
  {
    title: 'Lock on',
    text: 'Tidy it up. Turn the small <b class="gold">Fine tune</b> knob (glowing gold), and the <b>Gain</b> knob beside it if the sound is too soft or harsh, until the small red lamp glows steadily. A steady lamp means the signal is locked.',
    target: 'Knob_FineTune',
    done: (v) => !!v.radio.locked,
  },
  {
    title: 'Hear the whole message',
    text: 'Leave the dial where it is and let the message play once from start to finish. A note appears when the full message has been received.',
    done: (v) => v.heard,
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
    if (this.index >= 0) this.onTarget?.(STEPS[this.index].target ?? null);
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
    this.onTarget?.(step.target ?? null);
  }

  private finish(startNewGame: boolean) {
    this.stop();
    this.onFinish?.(startNewGame);
  }

  update(view: Omit<TutorialView, 'looked' | 'heard'>) {
    if (this.index < 0) return;
    const step = STEPS[this.index];
    this.root.classList.toggle('is-dim', !view.atDesk);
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
