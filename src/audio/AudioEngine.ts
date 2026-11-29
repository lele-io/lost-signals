import { settings, type Settings } from '../settings/settings';

/**
 * Web Audio backbone. The context starts on the first user gesture (browser rule).
 * Buses: master <- music, static (radio), sfx. Volumes follow the settings store.
 */
/** Overall output level before the limiter (0.25 = about -12 dB of headroom). */
const OUTPUT_TRIM = 0.25;

export class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  music!: GainNode;
  radio!: GainNode;
  sfx!: GainNode;
  private noiseBuffer: AudioBuffer | null = null;
  private readyCbs: (() => void)[] = [];

  constructor() {
    const start = () => {
      this.init();
      window.removeEventListener('pointerdown', start);
      window.removeEventListener('keydown', start);
    };
    window.addEventListener('pointerdown', start);
    window.addEventListener('keydown', start);
    settings.subscribe((s) => this.applyVolumes(s));
  }

  onReady(cb: () => void) {
    if (this.ctx) cb();
    else this.readyCbs.push(cb);
  }

  private init() {
    if (this.ctx) return;
    try {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return; // no audio available: the game stays playable silently
    }
    const c = this.ctx;
    this.master = c.createGain();
    this.music = c.createGain();
    this.radio = c.createGain();
    this.sfx = c.createGain();
    this.music.connect(this.master);
    this.radio.connect(this.master);
    this.sfx.connect(this.master);
    // Headroom: a fixed trim plus a hard limiter so nothing (static bursts, gain knob
    // overload, a held morse key) can ever reach the speakers at full scale.
    const trim = c.createGain();
    trim.gain.value = OUTPUT_TRIM;
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -24;
    limiter.knee.value = 6;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.2;
    this.master.connect(trim).connect(limiter).connect(c.destination);
    // fade in instead of starting at full level on the first click
    this.master.gain.value = 0;
    this.applyVolumes(settings.get(), 1.2);
    this.readyCbs.splice(0).forEach((f) => f());
  }

  private applyVolumes(s: Readonly<Settings>, fade = 0.05) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.volume.master, t, fade);
    this.music.gain.setTargetAtTime(s.volume.music, t, 0.05);
    this.radio.gain.setTargetAtTime(s.volume.static, t, 0.05);
    this.sfx.gain.setTargetAtTime(0.8, t, 0.05);
  }

  /** 4 s of white noise, shared by every noise source. */
  noise(): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const c = this.ctx!;
    const len = c.sampleRate * 4;
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
    return buf;
  }

  /** Short mechanical click for switches and detents. */
  click(strength = 1, pitch = 1) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noise();
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2400 * pitch;
    bp.Q.value = 3;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5 * strength, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    src.connect(bp).connect(g).connect(this.sfx);
    src.start(t, Math.random() * 3, 0.06);
  }
}

export const audio = new AudioEngine();
