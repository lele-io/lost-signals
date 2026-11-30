import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Station } from './Station';

/** Outer edge of the walkable terrace (world units from the tower axis). */
export const TERRACE_RADIUS = 2.98;
/** Gates cut into the observation deck's rail, as [from, to] angles in degrees (atan2(z, x)). */
const GATES: [number, number][] = [[24, 66], [114, 156]];
const GATE_POSTS = ['Roof_Post010', 'Roof_Post014'];

const deg = THREE.MathUtils.degToRad;

/**
 * The flat outer roof around the observation deck, made walkable: a plank terrace
 * with its own railing, two gates through the deck rail, and things to find out
 * there (a bench, an antenna mast with a beacon, a weather station, a deck chair,
 * crates with a lantern, and a string of lights along the rail).
 */
export class RoofTerrace {
  readonly group = new THREE.Group();
  /** props the player collides with */
  readonly solids: THREE.Object3D[] = [];
  /** wall segments (x/z pairs) the player can't cross: the deck rail between its posts, gates left open */
  readonly walls: [THREE.Vector2, THREE.Vector2][] = [];
  private cups?: THREE.Object3D;
  private vane?: THREE.Object3D;
  private beacon?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private lanternLight?: THREE.PointLight;
  private bulbs?: THREE.InstancedMesh;
  private time = 0;

  constructor(private station: Station, private center: THREE.Vector3, private floorY: number) {
    this.group.name = 'Roof_Terrace';
    this.openGates();
    this.planks();
    this.railing();
    this.bench(0);
    this.mast(-80);
    this.weatherStation(-135);
    this.crates(162);
    this.deckChair(205);
    this.lights();
  }

  private toon(color: string, extra: THREE.MeshToonMaterialParameters = {}) {
    return this.station.toon(color, extra);
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, outline = true) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    if (outline) this.station.outline(m);
    return m;
  }

  /** A prop group placed on the terrace at `angle` degrees and radius `r`, its local +Z facing outward. */
  private place(angle: number, r: number) {
    const g = new THREE.Group();
    const a = deg(angle);
    g.position.set(this.center.x + Math.cos(a) * r, this.floorY, this.center.z + Math.sin(a) * r);
    g.lookAt(this.center.x + Math.cos(a) * (r + 1), this.floorY, this.center.z + Math.sin(a) * (r + 1));
    this.group.add(g);
    return g;
  }

  // ------------------------------------------------------------ deck rail gates

  private inGate(angle: number) {
    const a = ((THREE.MathUtils.radToDeg(angle) % 360) + 360) % 360;
    return GATES.some(([from, to]) => a > from && a < to);
  }

  private openGates() {
    const objects = this.station.objects;
    for (const name of GATE_POSTS) {
      const post = objects.get(name);
      if (post) post.visible = false;
    }
    const rail = objects.get('Roof_Rail') as THREE.Mesh | undefined;
    if (rail?.isMesh) {
      rail.updateWorldMatrix(true, false);
      const g = rail.geometry;
      const pos = g.getAttribute('position');
      const idx = g.index;
      const keep: number[] = [];
      const v = new THREE.Vector3();
      const count = idx ? idx.count : pos.count;
      for (let i = 0; i < count; i += 3) {
        let x = 0, z = 0;
        for (let k = 0; k < 3; k++) {
          v.fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k).applyMatrix4(rail.matrixWorld);
          x += v.x; z += v.z;
        }
        if (!this.inGate(Math.atan2(z / 3 - this.center.z, x / 3 - this.center.x))) {
          for (let k = 0; k < 3; k++) keep.push(idx ? idx.getX(i + k) : i + k);
        }
      }
      const cut = g.clone();
      cut.setIndex(keep);
      rail.geometry = cut;
      if (rail.children.some((c) => c.name.endsWith('_outline'))) this.station.outline(rail, false);
    }
    // the remaining rail is a wall between consecutive posts
    const posts: THREE.Vector2[] = [];
    objects.forEach((o, name) => {
      if (!/^Roof_Post\d*$/.test(name)) return;
      const p = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      posts.push(new THREE.Vector2(p.x, p.z));
    });
    const ang = (p: THREE.Vector2) => Math.atan2(p.y - this.center.z, p.x - this.center.x);
    posts.sort((a, b) => ang(a) - ang(b));
    for (let i = 0; i < posts.length; i++) {
      const a = posts[i], b = posts[(i + 1) % posts.length];
      const mid = new THREE.Vector2().addVectors(a, b).multiplyScalar(0.5);
      if (!this.inGate(ang(mid))) this.walls.push([a, b]);
    }
  }

  // ------------------------------------------------------------ floor and railing

  private planks() {
    const pieces: THREE.BufferGeometry[] = [];
    const inner = 1.58, outer = TERRACE_RADIUS;
    const N = 72;
    const colors: number[] = [];
    const tones = ['#7a5038', '#6e4732', '#83583d', '#734a33'].map((c) => new THREE.Color(c));
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2 + 0.003, a1 = ((i + 1) / N) * Math.PI * 2 - 0.003;
      const shape = new THREE.Shape();
      shape.moveTo(Math.cos(a0) * inner, Math.sin(a0) * inner);
      shape.lineTo(Math.cos(a0) * outer, Math.sin(a0) * outer);
      shape.absarc(0, 0, outer, a0, a1, false);
      shape.lineTo(Math.cos(a1) * inner, Math.sin(a1) * inner);
      shape.absarc(0, 0, inner, a1, a0, true);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: false, curveSegments: 2 });
      geo.rotateX(Math.PI / 2); // shape XY → floor XZ, extruded downward
      const tone = tones[(i * 7) % tones.length];
      for (let k = 0; k < geo.getAttribute('position').count; k++) colors.push(tone.r, tone.g, tone.b);
      pieces.push(geo);
    }
    const geo = mergeGeometries(pieces)!;
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const floor = new THREE.Mesh(geo, this.toon('#ffffff', { vertexColors: true }));
    floor.name = 'Roof_TerraceFloor';
    floor.position.set(this.center.x, this.floorY, this.center.z);
    floor.receiveShadow = true;
    this.group.add(floor);
    // the roof below is a shallow cone: a boarded drum wall carries the terrace down to the eave
    const eaveY = this.floorY - 1.5;
    const h = this.floorY - eaveY;
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(outer + 0.01, outer + 0.01, h, 96, 1, true), this.toon('#4a2c1f', { side: THREE.DoubleSide }));
    wall.position.set(this.center.x, eaveY + h / 2, this.center.z);
    wall.receiveShadow = true;
    const battens: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      battens.push(new THREE.BoxGeometry(0.05, h, 0.03).rotateY(-a + Math.PI / 2).translate(Math.cos(a) * (outer + 0.025), 0, Math.sin(a) * (outer + 0.025)));
    }
    battens.push(new THREE.TorusGeometry(outer + 0.03, 0.035, 5, 128).rotateX(Math.PI / 2).translate(0, h / 2 - 0.035, 0));
    const trim = this.mesh(mergeGeometries(battens.map((g) => g.toNonIndexed()))!, this.toon('#3a2419'), false);
    trim.position.copy(wall.position);
    this.group.add(wall, trim);
  }

  private railing() {
    const r = TERRACE_RADIUS - 0.06;
    const wood = this.toon('#5a3626');
    const posts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      posts.push(new THREE.BoxGeometry(0.06, 0.98, 0.06).rotateY(-a).translate(Math.cos(a) * r, 0.49, Math.sin(a) * r));
    }
    const postMesh = this.mesh(mergeGeometries(posts)!, wood);
    const top = this.mesh(new THREE.TorusGeometry(r, 0.032, 6, 128).rotateX(Math.PI / 2).translate(0, 0.98, 0), wood);
    const mid = this.mesh(new THREE.TorusGeometry(r, 0.016, 5, 128).rotateX(Math.PI / 2).translate(0, 0.52, 0), this.toon('#231d2b'));
    for (const m of [postMesh, top, mid]) {
      m.position.set(this.center.x, this.floorY, this.center.z);
      this.group.add(m);
    }
  }

  // ------------------------------------------------------------ props

  private bench(angle: number) {
    const g = this.place(angle, 2.5);
    const wood = this.toon('#8a5a3c');
    const iron = this.toon('#231d2b');
    const slats: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 3; i++) slats.push(new THREE.BoxGeometry(1.3, 0.035, 0.1).translate(0, 0.44, -0.13 + i * 0.12));
    for (let i = 0; i < 2; i++) slats.push(new THREE.BoxGeometry(1.3, 0.1, 0.03).translate(0, 0.62 + i * 0.14, -0.22).rotateX(0));
    const seat = this.mesh(mergeGeometries(slats)!, wood);
    const legs: THREE.BufferGeometry[] = [];
    for (const x of [-0.55, 0.55]) {
      legs.push(new THREE.BoxGeometry(0.05, 0.44, 0.05).translate(x, 0.22, 0.1));
      legs.push(new THREE.BoxGeometry(0.05, 0.86, 0.05).translate(x, 0.43, -0.22));
      legs.push(new THREE.BoxGeometry(0.05, 0.04, 0.38).translate(x, 0.42, -0.05));
    }
    const frame = this.mesh(mergeGeometries(legs)!, iron);
    // a folded blanket and a thermos on the seat
    const blanket = this.mesh(new THREE.BoxGeometry(0.34, 0.07, 0.3).translate(-0.36, 0.495, -0.02), this.toon('#c3a6c2', { color: new THREE.Color('#c3a6c2').multiplyScalar(0.8) }));
    const thermos = this.mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 14).translate(0.4, 0.56, 0.02), this.toon('#6a8a7a'));
    // the backrest is on the tower side, so a sitter looks out over the valley
    g.add(seat, frame, blanket, thermos);
    this.solids.push(g);
  }

  private mast(angle: number) {
    const g = this.place(angle, 2.6);
    const iron = this.toon('#3a3440');
    const steel = this.toon('#8a90a8');
    const base = this.mesh(new THREE.BoxGeometry(0.34, 0.12, 0.34).translate(0, 0.06, 0), iron);
    const pole = this.mesh(new THREE.CylinderGeometry(0.028, 0.04, 3.4, 10).translate(0, 1.82, 0), steel);
    // a Yagi: boom with elements, aimed at the sky
    const yagi: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.012, 0.012, 1.1, 6).rotateX(Math.PI / 2)];
    for (let i = 0; i < 6; i++) yagi.push(new THREE.CylinderGeometry(0.007, 0.007, 0.62 - i * 0.05, 5).rotateZ(Math.PI / 2).translate(0, 0, -0.5 + i * 0.2));
    const boom = this.mesh(mergeGeometries(yagi)!, steel);
    boom.position.set(0, 3.0, 0);
    boom.rotation.x = deg(-28);
    const guy = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 3.3, 0), new THREE.Vector3(-0.32, 0.02, -0.18),
        new THREE.Vector3(0, 3.3, 0), new THREE.Vector3(0.32, 0.02, -0.18),
      ]),
      new THREE.LineBasicMaterial({ color: '#7a7f96', transparent: true, opacity: 0.6 }),
    );
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff3a20').multiplyScalar(4), toneMapped: false }));
    this.beacon.position.set(0, 3.55, 0);
    g.add(base, pole, boom, guy, this.beacon);
    this.solids.push(base);
  }

  private weatherStation(angle: number) {
    const g = this.place(angle, 2.55);
    const white = this.toon('#e8e2d8');
    const iron = this.toon('#231d2b');
    const pole = this.mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.7, 8).translate(0, 0.85, 0), iron);
    // louvred instrument box
    const box = this.mesh(new THREE.BoxGeometry(0.3, 0.34, 0.24).translate(0, 1.0, 0.14), white);
    const roof = this.mesh(new THREE.BoxGeometry(0.36, 0.03, 0.3).translate(0, 1.185, 0.14), white);
    // anemometer cups
    this.cups = new THREE.Group();
    this.cups.position.set(0, 1.78, 0);
    const arms: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      arms.push(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 5).rotateZ(Math.PI / 2).translate(0.1, 0, 0).rotateY(a));
      arms.push(new THREE.SphereGeometry(0.035, 10, 6, 0, Math.PI).rotateY(Math.PI / 2).translate(0.2, 0, 0).rotateY(a));
    }
    this.cups.add(this.mesh(mergeGeometries(arms.map((g) => g.toNonIndexed()))!, white));
    // wind vane
    this.vane = new THREE.Group();
    this.vane.position.set(0, 1.62, 0);
    const arrow = [new THREE.BoxGeometry(0.4, 0.012, 0.012), new THREE.ConeGeometry(0.03, 0.08, 6).rotateZ(-Math.PI / 2).translate(0.22, 0, 0), new THREE.BoxGeometry(0.008, 0.1, 0.12).translate(-0.18, 0, 0).rotateY(Math.PI / 2)];
    this.vane.add(this.mesh(mergeGeometries(arrow.map((g) => g.toNonIndexed()))!, iron));
    g.add(pole, box, roof, this.cups, this.vane);
    this.solids.push(pole, box);
  }

  private crates(angle: number) {
    const g = this.place(angle, 2.5);
    const wood = this.toon('#9a6a44');
    const a = this.mesh(new THREE.BoxGeometry(0.5, 0.42, 0.42).translate(0, 0.21, 0.05), wood);
    const b = this.mesh(new THREE.BoxGeometry(0.38, 0.32, 0.34).translate(0.05, 0.58, 0.07).rotateY(0.25), this.toon('#86593a'));
    const c = this.mesh(new THREE.BoxGeometry(0.36, 0.3, 0.36).translate(-0.48, 0.15, 0.1).rotateY(-0.3), wood);
    // a lantern on top, with its own warm light
    const lantern = new THREE.Group();
    lantern.position.set(0.04, 0.74, 0.07);
    lantern.add(this.mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.03, 10).translate(0, 0.015, 0), this.toon('#231d2b')));
    lantern.add(this.mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.13, 10).translate(0, 0.095, 0),
      this.toon('#ffd9a0', { emissive: new THREE.Color('#ffb060'), emissiveIntensity: 1.8 }), false));
    lantern.add(this.mesh(new THREE.ConeGeometry(0.075, 0.07, 10).translate(0, 0.195, 0), this.toon('#231d2b')));
    this.lanternLight = new THREE.PointLight('#ffa24a', 1.3, 3.2, 1.6);
    this.lanternLight.position.set(0, 0.1, 0);
    lantern.add(this.lanternLight);
    g.add(a, b, c, lantern);
    this.solids.push(a, c);
  }

  private deckChair(angle: number) {
    const g = this.place(angle, 2.45);
    const wood = this.toon('#8a5a3c');
    const cloth = this.toon('#5d7fa6', { side: THREE.DoubleSide });
    const frame: THREE.BufferGeometry[] = [];
    for (const x of [-0.27, 0.27]) {
      frame.push(new THREE.BoxGeometry(0.035, 0.035, 1.05).rotateX(deg(-14)).translate(x, 0.22, 0.05));
      frame.push(new THREE.BoxGeometry(0.035, 0.035, 0.75).rotateX(deg(58)).translate(x, 0.42, -0.3));
    }
    const legs = this.mesh(mergeGeometries(frame)!, wood);
    // canvas sling, sagging: a curved strip
    const pts = [new THREE.Vector3(0, 0.3, 0.52), new THREE.Vector3(0, 0.2, 0.15), new THREE.Vector3(0, 0.28, -0.2), new THREE.Vector3(0, 0.72, -0.55)];
    const curve = new THREE.CatmullRomCurve3(pts);
    const sling = new THREE.BufferGeometry();
    const verts: number[] = [];
    const ids: number[] = [];
    const S = 16;
    for (let i = 0; i <= S; i++) {
      const p = curve.getPoint(i / S);
      verts.push(-0.25, p.y, p.z, 0.25, p.y, p.z);
      if (i < S) ids.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    sling.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    sling.setIndex(ids);
    sling.computeVertexNormals();
    const seat = new THREE.Mesh(sling, cloth);
    seat.castShadow = true;
    // the chair faces outward and leans back toward the tower, for watching the sky
    g.add(legs, seat);
    this.solids.push(g);
  }

  /** Small warm bulbs strung along the top rail, sagging between posts. */
  private lights() {
    const N = 96;
    const r = TERRACE_RADIUS - 0.06;
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.016, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), N);
    const m = new THREE.Matrix4();
    const palette = ['#ffcf8a', '#ffb066', '#ffe3b0', '#ff9a5a'].map((c) => new THREE.Color(c).multiplyScalar(3));
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const span = (i % 3) / 3; // three bulbs between each pair of posts
      const sag = Math.sin(span * Math.PI) * 0.09 + 0.02;
      m.makeTranslation(this.center.x + Math.cos(a) * (r + 0.01), this.floorY + 0.95 - sag, this.center.z + Math.sin(a) * (r + 0.01));
      bulbs.setMatrixAt(i, m);
      bulbs.setColorAt(i, palette[i % palette.length]);
    }
    bulbs.raycast = () => {};
    this.bulbs = bulbs;
    this.group.add(bulbs);
  }

  update(dt: number, wind = 0.5) {
    this.time += dt;
    if (this.cups) this.cups.rotation.y -= dt * (2 + wind * 9);
    if (this.vane) this.vane.rotation.y = 0.6 + Math.sin(this.time * 0.37) * 0.25 + Math.sin(this.time * 1.3) * 0.06 * wind;
    if (this.beacon) {
      const on = this.time % 2.4 < 0.35;
      this.beacon.material.color.set(on ? '#ff3a20' : '#3a0a06').multiplyScalar(on ? 4 : 1);
    }
    if (this.lanternLight) this.lanternLight.intensity = 1.2 + Math.sin(this.time * 7.3) * 0.08 + Math.sin(this.time * 13.1) * 0.05;
    if (this.bulbs) this.bulbs.visible = true;
  }
}
