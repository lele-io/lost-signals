import * as THREE from 'three';
import './styles.css';
import { Renderer } from './core/renderer';
import { Loop } from './core/loop';
import { CameraRig } from './core/CameraRig';
import { SettingsMenu } from './ui/settingsMenu';
import { STATION_Y, World } from './world/World';
import { settings } from './settings/settings';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLDivElement;
const params = new URLSearchParams(location.search);
const debug = params.has('debug');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.05, 9000);

const renderer = new Renderer(canvas, scene, camera);
renderer.setSize(window.innerWidth, window.innerHeight);
window.addEventListener('resize', () => renderer.setSize(window.innerWidth, window.innerHeight));

const world = new World(scene, { wall: !params.has('nowall') });
world.sky.bake(renderer.gl);
const syncPixelRatio = () => world.setPixelRatio(renderer.gl.getPixelRatio());
syncPixelRatio();
settings.subscribe(syncPixelRatio);

if (params.has('time')) world.sky.timeOverride = new Date(params.get('time')!);

const rig = new CameraRig(camera);
rig.add({
  name: 'window',
  position: new THREE.Vector3(0, STATION_Y + 1.45, 0.6),
  target: new THREE.Vector3(0, STATION_Y + 2.05, -4),
  fov: 58,
});
rig.add({
  name: 'sky',
  position: new THREE.Vector3(0, STATION_Y + 1.3, -1.2),
  target: new THREE.Vector3(-0.4, STATION_Y + 3.4, -4),
  fov: 62,
  yawRange: 0.2,
});
rig.jump(params.get('view') ?? 'window');

const menu = new SettingsMenu(ui);
let paused = false;
menu.onToggle = (open) => {
  paused = open;
  rig.enabled = !open;
  document.body.classList.toggle('is-paused', open);
};

// Scripted sky event triggers for testing: ?event=storm|shower|comet|eclipse|transit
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
  let simT = 0;
  const step = (seconds: number, dt = 1 / 30) => {
    for (let s = 0; s < seconds; s += dt) {
      simT += dt;
      world.update(dt, simT + loopT);
      rig.update(dt);
    }
    renderer.render(dt);
  };
  Object.assign(window, { __ls: { world, rig, camera, renderer, THREE, bench, step } });
}

const loop = new Loop();
let loopT = 0;
loop.add((dt, t) => {
  loopT = t;
  if (!paused) {
    world.update(dt, t);
    rig.update(dt);
  }
  renderer.render(dt);
  if (debug) fpsEl.textContent = `${loop.fps} fps`;
});
loop.start();

requestAnimationFrame(() =>
  requestAnimationFrame(() => document.getElementById('boot')?.classList.add('is-done')),
);
