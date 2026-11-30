/** International Morse code + keying timelines for transmitted signals. */

export const MORSE: Record<string, string> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---',
  K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-',
  U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  '0': '-----', '1': '.----', '2': '..---', '3': '...--', '4': '....-', '5': '.....', '6': '-....',
  '7': '--...', '8': '---..', '9': '----.', '.': '.-.-.-', '?': '..--..', '/': '-..-.', ',': '--..--',
  '+': '.-.-.', '=': '-...-',
};

/** Pretty form used on the decoder tape: · and − */
export const pretty = (code: string) => code.replace(/\./g, '·').replace(/-/g, '−');

export interface Keying {
  /** [start, end) in seconds of each key-down */
  marks: [number, number][];
  /** total loop length in seconds, including the gap before repeating */
  period: number;
  /** per letter: start time, code ('' = word gap), char */
  letters: { t: number; code: string; ch: string }[];
}

/**
 * Keying timeline for `text` at `wpm` words per minute (PARIS timing: one dit =
 * 1.2 / wpm s). Letters are separated by 3 units, words by 7; the message repeats
 * after a 14-unit pause.
 */
export function keying(text: string, wpm: number): Keying {
  const u = 1.2 / wpm;
  const marks: [number, number][] = [];
  const letters: Keying['letters'] = [];
  let t = 0;
  const words = text.toUpperCase().trim().split(/\s+/);
  words.forEach((w, wi) => {
    [...w].forEach((ch, ci) => {
      const code = MORSE[ch];
      if (!code) return;
      letters.push({ t, code, ch });
      [...code].forEach((sym, si) => {
        const len = sym === '.' ? u : 3 * u;
        marks.push([t, t + len]);
        t += len;
        if (si < code.length - 1) t += u;
      });
      if (ci < w.length - 1) t += 3 * u;
    });
    if (wi < words.length - 1) {
      t += 7 * u;
      letters.push({ t: t - 7 * u, code: '', ch: ' ' });
    }
  });
  return { marks, period: t + 14 * u, letters };
}

/** Every dot and dash in send order: which letter (index into `letters`), which symbol, and when it ends. */
export function keyElements(k: Keying): { letter: number; sym: number; end: number }[] {
  const out: { letter: number; sym: number; end: number }[] = [];
  let m = 0;
  k.letters.forEach((l, li) => {
    for (let si = 0; si < l.code.length && m < k.marks.length; si++, m++) out.push({ letter: li, sym: si, end: k.marks[m][1] });
  });
  return out;
}

/** 0/1 key state at time t (looping). */
export function keyAt(k: Keying, t: number): number {
  const x = ((t % k.period) + k.period) % k.period;
  // marks are sorted: binary search
  let lo = 0, hi = k.marks.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [a, b] = k.marks[mid];
    if (x < a) hi = mid - 1;
    else if (x >= b) lo = mid + 1;
    else return 1;
  }
  return 0;
}

/** Normalise text for answer checks: letters/digits/spaces only, single spaces, upper case. */
export function norm(s: string) {
  return s.toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
