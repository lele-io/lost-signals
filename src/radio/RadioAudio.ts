import { audio } from '../audio/AudioEngine';
import type { RadioState } from './RadioState';

/**
 * Receiver audio, fully procedural:
 *   static (white noise + crackle) + signal oscillator
 *   -> high-pass (slider 1) -> low-pass (slider 2) -> gain knob -> soft clip -> analyser -> radio bus
 * The analyser feeds the oscilloscope, so what you see is what you hear.
 */
/** Receiver loudness at the speakers relative to the analyser (about -10 dB). */
const RADIO_OUTPUT = 0.32;
/** spectrogram picture columns (Hz); Console3D maps the waterfall to 0..WATERFALL_MAX */
export const IMAGE_BASE = 160;
export const IMAGE_STEP = 76;
export const WATERFALL_MAX = 3400;

export class RadioAudio {
  analyser: AnalyserNode | null = null;
  private noiseGain!: GainNode;
  private crackleGain!: GainNode;
  private sigGain!: GainNode;
  private osc!: OscillatorNode;
  private osc2!: OscillatorNode;
  private hp!: BiquadFilterNode;
  private lp!: BiquadFilterNode;
  private amp!: GainNode;
  private shaper!: WaveShaperNode;
  private ready = false;
  private bank: { osc: OscillatorNode; gain: GainNode }[] = [];
  private sum!: GainNode;
  readonly timeData = new Float32Array(1024);
  readonly freqData = new Uint8Array(512);

  constructor(private radio: RadioState) {
    audio.onReady(() => this.build());
  }

  private build() {
    const c = audio.ctx!;
    const noise = c.createBufferSource();
    noise.buffer = audio.noise();
    noise.loop = true;
    this.noiseGain = c.createGain();
    this.noiseGain.gain.value = 0;
    // pink-ish tilt so the static sounds like a radio, not a hair dryer
    const tilt = c.createBiquadFilter();
    tilt.type = 'lowshelf';
    tilt.frequency.value = 600;
    tilt.gain.value = 6;
    noise.connect(tilt).connect(this.noiseGain);

    // crackle: sparse clicks
    const len = c.sampleRate * 3;
    const cb = c.createBuffer(1, len, c.sampleRate);
    const d = cb.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() < 0.0009 ? (Math.random() * 2 - 1) * 0.9 : 0;
    const crackle = c.createBufferSource();
    crackle.buffer = cb;
    crackle.loop = true;
    this.crackleGain = c.createGain();
    this.crackleGain.gain.value = 0;
    crackle.connect(this.crackleGain);

    // signal: a slightly rich tone (fundamental + soft octave)
    this.osc = c.createOscillator();
    this.osc.type = 'sine';
    this.osc2 = c.createOscillator();
    this.osc2.type = 'triangle';
    const o2g = c.createGain();
    o2g.gain.value = 0.18;
    this.sigGain = c.createGain();
    this.sigGain.gain.value = 0;
    this.osc.connect(this.sigGain);
    this.osc2.connect(o2g).connect(this.sigGain);

    const sum = c.createGain();
    this.sum = sum;
    this.noiseGain.connect(sum);
    this.crackleGain.connect(sum);
    this.sigGain.connect(sum);

    this.hp = c.createBiquadFilter();
    this.hp.type = 'highpass';
    this.hp.Q.value = 0.7;
    this.lp = c.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.Q.value = 0.9;
    this.amp = c.createGain();
    this.shaper = c.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      curve[i] = Math.tanh(x * 1.8) / Math.tanh(1.8);
    }
    this.shaper.curve = curve;
    this.analyser = c.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.6;

    // the analyser sees the full-level signal (the scope needs it); what reaches the
    // speakers is turned well down and softened so static is a bed, not a blast
    const soften = c.createBiquadFilter();
    soften.type = 'lowpass';
    soften.frequency.value = 3800;
    soften.Q.value = 0.5;
    const out = c.createGain();
    out.gain.value = RADIO_OUTPUT;
    this.out = out;
    sum.connect(this.hp).connect(this.lp).connect(this.amp).connect(this.shaper).connect(this.analyser);
    this.analyser.connect(soften).connect(out).connect(audio.radio);

    noise.start();
    crackle.start();
    this.osc.start();
    this.osc2.start();
    this.ready = true;
  }

  /**
   * Spectrogram pictures: one sine per bitmap column, IMAGE_BASE + i * IMAGE_STEP Hz,
   * so the waterfall (0..WATERFALL_MAX Hz across the TV) draws the row that is sounding.
   */
  private drawImage(row: boolean[] | null, level: number, t: number) {
    const c = audio.ctx!;
    if (row && this.bank.length < row.length) {
      for (let i = this.bank.length; i < row.length; i++) {
        const osc = c.createOscillator();
        osc.frequency.value = IMAGE_BASE + i * IMAGE_STEP;
        const gain = c.createGain();
        gain.gain.value = 0;
        osc.connect(gain).connect(this.sum);
        osc.start();
        this.bank.push({ osc, gain });
      }
    }
    if (!this.bank.length) return;
    const lit = row ? row.filter(Boolean).length : 0;
    const each = lit ? (level * 0.5) / Math.sqrt(lit) : 0;
    this.bank.forEach((b, i) => b.gain.gain.setTargetAtTime(row && row[i] ? each : 0, t, 0.01));
  }

  /** listener's distance from the console in metres: the speaker fades as you walk away */
  distance = 0.7;
  private out?: GainNode;

  update(audible: boolean) {
    if (!this.ready) return;
    const near = Math.max(0, this.distance - 1.4); // full volume from the chair
    this.out?.gain.setTargetAtTime(RADIO_OUTPUT / (1 + (near / 0.9) ** 2), audio.ctx!.currentTime, 0.15);
    const c = audio.ctx!;
    const t = c.currentTime;
    const r = this.radio;
    const on = r.switches.power && audible;
    const k = 0.04;
    this.noiseGain.gain.setTargetAtTime(on ? r.noiseLevel * 0.3 : 0, t, k);
    this.crackleGain.gain.setTargetAtTime(on ? 0.14 + r.noiseLevel * 0.17 : 0, t, k);
    const img = r.imageRow;
    this.sigGain.gain.setTargetAtTime(on && !img ? r.sigLevel * 0.4 : 0, t, 0.006);
    this.drawImage(img, on ? r.sigLevel : 0, t);
    this.osc.frequency.setTargetAtTime(r.tone, t, 0.03);
    this.osc2.frequency.setTargetAtTime(r.tone * 2, t, 0.03);
    const filt = r.switches.filter;
    this.hp.frequency.setTargetAtTime(filt ? r.lowCutHz : 60, t, 0.05);
    this.lp.frequency.setTargetAtTime(filt ? r.highCutHz : 6500, t, 0.05);
    this.amp.gain.setTargetAtTime(0.35 + r.gain * 1.4, t, 0.05);
    this.analyser!.getFloatTimeDomainData(this.timeData);
    this.analyser!.getByteFrequencyData(this.freqData);
  }
}
