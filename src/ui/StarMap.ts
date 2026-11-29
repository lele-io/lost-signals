import starData from '../data/stars.json';

export interface MapSource {
  id: string;
  sender: string;
  label: string;
  ra: number;
  dec: number;
  plotted: boolean;
  confirmed: boolean;
}

const SENDER_COLOUR: Record<string, string> = { lantern: '#FAC775', chorus: '#5DCAA5', wren: '#e59ad6', unknown: '#85B7EB' };
const DEC_MIN = -30;

/**
 * Interactive sky chart (2D, RA right-to-left like a real chart, Dec up).
 * Hover reads out RA/Dec; click drops a pencil mark; "mark" buttons assign the
 * pencil mark to a decoded set of coordinates (checked within 2°). Plotted sources
 * of the same sender are joined, which slowly draws the constellations the story
 * cares about. Plotted-but-unconfirmed sources offer "point the dish".
 */
export class StarMap {
  private root: HTMLDivElement;
  private canvas!: HTMLCanvasElement;
  private open = false;
  private mark: { ra: number; dec: number } | null = null;
  private hover: { ra: number; dec: number } | null = null;
  sources: MapSource[] = [];
  /** decoded coordinates waiting to be plotted */
  pending: MapSource[] = [];
  onPlot?: (id: string, ra: number, dec: number) => boolean;
  onDish?: (id: string) => void;
  onObserve?: (id: string) => void;
  canObserve = false;
  onClose?: () => void;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ls-map';
    this.root.hidden = true;
    parent.appendChild(this.root);
    window.addEventListener('keydown', this.onKey, true);
  }

  private onKey = (e: KeyboardEvent) => {
    if (!this.open || (e.key !== 'Escape' && e.key.toLowerCase() !== 'm')) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    this.close();
  };

  dispose() {
    window.removeEventListener('keydown', this.onKey, true);
    this.root.remove();
  }

  get isOpen() {
    return this.open;
  }

  show() {
    this.open = true;
    this.root.hidden = false;
    this.render();
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.root.hidden = true;
    this.onClose?.();
  }

  private render() {
    this.root.innerHTML = `
      <div class="ls-map__panel">
        <header><span>STAR MAP</span><span class="ls-map__read">move over the chart</span></header>
        <canvas width="1200" height="560"></canvas>
        <div class="ls-map__side">
          ${this.pending.length ? '<h4>to plot</h4>' : ''}
          ${this.pending
            .map((p) => `<div class="ls-map__row"><span>${p.label}</span><button type="button" data-plot="${p.id}" ${this.mark ? '' : 'disabled'}>mark here</button></div>`)
            .join('')}
          ${this.sources.filter((s) => s.plotted).length ? '<h4>located</h4>' : ''}
          ${this.sources
            .filter((s) => s.plotted)
            .map(
              (s) =>
                `<div class="ls-map__row"><span style="color:${SENDER_COLOUR[s.sender] ?? '#fff'}">✦ ${s.label}</span>${
                  s.confirmed
                    ? this.canObserve ? `<button type="button" data-observe="${s.id}">observe</button>` : '<em>confirmed</em>'
                    : `<button type="button" data-dish="${s.id}">point the dish</button>`
                }</div>`,
            )
            .join('')}
          ${!this.pending.length && !this.sources.some((s) => s.plotted) ? '<p class="dim">Decoded coordinates show up here. Click the chart to pencil a mark, then assign it.</p>' : ''}
          <p class="dim">click: pencil mark · <kbd>M</kbd>/<kbd>Esc</kbd> close</p>
        </div>
      </div>`;
    this.canvas = this.root.querySelector('canvas')!;
    this.canvas.addEventListener('mousemove', (e) => {
      this.hover = this.toSky(e);
      const r = this.root.querySelector('.ls-map__read')!;
      r.textContent = this.hover ? fmt(this.hover.ra, this.hover.dec) : '';
      this.draw();
    });
    this.canvas.addEventListener('mouseleave', () => {
      this.hover = null;
      this.draw();
    });
    this.canvas.addEventListener('click', (e) => {
      this.mark = this.toSky(e);
      this.render();
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-plot]').forEach((b) =>
      b.addEventListener('click', () => {
        if (!this.mark) return;
        const ok = this.onPlot?.(b.dataset.plot!, this.mark.ra, this.mark.dec);
        if (ok) this.mark = null;
        this.render();
        if (!ok) {
          const r = this.root.querySelector('.ls-map__read')!;
          r.textContent = 'that mark is too far from those coordinates. Check RA (hours) and Dec again.';
        }
      }),
    );
    this.root.querySelectorAll<HTMLButtonElement>('[data-dish]').forEach((b) =>
      b.addEventListener('click', () => {
        this.close();
        this.onDish?.(b.dataset.dish!);
      }),
    );
    this.root.querySelectorAll<HTMLButtonElement>('[data-observe]').forEach((b) =>
      b.addEventListener('click', () => {
        this.close();
        this.onObserve?.(b.dataset.observe!);
      }),
    );
    this.draw();
  }

  private xy(ra: number, dec: number) {
    const w = this.canvas.width, h = this.canvas.height;
    return { x: w - (ra / 360) * w, y: h - ((dec - DEC_MIN) / (90 - DEC_MIN)) * h };
  }

  private toSky(e: MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * this.canvas.width;
    const y = ((e.clientY - r.top) / r.height) * this.canvas.height;
    const ra = ((this.canvas.width - x) / this.canvas.width) * 360;
    const dec = DEC_MIN + ((this.canvas.height - y) / this.canvas.height) * (90 - DEC_MIN);
    return { ra: Math.max(0, Math.min(359.99, ra)), dec: Math.max(DEC_MIN, Math.min(90, dec)) };
  }

  private draw() {
    const g = this.canvas.getContext('2d')!;
    const w = this.canvas.width, h = this.canvas.height;
    g.fillStyle = '#0d1230';
    g.fillRect(0, 0, w, h);
    // grid: RA hours, Dec every 15°
    g.font = '13px "IBM Plex Mono", monospace';
    for (let hr = 0; hr < 24; hr++) {
      const { x } = this.xy(hr * 15, 0);
      g.strokeStyle = hr % 6 === 0 ? 'rgba(133,183,235,0.32)' : 'rgba(133,183,235,0.13)';
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
      g.fillStyle = 'rgba(133,183,235,0.6)';
      g.fillText(`${hr}h`, x + 3, h - 6);
    }
    for (let d = -30; d <= 90; d += 15) {
      const { y } = this.xy(0, d);
      g.strokeStyle = d === 0 ? 'rgba(133,183,235,0.35)' : 'rgba(133,183,235,0.13)';
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
      g.fillStyle = 'rgba(133,183,235,0.6)';
      g.fillText(`${d > 0 ? '+' : ''}${d}°`, 4, y - 4);
    }
    // stars
    const stars = (starData as { stars: { name: string; ra: number; dec: number; mag: number }[] }).stars;
    let near: { name: string; x: number; y: number } | null = null;
    for (const s of stars) {
      if (s.dec < DEC_MIN) continue;
      const { x, y } = this.xy(s.ra, s.dec);
      const r = Math.max(1.2, 4.4 - s.mag);
      g.fillStyle = '#eaf2ff';
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      if (this.hover) {
        const p = this.xy(this.hover.ra, this.hover.dec);
        if (Math.hypot(p.x - x, p.y - y) < 12) near = { name: s.name, x, y };
      }
    }
    if (near) {
      g.fillStyle = '#FAC775';
      g.fillText(near.name, near.x + 8, near.y - 8);
    }
    // located sources, joined per sender
    const plotted = this.sources.filter((s) => s.plotted);
    const bySender = new Map<string, MapSource[]>();
    plotted.forEach((s) => bySender.set(s.sender, [...(bySender.get(s.sender) ?? []), s]));
    for (const [sender, list] of bySender) {
      if (list.length < 2) continue;
      g.strokeStyle = SENDER_COLOUR[sender] ?? '#fff';
      g.globalAlpha = 0.6;
      g.setLineDash([6, 6]);
      g.beginPath();
      list.forEach((s, i) => {
        const { x, y } = this.xy(s.ra, s.dec);
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
    }
    // the different senders' sources joined together hint at the shared mystery
    for (const s of plotted) {
      const { x, y } = this.xy(s.ra, s.dec);
      g.strokeStyle = SENDER_COLOUR[s.sender] ?? '#fff';
      g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, s.confirmed ? 11 : 8, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 1;
      g.fillStyle = SENDER_COLOUR[s.sender] ?? '#fff';
      g.fillText(s.label, x + 12, y + 16);
    }
    // pencil mark + crosshair
    if (this.mark) {
      const { x, y } = this.xy(this.mark.ra, this.mark.dec);
      g.strokeStyle = '#f4e6c0';
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(x - 9, y - 9); g.lineTo(x + 9, y + 9); g.moveTo(x + 9, y - 9); g.lineTo(x - 9, y + 9); g.stroke();
      g.lineWidth = 1;
      g.fillStyle = '#f4e6c0';
      g.fillText(fmt(this.mark.ra, this.mark.dec), x + 12, y - 10);
    }
    if (this.hover) {
      const { x, y } = this.xy(this.hover.ra, this.hover.dec);
      g.strokeStyle = 'rgba(250,199,117,0.5)';
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
    }
  }
}

export function fmt(raDeg: number, dec: number) {
  const hrs = raDeg / 15;
  const hh = Math.floor(hrs);
  const mm = Math.floor((hrs - hh) * 60);
  const dd = Math.trunc(dec);
  const dm = Math.floor(Math.abs(dec - dd) * 60);
  return `RA ${hh}h ${String(mm).padStart(2, '0')}m   Dec ${dec >= 0 ? '+' : '−'}${Math.abs(dd)}° ${String(dm).padStart(2, '0')}′`;
}
