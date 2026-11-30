import * as THREE from 'three';
import type { Player } from './Player';
import type { World } from '../world/World';
import type { SaveData } from '../save/SaveStore';
import { STORY } from '../game/signals';
import { eqFromWorld, localSiderealTime, raDecToEq } from '../world/sky/astro';
import stars from '../data/stars.json';
import { RoofTerrace, TERRACE_RADIUS } from '../world/RoofTerrace';

const CONSTELLATION = 'constellation:';

export class RoofAccess {
  onRoof = false;
  private climb: { route: THREE.Vector3[]; time: number; up: boolean } | null = null;
  private room: THREE.Object3D[] = [];
  private roof: THREE.Object3D[] = [];
  private ladder?: THREE.Object3D;
  private telescope?: THREE.Object3D;
  terrace?: RoofTerrace;
  private deck = new THREE.Vector3();
  private roomFloor = 0;
  private draft: { name: string; ra: number; dec: number }[] = [];
  private target?: (typeof this.draft)[number];
  private readonly gaze = new THREE.Vector3();
  private readonly marks = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#a5ceee', transparent: true, opacity: 0.75, depthWrite: false }));
  private readonly dialog = document.createElement('dialog');
  private readonly form = document.createElement('form');
  private readonly title = document.createElement('input');
  private readonly list = document.createElement('ul');

  constructor(private player: Player, private camera: THREE.Camera, private world: World, ui: HTMLElement,
    private getData: () => SaveData | undefined, private save: () => void) {
    this.marks.visible = false;
    this.marks.frustumCulled = false;
    world.scene.add(this.marks);
    this.dialog.className = 'ls-workbench ls-constellation';
    this.dialog.setAttribute('aria-label', 'Constellation notebook');
    this.title.required = true;
    this.title.maxLength = 32;
    this.title.placeholder = 'Name this group of stars';
    this.title.setAttribute('aria-label', 'Constellation name');
    const submit = document.createElement('button');
    submit.textContent = 'Save constellation';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Close';
    close.onclick = () => this.dialog.close();
    const heading = document.createElement('h2');
    heading.textContent = 'Constellation notebook';
    this.form.append(this.title, submit);
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = this.getData(), name = this.title.value.trim();
      if (!data || !name || this.draft.length < 2) return;
      data.seen.push(CONSTELLATION + JSON.stringify({ name, stars: this.draft.map((star) => star.name) }));
      this.save();
      this.draft = [];
      this.dialog.close();
    });
    this.dialog.append(heading, this.list, this.form, close);
    ui.append(this.dialog);
  }

  configure(floor: number, furniture: THREE.Object3D[]) {
    this.roomFloor = floor;
    this.room = furniture;
    const objects = this.world.stationModel.objects;
    this.ladder = objects.get('Ladder');
    this.telescope = objects.get('Telescope');
    const deck = objects.get('Roof_Deck');
    if (!deck) return;
    deck.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(deck);
    this.deck = bounds.getCenter(new THREE.Vector3());
    this.deck.y = bounds.max.y;
    // The visible hatch opening also blocks walking into the shaft.
    const opening = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.2, 0.82));
    opening.position.set(this.deck.x, this.deck.y + 0.08, this.deck.z + 1.03);
    this.terrace = new RoofTerrace(this.world.stationModel, this.deck.clone().setY(0), this.deck.y);
    this.world.scene.add(this.terrace.group);
    this.roof = [opening, objects.get('Dish'), this.telescope, objects.get('Roof_Hatch'), ...this.terrace.solids]
      .filter((item) => item !== undefined);
  }

  get climbing() { return !!this.climb; }
  get scoping() { return !!this.player.scopeEye; }
  get notebookOpen() { return this.dialog.open; }

  reset() {
    this.climb = null;
    this.onRoof = false;
    this.closeScope();
    this.draft = [];
    if (this.dialog.open) this.dialog.close();
  }

  walkInside() {
    this.player.setRoom(new THREE.Vector3(0, this.roomFloor, 0), this.roomFloor, 2.66, this.room);
  }

  get action() {
    if (this.scoping || this.climb) return null;
    if (!this.onRoof) {
      return this.ladder && this.roof.length && this.player.distanceTo(new THREE.Vector3(0, 0, 1.82)) < 0.58 ? 'climb up' : null;
    }
    const telescope = this.telescope?.getWorldPosition(new THREE.Vector3());
    if (telescope && this.player.distanceTo(telescope) < 1.0 && this.player.facing(telescope, 45)) return 'use the telescope';
    if (this.player.distanceTo(new THREE.Vector3(0, 0, 0.27)) < 0.50) return 'climb down';
    return null;
  }

  interact() {
    const action = this.action;
    if (!action) return false;
    if (action === 'use the telescope') {
      this.player.scopeEye = new THREE.Box3().setFromObject(this.telescope!).getCenter(new THREE.Vector3()).add(new THREE.Vector3(0, 0.68, 0));
      this.player.zoom = 1;
      return true;
    }

    const up = action === 'climb up', floor = this.roomFloor, deck = this.deck.y;
    const way = [
      new THREE.Vector3(0, floor + 1.62, 1.82),
      new THREE.Vector3(0, floor + 3.75, 1.08),
      new THREE.Vector3(0, deck + 0.65, 1.06),
      new THREE.Vector3(0, deck + 1.62, 0.27),
    ];
    if (!up) way.reverse();
    this.climb = { route: [this.camera.position.clone(), ...way], time: 0, up };
    return true;
  }

  update(dt: number) {
    if (this.climb) {
      const climb = this.climb;
      climb.time = Math.min(1, climb.time + dt / 3.9);
      const eased = climb.time ** 2 * (3 - 2 * climb.time);
      const elapsed = eased * (climb.route.length - 1);
      const leg = Math.min(climb.route.length - 2, Math.floor(elapsed));
      const step = Math.min(1, elapsed - leg);
      this.camera.position.lerpVectors(climb.route[leg], climb.route[leg + 1], step);
      const eye = this.camera.position;
      const look = eye.clone().add(new THREE.Vector3(0, climb.up ? 0.25 : -0.28, climb.up ? -1 : 1));
      const orientation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(eye, look, new THREE.Vector3(0, 1, 0)));
      this.camera.quaternion.slerp(orientation, Math.min(1, dt * 4));
      if (climb.time === 1) {
        this.climb = null;
        this.onRoof = climb.up;
        if (climb.up) {
          this.player.setRoom(this.deck, this.deck.y, TERRACE_RADIUS - 0.14, this.roof, 0.16);
          this.player.setWalls(this.terrace?.walls ?? []);
        } else this.walkInside();
        const stop = climb.route[climb.route.length - 1];
        this.player.enter(stop, stop.clone().add(new THREE.Vector3(0, 0, -1)));
      }
    }
    if (this.scoping) this.retarget();
  }

  private retarget() {
    const rotation = eqFromWorld(localSiderealTime(this.world.sky.timeOverride ?? new Date())).transpose();
    const aim = this.camera.getWorldDirection(this.gaze);
    this.target = undefined;
    let score = Math.cos(THREE.MathUtils.degToRad(3.2));
    const confirmed = this.getData()?.stars.confirmed ?? [];
    const sources = STORY.flatMap((signal) => signal.coords && confirmed.includes(signal.id)
      ? [{ name: 'Signal source ' + signal.coords.label, ra: signal.coords.ra, dec: signal.coords.dec }] : []);
    for (const star of [...sources, ...stars.stars]) {
      const direction = raDecToEq(star.ra, star.dec).applyMatrix3(rotation);
      const dot = aim.dot(direction);
      if (direction.y > 0.02 && dot > score) {
        this.target = star;
        score = dot;
      }
    }
    this.marks.visible = this.draft.length > 1;
    if (this.marks.visible) {
      const position = this.marks.geometry.getAttribute('position') as THREE.BufferAttribute;
      if (position?.count !== this.draft.length) {
        this.marks.geometry.dispose();
        this.marks.geometry = new THREE.BufferGeometry().setFromPoints(this.draft.map(() => new THREE.Vector3()));
      }
      const points = this.marks.geometry.getAttribute('position') as THREE.BufferAttribute;
      this.draft.forEach((star, index) => {
        const p = raDecToEq(star.ra, star.dec).applyMatrix3(rotation).multiplyScalar(700).add(this.player.scopeEye!);
        points.setXYZ(index, p.x, p.y, p.z);
      });
      points.needsUpdate = true;
    }
  }

  get sight() { return this.target?.name ?? 'Aim at a bright star'; }
  get markedCount() { return this.draft.length; }

  mark() {
    const star = this.target;
    if (star && this.draft.length < 12 && !this.draft.some((p) => p.name === star.name)) this.draft.push(star);
  }

  openNotebook() {
    this.list.replaceChildren();
    for (const entry of this.getData()?.seen ?? []) {
      if (!entry.startsWith(CONSTELLATION)) continue;
      try {
        const record = JSON.parse(entry.slice(CONSTELLATION.length));
        const item = document.createElement('li');
        item.textContent = `${record.name} · ${record.stars.join(', ')}`;
        this.list.append(item);
      } catch { /* Older or incomplete entries are skipped. */ }
    }
    this.form.hidden = this.draft.length < 2;
    if (!this.list.children.length && this.form.hidden) {
      const tip = document.createElement('li');
      tip.textContent = 'Mark at least two stars with Space to make a constellation.';
      this.list.append(tip);
    }
    this.title.value = '';
    if (this.player.locked) document.exitPointerLock?.();
    this.dialog.showModal();
  }

  closeScope() {
    this.player.scopeEye = null;
    this.player.zoom = 1;
    this.target = undefined;
    this.marks.visible = false;
  }
}
