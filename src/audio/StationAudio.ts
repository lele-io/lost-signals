import * as THREE from 'three';
import { audio } from './AudioEngine';
import { settings } from '../settings/settings';

const NIGHT_PHRASES = [[48, 55, 62, 64], [45, 52, 59, 62], [43, 50, 57, 59], [47, 54, 57, 62]];

export class StationAudio {
  private wind?: GainNode;
  private windFilter?: BiquadFilterNode;
  private heater?: GainNode;
  private nextNote = 0;
  private note = 0;
  private nextCreak = 0;
  private lastMix = -Infinity;
  skyEvent = false;

  constructor() {
    audio.onReady(() => this.start());
  }

  private start() {
    const context = audio.ctx!;
    this.wind = context.createGain();
    this.wind.gain.value = 0;
    this.windFilter = context.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 380;
    const wind = context.createBufferSource();
    wind.buffer = audio.noise();
    wind.loop = true;
    wind.playbackRate.value = 0.54;
    wind.connect(this.windFilter).connect(this.wind).connect(audio.sfx);
    wind.start();

    this.heater = context.createGain();
    this.heater.gain.value = 0;
    const hum = context.createOscillator();
    hum.type = 'triangle';
    hum.frequency.value = 57;
    hum.connect(this.heater).connect(audio.sfx);
    hum.start();
  }

  update(camera: THREE.Camera, active: boolean, outdoor: boolean, weather: number) {
    const context = audio.ctx;
    if (!context || !this.wind || !this.windFilter || !this.heater) return;
    const t = context.currentTime;
    if (t - this.lastMix < 0.065) return;
    this.lastMix = t;
    // Settings → Wind scales it (0.5 = the standard mix, 0 = silent); the roof is breezy, not a gale
    const windVolume = settings.get().volume.wind * 2;
    this.wind.gain.setTargetAtTime(active ? ((outdoor ? 0.15 : 0.05) + weather * (outdoor ? 0.35 : 0.2)) * windVolume : 0, t, 0.4);
    this.windFilter.frequency.setTargetAtTime((outdoor ? 720 : 280) + 150 * Math.sin(t * 0.61), t, 0.7);
    this.heater.gain.setTargetAtTime(active && !outdoor ? 0.028 : 0, t, 0.45);
    const listener = context.listener;
    const position = camera.position;
    const direction = camera.getWorldDirection(new THREE.Vector3());
    if (listener.positionX) {
      listener.positionX.value = position.x;
      listener.positionY.value = position.y;
      listener.positionZ.value = position.z;
      listener.forwardX.value = direction.x;
      listener.forwardY.value = direction.y;
      listener.forwardZ.value = direction.z;
    }
    if (!active) return;
    if (t >= this.nextNote) {
      const phrase = NIGHT_PHRASES[Math.floor(this.note / 4) % NIGHT_PHRASES.length];
      const pitch = phrase[this.note % 4] + (this.skyEvent ? 12 : 0);
      this.playNote(pitch, t);
      this.note++;
      this.nextNote = t + (this.note % 4 === 0 ? 6 : this.skyEvent ? 1.5 : 2.4);
    }
    if (!outdoor && t >= this.nextCreak) {
      if (this.nextCreak) audio.click(0.16, 0.31);
      this.nextCreak = t + 24 + Math.random() * 27;
    }
  }

  private playNote(pitch: number, t: number) {
    const context = audio.ctx!;
    const hz = 440 * 2 ** ((pitch - 69) / 12);
    for (const [partial, amplitude, decay] of [[1, 0.11, 3.5], [2, 0.038, 1.9], [3.002, 0.011, 0.9]]) {
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      oscillator.frequency.value = hz * partial;
      envelope.gain.setValueAtTime(0.0001, t);
      envelope.gain.exponentialRampToValueAtTime(amplitude, t + 0.025);
      envelope.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      oscillator.connect(envelope).connect(audio.music);
      oscillator.start(t);
      oscillator.stop(t + decay + 0.05);
    }
  }

  kettle(position: THREE.Vector3) {
    const context = audio.ctx;
    if (!context) return;
    const t = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = audio.noise();
    const resonator = context.createBiquadFilter();
    resonator.type = 'bandpass';
    resonator.Q.value = 9;
    resonator.frequency.setValueAtTime(520, t);
    resonator.frequency.exponentialRampToValueAtTime(1380, t + 1.4);
    const volume = context.createGain();
    volume.gain.setValueAtTime(0.0001, t);
    volume.gain.exponentialRampToValueAtTime(0.26, t + 0.75);
    volume.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    const pan = context.createPanner();
    pan.panningModel = 'HRTF';
    pan.refDistance = 1;
    pan.positionX.value = position.x;
    pan.positionY.value = position.y;
    pan.positionZ.value = position.z;
    source.connect(resonator).connect(volume).connect(pan).connect(audio.sfx);
    source.start(t, 0, 2.5);
  }
}
