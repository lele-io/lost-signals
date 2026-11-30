import radioCfg from '../data/radio.json';

export type SignalKind = 'carrier' | 'pulse' | 'morse' | 'numbers' | 'pattern' | 'coords' | 'image';

export interface SignalDef {
  id: string;
  freq: number;          // MHz
  bandwidthKhz: number;
  strength: number;      // 0..1 at perfect tuning
  kind: SignalKind | string;
  toneHz: number;
  /** keying envelope 0..1 at time t (seconds); morse/pulse patterns plug in here */
  envelope?: (t: number) => number;
  /** 0..1, 1 = fully faded (urgent signals degrade) */
  decay?: number;
  /** image signals: bitmap rows (top-first) drawn on the waterfall, seconds per row, loop period */
  rows?: boolean[][];
  rowSeconds?: number;
  period?: number;
}

/** Kinds that are a keyed carrier: silent thumps until the BFO makes them a tone. */
const KEYED = new Set(['carrier', 'morse', 'pulse', 'coords', 'pattern']);

export type SwitchId = 'power' | 'filter' | 'agc' | 'bfo' | 'scan' | 'rec';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * The receiver model: knob/slider/switch positions in, meter readings out.
 * Pure logic (no Three.js, no audio) so it can be tested and saved.
 */
export class RadioState {
  readonly band = { ...radioCfg.band };
  filterUpgrade = 0;
  coarse = 7.0;          // MHz from the big dial
  fineKhz = 0;           // fine tune offset
  gain = 0.5;            // 0..1
  filterLo = 0.15;       // slider 1, 0..1 -> low cut
  filterHi = 0.75;       // slider 2, 0..1 -> high cut
  switches: Record<SwitchId, boolean> = Object.fromEntries(
    radioCfg.switches.map((s) => [s.id, s.default]),
  ) as Record<SwitchId, boolean>;

  signals: SignalDef[] = [];
  weatherNoise = 0;

  // outputs (updated by step)
  strength = 0;          // meter needle 0..1
  clarity = 0;           // 0 = all static, 1 = clean
  sigLevel = 0;          // raw signal level after tuning/filters
  noiseLevel = 0.35;
  tone = 600;            // audible tone Hz (beat note)
  nearest: SignalDef | null = null;
  offsetKhz = 999;
  lockProgress = 0;      // 0..1
  locked: SignalDef | null = null;
  /** current keying state of the nearest signal (0/1), for the lamp and audio */
  key = 0;
  /** image signals: which waterfall columns sound right now (null = none) */
  imageRow: boolean[] | null = null;
  time = 0;
  private listeners = new Set<(e: { type: 'lock' | 'unlock'; signal: SignalDef }) => void>();

  get freq(): number {
    return this.coarse + this.fineKhz / 1000;
  }

  get lowCutHz() {
    return 80 + this.filterLo * 1400;
  }

  get highCutHz() {
    return 600 + this.filterHi * 3400;
  }

  on(fn: (e: { type: 'lock' | 'unlock'; signal: SignalDef }) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Rotate the big dial by radians (one turn = mhzPerTurn). */
  turnDial(rad: number) {
    const mhz = (rad / (Math.PI * 2)) * this.band.mhzPerTurn;
    this.coarse = Math.min(this.band.max, Math.max(this.band.min, this.coarse + mhz));
  }

  /** Fine tune: the knob sweeps ±150° across the whole fine range (1:1 with the drag). */
  turnFine(rad: number) {
    const r = this.band.fineRangeKhz / 2;
    this.fineKhz = Math.min(r, Math.max(-r, this.fineKhz + rad * (r / (Math.PI * 150 / 180))));
  }

  turnGain(rad: number) {
    this.gain = clamp01(this.gain + rad / (Math.PI * 1.5));
  }

  step(dt: number, t: number) {
    this.time = t;
    this.imageRow = null;
    this.key = 0;
    if (!this.switches.power) {
      this.strength = 0;
      this.clarity = 0;
      this.sigLevel = 0;
      this.lockProgress = 0;
      if (this.locked) this.unlock();
      return;
    }
    // nearest signal by tuning offset
    let best: SignalDef | null = null;
    let bestOff = Infinity;
    for (const s of this.signals) {
      const off = Math.abs(this.freq - s.freq) * 1000;
      if (off < bestOff) {
        bestOff = off;
        best = s;
      }
    }
    this.nearest = best;
    this.offsetKhz = bestOff;

    let level = 0;
    if (best) {
      const bw = best.bandwidthKhz;
      const tuning = Math.exp(-((bestOff / bw) ** 2));
      const env = best.envelope ? best.envelope(t) : 1;
      this.key = env;
      level = best.strength * tuning * (1 - (best.decay ?? 0) * 0.85);
      // beat note slides with the tuning offset (BFO makes it audible). The slide is scaled to
      // the signal's width: at most ±250 Hz anywhere inside it, so the filter sliders can
      // always reach the beeps however wide signals are made in radio.json
      const signedOff = (this.freq - best.freq) * 1000;
      const slide = Math.max(-1.5, Math.min(1.5, signedOff / bw)) * 250;
      this.tone = Math.min(2600, Math.max(90, best.toneHz + slide));
      if (!this.switches.bfo && KEYED.has(best.kind)) {
        // without the BFO a CW carrier is only a dull thump in the static
        level *= 0.35;
        this.tone = 70;
      }
      const keyed = best.kind !== 'carrier';
      this.sigLevel = level * (keyed ? 0.03 + 0.97 * env : 0.25 + 0.75 * env);
      if (best.rows && best.rowSeconds && best.period && env > 0) {
        // play the picture bottom row first: the waterfall scrolls down, so it ends up upright
        const x = ((t % best.period) + best.period) % best.period;
        const i = Math.floor(x / best.rowSeconds);
        if (i < best.rows.length) this.imageRow = best.rows[best.rows.length - 1 - i];
        this.sigLevel = level;
      }
    } else {
      this.sigLevel = 0;
    }

    // static: broad, louder with gain; the band filter narrows it
    let noise = 0.35 + this.weatherNoise * (0.8 + 0.2 * Math.sin(t * 1.1)) + 0.05 * Math.sin(t * 0.7);
    let sig = level;
    if (this.switches.filter) {
      // forgiving filter: switching it on already helps, narrowing helps more, and the
      // beeps only fade (not vanish) when the band misses them by a little
      const width = Math.max(60, this.highCutHz - this.lowCutHz);
      noise *= 0.7 * Math.min(1, Math.max(0.07, width / 2200));
      noise *= 1 - this.filterUpgrade * 0.19;
      const miss = Math.max(0, this.lowCutHz - this.tone, this.tone - this.highCutHz);
      sig *= miss <= 150 ? 1 : Math.max(0.2, 1 - (miss - 150) / 500);
    }
    const agcGain = this.switches.agc ? 0.55 + 0.6 * (1 - Math.min(1, sig + noise)) : 1;
    const g = (0.35 + this.gain * 1.3) * agcGain;
    // overload: only the last stretch of Boost makes the static bloom
    const overload = smooth(0.88, 1.0, this.gain) * (this.switches.agc ? 0.3 : 1);
    noise *= 1 + overload * 1.0;
    this.noiseLevel = noise;

    const snr = sig / (noise + 0.02);
    const clarityTarget = smooth(0.4, 3.0, snr);
    this.clarity += (clarityTarget - this.clarity) * Math.min(1, dt * 4);
    const strengthTarget = Math.min(1, (level * 0.78 + noise * 0.16) * g);
    this.strength += (strengthTarget - this.strength) * Math.min(1, dt * 6);

    // lock-on
    const cfg = radioCfg.lock;
    // hysteresis: catching a signal needs the full thresholds; keeping it only needs
    // about half, so the lamp doesn't flicker off a second after "Press Enter"
    const holding = !!best && this.locked === best;
    const ok = !!best && (holding
      ? this.strength > cfg.strength * 0.5 && this.clarity > cfg.clarity * 0.45 && bestOff < best.bandwidthKhz * 1.5
      : this.strength > cfg.strength && this.clarity > cfg.clarity);
    if (ok) {
      this.lockProgress = Math.min(1, this.lockProgress + dt / cfg.seconds);
      if (this.lockProgress >= 1 && this.locked !== best) {
        if (this.locked) this.unlock();
        this.locked = best;
        this.listeners.forEach((f) => f({ type: 'lock', signal: best! }));
      }
    } else {
      // a held lock fades slowly (about 3 s), so a brief dip in the static doesn't drop it
      this.lockProgress = Math.max(0, this.lockProgress - dt / (holding ? 3 : cfg.seconds * 0.6));
      if (this.locked && this.lockProgress <= 0) this.unlock();
    }
  }

  /** Drop any lock (e.g. when tonight's signal list changes under the dial). */
  resetLock() {
    this.lockProgress = 0;
    this.clarity = 0;
    if (this.locked) this.unlock();
  }

  private unlock() {
    const s = this.locked;
    this.locked = null;
    if (s) this.listeners.forEach((f) => f({ type: 'unlock', signal: s }));
  }
}
