import * as THREE from 'three';
import type { Station } from '../world/Station';
import type { Interaction } from '../core/Interaction';
import { RadioState, type SwitchId } from './RadioState';
import { IMAGE_BASE, IMAGE_STEP, RadioAudio, WATERFALL_MAX } from './RadioAudio';
import { crtMaterial, makeScreenCanvas } from './crt';
import { audio } from '../audio/AudioEngine';
import radioCfg from '../data/radio.json';

const DEG = Math.PI / 180;

/**
 * Binds a console model (console-a.glb / console-b.glb, swappable at runtime) to
 * the receiver model: controls move, the needle and lamp respond, and the two CRTs
 * on the scope rack (station.glb) draw live oscilloscope and scan strip /
 * waterfall views from the actual audio.
 */
export class Console3D {
  readonly radio = new RadioState();
  readonly sound: RadioAudio;
  private o = new Map<string, THREE.Object3D>();
  private baseQ = new Map<string, THREE.Quaternion>();
  private baseP = new Map<string, THREE.Vector3>();
  private osc = makeScreenCanvas();
  private spec = makeScreenCanvas();
  private oscMat: THREE.ShaderMaterial;
  private specMat: THREE.ShaderMaterial;
  private lampMat: THREE.MeshToonMaterial | null = null;
  private lampLight = new THREE.PointLight('#ff3a20', 0, 0.3, 2);
  private screenLight = new THREE.PointLight('#5DCAA5', 0.25, 1.6, 2);
  private waterfall = document.createElement('canvas');
  private keyDown = false;
  private sidetone: { osc: OscillatorNode; gain: GainNode } | null = null;
  private lastScreenFrame = -Infinity;
  private wfTick = false;
  private switchCount = 0;
  /** controls owned by the game (e.g. the notebook) that survive a re-attach */
  readonly extraControls: Parameters<Interaction['add']>[0][] = [];
  private model: THREE.Object3D | null = null;

  constructor(station: Station, private interaction: Interaction) {
    this.radio.signals = radioCfg.demo.map((s) => ({
      ...s,
      envelope: s.kind === 'pulse' ? (t: number) => ((t * 2.2) % 1 < 0.35 ? 1 : 0) : undefined,
    }));
    this.sound = new RadioAudio(this.radio);
    this.waterfall.width = 512;
    this.waterfall.height = 130;

    // screens live on the scope rack in station.glb
    this.oscMat = crtMaterial(this.osc.tex, new THREE.Color('#5DCAA5'));
    this.specMat = crtMaterial(this.spec.tex, new THREE.Color('#EF9F27'));
    const setMat = (name: string, m: THREE.Material) => {
      const mesh = station.objects.get(name) as THREE.Mesh | undefined;
      if (mesh) mesh.material = m;
    };
    setMat('Screen_Oscilloscope', this.oscMat);
    setMat('Screen_Spectrum', this.specMat);
    const scr = station.objects.get('Screen_Oscilloscope');
    if (scr) {
      this.screenLight.position.set(0, 0, 0.25);
      scr.add(this.screenLight);
    }

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && interaction.enabled && !e.repeat) {
        e.preventDefault();
        this.pressKey(true);
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') this.pressKey(false);
    });
  }

  /** A named part of the bound console model (e.g. `Switch_1`, `Dial_Frequency`). */
  part(name: string) {
    return this.o.get(name);
  }

  /** Bind a (toon-prepared) console model; the previous one is detached. */
  attach(model: THREE.Object3D) {
    if (this.model && this.model !== model) this.model.removeFromParent();
    this.model = model;
    this.interaction.clear();
    this.o.clear();
    this.baseQ.clear();
    this.baseP.clear();
    model.traverse((obj) => {
      if (!obj.name || this.o.has(obj.name)) return;
      this.o.set(obj.name, obj);
      this.baseQ.set(obj.name, obj.quaternion.clone());
      this.baseP.set(obj.name, obj.position.clone());
    });
    this.switchCount = radioCfg.switches.filter((_, i) => this.o.has(`Switch_${i + 1}`)).length;

    this.paintMeterFace();
    this.paintDialFace();
    this.lampMat = null;
    const lamp = this.o.get('Lamp_Signal') as THREE.Mesh | undefined;
    if (lamp) {
      this.lampMat = lamp.material as THREE.MeshToonMaterial;
      this.lampMat.emissive.set('#ff2a10');
      this.lampMat.emissiveIntensity = 0;
      lamp.add(this.lampLight);
    }
    this.registerControls(this.interaction);
    for (const c of this.extraControls) this.interaction.add(c);
  }

  /**
   * Circular knob drag: the knob turns by the angle the pointer sweeps around the
   * knob's centre on screen, so it follows the mouse. Clockwise on screen = positive.
   */
  private sweep(name: string, dx: number, dy: number, x: number, y: number): number {
    const obj = this.o.get(name);
    if (!obj) return 0;
    const c = this.interaction.screenOf(obj);
    if (Math.hypot(x - c.x, y - c.y) < 10) return 0; // too close to the centre to read an angle
    let d = Math.atan2(y - c.y, x - c.x) - Math.atan2(y - dy - c.y, x - dx - c.x);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  private registerControls(ix: Interaction) {
    const r = this.radio;
    const add = (name: string, item: Omit<Parameters<Interaction['add']>[0], 'object'>) => {
      const obj = this.o.get(name);
      if (obj) ix.add({ object: obj, ...item });
    };
    add('Dial_Frequency', {
      kind: 'knob',
      hint: () => `Find a signal · ${r.freq.toFixed(3)} MHz · drag around the dial or scroll`,
      onDrag: (dx, dy, x, y) => this.detent(() => r.dragDial(Math.max(-0.5, Math.min(0.5, this.sweep('Dial_Frequency', dx, dy, x, y))))),
      onPress: (down) => (r.tuningHeld = down),
      onWheel: (d) => this.detent(() => r.turnDial(-d * 0.04)),
      hitScale: 2.6,
    });
    add('Knob_FineTune', {
      kind: 'knob',
      hint: () => `Fine adjustment · nudge the dial to make the signal clearer`,
      onDrag: (dx, dy, x, y) => r.turnFine(this.sweep('Knob_FineTune', dx, dy, x, y)),
      onPress: (down) => (r.tuningHeld = down),
      onWheel: (d) => r.turnFine(-d * 0.15),
    });
    add('Knob_Gain', {
      kind: 'knob',
      hint: () => `Boost signal · ${Math.round(r.gain * 100)}% · too much adds hiss`,
      onDrag: (dx, dy, x, y) => r.turnGain(this.sweep('Knob_Gain', dx, dy, x, y)),
      onWheel: (d) => r.turnGain(-d * 0.12),
    });
    add('Slider_Filter1', {
      kind: 'slider',
      hint: () => `Cut low sounds · ${r.switches.filter ? 'adjust to reduce hiss' : 'turn on Noise Filter first'}`,
      onDrag: (_dx, dy) => (r.filterLo = Math.min(1, Math.max(0, r.filterLo - dy * 0.006))),
      onWheel: (d) => (r.filterLo = Math.min(1, Math.max(0, r.filterLo - d * 0.05))),
    });
    add('Slider_Filter2', {
      kind: 'slider',
      hint: () => `Cut high sounds · ${r.switches.filter ? 'adjust to reduce hiss' : 'turn on Noise Filter first'}`,
      onDrag: (_dx, dy) => (r.filterHi = Math.min(1, Math.max(0, r.filterHi - dy * 0.006))),
      onWheel: (d) => (r.filterHi = Math.min(1, Math.max(0, r.filterHi - d * 0.05))),
    });
    radioCfg.switches.slice(0, this.switchCount).forEach((s, i) => {
      add(`Switch_${i + 1}`, {
        kind: 'switch',
        hint: () => `${s.hint} · ${r.switches[s.id as SwitchId] ? 'on' : 'off'}`,
        onClick: () => {
          r.switches[s.id as SwitchId] = !r.switches[s.id as SwitchId];
          audio.click(1, r.switches[s.id as SwitchId] ? 1.1 : 0.9);
        },
      });
    });
    add('MorseKey_Lever', {
      kind: 'key',
      hint: () => 'Practice Morse · hold to make a beep, or hold Space',
      onPress: (down) => this.pressKey(down),
    });
  }

  private lastDetent = 0;
  private detent(fn: () => void) {
    const before = Math.floor(this.radio.freq * 50);
    fn();
    const after = Math.floor(this.radio.freq * 50);
    if (before !== after && performance.now() - this.lastDetent > 35) {
      audio.click(0.25, 1.6);
      this.lastDetent = performance.now();
    }
  }

  private pressKey(down: boolean) {
    if (down === this.keyDown) return;
    this.keyDown = down;
    const c = audio.ctx;
    if (!c) return;
    if (!this.sidetone) {
      const osc = c.createOscillator();
      osc.frequency.value = 700;
      const gain = c.createGain();
      gain.gain.value = 0;
      osc.connect(gain).connect(audio.sfx);
      osc.start();
      this.sidetone = { osc, gain };
    }
    this.sidetone.gain.gain.setTargetAtTime(down ? 0.18 : 0, c.currentTime, 0.004);
    if (down) audio.click(0.4, 0.7);
  }

  /** Rotate object about its local axis on top of its rest pose. */
  private spin(name: string, axis: 'x' | 'y' | 'z', angle: number) {
    const obj = this.o.get(name);
    const q = this.baseQ.get(name);
    if (!obj || !q) return;
    const v = axis === 'x' ? new THREE.Vector3(1, 0, 0) : axis === 'y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    obj.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(v, angle));
  }

  private slide(name: string, value: number) {
    const obj = this.o.get(name);
    const p = this.baseP.get(name);
    const q = this.baseQ.get(name);
    if (!obj || !p || !q) return;
    // panel "up" is the node's local -Z after the Y-up export; travel comes from the model
    const up = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    const travel = (obj.userData.travel as number | undefined) ?? 0.12;
    obj.position.copy(p).addScaledVector(up, (value - 0.5) * travel);
  }

  private needle = 0;

  update(dt: number, t: number, audible = true, screensVisible = true) {
    const r = this.radio;
    r.step(dt, t);
    this.sound.update(audible);

    // controls follow the model
    const dialAngle = -((r.coarse - r.band.min) / r.band.mhzPerTurn) * Math.PI * 2;
    this.spin('Dial_Frequency', 'y', dialAngle);
    this.spin('Dial_Pointer', 'y', dialAngle);
    this.spin('Knob_FineTune', 'y', -(r.fineKhz / (r.band.fineRangeKhz / 2)) * 150 * DEG);
    this.spin('Knob_Gain', 'y', -(r.gain - 0.5) * 270 * DEG);
    this.slide('Slider_Filter1', r.filterLo);
    this.slide('Slider_Filter2', r.filterHi);
    radioCfg.switches.slice(0, this.switchCount).forEach((s, i) => this.spin(`Switch_${i + 1}`, 'x', r.switches[s.id as SwitchId] ? -32 * DEG : 0));
    this.spin('MorseKey_Lever', 'x', this.keyDown ? 7 * DEG : 0);

    // needle with a little mechanical overshoot
    const target = r.strength;
    this.needle += (target - this.needle) * Math.min(1, dt * 7) + Math.sin(t * 31) * 0.002 * r.noiseLevel;
    this.spin('Needle_Signal', 'y', (0.5 - this.needle) * 100 * DEG);

    // signal lamp: blink when something is there, steady when locked
    let lamp = 0;
    if (r.switches.power) {
      // locked: the lamp keys along with the signal, so morse can be read by eye
      if (r.locked) lamp = r.locked.envelope ? 0.12 + 0.88 * r.key : 1;
      else if (r.strength > 0.3) lamp = (Math.sin(t * (6 + r.lockProgress * 14)) > 0 ? 1 : 0.15) * (0.4 + r.lockProgress * 0.6);
    }
    if (this.lampMat) this.lampMat.emissiveIntensity = lamp * 3;
    this.lampLight.intensity = lamp * 0.08;

    const on = r.switches.power ? 1 : 0;
    this.oscMat.uniforms.uTime.value = t;
    this.specMat.uniforms.uTime.value = t;
    this.oscMat.uniforms.uPower.value += (on - this.oscMat.uniforms.uPower.value) * Math.min(1, dt * 5);
    this.specMat.uniforms.uPower.value = this.oscMat.uniforms.uPower.value;
    this.screenLight.intensity = 0.25 * this.oscMat.uniforms.uPower.value;

    // Updating CRT textures is unnecessary when the camera is away from the desk.
    if (screensVisible && t - this.lastScreenFrame >= 0.032) {
      this.lastScreenFrame = t;
      this.drawScope(t);
      this.drawSpectrum(t);
    }
  }

  private samples(t: number): Float32Array {
    // real audio when running, otherwise a synthesized trace from the model
    const d = this.sound.timeData;
    if (this.sound.analyser) return d;
    const r = this.radio;
    for (let i = 0; i < d.length; i++) {
      const x = t + i / 44100;
      d[i] = (Math.random() * 2 - 1) * r.noiseLevel * 0.5 + Math.sin(x * r.tone * Math.PI * 2) * r.sigLevel * 0.6;
    }
    return d;
  }

  private drawScope(t: number) {
    const { ctx: g, canvas, tex } = this.osc;
    const w = canvas.width, h = canvas.height;
    const r = this.radio;
    g.fillStyle = '#020806';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(93,202,165,0.16)';
    g.lineWidth = 1;
    for (let x = 0; x <= 10; x++) {
      g.beginPath(); g.moveTo((x / 10) * w, 0); g.lineTo((x / 10) * w, h); g.stroke();
    }
    for (let y = 0; y <= 8; y++) {
      g.beginPath(); g.moveTo(0, (y / 8) * h); g.lineTo(w, (y / 8) * h); g.stroke();
    }
    if (!r.switches.power) {
      tex.needsUpdate = true;
      return;
    }
    const d = this.samples(t);
    // trigger on a rising zero crossing for a stable trace
    let start = 0;
    for (let i = 1; i < d.length / 2; i++) {
      if (d[i - 1] < 0 && d[i] >= 0) { start = i; break; }
    }
    const n = 512;
    g.shadowColor = '#5DCAA5';
    g.shadowBlur = 10;
    g.strokeStyle = '#a8ffd9';
    g.lineWidth = 2.4;
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const v = d[start + i] ?? 0;
      const x = (i / (n - 1)) * w;
      const y = h / 2 - v * h * 0.42;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
    g.shadowBlur = 0;
    g.fillStyle = '#7fe8c0';
    g.font = '20px "IBM Plex Mono", monospace';
    g.fillText(`${r.freq.toFixed(3)} MHz`, 14, 28);
    g.textAlign = 'right';
    g.fillText(r.locked ? 'SIGNAL FOUND' : r.lockProgress > 0.05 ? `TUNING ${Math.round(r.lockProgress * 100)}%` : '', w - 14, 28);
    g.fillText(`CLR ${Math.round(r.clarity * 100)}`, w - 14, h - 14);
    g.textAlign = 'left';
    g.fillText(r.switches.bfo ? 'MORSE SOUND ON' : '', 14, h - 14);
    tex.needsUpdate = true;
  }

  private drawSpectrum(t: number) {
    const { ctx: g, canvas, tex } = this.spec;
    const w = canvas.width, h = canvas.height;
    const r = this.radio;
    const stripH = 150;
    g.fillStyle = '#0a0602';
    g.fillRect(0, 0, w, h);
    if (!r.switches.power) {
      tex.needsUpdate = true;
      return;
    }
    // scan strip: noise floor + blips for tonight's signals
    const { min, max } = r.band;
    g.strokeStyle = 'rgba(239,159,39,0.18)';
    for (let f = Math.ceil(min); f <= max; f += 2) {
      const x = ((f - min) / (max - min)) * w;
      g.beginPath(); g.moveTo(x, 10); g.lineTo(x, stripH - 18); g.stroke();
    }
    g.fillStyle = '#EF9F27';
    g.shadowColor = '#EF9F27';
    g.shadowBlur = 6;
    const cols = 128;
    for (let i = 0; i < cols; i++) {
      const f = min + ((i + 0.5) / cols) * (max - min);
      let v = 0.06 + Math.random() * 0.07 * (r.switches.scan ? 1 : 0.4);
      for (const s of r.signals) {
        const df = (f - s.freq) / 0.18;
        v += s.strength * (1 - (s.decay ?? 0) * 0.8) * Math.exp(-df * df) * (0.55 + 0.1 * Math.sin(t * 3 + s.freq));
      }
      const bh = Math.min(1, v) * (stripH - 40);
      g.fillRect((i / cols) * w + 1, stripH - 18 - bh, w / cols - 2, bh);
    }
    g.shadowBlur = 0;
    // tuning cursor
    const cx = ((r.freq - min) / (max - min)) * w;
    g.strokeStyle = '#ffe7b8';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(cx, 6); g.lineTo(cx, stripH - 14); g.stroke();
    g.fillStyle = '#FAC775';
    g.font = '15px "IBM Plex Mono", monospace';
    g.fillText(`${min} MHz`, 8, stripH - 2);
    g.textAlign = 'right';
    g.fillText(`${max} MHz`, w - 8, stripH - 2);
    g.textAlign = 'left';

    // waterfall (spectrogram) of the receiver audio, scrolling down (every other frame:
    // ~8 s of history, enough to see a whole spectrogram picture at once)
    const wf = this.waterfall.getContext('2d')!;
    this.wfTick = !this.wfTick;
    if (this.wfTick) {
    wf.drawImage(this.waterfall, 0, 1);
    const fd = this.sound.freqData;
    const bins = 128;
    for (let i = 0; i < bins; i++) {
      let v: number;
      // x spans 0..WATERFALL_MAX Hz (freqData covers 0..nyquist/2 over its length)
      const hzPerBin = (this.sound.analyser?.context.sampleRate ?? 44100) / 2 / (fd.length * 2);
      if (this.sound.analyser) v = fd[Math.min(fd.length - 1, Math.floor(((i + 0.5) / bins) * WATERFALL_MAX / hzPerBin))] / 255;
      else {
        const fHz = (i / bins) * WATERFALL_MAX;
        v = Math.random() * r.noiseLevel * 0.5 + (r.imageRow ? 0 : Math.exp(-(((fHz - r.tone) / 120) ** 2)) * r.sigLevel);
        if (r.imageRow) {
          const col = Math.round((fHz - IMAGE_BASE) / IMAGE_STEP);
          if (col >= 0 && col < r.imageRow.length && r.imageRow[col] && Math.abs(fHz - (IMAGE_BASE + col * IMAGE_STEP)) < 30) v += r.sigLevel * 1.2;
        }
      }
      const a = Math.min(1, v * 1.4);
      wf.fillStyle = `rgb(${Math.round(40 + 215 * a)}, ${Math.round(18 + 150 * a * a)}, ${Math.round(10 + 40 * a)})`;
      wf.fillRect((i / bins) * w, 0, w / bins + 1, 1);
    }
    }
    g.drawImage(this.waterfall, 0, stripH + 10, w, h - stripH - 10);
    tex.needsUpdate = true;
  }

  private paintMeterFace() {
    const mesh = this.o.get('Meter_Face') as THREE.Mesh | undefined;
    if (!mesh) return;
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 200;
    const g = c.getContext('2d')!;
    g.fillStyle = '#efe4c8';
    g.fillRect(0, 0, 512, 200);
    // pivot matches Needle_Signal: 4 % above the face's bottom edge, needle 86 % of its height
    const cx = 256, cy = 192, R = 168;
    g.strokeStyle = '#3a2a22';
    g.lineWidth = 2;
    g.beginPath(); g.arc(cx, cy, R, (-90 - 50) * DEG, (-90 + 50) * DEG); g.stroke();
    for (let i = 0; i <= 20; i++) {
      const a = (-90 - 50 + i * 5) * DEG;
      const len = i % 4 === 0 ? 22 : 11;
      g.strokeStyle = i >= 16 ? '#b0301f' : '#3a2a22';
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      g.lineTo(cx + Math.cos(a) * (R - len), cy + Math.sin(a) * (R - len));
      g.stroke();
    }
    g.fillStyle = '#3a2a22';
    g.font = 'italic 22px "Cormorant Garamond", serif';
    g.textAlign = 'center';
    ['1', '3', '5', '7', '9', '+20'].forEach((s, i) => {
      const a = (-90 - 50 + i * 20) * DEG;
      g.fillText(s, cx + Math.cos(a) * (R - 42), cy + Math.sin(a) * (R - 42) + 8);
    });
    g.font = '18px "IBM Plex Mono", monospace';
    g.textAlign = 'left';
    g.fillText('SIGNAL', 18, 188);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false; // glTF UV convention
    const m = mesh.material as THREE.MeshToonMaterial;
    m.map = tex;
    m.color.set('#ffffff');
    m.needsUpdate = true;
  }

  private paintDialFace() {
    const mesh = this.o.get('Dial_Face') as THREE.Mesh | undefined;
    if (!mesh) return;
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d')!;
    g.fillStyle = '#1c1714';
    g.fillRect(0, 0, 512, 512);
    g.translate(256, 256);
    g.strokeStyle = '#d9b070';
    g.fillStyle = '#d9b070';
    g.font = '26px "IBM Plex Mono", monospace';
    g.textAlign = 'center';
    for (let i = 0; i < 100; i++) {
      const a = (i / 100) * Math.PI * 2 - Math.PI / 2;
      const len = i % 10 === 0 ? 34 : i % 5 === 0 ? 22 : 12;
      g.lineWidth = i % 10 === 0 ? 3 : 1.5;
      g.beginPath();
      g.moveTo(Math.cos(a) * 240, Math.sin(a) * 240);
      g.lineTo(Math.cos(a) * (240 - len), Math.sin(a) * (240 - len));
      g.stroke();
      if (i % 10 === 0) g.fillText(String(i / 10), Math.cos(a) * 178, Math.sin(a) * 178 + 9);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const m = mesh.material as THREE.MeshToonMaterial;
    m.map = tex;
    m.color.set('#ffffff');
    m.needsUpdate = true;
  }
}
