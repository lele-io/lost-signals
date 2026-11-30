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
  /** a tuning control is in the player's hand: the dial's pull toward a carrier waits */
  tuningHeld = false;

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
  /**
   * Dial drag: speed-sensitive, so a quick sweep crosses the band and a slow turn
   * creeps along (about 1 kHz per degree) to settle on a signal.
   */
  dragDial(rad: number) {
    // per pointer event: a slow turn (~0.05 rad) moves ~2 kHz, a flick (0.3+ rad) the full rate
    let accel = Math.min(1, Math.max(0.015, (Math.abs(rad) / 0.3) ** 1.5));
    // sticky near a carrier, so a turn slows down as it arrives instead of skipping past
    const near = this.nearest && this.offsetKhz < 40;
    if (near) accel *= 0.35;
    this.turnDial(rad * accel);
  }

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
    // tuning assist: like a set drifting into a strong station, a dial left within a few
    // bandwidths of a carrier eases onto it, so the player needn't hit it to the pixel
    if (best && bestOff > 0.05 && bestOff < Math.max(best.bandwidthKhz * 3, 30) && (!this.tuningHeld || bestOff < best.bandwidthKhz)) {
      const pull = (best.freq - this.freq) * Math.min(1, dt * (this.tuningHeld ? 0.8 : 2.2));
      this.coarse = Math.min(this.band.max, Math.max(this.band.min, this.coarse + pull));
      bestOff = Math.abs(this.freq - best.freq) * 1000;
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
      // beat note slides with the tuning offset; BFO makes it audible
      const signedOff = (this.freq - best.freq) * 1000;
      this.tone = Math.min(2600, Math.max(90, best.toneHz + signedOff * 140));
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
      const width = Math.max(60, this.highCutHz - this.lowCutHz);
      noise *= Math.min(1, Math.max(0.07, width / 3200));
      noise *= 1 - this.filterUpgrade * 0.19;
      const inBand = this.tone > this.lowCutHz && this.tone < this.highCutHz;
      if (!inBand) sig *= 0.08;
    }
    const agcGain = this.switches.agc ? 0.55 + 0.6 * (1 - Math.min(1, sig + noise)) : 1;
    const g = (0.35 + this.gain * 1.3) * agcGain;
    // overload: past ~75 % gain the static blooms
    const overload = smooth(0.75, 1.0, this.gain) * (this.switches.agc ? 0.3 : 1);
    noise *= 1 + overload * 1.5;
    this.noiseLevel = noise;

    const snr = sig / (noise + 0.02);
    const clarityTarget = smooth(0.4, 3.0, snr);
    this.clarity += (clarityTarget - this.clarity) * Math.min(1, dt * 4);
    const strengthTarget = Math.min(1, (level * 0.78 + noise * 0.16) * g);
    this.strength += (strengthTarget - this.strength) * Math.min(1, dt * 6);

    // lock-on
    const cfg = radioCfg.lock;
    const ok = best && this.strength > cfg.strength && this.clarity > cfg.clarity;
    if (ok) {
      this.lockProgress = Math.min(1, this.lockProgress + dt / cfg.seconds);
      if (this.lockProgress >= 1 && this.locked !== best) {
        if (this.locked) this.unlock();
        this.locked = best;
        this.listeners.forEach((f) => f({ type: 'lock', signal: best! }));
      }
    } else {
      this.lockProgress = Math.max(0, this.lockProgress - dt / (cfg.seconds * 0.6));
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
