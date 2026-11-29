import { Noise2D } from '../../util/noise';
import { smoothstep } from '../../util/random';

/**
 * Height field for the world around the station. The station sits on a summit at
 * y = 0 (floor level). Its slopes fall to a wide valley with a lake (~y -150),
 * then a mid range rises, and a tall snowy far range closes the horizon.
 *
 * Seen from the window (about -13 deg to +44 deg of elevation) this puts the
 * valley and lake in the lower panes and peaks reaching ~10 deg above the horizon.
 */
const noise = new Noise2D(7);
const warp = new Noise2D(11);

export const WATER_LEVEL = -158;
export const VALLEY_FLOOR = -136;

export function terrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const wx = x + warp.fbm(x * 0.0012, z * 0.0012, 3) * 220;
  const wz = z + warp.fbm(x * 0.0012 + 40, z * 0.0012 - 13, 3) * 220;

  // Base profile by distance from the station.
  let h = -4;
  h += (VALLEY_FLOOR + 4) * Math.pow(smoothstep(10, 230, r), 0.75);
  h += 110 * smoothstep(1000, 1500, r);
  h += 170 * smoothstep(1700, 2800, r);

  // Lake basin, north-north-west of the station.
  const lx = x + 120, lz = z + 760;
  h -= 46 * Math.exp(-(lx * lx) / (420 * 420) - (lz * lz) / (170 * 170));

  // Ridged peaks; amplitude grows with distance (mid range, then the tall far range).
  const amp = 18 + 170 * smoothstep(900, 1400, r) + 270 * smoothstep(1600, 2700, r);
  const ridges = noise.ridged(wx * 0.00085, wz * 0.00085, 6);
  const detail = noise.fbm(x * 0.01, z * 0.01, 3) * (3 + r * 0.004);
  // keep the valley floor gentle
  const valley = smoothstep(220, 500, r) * (1 - smoothstep(850, 1150, r));
  h += (ridges - 0.22) * amp * (1 - valley * 0.85) + detail;

  // Flat under the foundation, with an irregular shoulder beyond it.
  const edge = r + 3 * warp.fbm(x * 0.08, z * 0.08, 3);
  const summit = 1 - smoothstep(4, 18, edge);
  const nearRock = noise.fbm(x * 0.19, z * 0.19, 3) * 1.85
    * smoothstep(3.5, 8, r) * (1 - smoothstep(15, 44, r));
  return h * (1 - summit) + nearRock;
}

/** Slope normal y-component via finite differences. */
export function terrainSlope(x: number, z: number, e = 2): number {
  const hx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const hz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return (2 * e) / Math.hypot(hx, 2 * e, hz);
}
