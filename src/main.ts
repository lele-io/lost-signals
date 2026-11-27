import * as THREE from 'three';
import './styles.css';
import { Renderer } from './core/renderer';
import { Loop } from './core/loop';
import { SettingsMenu } from './ui/settingsMenu';
import { createPipelineTestScene } from './scenes/pipelineTest';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLDivElement;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.05, 2000);
camera.position.set(0, 1.25, 3.2);
camera.lookAt(0, 1.0, 0);

const renderer = new Renderer(canvas, scene, camera);
renderer.setSize(window.innerWidth, window.innerHeight);
window.addEventListener('resize', () => renderer.setSize(window.innerWidth, window.innerHeight));

// Milestone 1: a small scene that exercises lighting, emissive bloom and the post chain.
// Replaced by the sky dome + window view in milestone 2.
const testScene = createPipelineTestScene(scene);

const menu = new SettingsMenu(ui);
let paused = false;
menu.onToggle = (open) => {
  paused = open;
  document.body.classList.toggle('is-paused', open);
};

const debug = new URLSearchParams(location.search).has('debug');
const fpsEl = document.createElement('div');
fpsEl.className = 'ls-fps';
if (debug) ui.appendChild(fpsEl);

const loop = new Loop();
loop.add((dt, t) => {
  if (!paused) testScene.update(dt, t);
  renderer.render(dt);
  if (debug) fpsEl.textContent = `${loop.fps} fps`;
});
loop.start();

// Fade out the boot screen once the first frames are on screen.
requestAnimationFrame(() =>
  requestAnimationFrame(() => document.getElementById('boot')?.classList.add('is-done')),
);
