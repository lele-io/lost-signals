import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Welded copy whose normals are blended toward "out from the control's centre", so
 * the pushed-out glow shell is a smooth, rounded halo. With the plain surface
 * normals, the ragged AI-generated parts pushed out into sharp shards.
 */
const shellCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
function shellGeometry(g: THREE.BufferGeometry) {
  let s = shellCache.get(g);
  if (!s) {
    const pos = new THREE.BufferGeometry();
    pos.setAttribute('position', g.getAttribute('position'));
    if (g.index) pos.setIndex(g.index);
    s = mergeVertices(pos, 1e-4);
    s.computeVertexNormals();
    s.computeBoundingBox();
    const box = s.boundingBox!;
    const center = box.getCenter(new THREE.Vector3());
    const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5).max(new THREE.Vector3(1e-5, 1e-5, 1e-5));
    // flat things (a sheet of paper) keep their own normals; chunky controls get the rounded halo
    const flatness = Math.min(half.x, half.y, half.z) / Math.max(half.x, half.y, half.z);
    const weight = 0.8 * THREE.MathUtils.clamp(flatness * 4, 0, 1);
    const p = s.getAttribute('position');
    const n = s.getAttribute('normal');
    const v = new THREE.Vector3();
    const r = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      // direction out of the control's bounding ellipsoid at this vertex
      r.fromBufferAttribute(p, i).sub(center).divide(half).divide(half).normalize();
      v.fromBufferAttribute(n, i).lerp(r, weight).normalize();
      n.setXYZ(i, v.x, v.y, v.z);
    }
    n.needsUpdate = true;
    shellCache.set(g, s);
  }
  return s;
}

export interface Interactable {
  object: THREE.Object3D;
  kind: 'knob' | 'slider' | 'switch' | 'key' | 'button';
  hint: () => string;
  /** drag delta in screen pixels (dx, dy) plus the pointer's client position (x, y) */
  onDrag?: (dx: number, dy: number, x: number, y: number) => void;
  onWheel?: (delta: number) => void;
  onClick?: () => void;
  onPress?: (down: boolean) => void;
}

/**
 * Hover + drag interaction for 3D controls. Hovered objects get a soft fresnel
 * rim glow and a cursor change; knobs turn with vertical (or circular) drags or
 * the mouse wheel, sliders follow vertical drags, switches toggle on click.
 */
export class Interaction {
  enabled = false;
  private byMesh = new Map<THREE.Object3D, Interactable>();
  private targets: THREE.Object3D[] = [];
  private ray = new THREE.Raycaster();
  private pointer = new THREE.Vector2(9, 9);
  private hovered: Interactable | null = null;
  private active: Interactable | null = null;
  private last = { x: 0, y: 0 };
  private rims = new Map<Interactable, THREE.Mesh[]>();
  private rimMat: THREE.ShaderMaterial;
  private idleRimMat: THREE.ShaderMaterial;
  /** guide highlight: wider, gold and strongly pulsing, so "flip PWR" points at one switch */
  private spotMat: THREE.ShaderMaterial;
  private rimsVisible = false;
  private spot: Interactable | null = null;
  private hintEl: HTMLDivElement;
  private static readonly proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  onDragChange?: (dragging: boolean) => void;

  constructor(private camera: THREE.Camera, private dom: HTMLElement, uiRoot: HTMLElement) {
    this.rimMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color('#5DCAA5').multiplyScalar(1.8) },
        uTime: { value: 0 },
        uOpacity: { value: 1.0 },
        uWidth: { value: 0.012 },
      },
      vertexShader: /* glsl */ `
        uniform float uWidth;
        varying vec3 vN; varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          // halo shell: pushed out in view space by a share of the depth, so it keeps
          // the same on-screen width on a tiny switch and on the kettle
          mv.xyz += vN * uWidth * max(-mv.z, 0.05);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uTime; uniform float uOpacity;
        varying vec3 vN; varying vec3 vV;
        void main() {
          float f = pow(1.0 - max(dot(normalize(vN), normalize(vV)), 0.0), 1.3);
          float pulse = 0.8 + 0.2 * sin(uTime * 4.0);
          gl_FragColor = vec4(uColor * f * pulse, f * uOpacity);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.idleRimMat = this.rimMat.clone();
    this.idleRimMat.uniforms.uColor.value.set('#b1e3c8');
    this.idleRimMat.uniforms.uOpacity.value = 0.3;
    this.idleRimMat.uniforms.uWidth.value = 0.005;
    this.spotMat = this.rimMat.clone();
    this.spotMat.uniforms.uColor.value = new THREE.Color('#ffb52e').multiplyScalar(3.2);
    this.spotMat.uniforms.uWidth.value = 0.012;
    this.spotMat.fragmentShader = this.spotMat.fragmentShader.replace(
      'float pulse = 0.8 + 0.2 * sin(uTime * 4.0);',
      'float pulse = 0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * 5.0));',
    ).replace('float f = pow(1.0 - max(dot(normalize(vN), normalize(vV)), 0.0), 1.3);', 'float f = max(pow(1.0 - max(dot(normalize(vN), normalize(vV)), 0.0), 0.8), 0.38);');
    this.hintEl = document.createElement('div');
    this.hintEl.className = 'ls-hint';
    uiRoot.appendChild(this.hintEl);

    dom.addEventListener('pointermove', (e) => this.move(e));
    dom.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointerup', () => this.up());
    dom.addEventListener('wheel', (e) => {
      if (!this.enabled || !this.hovered?.onWheel) return;
      e.preventDefault();
      this.hovered.onWheel(Math.sign(e.deltaY));
      this.showHint(this.hovered);
    }, { passive: false });
  }

  /** True when the pointer is over any control (so a drag there is not a camera look). */
  get overControl() {
    return this.enabled && !!this.pick();
  }

  /** True while a control is being dragged or held, or a click is waiting for release. */
  get busy() {
    return !!this.active || !!this.clickArmed;
  }

  /** Keep one control lit as if hovered (the tutorial points at things this way). */
  spotlight(object: THREE.Object3D | null | undefined) {
    const it = object ? [...this.rims.keys()].find((i) => i.object === object) ?? null : null;
    if (it === this.spot) return;
    const prev = this.spot;
    this.spot = it;
    if (prev) for (const rim of this.rims.get(prev) ?? []) rim.material = prev === this.hovered ? this.rimMat : this.idleRimMat;
    if (it) for (const rim of this.rims.get(it) ?? []) rim.material = this.spotMat;
  }

  /** True when the pointer is over a control that uses the scroll wheel. */
  get wantsWheel() {
    return this.enabled && !!this.hovered?.onWheel;
  }

  /** Client-space position of an object's centre (for circular knob dragging). */
  screenOf(obj: THREE.Object3D): { x: number; y: number } {
    const box = new THREE.Box3().setFromObject(obj);
    const p = box.getCenter(new THREE.Vector3()).project(this.camera);
    const r = this.dom.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }

  /** Forget every registered control (used when the console model is swapped). */
  clear() {
    this.up();
    this.setRim(null);
    this.showHint(null);
    this.byMesh.clear();
    this.targets = [];
    for (const rims of this.rims.values()) for (const rim of rims) rim.removeFromParent();
    this.rims.clear();
    for (const proxy of this.proxies) proxy.removeFromParent();
    this.proxies = [];
    this.spot = null;
  }

  private proxies: THREE.Mesh[] = [];

  /**
   * Invisible, slightly larger box around a control's mesh: the pointer only has to
   * come near a small switch or knob to grab it.
   */
  private addProxy(host: THREE.Mesh, item: Interactable) {
    const g = host.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const box = g.boundingBox!;
    const size = box.getSize(new THREE.Vector3());
    const world = new THREE.Vector3();
    host.getWorldScale(world);
    // grow by 30% plus about 6 mm (in world units) on every side
    const pad = (axis: 'x' | 'y' | 'z') => size[axis] * 1.3 + (0.012 / Math.max(Math.abs(world[axis]), 1e-4));
    const proxy = new THREE.Mesh(new THREE.BoxGeometry(pad('x'), pad('y'), pad('z')), Interaction.proxyMat);
    box.getCenter(proxy.position);
    proxy.userData.interactionRim = true;
    host.add(proxy);
    this.byMesh.set(proxy, item);
    this.targets.push(proxy);
    this.proxies.push(proxy);
  }

  add(item: Interactable) {
    const hosts: THREE.Mesh[] = [];
    item.object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !o.name.endsWith('_outline') && !o.userData.interactionRim && !o.userData.noInteract) {
        this.byMesh.set(o, item);
        this.targets.push(o);
        hosts.push(o as THREE.Mesh);
      }
    });
    const rims = hosts.map((host) => {
      const rim = new THREE.Mesh(shellGeometry(host.geometry), this.idleRimMat);
      rim.userData.interactionRim = true;
      rim.raycast = () => {};
      rim.renderOrder = 10;
      rim.visible = this.rimsVisible;
      host.add(rim);
      return rim;
    });
    if (item.kind !== 'button' || hosts.length === 1) for (const host of hosts) this.addProxy(host, item);
    this.rims.set(item, rims);
  }

  private pick(): Interactable | null {
    this.ray.setFromCamera(this.pointer, this.camera);
    const hits = this.ray.intersectObjects(this.targets.filter((t) => t.visible && this.visibleChain(t)), false);
    // a hit on a control's own mesh always wins; the enlarged boxes only catch near-misses
    const hit = hits.find((h) => !h.object.userData.interactionRim) ?? hits[0];
    return hit ? this.byMesh.get(hit.object) ?? null : null;
  }

  private visibleChain(o: THREE.Object3D) {
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
    return true;
  }

  private move(e: PointerEvent) {
    const r = this.dom.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.hintEl.style.transform = `translate(${e.clientX + 18}px, ${e.clientY + 14}px)`;
    if (this.active) {
      const dx = e.clientX - this.last.x;
      const dy = e.clientY - this.last.y;
      this.last = { x: e.clientX, y: e.clientY };
      this.active.onDrag?.(dx, dy, e.clientX, e.clientY);
      this.showHint(this.active);
    }
  }

  private down(e: PointerEvent) {
    if (!this.enabled || e.button !== 0) return;
    const it = this.pick();
    if (!it) return;
    this.last = { x: e.clientX, y: e.clientY };
    // one-click controls act on release, over the same control (press, slide off, let go = cancel)
    if (it.onClick && !it.onDrag && !it.onPress) {
      this.clickArmed = it;
      this.showHint(it);
      return;
    }
    if (it.onClick) it.onClick();
    if (it.onPress) it.onPress(true);
    if (it.onDrag || it.onPress) {
      this.active = it;
      this.onDragChange?.(true);
      document.body.style.cursor = it.onDrag ? 'grabbing' : 'pointer';
    }
    this.showHint(it);
  }

  private clickArmed: Interactable | null = null;

  private up() {
    const armed = this.clickArmed;
    this.clickArmed = null;
    if (armed && this.enabled && this.pick() === armed) {
      armed.onClick?.();
      this.showHint(armed);
    }
    if (!this.active) return;
    this.active.onPress?.(false);
    this.active = null;
    this.onDragChange?.(false);
  }

  private setRim(it: Interactable | null) {
    if (this.hovered === it) return;
    if (this.hovered && this.hovered !== this.spot) {
      for (const rim of this.rims.get(this.hovered) ?? []) rim.material = this.idleRimMat;
    }
    this.hovered = it;
    if (it && it !== this.spot) for (const rim of this.rims.get(it) ?? []) rim.material = this.rimMat;
  }

  private showHint(it: Interactable | null) {
    if (!it) {
      this.hintEl.classList.remove('is-on');
      return;
    }
    this.hintEl.textContent = it.hint();
    this.hintEl.classList.add('is-on');
  }

  update(t: number) {
    this.rimMat.uniforms.uTime.value = t;
    this.spotMat.uniforms.uTime.value = t;
    if (this.rimsVisible !== this.enabled) {
      this.rimsVisible = this.enabled;
      for (const rims of this.rims.values()) for (const rim of rims) rim.visible = this.enabled;
    }
    // the guide glow is drawn on top so the console body never hides it
    for (const rim of (this.spot && this.rims.get(this.spot)) || []) rim.renderOrder = 12;
    if (!this.enabled) {
      this.setRim(null);
      this.showHint(null);
      if (!this.active) document.body.style.cursor = '';
      return;
    }
    if (this.active) return;
    const it = this.pick();
    this.setRim(it);
    this.showHint(it);
    document.body.style.cursor = it ? (it.onDrag ? 'grab' : 'pointer') : '';
  }
}
