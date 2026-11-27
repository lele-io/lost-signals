import * as THREE from 'three';

/** Fictional station location (an alpine summit). */
export const STATION = { latDeg: 46.5, lonDeg: 9.8 };

const D2R = Math.PI / 180;

/** Local sidereal time in radians for a given date and east longitude. */
export function localSiderealTime(date: Date, lonDeg = STATION.lonDeg): number {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const gmst = 280.46061837 + 360.98564736629 * (jd - 2451545.0);
  const lst = (((gmst + lonDeg) % 360) + 360) % 360;
  return lst * D2R;
}

/**
 * World frame: +Y up, -Z north, +X east.
 * Returns M with eq = M * worldDir, where eq is the equatorial unit vector
 * (x toward RA 0h, y toward RA 6h, z toward the north celestial pole).
 */
export function eqFromWorld(lst: number, latDeg = STATION.latDeg): THREE.Matrix3 {
  const phi = latDeg * D2R;
  const N = new THREE.Vector3(0, 0, -1);
  const U = new THREE.Vector3(0, 1, 0);
  const W = new THREE.Vector3(-1, 0, 0);
  // Celestial pole, and the point on the equator at hour angle 0.
  const P = N.clone().multiplyScalar(Math.cos(phi)).addScaledVector(U, Math.sin(phi));
  const Q = N.clone().multiplyScalar(-Math.sin(phi)).addScaledVector(U, Math.cos(phi));
  const c = Math.cos(lst), s = Math.sin(lst);
  const r0 = Q.clone().multiplyScalar(c).addScaledVector(W, s);
  const r1 = Q.clone().multiplyScalar(s).addScaledVector(W, -c);
  return new THREE.Matrix3().set(r0.x, r0.y, r0.z, r1.x, r1.y, r1.z, P.x, P.y, P.z);
}

/** Unit vector in equatorial coordinates from RA/Dec in degrees. */
export function raDecToEq(raDeg: number, decDeg: number, out = new THREE.Vector3()): THREE.Vector3 {
  const ra = raDeg * D2R, dec = decDeg * D2R;
  return out.set(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec));
}

/** Galactic north pole and galactic centre in equatorial coordinates (J2000). */
export const GAL_POLE = raDecToEq(192.85948, 27.12825);
export const GAL_CENTER = raDecToEq(266.405, -28.936);

/** World direction from azimuth (deg, from north toward east) and altitude (deg). */
export function azAltToWorld(azDeg: number, altDeg: number, out = new THREE.Vector3()): THREE.Vector3 {
  const az = azDeg * D2R, alt = altDeg * D2R;
  return out.set(Math.cos(alt) * Math.sin(az), Math.sin(alt), -Math.cos(alt) * Math.cos(az));
}

/** Approximate RGB tint per spectral class, nudged toward the game palette. */
export const SPECTRAL_TINT: Record<string, [number, number, number]> = {
  O: [0.62, 0.72, 1.0],
  B: [0.7, 0.8, 1.0],
  A: [0.88, 0.92, 1.0],
  F: [1.0, 0.98, 0.94],
  G: [1.0, 0.92, 0.78],
  K: [1.0, 0.8, 0.6],
  M: [1.0, 0.68, 0.55],
};
