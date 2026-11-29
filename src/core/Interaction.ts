import * as THREE from 'three';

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
  private rimsVisible = false;
  private hintEl: HTMLDivElement;
  onDragChange?: (dragging: boolean) => void;

  constructor(private camera: THREE.Camera, private dom: HTMLElement, uiRoot: HTMLElement) {
    this.rimMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color('#5DCAA5').multiplyScalar(1.6) }, uTime: { value: 0 }, uOpacity: { value: 0.9 } },
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position + normal * 0.0015, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uTime; uniform float uOpacity;
        varying vec3 vN; varying vec3 vV;
        void main() {
          float f = pow(1.0 - max(dot(normalize(vN), normalize(vV)), 0.0), 2.2);
          float pulse = 0.8 + 0.2 * sin(uTime * 4.0);
          gl_FragColor = vec4(uColor * f * pulse, f * uOpacity);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.idleRimMat = this.rimMat.clone();
    this.idleRimMat.uniforms.uColor.value.set('#b1e3c8');
    this.idleRimMat.uniforms.uOpacity.value = 0.23;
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
  }

  add(item: Interactable) {
    const hosts: THREE.Mesh[] = [];
    item.object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !o.name.endsWith('_outline') && !o.userData.interactionRim) {
        this.byMesh.set(o, item);
        this.targets.push(o);
        hosts.push(o as THREE.Mesh);
      }
    });
    const rims = hosts.map((host) => {
      const rim = new THREE.Mesh(host.geometry, this.idleRimMat);
      rim.userData.interactionRim = true;
      rim.raycast = () => {};
      rim.renderOrder = 10;
      rim.visible = this.rimsVisible;
      host.add(rim);
      return rim;
    });
    this.rims.set(item, rims);
  }

  private pick(): Interactable | null {
    this.ray.setFromCamera(this.pointer, this.camera);
    const hit = this.ray.intersectObjects(this.targets, false)[0];
    return hit ? this.byMesh.get(hit.object) ?? null : null;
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
    if (it.onClick) it.onClick();
    if (it.onPress) it.onPress(true);
    if (it.onDrag || it.onPress) {
      this.active = it;
      this.onDragChange?.(true);
      document.body.style.cursor = it.onDrag ? 'grabbing' : 'pointer';
    }
    this.showHint(it);
  }

  private up() {
    if (!this.active) return;
    this.active.onPress?.(false);
    this.active = null;
    this.onDragChange?.(false);
  }

  private setRim(it: Interactable | null) {
    if (this.hovered === it) return;
    if (this.hovered) {
      for (const rim of this.rims.get(this.hovered) ?? []) rim.material = this.idleRimMat;
    }
    this.hovered = it;
    if (it) for (const rim of this.rims.get(it) ?? []) rim.material = this.rimMat;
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
    if (this.rimsVisible !== this.enabled) {
      this.rimsVisible = this.enabled;
      for (const rims of this.rims.values()) for (const rim of rims) rim.visible = this.enabled;
    }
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
