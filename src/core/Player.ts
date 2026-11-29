import * as THREE from 'three';

/** Axis-aligned obstacle footprint in world XZ. */
interface Box2 {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Standing / walking first-person controller inside the round station room.
 * Pointer-lock mouse look, WASD (or arrows) to walk, Shift to hurry. Collides with
 * the round wall and the furniture footprints. The game decides when it's active.
 */
export class Player {
  active = false;
  readonly pos = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  zoom = 1;
  private keys = new Set<string>();
  private obstacles: Box2[] = [];
  private center = new THREE.Vector3();
  private roomRadius = 2.4;
  private eye = 1.62;
  private floorY = 0;
  private radius = 0.24;
  private blend = 1;
  private blendFrom = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 55 };
  private bob = 0;
  baseFov = 68;

  constructor(private camera: THREE.PerspectiveCamera, private dom: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    dom.addEventListener('click', () => {
      if (this.active && document.pointerLockElement !== dom) dom.requestPointerLock?.();
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.active || document.pointerLockElement !== dom) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch - e.movementY * 0.0022));
    });
  }

  get locked() {
    return document.pointerLockElement === this.dom;
  }

  /** Room geometry: centre + floor height (world), wall radius, furniture to collide with. */
  setRoom(center: THREE.Vector3, floorY: number, radius: number, solids: THREE.Object3D[]) {
    this.center.copy(center);
    this.floorY = floorY;
    this.roomRadius = radius;
    this.obstacles = solids.map((o) => {
      const b = new THREE.Box3().setFromObject(o);
      return { minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z };
    });
  }

  /** Stand up at `at` (floor point, world) looking toward `lookAt`, easing from the current camera. */
  enter(at: THREE.Vector3, lookAt: THREE.Vector3) {
    this.active = true;
    this.pos.set(at.x, this.floorY + this.eye, at.z);
    const d = lookAt.clone().sub(this.pos);
    this.yaw = Math.atan2(-d.x, -d.z);
    this.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)) * 0.5;
    this.blendFrom.pos.copy(this.camera.position);
    this.blendFrom.quat.copy(this.camera.quaternion);
    this.blendFrom.fov = this.camera.fov;
    this.blend = 0;
    this.keys.clear();
  }

  exit() {
    this.active = false;
    this.keys.clear();
    if (this.locked) document.exitPointerLock?.();
  }

  /** Distance (XZ) from the player to a world point. */
  distanceTo(p: THREE.Vector3) {
    return Math.hypot(this.pos.x - p.x, this.pos.z - p.z);
  }

  /** Is the player looking roughly toward p (within `deg`)? */
  facing(p: THREE.Vector3, deg = 50) {
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    return (fx * dx + fz * dz) / len > Math.cos((deg * Math.PI) / 180);
  }

  update(dt: number) {
    if (!this.active) return;
    const k = this.keys;
    let f = 0, s = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) f += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) f -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) s += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) s -= 1;
    const speed = (k.has('ShiftLeft') || k.has('ShiftRight') ? 2.4 : 1.4) * dt;
    if (f || s) {
      const len = Math.hypot(f, s);
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
      this.move(((fx * f + rx * s) / len) * speed, ((fz * f + rz * s) / len) * speed);
      this.bob += dt * 7;
    }

    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
    const pos = this.pos.clone();
    pos.y += Math.sin(this.bob) * 0.012;
    const fov = this.baseFov / this.zoom;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 0.9);
      const e = this.blend < 0.5 ? 4 * this.blend ** 3 : 1 - (-2 * this.blend + 2) ** 3 / 2;
      this.camera.position.lerpVectors(this.blendFrom.pos, pos, e);
      this.camera.quaternion.slerpQuaternions(this.blendFrom.quat, quat, e);
      this.camera.fov = this.blendFrom.fov + (fov - this.blendFrom.fov) * e;
    } else {
      this.camera.position.copy(pos);
      this.camera.quaternion.copy(quat);
      this.camera.fov = fov;
    }
    this.camera.updateProjectionMatrix();
  }

  private move(dx: number, dz: number) {
    // move per axis so we slide along obstacles
    this.tryMove(dx, 0);
    this.tryMove(0, dz);
  }

  private tryMove(dx: number, dz: number) {
    const nx = this.pos.x + dx, nz = this.pos.z + dz;
    const r = this.radius;
    // round wall
    const ox = nx - this.center.x, oz = nz - this.center.z;
    if (Math.hypot(ox, oz) > this.roomRadius - r) return;
    for (const b of this.obstacles) {
      if (nx > b.minX - r && nx < b.maxX + r && nz > b.minZ - r && nz < b.maxZ + r) return;
    }
    this.pos.x = nx;
    this.pos.z = nz;
  }
}
