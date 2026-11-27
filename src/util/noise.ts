import { mulberry32 } from './random';

/** Seeded 2D simplex noise with fbm / ridged helpers (CPU side, used for terrain). */
export class Noise2D {
  private perm = new Uint8Array(512);
  private grad: Float32Array;

  constructor(seed = 1) {
    const rnd = mulberry32(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
    this.grad = new Float32Array(512);
    for (let i = 0; i < 256; i++) {
      const a = rnd() * Math.PI * 2;
      this.grad[i * 2] = Math.cos(a);
      this.grad[i * 2 + 1] = Math.sin(a);
    }
  }

  noise(x: number, y: number): number {
    const F2 = 0.5 * (Math.sqrt(3) - 1);
    const G2 = (3 - Math.sqrt(3)) / 6;
    const s = (x + y) * F2;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const t = (i + j) * G2;
    const x0 = x - (i - t);
    const y0 = y - (j - t);
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = 1 - i1;
    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;
    const ii = i & 255;
    const jj = j & 255;
    let n = 0;
    const corner = (gx: number, gy: number, idx: number) => {
      let tt = 0.5 - gx * gx - gy * gy;
      if (tt < 0) return 0;
      tt *= tt;
      const g = this.perm[idx] * 2;
      return tt * tt * (this.grad[g] * gx + this.grad[g + 1] * gy);
    };
    n += corner(x0, y0, ii + this.perm[jj]);
    n += corner(x1, y1, ii + i1 + this.perm[jj + j1]);
    n += corner(x2, y2, ii + 1 + this.perm[jj + 1]);
    return 70 * n; // ~[-1, 1]
  }

  fbm(x: number, y: number, oct = 5, lac = 2.0, gain = 0.5): number {
    let a = 0.5, f = 1, s = 0, norm = 0;
    for (let i = 0; i < oct; i++) {
      s += a * this.noise(x * f, y * f);
      norm += a;
      a *= gain;
      f *= lac;
    }
    return s / norm;
  }

  /** Ridged multifractal in [0, 1]: sharp crests, good for alpine peaks. */
  ridged(x: number, y: number, oct = 6): number {
    let a = 0.5, f = 1, s = 0, norm = 0, prev = 1;
    for (let i = 0; i < oct; i++) {
      let n = 1 - Math.abs(this.noise(x * f, y * f));
      n *= n;
      s += n * a * prev;
      norm += a;
      prev = n;
      a *= 0.5;
      f *= 2.1;
    }
    return s / norm;
  }
}
