import * as THREE from 'three';

/** Convex footprint of an individual prop at walking height. */
interface Box2 {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  hull: THREE.Vector2[];
}

function footprint(object: THREE.Object3D, floorY: number): Box2 | undefined {
  const points: THREE.Vector2[] = [];
  const point = new THREE.Vector3();
  object.updateWorldMatrix(true, true);
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || child.name.endsWith('_outline')) return;
    const vertices = mesh.geometry.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) {
      point.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrixWorld);
      if (point.y >= floorY - 0.05 && point.y <= floorY + 1.25) points.push(new THREE.Vector2(point.x, point.z));
    }
  });
  if (points.length < 3) return;
  points.sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (sorted: THREE.Vector2[]) => {
    const edge: THREE.Vector2[] = [];
    for (const p of sorted) {
      while (edge.length >= 2) {
        const a = edge[edge.length - 2], b = edge[edge.length - 1];
        if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 1e-7) break;
        edge.pop();
      }
      edge.push(p);
    }
    return edge.slice(0, -1);
  };
  const minX = points[0].x, maxX = points[points.length - 1].x;
  const lower = half(points);
  const hull = lower.concat(half(points.reverse()));
  if (hull.length < 3) return;
  return { minX, maxX, minZ: Math.min(...hull.map((p) => p.y)), maxZ: Math.max(...hull.map((p) => p.y)), hull };
}

function overlaps(b: Box2, x: number, z: number, radius: number) {
  if (x < b.minX - radius || x > b.maxX + radius || z < b.minZ - radius || z > b.maxZ + radius) return false;
  let inside = true;
  for (let i = 0; i < b.hull.length; i++) {
    const a = b.hull[i], next = b.hull[(i + 1) % b.hull.length];
    const dx = next.x - a.x, dz = next.y - a.y;
    const ox = x - a.x, oz = z - a.y;
    if (dx * oz - dz * ox < 0) inside = false;
    const along = THREE.MathUtils.clamp((ox * dx + oz * dz) / (dx * dx + dz * dz), 0, 1);
    if ((ox - along * dx) ** 2 + (oz - along * dz) ** 2 < radius ** 2) return true;
  }
  return inside;
}

/**
 * Standing / walking first-person controller inside the round station room.
 * Pointer-lock mouse look, WASD (or arrows) to walk, Shift to hurry. Collides with
 * the round wall and the furniture footprints. The game decides when it's active.
 */
export class Player {
  active = false;
  controlsEnabled = true;
  readonly pos = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  zoom = 1;
  scopeEye: THREE.Vector3 | null = null;
  private keys = new Set<string>();
  private obstacles: Box2[] = [];
  private walls: [THREE.Vector2, THREE.Vector2][] = [];
  private center = new THREE.Vector3();
  private roomRadius = 2.4;
  private eye = 1.62;
  private floorY = 0;
  private radius = 0.19;
  private blend = 1;
  private blendFrom = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 55 };
  private bob = 0;
  baseFov = 68;

  constructor(private camera: THREE.PerspectiveCamera, private dom: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (!this.active || !this.controlsEnabled) return;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    dom.addEventListener('click', () => {
      if (this.active && document.pointerLockElement !== dom) dom.requestPointerLock?.();
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.active || !this.controlsEnabled || document.pointerLockElement !== dom) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = Math.max(-1.54, Math.min(1.54, this.pitch - e.movementY * 0.0022));
    });
  }

  get locked() {
    return document.pointerLockElement === this.dom;
  }

  /** Room geometry: centre + floor height (world), wall radius, furniture to collide with. */
  setRoom(center: THREE.Vector3, floorY: number, radius: number, solids: THREE.Object3D[], bodyRadius = 0.19) {
    this.center.copy(center);
    this.floorY = floorY;
    this.roomRadius = radius;
    this.radius = bodyRadius;
    this.obstacles = solids.map((object) => footprint(object, floorY)).filter((box) => box !== undefined);
    this.walls = [];
  }

  /** Thin walls (x/z segments) to collide with, e.g. a railing with gaps. Cleared by setRoom. */
  setWalls(walls: [THREE.Vector2, THREE.Vector2][]) {
    this.walls = walls;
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
    if (!this.controlsEnabled) this.keys.clear();
    const k = this.keys;
    let f = 0, s = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) f += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) f -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) s += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) s -= 1;
    const speed = (k.has('ShiftLeft') || k.has('ShiftRight') ? 2.4 : 1.4) * dt;
    if ((f || s) && !this.scopeEye) {
      const len = Math.hypot(f, s);
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
      this.move(((fx * f + rx * s) / len) * speed, ((fz * f + rz * s) / len) * speed);
      this.bob += dt * 7;
    }

    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
    const pos = (this.scopeEye ?? this.pos).clone();
    pos.y += Math.sin(this.bob) * 0.012;
    const fov = (this.scopeEye ? 22 : this.baseFov) / this.zoom;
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
    // Small steps prevent tunneling and let the player slide past diagonal furniture.
    const steps = Math.ceil(Math.hypot(dx, dz) / 0.06);
    for (let i = 0; i < steps; i++) {
      if (this.tryMove(dx / steps, dz / steps)) continue;
      this.tryMove(dx / steps, 0);
      this.tryMove(0, dz / steps);
    }
  }

  private tryMove(dx: number, dz: number) {
    const nx = this.pos.x + dx, nz = this.pos.z + dz;
    const r = this.radius;
    // round wall
    const ox = nx - this.center.x, oz = nz - this.center.z;
    if (Math.hypot(ox, oz) > this.roomRadius - r) return false;
    for (const b of this.obstacles) {
      if (overlaps(b, nx, nz, r)) return false;
    }
    for (const [a, b] of this.walls) {
      const dx = b.x - a.x, dz = b.y - a.y;
      const t = THREE.MathUtils.clamp(((nx - a.x) * dx + (nz - a.y) * dz) / (dx * dx + dz * dz), 0, 1);
      if ((nx - a.x - t * dx) ** 2 + (nz - a.y - t * dz) ** 2 < (r * 0.8) ** 2) return false;
    }
    this.pos.x = nx;
    this.pos.z = nz;
    return true;
  }
}
