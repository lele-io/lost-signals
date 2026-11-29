import * as THREE from 'three';
import './styles.css';
import { Renderer } from './core/renderer';
import { Loop } from './core/loop';
import { CameraRig } from './core/CameraRig';
import { bindViewKeys } from './core/viewNav';
import { SettingsMenu } from './ui/settingsMenu';
import { STATION_Y, World } from './world/World';
import { settings } from './settings/settings';
import { Interaction } from './core/Interaction';
import { Console3D } from './radio/Console3D';
import { loadConsole } from './radio/consoleModels';
import { audio } from './audio/AudioEngine';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLDivElement;
const bootSub = document.querySelector('#boot .boot__sub') as HTMLElement | null;
const params = new URLSearchParams(location.search);
const debug = params.has('debug');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.05, 9000);

const renderer = new Renderer(canvas, scene, camera);
renderer.setSize(window.innerWidth, window.innerHeight);
window.addEventListener('resize', () => renderer.setSize(window.innerWidth, window.innerHeight));

const world = new World(scene, {
  onProgress: (p) => {
    if (bootSub) bootSub.textContent = `warming up the receiver… ${Math.round(p * 100)}%`;
  },
});
world.sky.bake(renderer.gl);
const syncPixelRatio = () => world.setPixelRatio(renderer.gl.getPixelRatio());
syncPixelRatio();
settings.subscribe(syncPixelRatio);

if (params.has('time')) world.sky.timeOverride = new Date(params.get('time')!);

const rig = new CameraRig(camera);
const FOV: Record<string, number> = { desk: 52, window: 60, notebook: 42, corkboard: 50, roof: 62 };

const menu = new SettingsMenu(ui);
let paused = false;
menu.onToggle = (open) => {
  paused = open;
  rig.enabled = !open && !dragging;
  document.body.classList.toggle('is-paused', open);
};

// Scripted sky event triggers for testing: ?event=storm|shower|comet|eclipse|transit|cloudy
const ev = params.get('event');
if (ev === 'storm') world.sky.setAurora(2.2, 2);
if (ev === 'shower') world.sky.startMeteorShower(120, 60);
if (ev === 'comet') world.sky.setComet(new THREE.Vector3(-0.5, 0.45, -0.75), new THREE.Vector3(0.4, 0.8, 0), 1);
if (ev === 'eclipse') world.sky.setEclipse(1, 2);
if (ev === 'transit') world.sky.startTransit(30);
if (ev === 'cloudy') world.sky.setCloudCover(0.8, 1);
if (ev === 'noaurora') world.sky.setAurora(0, 0.1);

const fpsEl = document.createElement('div');
fpsEl.className = 'ls-fps';
let loopT = 0;
let simT = 0;
if (debug) {
  ui.appendChild(fpsEl);
  /** Synchronous GPU benchmark: average ms per full frame (FPS lies in unfocused windows). */
  const bench = (frames = 30) => {
    const gl = renderer.gl.getContext();
    const px = new Uint8Array(4);
    renderer.render(0.016);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const t0 = performance.now();
    for (let i = 0; i < frames; i++) renderer.render(0.016);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return +((performance.now() - t0) / frames).toFixed(2);
  };
  /** Advance simulation time manually (browsers throttle unfocused windows to ~1 fps). */
  const step = (seconds: number, dt = 1 / 30) => {
    for (let s = 0; s < seconds; s += dt) {
      simT += dt;
      world.update(dt, simT + loopT);
      rig.update(dt);
      consoleUi?.update(dt, simT + loopT);
    }
    interaction.update(simT + loopT);
    renderer.render(dt);
  };
  Object.assign(window, { __ls: { world, rig, camera, renderer, THREE, bench, step, settings, audio } });
}

const interaction = new Interaction(camera, canvas, ui);
let dragging = false;
interaction.onDragChange = (d) => {
  dragging = d;
  rig.enabled = !d && !paused;
};
let consoleUi: Console3D | null = null;

const loop = new Loop();
loop.add((dt, t) => {
  loopT = t;
  if (!paused) {
    world.update(dt, t + simT);
    rig.update(dt);
    interaction.enabled = rig.name === 'desk' && !rig.transitioning;
    consoleUi?.update(dt, t + simT);
  } else {
    interaction.enabled = false;
  }
  interaction.update(t);
  renderer.render(dt);
  if (debug) fpsEl.textContent = `${loop.fps} fps · ${rig.name ?? ''}`;
});

world.ready
  .then(async () => {
    const offset = new THREE.Vector3(0, STATION_Y, 0);
    for (const vp of world.stationModel.viewpoints) {
      rig.add({
        name: vp.name,
        position: vp.position.clone().add(offset),
        target: vp.target.clone().add(offset),
        fov: FOV[vp.name] ?? 55,
        yawRange: vp.name === 'window' ? 0.22 : 0.14,
        pitchRange: vp.name === 'window' ? 0.14 : 0.09,
      });
    }
    rig.jump(params.get('view') ?? 'desk');
    const ui3d = new Console3D(world.stationModel, interaction);
    let shown = settings.get().consoleModel;
    const showConsole = async (v: typeof shown) => {
      const model = await loadConsole(world.stationModel, v);
      if (settings.get().consoleModel !== v) return; // switched again while loading
      world.stationModel.root.add(model);
      ui3d.attach(model);
    };
    await showConsole(shown);
    settings.subscribe((s) => {
      if (s.consoleModel === shown) return;
      shown = s.consoleModel;
      showConsole(shown).catch((err) => console.error(err));
    });
    consoleUi = ui3d;
    if (debug) Object.assign((window as unknown as { __ls: object }).__ls, { console: consoleUi, interaction });
    bindViewKeys(rig, () => paused);
    loop.start();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => document.getElementById('boot')?.classList.add('is-done')),
    );
  })
  .catch((err) => {
    console.error(err);
    if (bootSub) bootSub.textContent = 'the receiver failed to start — please reload';
  });
