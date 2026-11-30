import * as THREE from 'three';
import type { Station } from './Station';
import type { Interactable } from '../core/Interaction';
import { audio } from '../audio/AudioEngine';

const SIPS = 5;
const SIP_LINES = [
  'Warm. The static sounds a little softer.',
  'Black tea, a spoon of honey.',
  'The steam fogs the edge of the dial.',
  'Still warm enough.',
  'Last sip. The kettle is still warm.',
];

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
/** 0→1 over [a, b] with easing */
const span = (t: number, a: number, b: number) => ease(clamp01((t - a) / (b - a)));

/**
 * The kettle and mug on the desk. The generated prop is a single mesh, so it is
 * split here by triangle: the mug is the cylinder on the kettle's right. Clicking
 * the kettle lifts it, turns the spout over the mug and pours; clicking the mug
 * raises it toward the camera for a sip (five sips to a mug).
 */
export class Tea {
  readonly kettleItem: Interactable;
  readonly mugItem: Interactable;
  /** 0 = empty, 1 = full */
  level = 0;
  private kettle: THREE.Mesh;
  private kettleRest = new THREE.Matrix4();
  private mug = new THREE.Group();
  private mugRest = new THREE.Matrix4();
  private surface: THREE.Mesh;
  private stream: THREE.Mesh;
  private steam: THREE.Sprite[] = [];
  private tipRest = new THREE.Vector3();
  private tipPour = new THREE.Vector3();
  private yaw = 0;
  private up = new THREE.Vector3(0, 1, 0);
  private mugBase = new THREE.Vector3();
  private mugTop = 0;
  private innerR = 0.04;
  private pour = -1;
  private sip = -1;
  private sipped = false;
  private sipsLeft = 0;
  private warmth = 0;
  private time = 0;

  constructor(
    station: Station,
    source: THREE.Mesh,
    private camera: THREE.Camera,
    private toast: (text: string) => void,
    private onKettleSound: (at: THREE.Vector3) => void,
  ) {
    const parent = source.parent!;
    parent.updateWorldMatrix(true, true);
    source.updateWorldMatrix(true, false);
    const toLocal = parent.matrixWorld.clone().invert();
    const geo = source.geometry;
    const pos = geo.getAttribute('position');
    const index = geo.index!;
    const world = (i: number, out: THREE.Vector3) => out.fromBufferAttribute(pos, i).applyMatrix4(source.matrixWorld);

    // rough split: the mug is the upright cylinder on the right of the prop
    const box = new THREE.Box3().setFromObject(source);
    const size = box.getSize(new THREE.Vector3());
    const guess = new THREE.Vector3(box.max.x - size.x * 0.34, 0, box.min.z + size.z * 0.43);
    const kettleGuess = new THREE.Vector3(box.min.x + size.x * 0.34, 0, box.min.z + size.z * 0.6);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Vector3();
    const mugIdx: number[] = [], kettleIdx: number[] = [];
    const isMug = (p: THREE.Vector3) => {
      const dm = Math.hypot(p.x - guess.x, p.z - guess.z);
      const dk = Math.hypot(p.x - kettleGuess.x, p.z - kettleGuess.z);
      return dm < size.x * 0.33 && dm / 0.052 < dk / 0.085 && p.y < box.min.y + size.y * 0.55;
    };
    for (let i = 0; i < index.count; i += 3) {
      const [i0, i1, i2] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      m.copy(world(i0, a)).add(world(i1, b)).add(world(i2, c)).multiplyScalar(1 / 3);
      (isMug(m) ? mugIdx : kettleIdx).push(i0, i1, i2);
    }
    const subset = (ids: number[]) => {
      const g = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(geo.attributes)) g.setAttribute(name, attr);
      g.setIndex(ids);
      // bounds from this half's own triangles (three would measure the whole shared buffer)
      const box = new THREE.Box3();
      const p = new THREE.Vector3();
      for (const i of ids) box.expandByPoint(p.fromBufferAttribute(pos, i));
      g.boundingBox = box;
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      return g;
    };

    // measure the mug from its own vertices
    const mugBox = new THREE.Box3();
    const kettleBox = new THREE.Box3();
    for (const i of mugIdx) mugBox.expandByPoint(world(i, a));
    for (const i of kettleIdx) kettleBox.expandByPoint(world(i, a));
    const radial: number[] = [];
    let cx = 0, cz = 0, n = 0;
    for (const i of mugIdx) {
      world(i, a);
      if (a.y > mugBox.min.y + 0.02 && a.y < mugBox.max.y - 0.01) { cx += a.x; cz += a.z; n++; }
    }
    cx /= n || 1; cz /= n || 1;
    for (const i of mugIdx) {
      world(i, a);
      if (a.y > mugBox.min.y + 0.02) radial.push(Math.hypot(a.x - cx, a.z - cz));
    }
    radial.sort((p, q) => p - q);
    const outerR = radial[Math.floor(radial.length * 0.6)] ?? 0.045;
    this.innerR = outerR * 0.86;
    this.mugBase.set(cx, mugBox.min.y, cz).applyMatrix4(toLocal);
    this.mugTop = mugBox.max.y - mugBox.min.y;

    // spout tip: the body's axis comes from its round base (the handle would skew a bounding box);
    // the spout is what sticks out furthest from that axis between base and lid, and its
    // opening is the highest point right there
    const kH = kettleBox.max.y - kettleBox.min.y;
    const kc = new THREE.Vector3();
    let nb = 0;
    for (const i of kettleIdx) {
      world(i, a);
      if (a.y < kettleBox.min.y + kH * 0.25) { kc.x += a.x; kc.z += a.z; nb++; }
    }
    kc.x /= nb || 1; kc.z /= nb || 1;
    let best = -1;
    for (const i of kettleIdx) {
      world(i, a);
      if (a.y < kettleBox.min.y + kH * 0.15 || a.y > kettleBox.min.y + kH * 0.7) continue;
      const d = Math.hypot(a.x - kc.x, a.z - kc.z);
      if (d > best) { best = d; this.tipRest.copy(a); }
    }
    const far = this.tipRest.clone();
    for (const i of kettleIdx) {
      world(i, a);
      if (Math.hypot(a.x - far.x, a.z - far.z) < 0.015 && a.y > this.tipRest.y) this.tipRest.copy(a);
    }
    const spoutDir = new THREE.Vector2(this.tipRest.x - kc.x, this.tipRest.z - kc.z).normalize();
    const toMug = new THREE.Vector2(cx - kc.x, cz - kc.z).normalize();
    // turn about +Y: angle from spoutDir to toMug (x/z plane, y-up right-handed)
    this.yaw = Math.atan2(spoutDir.x * toMug.y - spoutDir.y * toMug.x, spoutDir.dot(toMug)) * -1;
    this.tipPour.set(cx - toMug.x * 0.012, mugBox.max.y + 0.075, cz - toMug.y * 0.012);
    this.tipRest.applyMatrix4(toLocal);
    this.tipPour.applyMatrix4(toLocal);

    // the kettle keeps the original mesh; the mug becomes its own group
    this.kettle = source;
    this.kettle.geometry = subset(kettleIdx);
    station.outline(this.kettle);
    this.kettleRest.copy(source.matrix);
    const mugMesh = new THREE.Mesh(subset(mugIdx), source.material);
    mugMesh.name = 'Mug';
    mugMesh.castShadow = mugMesh.receiveShadow = true;
    station.outline(mugMesh);
    this.mug.name = 'MugGroup';
    this.mug.position.copy(this.mugBase);
    this.mug.updateMatrix();
    this.mugRest.copy(this.mug.matrix);
    mugMesh.matrixAutoUpdate = false;
    mugMesh.matrix.copy(this.mug.matrix.clone().invert().multiply(source.matrix));
    this.mug.add(mugMesh);
    parent.add(this.mug);

    // tea surface inside the mug
    const teaMat = station.toon('#7a3f17', { emissive: new THREE.Color('#3a1606'), emissiveIntensity: 0.35 });
    this.surface = new THREE.Mesh(new THREE.CircleGeometry(this.innerR, 28).rotateX(-Math.PI / 2), teaMat);
    this.surface.userData.noInteract = true;
    this.surface.raycast = () => {};
    this.surface.visible = false;
    this.mug.add(this.surface);

    // the stream from the spout
    this.stream = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0042, 1, 8, 1, true).translate(0, -0.5, 0),
      station.toon('#9a5420', { emissive: new THREE.Color('#5a2a0c'), emissiveIntensity: 0.5, transparent: true, opacity: 0.9 }));
    this.stream.raycast = () => {};
    this.stream.visible = false;
    parent.add(this.stream);

    // steam
    const tex = steamTexture();
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
      s.userData.noInteract = true;
      s.raycast = () => {};
      s.scale.setScalar(0.05);
      this.mug.add(s);
      this.steam.push(s);
    }

    this.kettleItem = {
      object: this.kettle,
      kind: 'button',
      hint: () => (this.busy ? 'KETTLE' : this.sipsLeft > 0 ? 'KETTLE · the mug is still full' : 'KETTLE · pour a mug of tea'),
      onClick: () => this.startPour(),
    };
    this.mugItem = {
      object: this.mug,
      kind: 'button',
      hint: () => (this.sipsLeft > 0 ? `MUG · take a sip (${this.sipsLeft} left)` : 'MUG · empty'),
      onClick: () => this.startSip(),
    };
  }

  get busy() {
    return this.pour >= 0 || this.sip >= 0;
  }

  private startPour() {
    if (this.busy) return;
    if (this.sipsLeft > 0) {
      this.toast('The mug is still full. Click it to drink.');
      return;
    }
    this.pour = 0;
    this.onKettleSound(this.kettle.getWorldPosition(new THREE.Vector3()));
    setTimeout(() => pourSound(), 1300);
  }

  private startSip() {
    if (this.busy) return;
    if (this.sipsLeft <= 0) {
      this.toast('The mug is empty. Click the kettle for more.');
      return;
    }
    this.sip = 0;
    this.sipped = false;
  }

  update(dt: number) {
    this.time += dt;
    this.warmth = Math.max(0, this.warmth - dt / 240);
    if (this.pour >= 0) this.updatePour(dt);
    if (this.sip >= 0) this.updateSip(dt);
    this.updateSurface();
    this.updateSteam();
  }

  private updatePour(dt: number) {
    const t = (this.pour += dt);
    const lift = span(t, 0, 1.1) * (1 - span(t, 4.1, 5.2));
    const tilt = THREE.MathUtils.degToRad(14 * lift + 40 * span(t, 1.1, 1.7) * (1 - span(t, 3.5, 4.1)));
    this.poseKettle(lift, tilt);
    const flowing = t > 1.45 && t < 3.75;
    this.stream.visible = flowing;
    if (t > 1.6 && t < 3.55) this.level = Math.max(this.level, span(t, 1.6, 3.55));
    if (flowing) {
      const tip = new THREE.Vector3(0, 0, 0).applyMatrix4(this.tipMatrix);
      const surfaceY = this.mugBase.y + this.surfaceHeight();
      this.stream.position.copy(tip);
      this.stream.scale.set(1, Math.max(0.01, tip.y - surfaceY), 1);
      // bend slightly with a little wobble so it reads as liquid
      this.stream.rotation.set(Math.sin(this.time * 23) * 0.04, 0, Math.sin(this.time * 17) * 0.04);
    }
    if (t >= 5.2) {
      this.pour = -1;
      this.level = 1;
      this.sipsLeft = SIPS;
      this.warmth = 1;
      this.kettle.matrix.copy(this.kettleRest);
      this.kettle.matrix.decompose(this.kettle.position, this.kettle.quaternion, this.kettle.scale);
      this.toast('A fresh mug of tea. Click it to drink.');
    }
  }

  private tipMatrix = new THREE.Matrix4();

  /** Place the kettle: `lift` 0..1 carries the spout from rest to above the mug, `tilt` tips it forward. */
  private poseKettle(lift: number, tilt: number) {
    const tip = this.tipRest.clone().lerp(this.tipPour, lift);
    tip.y += Math.sin(lift * Math.PI) * 0.03; // arc over the mug's rim
    const yaw = new THREE.Quaternion().setFromAxisAngle(this.up, this.yaw * lift);
    const dir = new THREE.Vector3(this.tipPour.x - this.tipRest.x, 0, this.tipPour.z - this.tipRest.z);
    if (dir.lengthSq() < 1e-8) dir.set(1, 0, 0);
    dir.normalize();
    const axis = new THREE.Vector3().crossVectors(this.up, dir).normalize();
    const q = new THREE.Quaternion().setFromAxisAngle(axis, tilt).multiply(yaw);
    // M = T(tip) · R · T(-tipRest) · rest
    const mtx = new THREE.Matrix4().makeTranslation(tip.x, tip.y, tip.z)
      .multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
      .multiply(new THREE.Matrix4().makeTranslation(-this.tipRest.x, -this.tipRest.y, -this.tipRest.z))
      .multiply(this.kettleRest);
    mtx.decompose(this.kettle.position, this.kettle.quaternion, this.kettle.scale);
    this.tipMatrix.makeTranslation(tip.x, tip.y - 0.004, tip.z);
  }

  private updateSip(dt: number) {
    const t = (this.sip += dt);
    const DUR = 2.2;
    const u = span(t, 0, 0.8) * (1 - span(t, 1.45, DUR));
    const parent = this.mug.parent!;
    const cam = parent.worldToLocal(this.camera.getWorldPosition(new THREE.Vector3()));
    const toCam = cam.clone().sub(this.mugBase);
    const target = this.mugBase.clone().addScaledVector(toCam, 0.42);
    target.y -= 0.09;
    const flat = new THREE.Vector3(toCam.x, 0, toCam.z).normalize();
    const axis = new THREE.Vector3().crossVectors(this.up, flat).normalize();
    this.mug.position.lerpVectors(this.mugBase, target, u);
    this.mug.quaternion.setFromAxisAngle(axis, THREE.MathUtils.degToRad(38) * span(t, 0.55, 1.0) * (1 - span(t, 1.2, 1.7)));
    if (t > 1.0 && !this.sipped) {
      this.sipped = true;
      const before = this.sipsLeft;
      this.sipsLeft--;
      this.level = this.sipsLeft / SIPS;
      sipSound();
      this.toast(SIP_LINES[SIPS - before] ?? SIP_LINES[0]);
    }
    if (t >= DUR) {
      this.sip = -1;
      this.mug.position.copy(this.mugBase);
      this.mug.quaternion.identity();
    }
  }

  private surfaceHeight() {
    return 0.012 + (this.mugTop - 0.026) * this.level;
  }

  private updateSurface() {
    this.surface.visible = this.level > 0.01;
    // the liquid stays level while the mug tips: counter-rotate the surface
    this.surface.position.set(0, this.surfaceHeight(), 0);
    this.surface.quaternion.copy(this.mug.quaternion).invert();
  }

  private updateSteam() {
    const strength = this.level > 0.01 ? this.warmth : 0;
    this.steam.forEach((s, i) => {
      const k = (this.time * 0.32 + i / this.steam.length) % 1;
      s.position.set(Math.sin(this.time * 0.9 + i * 2.1) * 0.012 * (1 + k), this.surfaceHeight() + 0.02 + k * 0.16, Math.cos(this.time * 0.7 + i) * 0.01);
      s.scale.setScalar(0.035 + k * 0.07);
      (s.material as THREE.SpriteMaterial).opacity = strength * 0.22 * Math.sin(k * Math.PI);
      s.visible = strength > 0.01 && this.sip < 0;
    });
  }
}

function steamTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,240,225,0.9)');
  grad.addColorStop(1, 'rgba(255,240,225,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A soft trickle: band-passed noise with a slow wobble, about two seconds. */
function pourSound() {
  const ctx = audio.ctx;
  if (!ctx) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = audio.noise();
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 3;
  bp.frequency.setValueAtTime(700, t);
  bp.frequency.linearRampToValueAtTime(1100, t + 2.1);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.09, t + 0.25);
  g.gain.setValueAtTime(0.09, t + 1.9);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
  src.connect(bp).connect(g).connect(audio.sfx);
  src.start(t, 0, 2.5);
}

function sipSound() {
  const ctx = audio.ctx;
  if (!ctx) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = audio.noise();
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 5;
  bp.frequency.setValueAtTime(1800, t);
  bp.frequency.exponentialRampToValueAtTime(600, t + 0.35);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.06, t + 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
  src.connect(bp).connect(g).connect(audio.sfx);
  src.start(t, 0, 0.5);
}
