import * as THREE from 'three';
import { azAltToWorld } from './sky/astro';

/**
 * Uniforms shared (by reference) between the sky dome and every outdoor material,
 * so weather, events and the moon update everything at once.
 */
export const atmosphere = {
  uZenith: { value: new THREE.Color('#0a0c2e') },
  uHorizon: { value: new THREE.Color('#382c8c') },
  uHorizonGlow: { value: new THREE.Color('#33307e') },
  uMoonDir: { value: azAltToWorld(15.5, 28) },
  uMoonGlowColor: { value: new THREE.Color('#6d7fd0') },
  uSkyBrightness: { value: 1.0 },
  uAurora: { value: 1.25 },
  uAuroraTint: { value: new THREE.Color('#3fd6b0') },
  uFogDensity: { value: 0.00024 },
  uMistHeight: { value: -140 },
  uMistColor: { value: new THREE.Color('#2e2a66') },
  uTime: { value: 0 },
};

export type AtmosphereUniforms = typeof atmosphere;
