import * as THREE from 'three';
import { MORSE, pretty } from '../game/morse';

const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

export function morseTable() {
  return `<div class="ls-morse__grid">${[...characters].map((key) => `<span><b>${key}</b><code>${pretty(MORSE[key])}</code></span>`).join('')}</div>`;
}

export class DeskMorseCard {
  readonly root = document.createElement('aside');
  private card: HTMLElement;
  private button: HTMLButtonElement;
  onToggle?: () => void;

  constructor(parent: HTMLElement) {
    this.root.className = 'ls-morse-desk';
    this.root.hidden = true;
    this.root.innerHTML = `<div class="ls-morse-paper" hidden><h2>International Morse</h2>${morseTable()}</div>
      <button type="button" aria-expanded="false"><kbd>H</kbd> Morse card</button>`;
    this.card = this.root.firstElementChild as HTMLElement;
    this.button = this.root.querySelector('button')!;
    this.button.addEventListener('click', () => this.onToggle?.());
    parent.append(this.root);
  }

  sync(visible: boolean, pinned: boolean) {
    this.root.hidden = !visible;
    if (this.card.hidden === pinned) {
      this.card.hidden = !pinned;
      this.button.setAttribute('aria-expanded', String(pinned));
    }
  }
}

/** Pocket reference printed on the station desk. */
export function createMorseSheet() {
  const page = document.createElement('canvas');
  page.width = 576;
  page.height = 384;
  const ink = page.getContext('2d')!;
  ink.fillStyle = '#e6d0a2';
  ink.fillRect(0, 0, page.width, page.height);
  ink.strokeStyle = '#725041';
  ink.lineWidth = 2;
  ink.strokeRect(12, 12, page.width - 24, page.height - 24);
  ink.fillStyle = '#50352b';
  ink.font = 'italic 27px Georgia';
  ink.fillText('Radio operator’s Morse card', 26, 47);
  ink.font = '18px monospace';
  [...characters].forEach((key, index) => {
    const x = 28 + Math.floor(index / 12) * 178;
    const y = 76 + (index % 12) * 24;
    ink.fillText(`${key}  ${pretty(MORSE[key])}`, x, y);
  });
  const map = new THREE.CanvasTexture(page);
  map.colorSpace = THREE.SRGBColorSpace;
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.21), new THREE.MeshToonMaterial({ map, color: '#e6d7c8' }));
  sheet.rotation.set(-Math.PI / 2, 0, 0.12);
  sheet.visible = false;
  return sheet;
}
