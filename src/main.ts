import * as THREE from 'three';
import './styles.css';
import './ui.css';
import { Renderer } from './core/renderer';
import { Loop } from './core/loop';
import { CameraRig } from './core/CameraRig';
import { bindViewKeys, LABEL, neighbours } from './core/viewNav';
import { SettingsMenu } from './ui/settingsMenu';
import { STATION_Y, World } from './world/World';
import { settings } from './settings/settings';
import { Interaction } from './core/Interaction';
import { Console3D } from './radio/Console3D';
import { loadConsole } from './radio/consoleModels';
import { audio } from './audio/AudioEngine';
import { Player } from './core/Player';
import { Hud } from './ui/Hud';
import { MainMenu } from './ui/MainMenu';
import { NotebookReader } from './ui/NotebookReader';
import { freshSave, saves, type SaveData } from './save/SaveStore';
import { Session } from './game/Session';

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
const FOV: Record<string, number> = { desk: 58, window: 60, notebook: 44, corkboard: 50, roof: 62 };
const player = new Player(camera, canvas);
const hud = new Hud(ui);
const title = new MainMenu(ui);
const book = new NotebookReader(ui);
const menu = new SettingsMenu(ui);
const interaction = new Interaction(camera, canvas, ui);

/** title = main menu over the sky; seated = at the desk viewpoints; walking = standing in the room */
type Mode = 'title' | 'seated' | 'walking';
let mode: Mode = 'title';
let paused = false;
let dragging = false;
let consoleUi: Console3D | null = null;
let session: Session | null = null;

const overlayOpen = () => paused || book.isOpen || title.isOpen || (session?.overlayOpen ?? false);
menu.blocked = () => book.isOpen || title.isOpen || (session?.overlayOpen ?? false);
menu.onToggle = (open) => {
  paused = open;
  rig.enabled = !open && !dragging;
  document.body.classList.toggle('is-paused', open);
  if (open && player.locked) document.exitPointerLock?.();
};
interaction.onDragChange = (d) => {
  dragging = d;
  rig.enabled = !d && !paused;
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

// ---------------------------------------------------------------- save slots

function startGame(slot: number, isNew: boolean) {
  const data: SaveData = (!isNew && saves.read(slot)) || freshSave(slot);
  if (isNew) saves.write(data);
  session?.dispose();
  session = new Session(data, { world, rig, hud, book, interaction, console: consoleUi!, ui, goSeated: () => sitDown() });
  menu.inGame = true;
  hud.visible = true;
  sitDown(isNew ? 2.4 : 1.6);
  hud.toast(isNew ? `New log started in slot ${slot}` : `Slot ${slot} loaded`);
  if (isNew) setTimeout(() => hud.toast('Tip: click the notebook on the desk. It explains everything.', 5), 2600);
}

function quitToTitle() {
  session?.save();
  session?.dispose();
  session = null;
  player.exit();
  mode = 'title';
  menu.inGame = false;
  hud.visible = false;
  rig.go('window', 1.6);
  title.show();
}

title.onStart = startGame;
title.onSettings = () => menu.toggle(true);
menu.onSave = () => {
  if (session?.save()) hud.toast('Saved.');
};
menu.onExport = () => session && saves.exportFile(session.data);
menu.onImport = async () => {
  if (!session) return;
  const data = await saves.importFile(session.data.slot);
  if (!data) return hud.toast('That file is not a Lost Signals save.');
  saves.write(data);
  menu.toggle(false);
  startGame(data.slot, false);
};
menu.onQuit = quitToTitle;
window.addEventListener('beforeunload', () => session?.save());
setInterval(() => session?.save(), 30000);

// ---------------------------------------------------------------- sitting / standing

function sitDown(seconds = 1.2) {
  player.exit();
  mode = 'seated';
  rig.zoom = 1;
  rig.go('desk', seconds, true);
}

function standUp() {
  const chair = world.stationModel.objects.get('Chair');
  const desk = world.stationModel.objects.get('Desk');
  if (!chair || !desk) return;
  const cb = new THREE.Box3().setFromObject(chair);
  const db = new THREE.Box3().setFromObject(desk);
  const at = new THREE.Vector3((cb.min.x + cb.max.x) / 2, 0, cb.max.z + 0.42);
  const look = db.getCenter(new THREE.Vector3());
  player.zoom = 1;
  player.enter(at, look);
  mode = 'walking';
  interaction.enabled = false;
}

window.addEventListener('keydown', (e) => {
  if (overlayOpen() || mode === 'title' || e.repeat) return;
  const k = e.key.toLowerCase();
  if (mode === 'seated' && (k === 's' || k === 'arrowdown' || k === 'e') && !dragging) {
    standUp();
  } else if (mode === 'walking' && k === 'e' && nearChair()) {
    sitDown();
  } else if (k === 'l') {
    openBook('Log');
  } else if (k === 'm') {
    session?.openStarMap();
  } else if (k === 'r' && mode === 'seated') {
    session?.openStoryRecord();
  }
});

function nearChair() {
  const chair = world.stationModel.objects.get('Chair');
  if (!chair) return false;
  const c = new THREE.Box3().setFromObject(chair).getCenter(new THREE.Vector3());
  return player.distanceTo(c) < 1.3;
}

function openBook(tab?: string) {
  if (player.locked) document.exitPointerLock?.();
  book.getLog = () => session?.data.log ?? [];
  book.show(tab, tab ? undefined : session?.data.notebookPage ?? 0);
}
book.onPage = (p) => {
  if (session) session.data.notebookPage = p;
};

// scroll: knobs take it when hovered, otherwise it zooms the view
canvas.addEventListener(
  'wheel',
  (e) => {
    if (overlayOpen() || mode === 'title' || interaction.wantsWheel) return;
    e.preventDefault();
    const f = Math.exp(-Math.sign(e.deltaY) * 0.12);
    if (mode === 'walking') player.zoom = THREE.MathUtils.clamp(player.zoom * f, 0.8, 3);
    else rig.zoom = THREE.MathUtils.clamp(rig.zoom * f, 0.8, 3);
  },
  { passive: false },
);

hud.onLeft = () => {
  const [l] = neighbours(rig.name);
  if (l && mode === 'seated' && !overlayOpen()) rig.go(l);
};
hud.onRight = () => {
  const [, r] = neighbours(rig.name);
  if (r && mode === 'seated' && !overlayOpen()) rig.go(r);
};

function updateHud() {
  if (mode === 'title') return;
  hud.showDaily = mode === 'seated' && !overlayOpen();
  if (overlayOpen()) {
    hud.nav(null, null);
    hud.say('');
    hud.cross = false;
    return;
  }
  if (mode === 'seated') {
    const [l, r] = neighbours(rig.name);
    hud.nav(l ? LABEL[l] : null, r ? LABEL[r] : null);
    hud.cross = false;
    const extra = session?.prompt();
    hud.say(
      extra ??
        (rig.name === 'notebook'
          ? 'click the notebook to open it · <kbd>D</kbd> back to the radio'
          : rig.name === 'desk'
            ? 'click the notebook to look at it · <kbd>S</kbd> stand up'
            : '<kbd>S</kbd> stand up'),
    );
  } else {
    hud.nav(null, null);
    hud.cross = player.locked;
    hud.say(
      nearChair()
        ? '<kbd>E</kbd> sit at the desk'
        : player.locked
          ? '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk · <kbd>Shift</kbd> hurry'
          : 'click to look around',
    );
  }
}

// ---------------------------------------------------------------- loop

const fpsEl = document.createElement('div');
fpsEl.className = 'ls-fps';
let loopT = 0;
let simT = 0;

function tick(dt: number, t: number) {
  world.update(dt, t);
  if (mode === 'walking') player.update(dt);
  else rig.update(dt);
  consoleUi?.update(dt, t);
  session?.update(dt, t);
}

const loop = new Loop();
loop.add((dt, t) => {
  loopT = t;
  if (!paused) {
    tick(dt, t + simT);
    interaction.enabled =
      mode === 'seated' && (rig.name === 'desk' || rig.name === 'notebook') && !rig.transitioning && !overlayOpen();
  } else {
    interaction.enabled = false;
  }
  interaction.update(t);
  updateHud();
  renderer.render(dt);
  if (debug) fpsEl.textContent = `${loop.fps} fps · ${mode} · ${rig.name ?? ''}`;
});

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
      tick(dt, simT + loopT);
    }
    interaction.update(simT + loopT);
    updateHud();
    renderer.render(dt);
  };
  Object.assign(window, {
    __ls: { world, rig, camera, renderer, THREE, bench, step, settings, audio, player, hud, title, book, menu,
      get session() { return session; }, startGame, standUp, sitDown, get mode() { return mode; } },
  });
}

world.ready
  .then(async () => {
    const offset = new THREE.Vector3(0, STATION_Y, 0);
    for (const vp of world.stationModel.viewpoints) {
      rig.add({
        name: vp.name,
        position: vp.position.clone().add(offset),
        target: vp.target.clone().add(offset),
        fov: FOV[vp.name] ?? 55,
        yawRange: vp.name === 'window' ? 0.3 : vp.name === 'desk' ? 0.34 : 0.2,
        pitchRange: vp.name === 'window' ? 0.2 : vp.name === 'desk' ? 0.3 : 0.16,
      });
    }
    rig.jump('window');
    const model = await loadConsole(world.stationModel);
    world.stationModel.root.add(model);
    consoleUi = new Console3D(world.stationModel, interaction);
    consoleUi.attach(model);

    // walking: round room + furniture footprints
    const solids = ['Desk', 'Bed', 'Stove', 'Bookshelf', 'Ladder', 'Chair']
      .map((n) => world.stationModel.objects.get(n))
      .filter((o): o is THREE.Object3D => !!o);
    player.setRoom(new THREE.Vector3(0, STATION_Y, 0), STATION_Y, 2.55, solids);

    // the notebook on the desk: click it to look at it, click again to open it
    const nb = world.stationModel.objects.get('Notebook');
    if (nb) {
      consoleUi.extraControls.push({
        object: nb,
        kind: 'button',
        hint: () => (rig.name === 'notebook' ? 'NOTEBOOK — click to open' : 'NOTEBOOK'),
        onClick: () => {
          if (rig.name === 'notebook') openBook();
          else rig.go('notebook');
        },
      });
      interaction.add(consoleUi.extraControls[consoleUi.extraControls.length - 1]);
    }

    bindViewKeys(rig, () => overlayOpen() || mode !== 'seated');
    hud.visible = false;
    loop.start();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => document.getElementById('boot')?.classList.add('is-done')),
    );
    const autoslot = params.get('slot');
    if (autoslot) startGame(Number(autoslot), params.has('new'));
    else title.show();
  })
  .catch((err) => {
    console.error(err);
    if (bootSub) bootSub.textContent = 'the receiver failed to start — please reload';
  });
