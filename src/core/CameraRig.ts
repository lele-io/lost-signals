import * as THREE from 'three';

export interface Viewpoint {
  name: string;
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov?: number;
  /** free-look range in radians */
  yawRange?: number;
  pitchRange?: number;
}

/**
 * First-person rig: eased transitions between fixed viewpoints plus a free-look
 * around the current one. The look only moves while the player drags (see
 * `dragLook`) and stays where it was left; it recentres on a new viewpoint.
 */
export class CameraRig {
  private views = new Map<string, Viewpoint>();
  private current!: Viewpoint;
  private from = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 55 };
  private t = 1;
  private dur = 1.4;
  private look = new THREE.Vector2();
  private lookTarget = new THREE.Vector2();
  private baseQuat = new THREE.Quaternion();
  private tmpQ = new THREE.Quaternion();
  private tmpE = new THREE.Euler(0, 0, 0, 'YXZ');
  enabled = true;
  /** scroll-wheel zoom multiplier (1 = the viewpoint's own field of view) */
  zoom = 1;
  onArrive?: (name: string) => void;

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  /** Turn the view by a pointer drag in screen pixels: the scene follows the hand (drag right = look left). */
  dragLook(dx: number, dy: number) {
    const v = this.current;
    if (!v || !this.enabled) return;
    // one screen width of drag turns about 1.2 rad, whatever the viewpoint's range
    const k = 1.2 / window.innerWidth;
    this.lookTarget.x = THREE.MathUtils.clamp(this.lookTarget.x - (dx * k) / (v.yawRange ?? 0.14), -1, 1);
    this.lookTarget.y = THREE.MathUtils.clamp(this.lookTarget.y - (dy * k) / (v.pitchRange ?? 0.09), -1, 1);
  }

  /** Recentre the free-look. */
  resetLook() {
    this.lookTarget.set(0, 0);
  }

  add(v: Viewpoint) {
    this.views.set(v.name, v);
    if (!this.current) this.jump(v.name);
  }

  get name() {
    return this.current?.name;
  }

  get transitioning() {
    return this.t < 1;
  }

  jump(name: string) {
    const v = this.views.get(name);
    if (!v) return;
    this.current = v;
    this.t = 1;
    this.applyBase(v);
    this.camera.position.copy(v.position);
    this.camera.fov = v.fov ?? 55;
    this.camera.updateProjectionMatrix();
  }

  /** Ease to a viewpoint (also from wherever the camera is now, e.g. after walking). */
  go(name: string, seconds = 1.4, force = false) {
    const v = this.views.get(name);
    if (!v || (v === this.current && !force)) return;
    this.from.pos.copy(this.camera.position);
    this.from.quat.copy(this.camera.quaternion);
    this.from.fov = this.camera.fov;
    if (v !== this.current) this.lookTarget.set(0, 0);
    this.current = v;
    this.applyBase(v);
    this.t = 0;
    this.dur = seconds;
  }

  private applyBase(v: Viewpoint) {
    const m = new THREE.Matrix4().lookAt(v.position, v.target, new THREE.Vector3(0, 1, 0));
    this.baseQuat.setFromRotationMatrix(m);
  }

  update(dt: number) {
    const v = this.current;
    if (!v) return;
    // damped free-look
    const k = 1 - Math.exp(-dt * 10);
    this.look.lerp(this.lookTarget, k);
    this.tmpE.set(-this.look.y * (v.pitchRange ?? 0.09), -this.look.x * (v.yawRange ?? 0.14), 0);
    this.tmpQ.setFromEuler(this.tmpE);
    const targetQuat = this.baseQuat.clone().multiply(this.tmpQ);

    if (this.t < 1) {
      this.t = Math.min(this.t + dt / this.dur, 1);
      const e = this.t < 0.5 ? 4 * this.t ** 3 : 1 - (-2 * this.t + 2) ** 3 / 2; // easeInOutCubic
      this.camera.position.lerpVectors(this.from.pos, v.position, e);
      this.camera.quaternion.slerpQuaternions(this.from.quat, targetQuat, e);
      this.camera.fov = this.from.fov + ((v.fov ?? 55) / this.zoom - this.from.fov) * e;
      this.camera.updateProjectionMatrix();
      if (this.t >= 1) this.onArrive?.(v.name);
    } else {
      this.camera.position.copy(v.position);
      this.camera.quaternion.copy(targetQuat);
      const fov = (v.fov ?? 55) / this.zoom;
      if (Math.abs(this.camera.fov - fov) > 1e-3) {
        this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 12);
        this.camera.updateProjectionMatrix();
      }
    }
  }
}
