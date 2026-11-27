import * as THREE from 'three';
import { atmosphere } from '../atmosphere';
import { FOG_GLSL, SKY_GRADIENT_GLSL } from '../sky/glsl';
import { terrainHeight, terrainSlope, WATER_LEVEL } from './terrainHeight';
import { mulberry32, smoothstep } from '../../util/random';
import { Noise2D } from '../../util/noise';

/** Paints 4 snowy pine silhouettes into one atlas (hand-painted look, no assets). */
function paintPineAtlas(): THREE.CanvasTexture {
  const W = 128, H = 256, N = 4;
  const c = document.createElement('canvas');
  c.width = W * N;
  c.height = H;
  const g = c.getContext('2d')!;
  const rnd = mulberry32(99);

  for (let v = 0; v < N; v++) {
    const ox = v * W + W / 2;
    const tiers = 8 + v * 2;
    const top = 10 + rnd() * 10;
    const bottom = H - 22;
    const maxHalf = W * (0.36 + rnd() * 0.08);

    // trunk
    g.fillStyle = '#0a0d18';
    g.fillRect(ox - 4, bottom - 10, 8, 28);

    for (let t = 0; t < tiers; t++) {
      const k = t / (tiers - 1);
      const y0 = top + (bottom - top) * Math.pow(k, 0.95) * 0.92;
      const y1 = y0 + (bottom - top) / tiers * 1.9;
      const half = maxHalf * (0.18 + 0.82 * Math.pow(k, 0.9)) * (0.9 + rnd() * 0.2);
      // body: drooping, jagged branch tier
      const path = new Path2D();
      path.moveTo(ox, y0);
      const steps = 9;
      for (let s = 1; s <= steps; s++) {
        const u = s / steps;
        const jag = (s % 2 === 0 ? 1 : 0.82) * (0.92 + rnd() * 0.12);
        path.lineTo(ox + half * u * jag, y0 + (y1 - y0) * (u * 0.85 + (s % 2) * 0.08));
      }
      path.quadraticCurveTo(ox, y1 - (y1 - y0) * 0.25, ox - half, y1 - (y1 - y0) * 0.04);
      for (let s = steps; s >= 1; s--) {
        const u = s / steps;
        const jag = (s % 2 === 0 ? 1 : 0.82) * (0.92 + rnd() * 0.12);
        path.lineTo(ox - half * u * jag, y0 + (y1 - y0) * (u * 0.85 + (s % 2) * 0.08));
      }
      path.closePath();

      // shaded body: darker on the left (away from the moon), lighter right
      const grad = g.createLinearGradient(ox - half, 0, ox + half, 0);
      grad.addColorStop(0, '#070c18');
      grad.addColorStop(0.55, '#0f1b2c');
      grad.addColorStop(1, '#22345a');
      g.fillStyle = grad;
      g.fill(path);

      // snow resting on the upper edge of each tier
      g.save();
      g.clip(path);
      g.strokeStyle = 'rgba(190, 200, 245, 0.95)';
      g.lineWidth = 3 + rnd() * 2;
      g.beginPath();
      g.moveTo(ox - half * 0.15, y0 + 4);
      for (let s = 1; s <= steps; s++) {
        const u = s / steps;
        g.lineTo(ox + half * u * 0.9, y0 + (y1 - y0) * u * 0.8 + 2 + rnd() * 2);
      }
      g.stroke();
      g.strokeStyle = 'rgba(120, 130, 200, 0.7)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(ox + half * 0.1, y0 + 5);
      for (let s = 1; s <= steps; s++) {
        const u = s / steps;
        g.lineTo(ox - half * u * 0.85, y0 + (y1 - y0) * u * 0.8 + 3 + rnd() * 2);
      }
      g.stroke();
      g.restore();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  return tex;
}

const VERT = /* glsl */ `
attribute vec3 aOffset;
attribute vec2 aScale;
attribute float aVariant;
attribute float aShade;
varying vec2 vUv;
varying vec3 vWorld;
varying float vShade;
void main() {
  vec3 toCam = cameraPosition - aOffset;
  toCam.y = 0.0;
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), normalize(toCam)));
  vec3 wp = aOffset + right * position.x * aScale.x + vec3(0.0, position.y * aScale.y, 0.0);
  vWorld = wp;
  vUv = vec2((uv.x + aVariant) / 4.0, uv.y);
  vShade = aShade;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FRAG = /* glsl */ `
${SKY_GRADIENT_GLSL}
${FOG_GLSL}
uniform sampler2D uMap;
varying vec2 vUv;
varying vec3 vWorld;
varying float vShade;
void main() {
  vec4 t = texture2D(uMap, vUv);
  if (t.a < 0.5) discard;
  vec3 col = t.rgb * vShade;
  col += uAuroraTint * uAurora * 0.03;
  col = applyAtmosphere(col, vWorld);
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createTrees(quality: 'low' | 'medium' | 'high'): THREE.Mesh {
  const target = { low: 4000, medium: 9000, high: 15000 }[quality];
  const rnd = mulberry32(4242);
  const mask = new Noise2D(23);
  const offsets: number[] = [];
  const scales: number[] = [];
  const variants: number[] = [];
  const shades: number[] = [];

  let tries = 0;
  while (offsets.length / 3 < target && tries < target * 40) {
    tries++;
    // more samples close by, where trees are big on screen
    const r = 16 + Math.pow(rnd(), 1.3) * 1500;
    const a = rnd() * Math.PI * 2;
    const x = Math.sin(a) * r;
    const z = -Math.cos(a) * r;
    const y = terrainHeight(x, z);
    if (y < WATER_LEVEL + 3) continue;
    const m = mask.fbm(x * 0.004, z * 0.004, 3);
    const lineY = -85 + m * 40;
    if (y > lineY && rnd() > 0.04) continue;
    const ny = terrainSlope(x, z);
    if (ny < 0.6) continue;
    const density = smoothstep(-0.3, 0.2, m) * (y < lineY - 20 ? 1 : 0.4);
    if (rnd() > density) continue;
    const hgt = (9 + rnd() * 9) * (1 + Math.min(r / 900, 1) * 0.6);
    offsets.push(x, y - 0.6, z);
    scales.push(hgt * 0.55, hgt);
    variants.push(Math.floor(rnd() * 4));
    shades.push(0.75 + rnd() * 0.5);
  }

  const plane = new THREE.PlaneGeometry(1, 1);
  plane.translate(0, 0.5, 0);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = plane.index;
  geo.setAttribute('position', plane.getAttribute('position'));
  geo.setAttribute('uv', plane.getAttribute('uv'));
  geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(new Float32Array(offsets), 3));
  geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(new Float32Array(scales), 2));
  geo.setAttribute('aVariant', new THREE.InstancedBufferAttribute(new Float32Array(variants), 1));
  geo.setAttribute('aShade', new THREE.InstancedBufferAttribute(new Float32Array(shades), 1));
  geo.instanceCount = variants.length;

  const mat = new THREE.ShaderMaterial({
    uniforms: { ...atmosphere, uMap: { value: paintPineAtlas() } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'Trees';
  mesh.frustumCulled = false;
  return mesh;
}
