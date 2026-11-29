import * as THREE from 'three';
import { atmosphere } from '../atmosphere';
import { BASE_FRAG, DOME_VERT, MW_BAKE_FRAG, MW_BAKE_VERT, OVERLAY_FRAG, STAR_FRAG, STAR_VERT } from './skyShaders';
import { GAL_CENTER, GAL_POLE, SPECTRAL_TINT, eqFromWorld, localSiderealTime, raDecToEq } from './astro';
import { mulberry32 } from '../../util/random';
import catalogue from '../../data/stars.json';
import type { Quality } from '../../settings/settings';

const AURORA_STEPS: Record<Quality, number> = { low: 22, medium: 36, high: 52 };
const STAR_COUNT: Record<Quality, number> = { low: 5000, medium: 9000, high: 14000 };

interface Meteor {
  start: THREE.Vector3;
  end: THREE.Vector3;
  age: number;
  life: number;
  bright: number;
}

type Tween = { from: number; to: number; t: number; dur: number };

export type SkyEventName = 'meteor' | 'auroraStorm' | 'comet' | 'eclipse' | 'transit';

/**
 * The hero sky: gradient + milky way, real and procedural stars that rotate with
 * local sidereal time, ray-marched aurora, moon with halo, meteors, clouds and
 * scripted event hooks (aurora storm, meteor shower, comet, eclipse, transit).
 */
export class Sky {
  readonly group = new THREE.Group();
  private base: THREE.Mesh;
  private stars: THREE.Points;
  private overlay: THREE.Mesh;
  private overlayMat: THREE.ShaderMaterial;
  private starMat: THREE.ShaderMaterial;
  private baseMat: THREE.ShaderMaterial;
  private rnd = mulberry32(0x5eed);

  private meteors: Meteor[] = [];
  private meteorTimer = 6;
  private shower: { remaining: number; rate: number; radiant: THREE.Vector3 } | null = null;
  private tweens = new Map<string, Tween>();
  private listeners = new Map<SkyEventName, Set<(data?: unknown) => void>>();
  private transit: { t: number; dur: number } | null = null;

  /** Real-world time used for star rotation (can be overridden for tests). */
  timeOverride: Date | null = null;

  readonly uniforms = {
    ...atmosphere,
    uEqFromWorld: { value: new THREE.Matrix3() },
    uWorldFromEq: { value: new THREE.Matrix3() },
    uGalPole: { value: GAL_POLE.clone() },
    uGalCenter: { value: GAL_CENTER.clone() },
    uMilkyWay: { value: 1.0 },
    uMilkyWayTex: { value: null as THREE.Texture | null },
    uStarBrightness: { value: 1.0 },
    uPixelRatio: { value: 1 },
    uMoonSize: { value: 0.064 },
    uEclipse: { value: 0 },
    uAuroraSpeed: { value: 1.0 },
    uCloud: { value: 0.12 },
    uWind: { value: new THREE.Vector2(0.004, 0.0015) },
    uMetHead: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
    uMetTail: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
    uMetBright: { value: [0, 0, 0, 0] },
    uCometDir: { value: new THREE.Vector3(0, 1, 0) },
    uCometTail: { value: new THREE.Vector3(1, 0, 0) },
    uComet: { value: 0 },
    uTransitPos: { value: new THREE.Vector2(-3, 0) },
    uTransit: { value: 0 },
  };

  constructor(quality: Quality) {
    const domeGeo = new THREE.SphereGeometry(1, 96, 48);

    this.baseMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: DOME_VERT,
      fragmentShader: BASE_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      depthFunc: THREE.LessEqualDepth,
    });
    this.base = new THREE.Mesh(domeGeo, this.baseMat);
    // Opaque pass, drawn after other opaque geometry so only visible sky pixels are shaded.
    this.base.renderOrder = 1000;
    this.base.frustumCulled = false;

    this.starMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      depthFunc: THREE.LessEqualDepth,
      transparent: true,
    });
    this.stars = new THREE.Points(this.buildStars(STAR_COUNT[quality]), this.starMat);
    this.stars.renderOrder = -99;
    this.stars.frustumCulled = false;

    this.overlayMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: DOME_VERT,
      fragmentShader: OVERLAY_FRAG,
      defines: { AURORA_STEPS: AURORA_STEPS[quality] },
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      depthFunc: THREE.LessEqualDepth,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.overlay = new THREE.Mesh(domeGeo, this.overlayMat);
    this.overlay.renderOrder = -98;
    this.overlay.frustumCulled = false;

    this.group.add(this.base, this.stars, this.overlay);
    this.updateRotation();
  }

  /** Render the static milky way into an equatorial texture once. */
  bake(renderer: THREE.WebGLRenderer): void {
    const rt = new THREE.WebGLRenderTarget(2048, 1024, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      depthBuffer: false,
    });
    const mat = new THREE.ShaderMaterial({
      uniforms: { uGalPole: this.uniforms.uGalPole, uGalCenter: this.uniforms.uGalCenter },
      vertexShader: MW_BAKE_VERT,
      fragmentShader: MW_BAKE_FRAG,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    const scene = new THREE.Scene();
    scene.add(quad);
    const cam = new THREE.Camera();
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prev);
    quad.geometry.dispose();
    mat.dispose();
    this.uniforms.uMilkyWayTex.value = rt.texture;
  }

  setQuality(q: Quality): void {
    this.overlayMat.defines.AURORA_STEPS = AURORA_STEPS[q];
    this.overlayMat.needsUpdate = true;
    const old = this.stars.geometry;
    this.stars.geometry = this.buildStars(STAR_COUNT[q]);
    old.dispose();
  }

  setPixelRatio(pr: number): void {
    this.uniforms.uPixelRatio.value = pr;
  }

  /* ----------------------------- events API ----------------------------- */

  on(name: SkyEventName, fn: (data?: unknown) => void): () => void {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name)!.add(fn);
    return () => this.listeners.get(name)?.delete(fn);
  }

  private emit(name: SkyEventName, data?: unknown) {
    this.listeners.get(name)?.forEach((f) => f(data));
  }

  /** Fade a uniform-backed property to a target over `seconds`. */
  private tweenTo(key: string, to: number, seconds: number) {
    const u = (this.uniforms as Record<string, { value: unknown }>)[key];
    this.tweens.set(key, { from: u.value as number, to, t: 0, dur: Math.max(seconds, 0.001) });
  }

  /** 0 = none, 1 = normal night, ~2.2 = storm. */
  setAurora(level: number, seconds = 8) {
    this.tweenTo('uAurora', level, seconds);
    this.tweenTo('uAuroraSpeed', level > 1.4 ? 2.4 : 1.0, seconds);
    if (level > 1.4) this.emit('auroraStorm', level);
  }

  /** Weather hook: cloud cover 0..1 dims stars and the milky way. */
  setCloudCover(cover: number, seconds = 10) {
    this.tweenTo('uCloud', cover, seconds);
    this.tweenTo('uStarBrightness', 1.0 - cover * 0.85, seconds);
    this.tweenTo('uMilkyWay', 1.0 - cover * 0.95, seconds);
  }

  startMeteorShower(seconds = 90, perMinute = 30, radiant?: THREE.Vector3) {
    this.shower = {
      remaining: seconds,
      rate: perMinute / 60,
      radiant: radiant ?? new THREE.Vector3(-0.3, 0.75, -0.55).normalize(),
    };
  }

  setComet(head: THREE.Vector3 | null, tailDir?: THREE.Vector3, seconds = 6) {
    if (head) {
      this.uniforms.uCometDir.value.copy(head).normalize();
      const t = (tailDir ?? new THREE.Vector3(0.6, 0.5, 0)).clone();
      t.addScaledVector(head, -t.dot(head)).normalize();
      this.uniforms.uCometTail.value.copy(t);
      this.tweenTo('uComet', 1, seconds);
      this.emit('comet');
    } else this.tweenTo('uComet', 0, seconds);
  }

  setEclipse(amount: number, seconds = 20) {
    this.tweenTo('uEclipse', amount, seconds);
    this.tweenTo('uSkyBrightness', 1.0 - amount * 0.25, seconds);
    if (amount > 0) this.emit('eclipse');
  }

  /** Something enormous crosses the moon. */
  startTransit(seconds = 40) {
    this.transit = { t: 0, dur: seconds };
    this.emit('transit');
  }

  clearWatch() {
    this.shower = null;
    this.transit = null;
    this.uniforms.uTransit.value = 0;
    this.setAurora(1, 3);
    this.setComet(null, undefined, 3);
    this.setEclipse(0, 3);
  }

  spawnMeteor(radiant?: THREE.Vector3) {
    const r = this.rnd;
    let start: THREE.Vector3;
    let dir: THREE.Vector3;
    if (radiant) {
      // shower meteors streak away from the radiant
      const off = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.7);
      start = radiant.clone().add(off).normalize();
      dir = start.clone().sub(radiant).normalize();
    } else {
      // sporadic: somewhere above ~15 deg, mostly toward the window (north)
      const az = (r() - 0.5) * Math.PI * 1.1;
      const alt = 0.3 + r() * 0.8;
      start = new THREE.Vector3(Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt));
      dir = new THREE.Vector3(r() - 0.5, -0.4 - r() * 0.6, r() - 0.5).normalize();
    }
    dir.addScaledVector(start, -dir.dot(start)).normalize();
    const len = 0.12 + r() * 0.25;
    const end = start.clone().addScaledVector(dir, len).normalize();
    this.meteors.push({ start, end, age: 0, life: 0.5 + r() * 0.7, bright: 0.6 + r() * 0.9 });
    if (this.meteors.length > 4) this.meteors.shift();
    this.emit('meteor');
  }

  /* ------------------------------ per frame ------------------------------ */

  update(dt: number, t: number) {
    this.uniforms.uTime.value = t;

    for (const [key, tw] of this.tweens) {
      tw.t += dt;
      const k = Math.min(tw.t / tw.dur, 1);
      const e = k * k * (3 - 2 * k);
      (this.uniforms as unknown as Record<string, { value: number }>)[key].value = tw.from + (tw.to - tw.from) * e;
      if (k >= 1) this.tweens.delete(key);
    }

    // Meteors: sporadic every ~20-45 s, plus showers.
    this.meteorTimer -= dt;
    if (this.meteorTimer <= 0) {
      this.spawnMeteor();
      this.meteorTimer = 20 + this.rnd() * 25;
    }
    if (this.shower) {
      this.shower.remaining -= dt;
      if (this.rnd() < this.shower.rate * dt) this.spawnMeteor(this.shower.radiant);
      if (this.shower.remaining <= 0) this.shower = null;
    }
    const heads = this.uniforms.uMetHead.value;
    const tails = this.uniforms.uMetTail.value;
    const br = this.uniforms.uMetBright.value;
    for (let i = 0; i < 4; i++) br[i] = 0;
    this.meteors = this.meteors.filter((m) => (m.age += dt) < m.life);
    this.meteors.forEach((m, i) => {
      const k = m.age / m.life;
      heads[i].copy(m.start).lerp(m.end, k).normalize();
      tails[i].copy(m.start).lerp(m.end, Math.max(k - 0.35, 0)).normalize();
      br[i] = m.bright * Math.sin(Math.PI * k) ** 0.7;
    });

    if (this.transit) {
      this.transit.t += dt;
      const k = this.transit.t / this.transit.dur;
      this.uniforms.uTransitPos.value.set(-2.2 + 4.4 * k, -0.15 + 0.3 * k);
      this.uniforms.uTransit.value = Math.min(1, Math.min(k, 1 - k) * 8);
      if (k >= 1) {
        this.transit = null;
        this.uniforms.uTransit.value = 0;
      }
    }

    // Sidereal rotation changes ~0.25 deg/min; refresh a few times a second.
    if ((this.rotTimer -= dt) <= 0) {
      this.updateRotation();
      this.rotTimer = 0.5;
    }
  }

  private rotTimer = 0;

  private updateRotation() {
    const lst = localSiderealTime(this.timeOverride ?? new Date());
    const m = eqFromWorld(lst);
    this.uniforms.uEqFromWorld.value.copy(m);
    this.uniforms.uWorldFromEq.value.copy(m).transpose();
  }

  /** Real catalogue stars + a procedural field concentrated toward the galactic plane. */
  private buildStars(count: number): THREE.BufferGeometry {
    const rnd = mulberry32(1234);
    const cat = catalogue.stars;
    const n = cat.length + count;
    const pos = new Float32Array(n * 3);
    const mag = new Float32Array(n);
    const col = new Float32Array(n * 3);
    const phase = new Float32Array(n);
    const v = new THREE.Vector3();
    let i = 0;
    for (const s of cat) {
      raDecToEq(s.ra, s.dec, v);
      pos.set([v.x, v.y, v.z], i * 3);
      mag[i] = s.mag;
      col.set(SPECTRAL_TINT[s.cls] ?? [1, 1, 1], i * 3);
      phase[i] = rnd();
      i++;
    }
    const gx = GAL_CENTER.clone();
    const gz = GAL_POLE.clone();
    const gy = new THREE.Vector3().crossVectors(gz, gx);
    const classes = ['B', 'A', 'A', 'F', 'F', 'G', 'K', 'K', 'M'];
    for (let k = 0; k < count; k++, i++) {
      if (rnd() < 0.45) {
        // galactic plane: gaussian latitude
        const l = rnd() * Math.PI * 2;
        const g = (rnd() + rnd() + rnd() - 1.5) * 0.16;
        v.copy(gx).multiplyScalar(Math.cos(l) * Math.cos(g))
          .addScaledVector(gy, Math.sin(l) * Math.cos(g))
          .addScaledVector(gz, Math.sin(g));
      } else {
        const z = rnd() * 2 - 1;
        const a = rnd() * Math.PI * 2;
        const r = Math.sqrt(1 - z * z);
        v.set(r * Math.cos(a), r * Math.sin(a), z);
      }
      pos.set([v.x, v.y, v.z], i * 3);
      // more faint stars than bright ones
      mag[i] = 2.4 + Math.pow(rnd(), 0.3) * 4.6;
      const tint = SPECTRAL_TINT[classes[Math.floor(rnd() * classes.length)]];
      // a few stars pushed toward the violet/pink palette
      const violet = rnd() < 0.08;
      col.set(violet ? [0.85, 0.7, 1.0] : tint, i * 3);
      phase[i] = rnd();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aMag', new THREE.BufferAttribute(mag, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    return geo;
  }
}
