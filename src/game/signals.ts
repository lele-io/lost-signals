import signalData from '../data/signals.json';
import { keying, keyAt, type Keying } from './morse';
import { almanac } from './workbench';

export type Kind = 'morse' | 'cipher' | 'pattern' | 'coords' | 'image';

export interface StoryDef {
  id: string;
  sender: string;
  kind: Kind;
  after?: string;
  daysAfter?: number;
  requires?: Record<string, boolean>;
  equipment?: Record<string, number>;
  reply?: { prompt: string; fallback?: { id: string; afterDays: number }; options: { id: string; text: string; silent?: boolean }[] };
  ending?: string;
  missedUrgent?: string;
  freq: number;
  bandwidthKhz: number;
  strength: number;
  toneHz: number;
  wpm?: number;
  text: string;
  answer?: string;
  cipher?: { type: 'shift' | 'keyword' | 'book'; key?: number | string };
  pattern?: { mode: 'sequence' | 'binary'; groups?: number[]; word?: string; question: string };
  coords?: { ra: number; dec: number; label: string };
  image?: { word: string };
  hints: string[];
  story: string;
  reward: number;
}

export const STORY: StoryDef[] = (signalData as { signals: StoryDef[] }).signals;

// ---------------------------------------------------------------- ciphers

const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function shift(text: string, k: number) {
  return text.toUpperCase().replace(/[A-Z]/g, (c) => A[(((A.indexOf(c) + k) % 26) + 26) % 26]);
}

export function keywordAlphabet(keyword: string) {
  const seen = new Set<string>();
  let out = '';
  for (const c of (keyword.toUpperCase() + A).replace(/[^A-Z]/g, '')) {
    if (!seen.has(c)) {
      seen.add(c);
      out += c;
    }
  }
  return out;
}

export function keywordEncode(text: string, keyword: string) {
  const alpha = keywordAlphabet(keyword);
  return text.toUpperCase().replace(/[A-Z]/g, (c) => alpha[A.indexOf(c)]);
}

export function keywordDecode(text: string, keyword: string) {
  const alpha = keywordAlphabet(keyword);
  return text.toUpperCase().replace(/[A-Z]/g, (c) => A[alpha.indexOf(c)] ?? c);
}

export function cipherText(d: StoryDef) {
  if (!d.cipher) return d.text;
  if (d.cipher.type === 'book') {
    const lines = almanac.map(bookLetters);
    return d.text.toUpperCase().split(' ').map((word) => [...word].map((letter) => {
      const line = lines.findIndex((text) => text.includes(letter));
      return `${line + 1}.${lines[line].indexOf(letter) + 1}`;
    }).join(' ')).join(' / ');
  }
  return d.cipher.type === 'shift' ? shift(d.text, Number(d.cipher.key)) : keywordEncode(d.text, String(d.cipher.key));
}

export function bookLetters(line: string) {
  return line.toUpperCase().replace(/[^A-Z]/g, '');
}

export function readBookCode(code: string) {
  return code.split(' / ').map((word) => word.split(' ').map((pair) => {
    const [line, letter] = pair.split('.').map(Number);
    return bookLetters(almanac[line - 1] ?? '')[letter - 1] ?? '?';
  }).join('')).join(' ');
}

// ---------------------------------------------------------------- pattern pulses

export function binaryGroups(word: string): string[] {
  return [...word.toUpperCase()].map((c) => (c === ' ' ? '00000' : (A.indexOf(c) + 1).toString(2).padStart(5, '0')));
}

/** Keying for pulse patterns: counted groups or long/short binary groups. */
function patternKeying(d: StoryDef): Keying {
  const marks: [number, number][] = [];
  let t = 0;
  const p = d.pattern!;
  if (p.mode === 'sequence') {
    for (const n of p.groups ?? []) {
      for (let i = 0; i < n; i++) {
        marks.push([t, t + 0.09]);
        t += 0.2;
      }
      t += 0.75;
    }
  } else {
    for (const g of binaryGroups(p.word ?? '')) {
      for (const b of g) {
        const len = b === '1' ? 0.38 : 0.12;
        marks.push([t, t + len]);
        t += len + 0.16;
      }
      t += 0.8;
    }
  }
  return { marks, period: t + 1.6, letters: [] };
}

/** Fast irregular data bursts (cipher traffic). Deterministic per signal. */
function burstKeying(seed: string, length: number): Keying {
  let s = [...seed].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const marks: [number, number][] = [];
  let t = 0;
  for (let i = 0; i < length * 3; i++) {
    const on = 0.03 + rnd() * 0.07;
    marks.push([t, t + on]);
    t += on + 0.02 + rnd() * 0.05;
    if (rnd() < 0.08) t += 0.25;
  }
  return { marks, period: t + 1.2, letters: [] };
}

// ---------------------------------------------------------------- spectrogram pictures

/** 5x7 pixel font (rows top to bottom, 5 bits each). */
const FONT: Record<string, number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30], E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17], I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16], Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4], U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31], ' ': [0, 0, 0, 0, 0, 0, 0],
};

/**
 * Bitmap rows (top first) for a word written left to right: 7 rows, each the
 * concatenation of every letter's 5 columns plus a 1-column gap. Each column is
 * one sine in the receiver, so the waterfall draws the word.
 */
export function wordRows(word: string): boolean[][] {
  const letters = [...word.toUpperCase()].map((ch) => FONT[ch] ?? FONT[' ']);
  return Array.from({ length: 7 }, (_, r) =>
    letters.flatMap((g) => [...[16, 8, 4, 2, 1].map((b) => (g[r] & b) !== 0), false]),
  );
}

// ---------------------------------------------------------------- runtime signal

export interface LiveSignal {
  def: StoryDef;
  keying: Keying;
  /** what the decoder tape shows once received */
  received: string;
  envelope: (t: number) => number;
  /** image signals: rows (top-first) the audio draws, seconds per row */
  rows?: boolean[][];
  rowSeconds?: number;
}

export function live(d: StoryDef): LiveSignal {
  let k: Keying;
  let received = '';
  let rows: boolean[][] | undefined;
  if (d.kind === 'morse' || d.kind === 'coords') {
    k = keying(d.text, d.wpm ?? 10);
    received = d.text;
  } else if (d.kind === 'pattern') {
    k = patternKeying(d);
    received = d.pattern!.mode === 'sequence' ? (d.pattern!.groups ?? []).join('  ') : binaryGroups(d.pattern!.word ?? '').join('  ');
  } else if (d.kind === 'cipher') {
    k = burstKeying(d.id, cipherText(d).length);
    received = cipherText(d);
  } else {
    rows = wordRows(d.image!.word);
    const rowSeconds = 0.5;
    const period = rows.length * rowSeconds + 3;
    k = { marks: [[0, rows.length * rowSeconds]], period, letters: [] };
    received = '';
    return { def: d, keying: k, received, rows, rowSeconds, envelope: (t) => keyAt(k, t) };
  }
  return { def: d, keying: k, received, rows, envelope: (t) => keyAt(k, t) };
}
