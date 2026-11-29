import * as THREE from 'three';
import type { World } from '../world/World';
import type { CameraRig } from '../core/CameraRig';
import type { Hud } from '../ui/Hud';
import type { NotebookReader } from '../ui/NotebookReader';
import type { Interaction } from '../core/Interaction';
import type { Console3D } from '../radio/Console3D';
import type { SignalDef, SwitchId } from '../radio/RadioState';
import { saves, type LogEntry, type SaveData } from '../save/SaveStore';
import { STORY, live, type LiveSignal, type StoryDef } from './signals';
import { norm } from './morse';
import { Decoder, type DecoderState } from '../ui/Decoder';
import { StarMap, type MapSource } from '../ui/StarMap';
import { azAltToWorld, eqFromWorld, localSiderealTime, raDecToEq } from '../world/sky/astro';
import { audio } from '../audio/AudioEngine';
import senders from '../data/senders.json';
import radioConfig from '../data/radio.json';
import { settings } from '../settings/settings';
import { clearWeather, dailySet, DAY_MS, localDay } from './daily';

export interface SessionDeps {
  world: World;
  rig: CameraRig;
  hud: Hud;
  book: NotebookReader;
  interaction: Interaction;
  console: Console3D;
  ui: HTMLElement;
  goSeated: () => void;
}

/** How many story signals can be on the band at once. */
const MAX_ON_AIR = 3;
/** Confirming a sender's source with the dish makes their later signals this much stronger. */
const DISH_BOOST = 1.25;

/**
 * One loaded save slot in play. Coordinates reception, the daily broadcast
 * schedule, the decoder, and the station's story and star map.
 */
export class Session {
  private lives = new Map<string, LiveSignal>();
  private rx = new Map<string, number>(); // reception progress per signal (this session)
  private decoder: Decoder;
  private map: StarMap;
  private offLock: () => void;
  private onKey: (e: KeyboardEvent) => void;
  private dishAnim: { t: number; from: THREE.Quaternion; to: THREE.Quaternion; id: string; dir: THREE.Vector3 } | null = null;
  private beam: THREE.Mesh | null = null;
  private motor: { osc: OscillatorNode; gain: GainNode; pan: PannerNode } | null = null;
  private schedule = dailySet(new Date());
  private clockSecond = -1;
  private activeDecoderId: string | null = null;
  private weather: typeof clearWeather | null = null;
  private readonly cloudPreview = new URLSearchParams(location.search).get('event') === 'cloudy';
  private offSettings: () => void;

  constructor(readonly data: SaveData, protected deps: SessionDeps) {
    this.decoder = new Decoder(deps.ui);
    this.map = new StarMap(deps.ui);
    this.decoder.onCheck = (sig, text) => this.check(sig, text);
    this.decoder.onHint = (sig) => this.hint(sig);
    this.decoder.onReply = (sig, option) => {
      this.refreshBand();
      return this.reply(sig.def, option, new Date());
    };
    this.decoder.onClose = () => { this.activeDecoderId = null; };
    this.decoder.onSavePartial = (sig, text) => {
      const e = this.entry(sig.def);
      e.transcript = text.trim();
      this.save();
    };
    this.map.onPlot = (id, ra, dec) => this.plot(id, ra, dec);
    this.map.onDish = (id) => this.pointDish(id);
    this.offLock = deps.console.radio.on((ev) => {
      if (ev.type !== 'lock') return;
      const sig = this.lives.get(ev.signal.id);
      if (!sig) return;
      const e = this.entry(sig.def);
      if (!e.complete) deps.hud.toast(`Locked on ${sig.def.freq.toFixed(3)} MHz. Press Enter to open the decoder.`, 4.5);
    });
    this.onKey = (e) => {
      if (e.key !== 'Enter' || this.overlayOpen || e.repeat) return;
      const target = this.focusSignal();
      if (target) {
        e.preventDefault();
        this.openDecoder(target);
      }
    };
    window.addEventListener('keydown', this.onKey);
    this.applyToRadio();
    deps.console.radio.resetLock();
    this.offSettings = settings.subscribe(() => this.syncSchedule(new Date()));
    this.syncSchedule(new Date());
  }

  get overlayOpen() {
    return this.decoder.isOpen || this.map.isOpen || !!this.dishAnim;
  }

  // ------------------------------------------------------------ radio <-> save

  private applyToRadio() {
    const r = this.deps.console.radio;
    const s = this.data.radio;
    r.coarse = s.coarse;
    r.fineKhz = s.fineKhz;
    r.gain = s.gain;
    r.filterLo = s.filterLo;
    r.filterHi = s.filterHi;
    for (const control of radioConfig.switches) {
      r.switches[control.id as SwitchId] = s.switches[control.id] ?? control.default;
    }
  }

  private captureRadio() {
    const r = this.deps.console.radio;
    this.data.radio = { coarse: r.coarse, fineKhz: r.fineKhz, gain: r.gain, filterLo: r.filterLo, filterHi: r.filterHi, switches: { ...r.switches } };
  }

  save(): boolean {
    this.captureRadio();
    return saves.write(this.data);
  }

  // ------------------------------------------------------------ band / signals

  private solved(id: string) {
    return this.data.log.some((l) => l.id === id && l.complete);
  }

  private storyOnAir(now: Date): StoryDef[] {
    const today = localDay(now);
    return STORY.filter((d) => {
      if (this.solved(d.id)) return false;
      if (Object.entries(d.requires ?? {}).some(([flag, value]) => !!this.data.progress.flags[flag] !== value)) return false;
      if (!d.after) return true;
      const prerequisite = this.data.log.find((entry) => entry.complete && entry.id === d.after);
      if (!prerequisite) return false;
      if (!d.daysAfter) return true;
      const ready = new Date(prerequisite.decodedAt ?? prerequisite.receivedAt);
      const replyDay = this.data.seen.find((entry) => entry.startsWith(`reply-day:${d.after}:`))?.slice(-10);
      if (replyDay) {
        const [year, month, day] = replyDay.split('-').map(Number);
        ready.setFullYear(year, month - 1, day);
      }
      ready.setDate(ready.getDate() + d.daysAfter);
      return today >= localDay(ready);
    }).slice(0, MAX_ON_AIR);
  }

  refreshBand() {
    this.syncSchedule(new Date());
  }

  private syncSchedule(now: Date) {
    const systems = settings.get().systems;
    if (this.schedule.day !== localDay(now)) this.schedule = dailySet(now);
    const day = this.schedule;
    const weather = systems.weather ? day.weather : clearWeather;
    if (this.weather !== weather) {
      this.weather = weather;
      this.deps.world.setWeather(this.cloudPreview ? 0.8 : weather.clouds, weather.snow);
    }
    const radio = this.deps.console.radio;
    radio.weatherNoise = weather.noise;
    for (const d of STORY) {
      if (!d.reply?.fallback || this.sentReply(d)) continue;
      const logged = this.data.log.find((entry) => entry.id === d.id && entry.complete);
      if (!logged) continue;
      const deadline = new Date(logged.decodedAt ?? logged.receivedAt);
      deadline.setDate(deadline.getDate() + d.reply.fallback.afterDays);
      if (day.day >= localDay(deadline)) this.reply(d, d.reply.fallback.id, null);
    }
    const defs = [...this.storyOnAir(now), ...day.regular.filter((d) => !this.solved(d.id))];
    const { start, end } = day.window;
    const timedOnAir = now.getHours() >= start && now.getHours() < end;
    if (systems.timedSignals && timedOnAir && !this.solved(day.timed.id)) defs.push(day.timed);

    const decay = new Map<string, number>();
    const urgentStatus: string[] = [];
    if (systems.urgentSignals) {
      const previous = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      const yesterday = now.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() < 3_600_000
        ? dailySet(previous) : null;
      const active = [day, ...(yesterday ? [yesterday] : [])].filter((set) => now.getTime() < set.expires);
      const flags = this.data.progress.flags;
      let changed = false;
      // Only broadcasts your station was online to hear can leave a gap in its log.
      for (const id of flags['urgent:missed'] ? [] : this.data.seen) {
        if (!id.startsWith('daily:') || !id.endsWith(':urgent') || this.solved(id)) continue;
        if (active.some((set) => set.urgent.id === id) || id.slice(6, 16) > day.day) continue;
        flags['urgent:missed'] = true;
        this.deps.hud.toast('An urgent carrier faded. The relay recorded a gap in your watch.', 5);
        changed = true;
        break;
      }
      for (const set of active) {
        if (this.solved(set.urgent.id)) continue;
        const remaining = set.expires - now.getTime();
        defs.push(set.urgent);
        decay.set(set.urgent.id, 0.45 * (1 - remaining / DAY_MS));
        const minutes = Math.ceil(remaining / 60_000);
        urgentStatus.push(`Urgent ${set.urgent.freq.toFixed(3)} MHz · ${Math.floor(minutes / 60)}h ${minutes % 60}m left`);
        if (!this.data.seen.includes(set.urgent.id)) {
          this.data.seen.push(set.urgent.id);
          changed = true;
        }
      }
      if (changed) this.save();
    }

    const status = systems.weather ? [weather.name] : [];
    status.push(`${day.regular.filter((d) => this.solved(d.id)).length}/3 daily logged`, ...urgentStatus);
    if (systems.timedSignals) {
      const hours = `${String(start).padStart(2, '0')}:00–${end}:00 local`;
      status.push(this.solved(day.timed.id) ? 'Scheduled broadcast logged' :
        timedOnAir ? `Scheduled broadcast on air until ${end}:00 local` : `Scheduled broadcast ${hours}`);
    }
    this.deps.hud.daily = status.join('  ·  ');
    // Keep a completed transmission playing until its decoder is closed.
    const open = this.activeDecoderId && this.lives.get(this.activeDecoderId);
    if (open && !defs.some((d) => d.id === open.def.id)) {
      if (this.solved(open.def.id) && this.pendingRefresh) defs.push(open.def);
      else if (!this.solved(open.def.id)) this.decoder.close();
    }
    const old = new Map(radio.signals.map((signal) => [signal.id, signal]));
    const next = new Map<string, LiveSignal>();
    const boost = (sender: string) => (this.data.progress.flags[`dish:${sender}`] ? DISH_BOOST : 1);
    radio.signals = defs.map((d): SignalDef => {
      const l = this.lives.get(d.id) ?? live(d);
      next.set(d.id, l);
      const signal = old.get(d.id) ?? {
        id: d.id, freq: d.freq, bandwidthKhz: d.bandwidthKhz, kind: d.kind, toneHz: d.toneHz,
        envelope: l.envelope, rows: l.rows, rowSeconds: l.rowSeconds, period: l.keying.period,
        strength: d.strength,
      };
      signal.strength = Math.min(1, d.strength * boost(d.sender));
      signal.decay = decay.get(d.id);
      return signal;
    });
    if (radio.locked && !next.has(radio.locked.id)) radio.resetLock();
    for (const id of this.rx.keys()) if (!next.has(id)) this.rx.delete(id);
    this.lives = next;
  }

  private entry(d: StoryDef): LogEntry {
    let e = this.data.log.find((l) => l.id === d.id);
    if (!e) {
      e = { id: d.id, sender: 'unknown', kind: d.kind, freq: d.freq, receivedAt: new Date().toISOString(), transcript: '', complete: false, hintsUsed: 0 };
      this.data.log.push(e);
    }
    return e;
  }

  /** The signal currently locked on the receiver. */
  private focusSignal(): LiveSignal | null {
    const locked = this.deps.console.radio.locked;
    if (locked && this.lives.has(locked.id)) return this.lives.get(locked.id)!;
    return null;
  }

  private openDecoder(sig: LiveSignal) {
    const e = this.entry(sig.def);
    const st: DecoderState = {
      progress: e.complete ? 1 : this.rx.get(sig.def.id) ?? 0,
      transcript: e.transcript, hintsUsed: e.hintsUsed, complete: e.complete,
      reply: this.sentReply(sig.def), postscript: this.endingText(sig.def),
    };
    this.activeDecoderId = sig.def.id;
    this.decoderState = st;
    this.decoder.show(sig, st);
  }

  private decoderState: DecoderState | null = null;

  private hint(sig: LiveSignal): string | null {
    const e = this.entry(sig.def);
    if (e.hintsUsed >= 3) return null;
    e.hintsUsed++;
    if (this.decoderState) this.decoderState.hintsUsed = e.hintsUsed;
    this.save();
    return sig.def.hints[e.hintsUsed - 1];
  }

  private check(sig: LiveSignal, text: string): { ok: boolean; words?: boolean[] } {
    const d = sig.def;
    this.refreshBand();
    if (!this.lives.has(d.id) || this.solved(d.id)) return { ok: false };
    const want = norm(d.answer ?? d.text).split(' ');
    const got = norm(text).split(' ');
    const ok = want.join(' ') === got.join(' ');
    if (!ok) return { ok, words: want.map((w, i) => got[i] === w) };
    this.complete(d, norm(text));
    if (this.decoderState) {
      this.decoderState.complete = true;
      this.decoderState.postscript = this.endingText(d);
    }
    return { ok };
  }

  private complete(d: StoryDef, transcript: string) {
    const e = this.entry(d);
    e.complete = true;
    e.transcript = d.kind === 'pattern' && d.pattern?.mode === 'sequence' ? `${d.pattern.groups?.join(' ')} → ${transcript}` : transcript;
    e.decodedAt = new Date().toISOString();
    e.sender = d.sender;
    this.data.progress.parts += d.reward;
    if (d.ending) {
      const flags = this.data.progress.flags;
      flags[`ending:${d.id}`] = true;
      flags[`ending:${d.id}:missed`] = !!flags['urgent:missed'];
    }
    this.save();
    const who = (senders.senders as Record<string, { name: string }>)[d.sender]?.name ?? d.sender;
    this.deps.hud.toast(`Decoded · ${who} · +${d.reward} part${d.reward > 1 ? 's' : ''}`, 4);
    setTimeout(() => this.deps.hud.toast(d.story, 6), 1200);
    if (d.kind === 'coords') setTimeout(() => this.deps.hud.toast('New coordinates in the log. Press M to plot them.', 5), 3000);
    // keep the solved signal on the air until the decoder closes, then refresh the band
    this.pendingRefresh = true;
  }

  private pendingRefresh = false;

  private sentReply(d: StoryDef) {
    const option = d.reply?.options.find((choice) => this.data.progress.flags[`reply:${d.id}:${choice.id}`]);
    return option && (option.silent ? option.text : `Sent · ${option.text}`);
  }

  private reply(d: StoryDef, id: string, sentAt: Date | null) {
    if (!this.solved(d.id)) return;
    const sent = this.sentReply(d);
    if (sent) return sent;
    const option = d.reply?.options.find((choice) => choice.id === id);
    if (!option) return;
    this.data.progress.flags[`reply:${d.id}:${id}`] = true;
    if (sentAt) this.data.seen.push(`reply-day:${d.id}:${localDay(sentAt)}`);
    this.save();
    return this.sentReply(d);
  }

  private endingText(d: StoryDef) {
    if (!d.ending || !this.solved(d.id)) return;
    const missed = this.data.progress.flags[`ending:${d.id}:missed`];
    return `Ending · ${d.ending}${missed && d.missedUrgent ? ` — ${d.missedUrgent}` : ''}`;
  }

  private storyRecord() {
    const records = STORY.filter((d) => (d.reply || d.ending) && this.solved(d.id));
    return records.find((d) => d.reply && !this.sentReply(d)) ?? records.at(-1);
  }

  openStoryRecord() {
    const record = this.storyRecord();
    if (record && !this.overlayOpen) this.openDecoder(live(record));
  }

  // ------------------------------------------------------------ star map + dish

  private mapSources(): MapSource[] {
    return STORY.filter((d) => d.kind === 'coords' && this.solved(d.id)).map((d) => ({
      id: d.id,
      sender: d.sender,
      label: d.coords!.label,
      ra: d.coords!.ra,
      dec: d.coords!.dec,
      plotted: this.data.stars.plotted.includes(d.id),
      confirmed: this.data.stars.confirmed.includes(d.id),
    }));
  }

  openStarMap() {
    if (this.overlayOpen) return;
    const all = this.mapSources();
    this.map.sources = all;
    this.map.pending = all.filter((s) => !s.plotted);
    this.map.show();
  }

  private plot(id: string, ra: number, dec: number): boolean {
    const d = STORY.find((s) => s.id === id);
    if (!d?.coords) return false;
    const a = raDecToEq(ra, dec), b = raDecToEq(d.coords.ra, d.coords.dec);
    const deg = (Math.acos(Math.min(1, a.dot(b))) * 180) / Math.PI;
    if (deg > 2.5) return false;
    if (!this.data.stars.plotted.includes(id)) this.data.stars.plotted.push(id);
    this.data.progress.parts += 1;
    this.save();
    this.deps.hud.toast(`Plotted ${d.coords.label}. Point the dish at it to confirm.`, 4);
    const all = this.mapSources();
    this.map.sources = all;
    this.map.pending = all.filter((s) => !s.plotted);
    return true;
  }

  /** Short roof sequence: camera up to the deck, the dish slews to the source, a beam, back down. */
  private pointDish(id: string) {
    const d = STORY.find((s) => s.id === id);
    const dish = this.deps.world.stationModel.objects.get('Dish');
    if (!d?.coords || !dish) return;
    // world direction of the source right now
    const lst = localSiderealTime(this.deps.world.sky.timeOverride ?? new Date());
    const M = eqFromWorld(lst);
    const eq = raDecToEq(d.coords.ra, d.coords.dec);
    const dir = eq.clone().applyMatrix3(M.clone().transpose()).normalize();
    let alt = (Math.asin(dir.y) * 180) / Math.PI;
    const az = (Math.atan2(dir.x, -dir.z) * 180) / Math.PI;
    // low or below the horizon: the dish waits, angled up where the source will rise
    if (alt < 20) alt = 20;
    const aimDir = azAltToWorld(az, alt);
    // which way does the dish face in its own frame? (bowl = verts high up, off-axis)
    if (dish.userData.face0 === undefined) dish.userData.face0 = dishFacing(dish);
    if (!dish.userData.q0) dish.userData.q0 = dish.quaternion.clone();
    const q0 = dish.userData.q0 as THREE.Quaternion;
    const f0 = dish.userData.face0 as number;
    // its current world heading, and the yaw that turns it onto the source's azimuth
    const faceW = new THREE.Vector3(Math.sin(f0), 0, Math.cos(f0)).applyQuaternion(q0);
    const yaw = Math.atan2(aimDir.x, aimDir.z) - Math.atan2(faceW.x, faceW.z);
    const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    // then tip it back toward the altitude (a gentle tilt; the mount can't do much more)
    const heading = new THREE.Vector3(aimDir.x, 0, aimDir.z).normalize();
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), heading).normalize();
    const qTilt = new THREE.Quaternion().setFromAxisAngle(right, -THREE.MathUtils.degToRad(Math.min(25, alt * 0.35)));
    const to = qTilt.multiply(qYaw).multiply(q0.clone());
    this.dishAnim = { t: -1.6, from: dish.quaternion.clone(), to, id, dir: aimDir };
    this.deps.rig.go('roof', 1.6, true);
    this.startMotor(dish);
  }

  private startMotor(dish: THREE.Object3D) {
    const c = audio.ctx;
    if (!c) return;
    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 52;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 380;
    const gain = c.createGain();
    gain.gain.value = 0;
    const pan = c.createPanner();
    pan.panningModel = 'HRTF';
    pan.distanceModel = 'inverse';
    pan.refDistance = 1.5;
    const p = dish.getWorldPosition(new THREE.Vector3());
    pan.positionX.value = p.x;
    pan.positionY.value = p.y;
    pan.positionZ.value = p.z;
    osc.connect(f).connect(gain).connect(pan).connect(audio.sfx);
    osc.start();
    this.motor = { osc, gain, pan };
  }

  private updateListener() {
    const c = audio.ctx;
    if (!c) return;
    const cam = this.deps.rig.camera;
    const l = c.listener;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    if (l.positionX) {
      l.positionX.value = cam.position.x;
      l.positionY.value = cam.position.y;
      l.positionZ.value = cam.position.z;
      l.forwardX.value = f.x;
      l.forwardY.value = f.y;
      l.forwardZ.value = f.z;
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    }
  }

  private finishDish(id: string, dir: THREE.Vector3) {
    const d = STORY.find((s) => s.id === id)!;
    const dish = this.deps.world.stationModel.objects.get('Dish')!;
    // beam from the dish into the sky
    const top = new THREE.Box3().setFromObject(dish).getCenter(new THREE.Vector3());
    const len = 80;
    const geo = new THREE.CylinderGeometry(0.04, 0.9, len, 24, 1, true);
    geo.translate(0, len / 2, 0);
    // soft additive beam: bright at the dish, fading out along its length and at the edges
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color('#5DCAA5') }, opacity: { value: 0 } },
      vertexShader: /* glsl */ `
        varying float vAlong; varying vec3 vN; varying vec3 vV;
        void main() {
          vAlong = uv.y;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float opacity;
        varying float vAlong; varying vec3 vN; varying vec3 vV;
        void main() {
          // clamp everything: a NaN here would be smeared across the whole frame by the bloom
          float a = clamp(vAlong, 0.0, 1.0);
          float edge = pow(clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 1.5);
          float fade = pow(max(1.0 - a, 0.0), 0.6) * smoothstep(0.0, 0.02, a);
          gl_FragColor = vec4(uColor * 1.8, clamp(edge * fade * opacity, 0.0, 1.0));
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.beam = new THREE.Mesh(geo, mat);
    this.beam.position.copy(top);
    this.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    this.deps.world.scene.add(this.beam);
    if (!this.data.stars.confirmed.includes(id)) this.data.stars.confirmed.push(id);
    this.data.progress.flags[`dish:${d.sender}`] = true;
    this.data.progress.parts += 2;
    const e = this.data.log.find((l) => l.id === id);
    if (e) e.located = true;
    this.save();
    this.deps.hud.toast(`Source confirmed: ${d.coords!.label}. ${(senders.senders as Record<string, { name: string }>)[d.sender].name}'s signals will come in stronger.`, 6);
  }

  // ------------------------------------------------------------ per frame

  prompt(): string | null {
    const r = this.deps.console.radio;
    if (r.locked && this.lives.has(r.locked.id)) {
      const e = this.data.log.find((l) => l.id === r.locked!.id);
      if (!e?.complete) return '<kbd>Enter</kbd> open the decoder · <kbd>S</kbd> stand up';
    }
    if (this.mapSources().some((s) => !s.plotted)) return '<kbd>M</kbd> plot the new coordinates · <kbd>S</kbd> stand up';
    if (this.mapSources().some((s) => s.plotted && !s.confirmed)) return '<kbd>M</kbd> star map: point the dish · <kbd>S</kbd> stand up';
    const record = this.storyRecord();
    if (record) return record.reply && !this.sentReply(record) ?
      '<kbd>R</kbd> reply to the relay · <kbd>S</kbd> stand up' : '<kbd>R</kbd> review the last exchange · <kbd>S</kbd> stand up';
    return null;
  }

  update(dt: number, _t: number) {
    const now = new Date();
    const second = Math.floor(now.getTime() / 1000);
    if (second !== this.clockSecond) {
      this.clockSecond = second;
      this.syncSchedule(now);
    }
    this.data.playSeconds += dt;
    const r = this.deps.console.radio;
    // reception: one full clean pass while locked
    if (r.locked && this.lives.has(r.locked.id)) {
      const sig = this.lives.get(r.locked.id)!;
      const p = this.rx.get(sig.def.id) ?? 0;
      if (p < 1 && r.clarity > 0.5) {
        const np = Math.min(1, p + dt / sig.keying.period);
        this.rx.set(sig.def.id, np);
        if (np >= 1 && p < 1) this.deps.hud.toast('Full pass received. The decoder has it.', 3);
      }
      if (this.decoderState && this.activeDecoderId === sig.def.id && !this.decoderState.complete) {
        this.decoderState.progress = this.rx.get(sig.def.id) ?? 0;
      }
    }
    this.decoder.tick();
    if (this.pendingRefresh && !this.decoder.isOpen) {
      this.pendingRefresh = false;
      this.refreshBand();
    }

    // dish sequence
    if (this.dishAnim) {
      this.updateListener();
      const a = this.dishAnim;
      const dish = this.deps.world.stationModel.objects.get('Dish')!;
      a.t += dt;
      const k = THREE.MathUtils.clamp(a.t / 3.2, 0, 1);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      dish.quaternion.slerpQuaternions(a.from, a.to, e);
      if (this.motor && audio.ctx) this.motor.gain.gain.setTargetAtTime(k > 0 && k < 1 ? 0.12 : 0, audio.ctx.currentTime, 0.08);
      if (a.t >= 3.2 && !this.beam) this.finishDish(a.id, a.dir);
      if (this.beam) {
        const m = this.beam.material as THREE.ShaderMaterial;
        const bt = a.t - 3.2;
        m.uniforms.opacity.value = Math.max(0, Math.min(0.55, bt * 0.6) - Math.max(0, bt - 2.4) * 0.5);
      }
      if (a.t >= 6.2) {
        if (this.beam) {
          this.beam.removeFromParent();
          this.beam.geometry.dispose();
          this.beam = null;
        }
        this.motor?.osc.stop();
        this.motor = null;
        this.dishAnim = null;
        this.deps.goSeated();
      }
    }
  }

  dispose() {
    this.offSettings();
    this.offLock();
    window.removeEventListener('keydown', this.onKey);
    this.decoder.dispose();
    this.deps.hud.daily = '';
    this.deps.world.setWeather(this.cloudPreview ? 0.8 : clearWeather.clouds, 0);
    this.deps.console.radio.weatherNoise = 0;
    this.map.close();
  }
}

/** Horizontal angle (in the object's own frame) the dish's bowl faces. */
function dishFacing(dish: THREE.Object3D): number {
  const mesh = dish as THREE.Mesh;
  const pos = mesh.geometry?.getAttribute('position');
  if (!pos) return 0;
  let maxY = -Infinity, minY = Infinity;
  for (let i = 0; i < pos.count; i++) {
    maxY = Math.max(maxY, pos.getY(i));
    minY = Math.min(minY, pos.getY(i));
  }
  // the bowl is the upper part; its centroid sits forward of the mount
  let cx = 0, cz = 0, n = 0;
  const cut = minY + (maxY - minY) * 0.55;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > cut) {
      cx += pos.getX(i);
      cz += pos.getZ(i);
      n++;
    }
  }
  if (!n) return 0;
  // the bowl's mass sits *behind* its rim relative to the mount (checked in game:
  // aiming by the raw offset showed the bowl's face to the camera), so it faces the other way
  return Math.atan2(-cx / n, -cz / n);
}
