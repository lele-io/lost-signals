import * as THREE from 'three';
/** Screen-space highlight sets (postprocessing OutlineEffect selections), owned by the renderer. */
export interface OutlineSets {
  idle: { clear(): void; add(o: THREE.Object3D): void };
  hover: { clear(): void; add(o: THREE.Object3D): void };
  spot: { clear(): void; add(o: THREE.Object3D): void };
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
  /** grab area relative to the control's own size (default 1.3); the big dial uses its whole scale ring */
  hitScale?: number;
}

/**
 * Hover + drag interaction for 3D controls. Controls carry a faint screen-space
 * outline glow; the hovered one glows brighter and the guide's target glows gold; knobs turn with vertical (or circular) drags or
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
  /** each control's meshes, for the outline glow */
  private rims = new Map<Interactable, THREE.Mesh[]>();
  private outlines?: OutlineSets;
  private glowDirty = true;
  private glowEnabled = false;
  /** guide highlight target: glows gold, so "flip PWR" points at one switch */
  private spot: Interactable | null = null;
  private hintEl: HTMLDivElement;
  private static readonly proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  onDragChange?: (dragging: boolean) => void;

  constructor(private camera: THREE.Camera, private dom: HTMLElement, uiRoot: HTMLElement) {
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
    this.spot = it;
    this.glowDirty = true;
  }

  /** Hand over the renderer's outline selections. */
  setOutlines(sets: OutlineSets) {
    this.outlines = sets;
    this.glowDirty = true;
  }

  private syncGlow() {
    const o = this.outlines;
    if (!o || !this.glowDirty) return;
    this.glowDirty = false;
    o.idle.clear();
    o.hover.clear();
    o.spot.clear();
    if (!this.glowEnabled) return;
    for (const [item, meshes] of this.rims) {
      const set = item === this.spot ? o.spot : item === this.hovered ? o.hover : o.idle;
      for (const m of meshes) set.add(m);
    }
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
    this.rims.clear();
    this.glowDirty = true;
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
    const pad = (axis: 'x' | 'y' | 'z') => size[axis] * (item.hitScale ?? 1.3) + (0.012 / Math.max(Math.abs(world[axis]), 1e-4));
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
    if (item.kind !== 'button' || hosts.length === 1) for (const host of hosts) this.addProxy(host, item);
    this.rims.set(item, hosts);
    this.glowDirty = true;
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
    this.hovered = it;
    this.glowDirty = true;
  }

  private showHint(it: Interactable | null) {
    if (!it) {
      this.hintEl.classList.remove('is-on');
      return;
    }
    this.hintEl.textContent = it.hint();
    this.hintEl.classList.add('is-on');
  }

  update(_t: number) {
    if (this.glowEnabled !== this.enabled) {
      this.glowEnabled = this.enabled;
      this.glowDirty = true;
    }
    this.syncGlow();
    if (!this.enabled) {
      this.setRim(null);
      this.showHint(null);
      if (!this.active) document.body.style.cursor = '';
      return;
    }
    if (this.active) return;
    const it = this.pick();
    this.setRim(it);
    this.syncGlow();
    this.showHint(it);
    document.body.style.cursor = it ? (it.onDrag ? 'grab' : 'pointer') : '';
  }
}
