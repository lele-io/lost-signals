import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { atmosphere } from './atmosphere';
import { CorkboardCanvas } from './corkboard';
import { createFairyLights } from './fairyLights';
import corkData from '../data/corkboard.json';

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
  // console (stand-in body until the generated mesh arrives)
  M_ConsoleWood: { color: '#b0623e' },
  M_PanelMetal: { color: '#3a302c' },
  M_Brass: { color: '#a8722c' },
  M_KnobBrass: { color: '#b88436' },
  M_ScopeMetal: { color: '#6f6b55' },
  M_Bakelite: { color: '#1c1614' },
  M_Chrome: { color: '#c9c9d2' },
};

/** Painted-metal wear: chips, rust blooms and edge scuffs (procedural, tileable enough). */
function wearTexture(base: string, chip: string, rust: string, seed = 3): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = rust;
    g.globalAlpha = 0.04 + rnd() * 0.08;
    g.beginPath();
    g.ellipse(rnd() * 256, rnd() * 256, 4 + rnd() * 22, 3 + rnd() * 14, rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 70; i++) {
    g.fillStyle = chip;
    g.globalAlpha = 0.12 + rnd() * 0.2;
    const x = rnd() * 256, y = rnd() * 256, r = 0.6 + rnd() * 2.2;
    g.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2, rr = r * (0.6 + rnd() * 0.8);
      k ? g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.fill();
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Props that get an inverted-hull ink outline. */
const OUTLINED = ['Desk', 'Chair', 'Stove', 'Bookshelf', 'Bed', 'DeskLamp', 'BookStack', 'Corkboard', 'Ladder', 'Console_Body', 'Scope_Housing'];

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
  private glassMat: THREE.ShaderMaterial;
  objects = new Map<string, THREE.Object3D>();
  readonly corkboard = new CorkboardCanvas();
  private fairy = createFairyLights();

  constructor() {
    this.root.name = 'Station';
    this.lamp = new THREE.SpotLight('#FFB066', 1.8, 7, 1.0, 0.8, 1.0);
    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.set(1024, 1024);
    this.lamp.shadow.bias = -0.0012;
    this.lamp.shadow.normalBias = 0.02;
    this.lamp.shadow.camera.near = 0.1;
    this.fill = new THREE.PointLight('#ffb878', 2.6, 10, 1.0);
    this.stoveLight = new THREE.PointLight('#ff7a2e', 2.2, 4.5, 1.8);
    this.lampGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.035, 16, 12),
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

  async load(url: string, onProgress?: (p: number) => void): Promise<void> {
    const draco = new DRACOLoader();
    draco.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    const loader = new GLTFLoader();
    loader.setDRACOLoader(draco);
    const gltf = await loader.loadAsync(url, (e) => {
      if (e.total) onProgress?.(e.loaded / e.total);
    });
    draco.dispose();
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

    const outlined = new Set<THREE.Object3D>();
    for (const name of OUTLINED) {
      scene.getObjectByName(name)?.traverse((c) => outlined.add(c));
    }

    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    for (const mesh of meshes) {
      const src = mesh.material as THREE.MeshStandardMaterial;
      if (src.name === 'M_Glass') {
        mesh.material = this.glassMat;
        mesh.renderOrder = 5;
        continue;
      }
      mesh.material = this.toonFrom(src);
      mesh.castShadow = !/^Room_|^Roof_|Glass|Rug/.test(mesh.name);
      mesh.receiveShadow = true;
      if (outlined.has(mesh)) {
        const hull = new THREE.Mesh(mesh.geometry, this.outlineMat);
        hull.name = `${mesh.name}_outline`;
        hull.raycast = () => {};
        mesh.add(hull);
      }
    }

    // console stand-in: borrow the desk's hand-painted wood and add painted-metal wear
    let deskWood: THREE.Texture | null = null;
    scene.getObjectByName('Desk')?.traverse((c) => {
      const m = (c as THREE.Mesh).material as THREE.MeshToonMaterial | undefined;
      if (m?.map && !deskWood) deskWood = m.map;
    });
    const scopeWear = wearTexture('#ffffff', '#5a5040', '#8a5a2a', 7);
    const panelWear = wearTexture('#ffffff', '#8a7a68', '#6a4a2a', 11);
    const brassWear = wearTexture('#ffffff', '#7a5a2a', '#4a6a50', 5);
    scene.traverse((c) => {
      const m = (c as THREE.Mesh).material as THREE.MeshToonMaterial | undefined;
      if (!m || !(m as THREE.MeshToonMaterial).isMeshToonMaterial) return;
      if (m.name === 'M_ConsoleWood' && deskWood) m.map = deskWood;
      if (m.name === 'M_ScopeMetal') m.map = scopeWear;
      if (m.name === 'M_PanelMetal') m.map = panelWear;
      if (m.name === 'M_Brass' || m.name === 'M_KnobBrass') m.map = brassWear;
      m.needsUpdate = true;
    });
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
    const consoleAt = this.anchors.get('Anchor_Console');
    if (bulb) {
      this.lamp.position.copy(bulb);
      this.lamp.target.position.copy(consoleAt ?? bulb.clone().add(new THREE.Vector3(0.4, -0.4, 0)));
      this.lamp.target.position.y = bulb.y - 0.45;
      this.lampGlow.position.copy(bulb);
      this.fill.position.copy(bulb).add(new THREE.Vector3(0.3, 0.9, 0.6));
      this.root.add(this.lamp, this.lamp.target, this.lampGlow, this.fill);
    }
    this.root.add(this.fairy.group);
    const stove = this.anchors.get('Light_Stove');
    if (stove) {
      this.stoveLight.position.copy(stove);
      this.root.add(this.stoveLight);
    }
  }

  private toonFrom(src: THREE.MeshStandardMaterial): THREE.MeshToonMaterial {
    const tint = TINTS[src.name] ?? {};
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

  update(t: number) {
    // warm filament breathing + stove flicker
    this.lamp.intensity = 1.8 + Math.sin(t * 2.3) * 0.02;
    const f = 0.75 + 0.15 * Math.sin(t * 7.3) + 0.1 * Math.sin(t * 13.7 + 1.3) + 0.06 * Math.sin(t * 23.1);
    this.stoveLight.intensity = 2.2 * f;
    this.fairy.update(t);
  }
}
