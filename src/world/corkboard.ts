import * as THREE from 'three';
import { mulberry32 } from '../util/random';

export interface CorkNote {
  text: string;
  /** 0..1 position on the board */
  x: number;
  y: number;
  kind?: 'note' | 'card' | 'photo' | 'map';
  rot?: number;
  pin?: string;
}

/**
 * Paints the corkboard surface: speckled cork, pinned notes, red string.
 * Story systems call `draw()` again with new notes as threads open up.
 */
export class CorkboardCanvas {
  readonly canvas = document.createElement('canvas');
  readonly texture: THREE.CanvasTexture;
  private corkBase: HTMLCanvasElement;

  constructor(width = 1024, height = 672) {
    this.canvas.width = width;
    this.canvas.height = height;
    this.corkBase = this.paintCork(width, height);
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
  }

  private paintCork(w: number, h: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!;
    g.fillStyle = '#a8794c';
    g.fillRect(0, 0, w, h);
    const rnd = mulberry32(31);
    for (let i = 0; i < 26000; i++) {
      const x = rnd() * w, y = rnd() * h, r = 0.6 + rnd() * 1.8;
      const t = rnd();
      g.fillStyle = t < 0.5 ? `rgba(90,55,30,${0.25 + rnd() * 0.35})` : `rgba(210,165,110,${0.2 + rnd() * 0.3})`;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    // soft vignette so the lamp light seems to fall off across the board
    const v = g.createRadialGradient(w * 0.45, h * 0.4, h * 0.2, w * 0.5, h * 0.5, w * 0.7);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(30,15,10,0.45)');
    g.fillStyle = v;
    g.fillRect(0, 0, w, h);
    return c;
  }

  draw(notes: CorkNote[], strings: [number, number][] = []) {
    const g = this.canvas.getContext('2d')!;
    const { width: w, height: h } = this.canvas;
    g.drawImage(this.corkBase, 0, 0);
    const rnd = mulberry32(notes.length * 97 + 5);
    const pins: [number, number][] = [];

    notes.forEach((n) => {
      const cx = n.x * w, cy = n.y * h;
      const rot = n.rot ?? (rnd() - 0.5) * 0.12;
      g.save();
      g.translate(cx, cy);
      g.rotate(rot);
      const kind = n.kind ?? 'note';
      const nw = kind === 'card' ? 190 : kind === 'photo' ? 150 : kind === 'map' ? 260 : 170;
      const nh = kind === 'card' ? 120 : kind === 'photo' ? 170 : kind === 'map' ? 180 : 170;
      g.shadowColor = 'rgba(20,10,5,0.45)';
      g.shadowBlur = 10;
      g.shadowOffsetY = 4;
      g.fillStyle = kind === 'note' ? '#f1df9a' : kind === 'map' ? '#d9cfb4' : kind === 'photo' ? '#efe9dc' : '#ece4d2';
      g.fillRect(-nw / 2, -nh / 2, nw, nh);
      g.shadowColor = 'transparent';
      if (kind === 'photo') {
        // a night-sky snapshot: dark print with stars
        g.fillStyle = '#141a38';
        g.fillRect(-nw / 2 + 10, -nh / 2 + 10, nw - 20, nh - 50);
        for (let i = 0; i < 40; i++) {
          g.fillStyle = `rgba(220,230,255,${0.4 + rnd() * 0.6})`;
          g.fillRect(-nw / 2 + 12 + rnd() * (nw - 24), -nh / 2 + 12 + rnd() * (nh - 54), 1.5, 1.5);
        }
      }
      if (kind === 'map') {
        g.strokeStyle = 'rgba(60,80,120,0.6)';
        g.lineWidth = 1;
        for (let i = 0; i < 6; i++) {
          g.beginPath();
          g.arc(0, 10, 20 + i * 14, 0, Math.PI * 2);
          g.stroke();
        }
        g.fillStyle = '#26324f';
        for (let i = 0; i < 14; i++) {
          g.beginPath();
          g.arc((rnd() - 0.5) * nw * 0.8, (rnd() - 0.3) * nh * 0.6, 2 + rnd() * 2, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.fillStyle = '#2a2233';
      g.font = `${kind === 'card' ? 22 : 24}px Caveat, cursive`;
      g.textAlign = 'center';
      const lines = n.text.split('\n');
      const ty = kind === 'photo' ? nh / 2 - 22 : -((lines.length - 1) * 26) / 2 + (kind === 'map' ? nh / 2 - 30 : 6);
      lines.forEach((line, i) => g.fillText(line, 0, ty + i * 26, nw - 20));
      g.restore();
      pins.push([cx + Math.sin(rot) * 0, cy - nh / 2 + 10]);
      // pin
      g.fillStyle = n.pin ?? '#c0392b';
      g.beginPath();
      g.arc(cx, cy - nh / 2 + 10, 7, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.5)';
      g.beginPath();
      g.arc(cx - 2, cy - nh / 2 + 8, 2.5, 0, Math.PI * 2);
      g.fill();
    });

    g.strokeStyle = 'rgba(170,30,35,0.9)';
    g.lineWidth = 2.5;
    for (const [a, b] of strings) {
      const p = pins[a], q = pins[b];
      if (!p || !q) continue;
      g.beginPath();
      g.moveTo(p[0], p[1]);
      g.quadraticCurveTo((p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + 30, q[0], q[1]);
      g.stroke();
    }
    this.texture.needsUpdate = true;
  }
}
