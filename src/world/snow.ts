import * as THREE from 'three';
import { mulberry32 } from '../util/random';

/** Windblown flakes beyond the station walls and above the roof. */
export function createSnow() {
  const random = mulberry32(462);
  const count = 2200;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const radius = 5.5 + random() * 43;
    const angle = random() * Math.PI * 2;
    positions.set([Math.cos(angle) * radius, random() * 26, Math.sin(angle) * radius], i * 3);
    phases[i] = random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('phase', new THREE.BufferAttribute(phases, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, amount: { value: 0 }, pixelRatio: { value: 1 } },
    vertexShader: `
      attribute float phase;
      uniform float time, amount, pixelRatio;
      varying float opacity;
      void main() {
        vec3 p = position;
        p.x += sin(time * 0.8 + phase * 31.0) * amount;
        p.z += cos(time * 0.6 + phase * 56.0) * 0.7;
        p.y = mod(p.y - time * (0.8 + phase + amount * 0.45), 26.0) - 4.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        opacity = smoothstep(2.0, 7.0, -mv.z) * (1.0 - smoothstep(28.0, 52.0, -mv.z));
        opacity *= smoothstep(0.0, 2.0, p.y + 4.0) * (1.0 - smoothstep(20.0, 22.0, p.y));
        opacity *= mix(0.34, 0.78, phase) * min(1.0, amount);
        gl_PointSize = clamp(30.0 * (0.55 + phase) / max(1.0, -mv.z), 1.0, 5.0) * pixelRatio;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying float opacity;
      void main() {
        float flake = 1.0 - smoothstep(0.1, 0.48, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(0.62, 0.76, 1.0, opacity * flake);
      }`,
    transparent: true,
    depthWrite: false,
  });
  const snow = new THREE.Points(geometry, material);
  snow.frustumCulled = false;
  snow.visible = false;
  return snow;
}
