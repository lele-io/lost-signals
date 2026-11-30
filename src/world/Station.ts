import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { atmosphere } from './atmosphere';
import { CorkboardCanvas } from './corkboard';
import { createFairyLights } from './fairyLights';
import corkData from '../data/corkboard.json';
import starData from '../data/stars.json';

/** Soft 4-band painterly ramp: shadow plum, mid, lit, highlight. */
function makeRamp(): THREE.DataTexture {
  const steps = [0.18, 0.42, 0.78, 1.0];
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((s, i) => data.set([s * 255, s * 255, s * 255, 255], i * 4));
  const t = new THREE.DataTexture(data, steps.length, 1);
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Per-material art-direction tints so mixed sources share one palette. */
const TINTS: Record<string, { color?: string; mult?: number; emissive?: number }> = {
  raw_plank_wall: { color: '#b07a55', mult: 0.62 },      // floor: warm, darker
  wood_planks: { color: '#b0927e', mult: 0.85 },         // walls: less saturated so lamp light stays amber, not red
  M_Beams: { color: '#4a2c1f' },
  M_WindowFrame: { color: '#5a3626' },
  M_Iron: { color: '#231d2b' },
  M_RoofMetal: { color: '#6a7290' },
  M_Cork: { color: '#8a5a36' },
  // AI-generated props carry painted base colour; tints only nudge them into the palette
  M_ConsoleA: { color: '#e6c8b0' },
  M_ScopeUnit: { color: '#d8cdb8' },
  M_ScanTV: { color: '#e8d2bc' },
  M_DeskLamp: { color: '#f0dcc4' },
  M_Headphones: { color: '#3a3438' },
  M_Dish: { color: '#c8c4d8' },
  M_Telescope: { color: '#e8d8c0' },
  M_KettleMug: { color: '#e8dccb' },
  M_Notebook: { color: '#f0e2cc' },
  M_Backing: { color: '#0a0808' },
  M_BedQuilt: { color: '#c3a6c2', mult: 0.78 },
  M_BedFrame: { color: '#ad7965', mult: 0.80 },
  M_BedCotton: { color: '#f4d5b1' },
  M_BedPillow: { color: '#f5d9bc' },
};

/** Props that get an inverted-hull ink outline. */
const OUTLINED = ['Desk', 'Chair', 'Stove', 'Bookshelf', 'Bed', 'DeskLamp', 'BookStack', 'Corkboard', 'Ladder'];
/** AI-generated props: dense, faceted meshes get a thinner hull on smoothed normals. */
export const OUTLINED_FINE = ['Scope_Unit', 'Scan_Monitor', 'KettleMug', 'DeskLamp', 'Dish', 'Telescope'];

/**
 * Outline hull geometry: vertices welded by position and normals re-averaged, so the
 * pushed-out shell stays closed and doesn't cut through the surface at UV seams and
 * hard edges (which shows as flickering black lines on scanned/generated meshes).
 */
const hullCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
function hullGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  let h = hullCache.get(g);
  if (!h) {
    const pos = new THREE.BufferGeometry();
    pos.setAttribute('position', g.getAttribute('position'));
    if (g.index) pos.setIndex(g.index);
    h = mergeVertices(pos, 1e-4);
    h.computeVertexNormals();
    hullCache.set(g, h);
  }
  return h;
}

export interface StationViewpoint {
  name: string;
  position: THREE.Vector3;
  target: THREE.Vector3;
}

export class Station {
  readonly root = new THREE.Group();
  readonly viewpoints: StationViewpoint[] = [];
  readonly anchors = new Map<string, THREE.Vector3>();
  /** Desk lamp: a shaped pool of light on the desk + a soft warm room fill. */
  readonly lamp: THREE.SpotLight;
  readonly fill: THREE.PointLight;
  readonly stoveLight: THREE.PointLight;
  readonly lampGlow: THREE.Mesh;
  private ramp = makeRamp();
  private outlineMat: THREE.ShaderMaterial;
  private outlineFineMat: THREE.ShaderMaterial;
  private glassMat: THREE.ShaderMaterial;
  objects = new Map<string, THREE.Object3D>();
  readonly corkboard = new CorkboardCanvas();
  private fairy = createFairyLights();
  private lanternLights: THREE.PointLight[] = [];
  private dishScale?: THREE.Vector3;

  constructor() {
    this.root.name = 'Station';
    this.lamp = new THREE.SpotLight('#FFB066', 1.35, 7, 0.95, 0.85, 1.0);
    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.set(1024, 1024);
    this.lamp.shadow.autoUpdate = false;
    this.lamp.shadow.bias = -0.0012;
    this.lamp.shadow.normalBias = 0.02;
    this.lamp.shadow.camera.near = 0.1;
    this.fill = new THREE.PointLight('#ffb878', 2.6, 10, 1.0);
    this.stoveLight = new THREE.PointLight('#ff7a2e', 2.2, 4.5, 1.8);
    this.lampGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.018, 16, 12),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd9a0').multiplyScalar(6), toneMapped: false }),
    );
    this.outlineMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color('#1a1020') }, uWidth: { value: 0.006 } },
      vertexShader: /* glsl */ `
        uniform float uWidth;
        void main() {
          vec3 p = position + normalize(normal) * uWidth;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        void main() { gl_FragColor = vec4(uColor, 1.0); }`,
      side: THREE.BackSide,
    });
    this.outlineFineMat = this.outlineMat.clone();
    this.outlineFineMat.uniforms.uWidth.value = 0.0022;
    this.glassMat = new THREE.ShaderMaterial({
      uniforms: { uMoonDir: atmosphere.uMoonDir, uTime: atmosphere.uTime },
      vertexShader: /* glsl */ `
        varying vec3 vWorld; varying vec3 vN;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz; vN = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vWorld; varying vec3 vN;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main() {
          vec3 V = normalize(cameraPosition - vWorld);
          float fres = pow(1.0 - abs(dot(V, normalize(vN))), 3.0);
          // faint smudges and dust so the glass reads as glass
          float dust = smoothstep(0.75, 1.0, h(floor(vWorld.xy * 140.0))) * 0.25;
          float smear = 0.5 + 0.5 * sin(vWorld.x * 3.1 + vWorld.y * 1.7);
          float a = 0.025 + fres * 0.10 + dust * 0.06 + smear * 0.015;
          vec3 c = mix(vec3(0.55, 0.6, 0.9), vec3(1.0, 0.75, 0.45), 0.35);
          gl_FragColor = vec4(c, a);
        }`,
      transparent: true,
      depthWrite: false,
    });
  }

  private static loader: GLTFLoader | null = null;

  /** Shared Draco-enabled glTF loader for the station and its swappable parts. */
  static gltf(url: string, onProgress?: (p: number) => void) {
    if (!Station.loader) {
      const draco = new DRACOLoader();
      draco.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
      Station.loader = new GLTFLoader();
      Station.loader.setDRACOLoader(draco);
    }
    return Station.loader.loadAsync(url, (e) => {
      if (e.total) onProgress?.(e.loaded / e.total);
    });
  }

  async load(url: string, onProgress?: (p: number) => void): Promise<void> {
    const gltf = await Station.gltf(url, onProgress);
    const scene = gltf.scene;
    this.root.add(scene);
    scene.updateMatrixWorld(true);

    scene.traverse((o) => {
      this.objects.set(o.name, o);
      if (o.name.startsWith('VP_') && !o.name.endsWith('_Target')) {
        const t = scene.getObjectByName(`${o.name}_Target`);
        if (t) {
          this.viewpoints.push({
            name: o.name.slice(3).toLowerCase(),
            position: o.getWorldPosition(new THREE.Vector3()),
            target: t.getWorldPosition(new THREE.Vector3()),
          });
        }
      }
      if (o.name.startsWith('Light_') || o.name.startsWith('Anchor_')) {
        this.anchors.set(o.name, o.getWorldPosition(new THREE.Vector3()));
      }
    });

    this.prepare(scene, OUTLINED);
    // the lamp's own mesh sits around the bulb: it must not shadow its light
    scene.getObjectByName('DeskLamp')?.traverse((c) => {
      c.castShadow = false;
    });
    // diegetic corkboard
    const cork = scene.getObjectByName('Corkboard_Surface') as THREE.Mesh | undefined;
    if (cork) {
      const drawCork = () => this.corkboard.draw(corkData.notes as never, corkData.strings as [number, number][]);
      drawCork();
      // redraw once the handwriting font has actually loaded
      document.fonts?.load('24px Caveat').then(drawCork).catch(() => {});
      const m = cork.material as THREE.MeshToonMaterial;
      // glTF UVs + canvas flipY disagree: rotate the canvas 180 deg
      this.corkboard.texture.center.set(0.5, 0.5);
      this.corkboard.texture.rotation = Math.PI;
      m.map = this.corkboard.texture;
      m.color.set('#ffffff');
      m.needsUpdate = true;
    }
    const bulb = this.anchors.get('Light_DeskLamp');
    const aimAt = this.anchors.get('Anchor_LampTarget') ?? this.anchors.get('Anchor_Console');
    if (bulb) {
      this.lamp.position.copy(bulb);
      this.lamp.target.position.copy(aimAt ?? bulb.clone().add(new THREE.Vector3(0.4, -0.4, 0)));
      this.lampGlow.position.copy(bulb);
      this.fill.position.copy(bulb).add(new THREE.Vector3(0.3, 0.9, 0.6));
      this.root.add(this.lamp, this.lamp.target, this.lampGlow, this.fill);
    }
    this.root.add(this.fairy.group);
    // soft warm fill from the ceiling so the room is walkable away from the desk
    const ceiling = new THREE.PointLight('#ffb27a', 1.1, 7, 1.4);
    ceiling.position.set(0, 2.9, 0.3);
    this.root.add(ceiling);
    // lanterns: small flickering warm lights + glowing glass
    for (const name of ['Lantern_L', 'Lantern_R', 'Lantern_Bedside']) {
      const o = scene.getObjectByName(name);
      if (!o) continue;
      const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      const l = new THREE.PointLight('#ffa24a', 0.9, 1.8, 1.8);
      l.position.copy(c).sub(this.root.position);
      this.root.add(l);
      this.lanternLights.push(l);
      o.traverse((m) => {
        const mat = (m as THREE.Mesh).material as THREE.MeshToonMaterial | undefined;
        if (mat?.isMeshToonMaterial && /glass/i.test(mat.name)) {
          mat.emissive.set('#ffb060');
          mat.emissiveIntensity = 1.6;
        }
      });
    }
    // the star chart sheet on the desk
    const chart = scene.getObjectByName('Desk_StarChart') as THREE.Mesh | undefined;
    if (chart) {
      const m = chart.material as THREE.MeshToonMaterial;
      m.map = starChartTexture();
      m.color.set('#ffffff');
      m.needsUpdate = true;
      chart.receiveShadow = true;
      chart.castShadow = false;
    }
    const stove = this.anchors.get('Light_Stove');
    if (stove) {
      this.stoveLight.position.copy(stove);
      this.root.add(this.stoveLight);
    }
  }

  /** Toon-material every mesh under `root` and give the named props an ink outline hull. */
  prepare(root: THREE.Object3D, outlinedNames: string[], fineNames: string[] = OUTLINED_FINE) {
    const outlined = new Set<THREE.Object3D>();
    const fine = new Set<THREE.Object3D>();
    for (const name of outlinedNames) root.getObjectByName(name)?.traverse((c) => outlined.add(c));
    for (const name of fineNames) root.getObjectByName(name)?.traverse((c) => fine.add(c));
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const mesh of meshes) {
      const src = mesh.material as THREE.MeshStandardMaterial;
      if (mesh.name === 'Console_Hull') {
        // outline-only copy of the uncut console body (no holes, so the ink never glitches)
        mesh.geometry = hullGeometry(mesh.geometry);
        mesh.material = this.outlineFineMat;
        mesh.raycast = () => {};
        mesh.castShadow = false;
        continue;
      }
      if (src.name === 'M_Glass') {
        mesh.material = this.glassMat;
        mesh.renderOrder = 5;
        continue;
      }
      mesh.material = this.toonFrom(src);
      mesh.castShadow = !/^Room_|^Roof_|Glass|Rug|_Cap$/.test(mesh.name);
      mesh.receiveShadow = true;
      if (outlined.has(mesh) || fine.has(mesh)) {
        const isFine = fine.has(mesh);
        const hull = new THREE.Mesh(isFine ? hullGeometry(mesh.geometry) : mesh.geometry, isFine ? this.outlineFineMat : this.outlineMat);
        hull.name = `${mesh.name}_outline`;
        hull.raycast = () => {};
        mesh.add(hull);
      }
    }
  }

  /** A toon material on the station's light ramp, for props built in code. */
  toon(color: THREE.ColorRepresentation, extra: THREE.MeshToonMaterialParameters = {}): THREE.MeshToonMaterial {
    return new THREE.MeshToonMaterial({ color, gradientMap: this.ramp, ...extra });
  }

  /** Give a mesh built or split at runtime the same ink outline as the room's props. */
  outline(mesh: THREE.Mesh, fine = true) {
    mesh.children.filter((c) => c.name.endsWith('_outline')).forEach((c) => c.removeFromParent());
    const hull = new THREE.Mesh(fine ? hullGeometry(mesh.geometry) : mesh.geometry, fine ? this.outlineFineMat : this.outlineMat);
    hull.name = `${mesh.name}_outline`;
    hull.raycast = () => {};
    mesh.add(hull);
    return hull;
  }

  private toonFrom(src: THREE.MeshStandardMaterial): THREE.MeshToonMaterial {
    const tint = TINTS[src.name.replace(/\.\d+$/, '')] ?? {};
    const color = new THREE.Color(tint.color ?? src.color ?? '#ffffff');
    if (!tint.color && src.color) color.copy(src.color);
    if (tint.mult) color.multiplyScalar(tint.mult);
    const m = new THREE.MeshToonMaterial({
      name: src.name,
      color,
      map: src.map ?? null,
      normalMap: src.normalMap ?? null,
      normalScale: new THREE.Vector2(0.6, 0.6),
      gradientMap: this.ramp,
      emissive: src.emissiveMap ? (src.emissive ?? new THREE.Color(0)) : new THREE.Color(0),
      emissiveMap: src.emissiveMap ?? null,
      emissiveIntensity: src.emissiveMap ? 1.4 : 1,
      transparent: src.transparent,
      alphaTest: src.alphaTest || (src.transparent ? 0.5 : 0),
      side: src.side,
    });
    return m;
  }

  applyEquipment(antenna: number, finish: { light: string; metal: string }) {
    const dish = this.objects.get('Dish') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshToonMaterial> | undefined;
    if (dish?.material.isMeshToonMaterial) {
      this.dishScale ??= dish.scale.clone();
      dish.scale.copy(this.dishScale).multiplyScalar([1, 1.12, 1.26][antenna]);
      dish.material.color.set(['#c8c4d8', '#ffc28c', '#afdcff'][antenna]);
      dish.material.emissive.set(['#000000', '#6d361d', '#2a466e'][antenna]);
      dish.material.emissiveIntensity = antenna ? 0.32 : 0;
    }
    this.lamp.color.set(finish.light);
    this.fill.color.set(finish.light === '#ffb066' ? '#ffb878' : finish.light);
    (this.lampGlow.material as THREE.MeshBasicMaterial).color.set(finish.light === '#ffb066' ? '#ffd9a0' : finish.light).multiplyScalar(6);
    const lamp = this.objects.get('DeskLamp');
    lamp?.traverse((object) => {
      const material = (object as THREE.Mesh).material as THREE.MeshToonMaterial | undefined;
      if (material?.isMeshToonMaterial) material.color.set(finish.metal);
    });
  }

  update(t: number) {
    // warm filament breathing + stove flicker
    this.lamp.intensity = 1.35 + Math.sin(t * 2.3) * 0.015;
    const f = 0.75 + 0.15 * Math.sin(t * 7.3) + 0.1 * Math.sin(t * 13.7 + 1.3) + 0.06 * Math.sin(t * 23.1);
    this.stoveLight.intensity = 2.2 * f;
    this.fairy.update(t);
    this.lanternLights.forEach((l, i) => {
      l.intensity = 0.9 * (0.85 + 0.1 * Math.sin(t * (5.1 + i)) + 0.05 * Math.sin(t * (17.3 + i * 3)));
    });
  }
}

/** Hand-inked star chart on navy paper (the sheet on the desk). */
function starChartTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 556;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1c2148';
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = 'rgba(232,214,170,0.28)';
  g.lineWidth = 1.5;
  const cx = c.width / 2, cy = c.height / 2, R = 250;
  for (let r = 60; r <= R; r += 60) {
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  }
  for (let a = 0; a < 24; a++) {
    const ang = (a / 24) * Math.PI * 2;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R); g.stroke();
  }
  // polar projection of the real bright stars (north up)
  const stars = (starData as { stars: { ra: number; dec: number; mag: number }[] }).stars;
  for (const s of stars) {
    if (s.dec < -10) continue;
    const r = ((90 - s.dec) / 100) * R;
    const a = (s.ra / 360) * Math.PI * 2;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    const size = Math.max(1.2, 4.2 - s.mag);
    g.fillStyle = '#f4e6c0';
    g.beginPath(); g.arc(x, y, size, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = 'rgba(244,230,192,0.85)';
  g.lineWidth = 3;
  g.strokeRect(10, 10, c.width - 20, c.height - 20);
  g.fillStyle = '#e8d6aa';
  g.font = 'italic 34px "Cormorant Garamond", serif';
  g.fillText('Caelum Boreale', 28, 54);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  return t;
}
