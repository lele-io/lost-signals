import * as THREE from 'three';
import { atmosphere } from '../atmosphere';
import { FOG_GLSL, NOISE_GLSL, SKY_GRADIENT_GLSL } from '../sky/glsl';
import { terrainHeight, WATER_LEVEL } from './terrainHeight';
import { Noise2D } from '../../util/noise';
import { smoothstep } from '../../util/random';

const VERT = /* glsl */ `
attribute float aSnow;
attribute float aForest;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vSnow;
varying float vForest;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vSnow = aSnow;
  vForest = aForest;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
${NOISE_GLSL}
${SKY_GRADIENT_GLSL}
${FOG_GLSL}
varying vec3 vWorld;
varying vec3 vNormal;
varying float vSnow;
varying float vForest;

void main() {
  vec3 n = normalize(vNormal);
  vec3 L = normalize(uMoonDir);
  vec3 V = normalize(cameraPosition - vWorld);
  float dist = length(cameraPosition - vWorld);

  // Painterly breakup: brush-like noise, and a little normal wobble so far
  // ridges don't read as flat facets.
  float brush = fbm2(vWorld.xz * 0.02 + n.xz * 3.0);
  float fine = vnoise(vWorld.xz * 0.35) * smoothstep(500.0, 60.0, dist);
  vec2 bump = vec2(vnoise(vWorld.xz * 0.05) - 0.5, vnoise(vWorld.xz * 0.05 + 31.0) - 0.5);
  n = normalize(n + vec3(bump.x, 0.0, bump.y) * 0.35);

  float snow = smoothstep(0.35, 0.6, vSnow + (brush - 0.5) * 0.5);
  float forest = smoothstep(0.4, 0.65, vForest + (brush - 0.5) * 0.5) * (1.0 - snow * 0.8);

  // Cel-style moon lighting: shadow / mid / highlight bands with soft edges.
  float ndl = dot(n, L) + (brush - 0.5) * 0.2;
  float lit = smoothstep(0.0, 0.08, ndl);
  float hi = smoothstep(0.38, 0.48, ndl);

  vec3 snowLit = vec3(0.52, 0.61, 0.94);
  vec3 snowMid = vec3(0.35, 0.41, 0.77);
  vec3 snowShade = vec3(0.13, 0.15, 0.44);
  vec3 rockLit = vec3(0.24, 0.22, 0.44);
  vec3 rockShade = vec3(0.05, 0.05, 0.13);
  vec3 forestLit = vec3(0.05, 0.10, 0.16);
  vec3 forestShade = vec3(0.02, 0.03, 0.07);

  vec3 sCol = mix(snowShade, mix(snowMid, snowLit, hi), lit);
  vec3 rCol = mix(rockShade, rockLit, lit) * (0.8 + fine * 0.4);
  vec3 fCol = mix(forestShade, forestLit, lit) * (0.75 + fine * 0.5);
  vec3 col = mix(rCol, sCol, snow);
  col = mix(col, fCol, forest);

  // Sky light from above; cool rim on ridges facing the moon.
  col += uHorizon * 0.10 * (n.y * 0.5 + 0.5);
  float rim = pow(1.0 - max(dot(n, V), 0.0), 4.0) * smoothstep(-0.1, 0.4, dot(n, L));
  col += vec3(0.6, 0.68, 1.0) * rim * 0.5 * (0.3 + snow);
  col += uAuroraTint * uAurora * 0.06 * snow * max(n.y, 0.0);

  col = applyAtmosphere(col, vWorld);
  gl_FragColor = vec4(col, 1.0);
}
`;

/**
 * Polar-grid terrain mesh around the station (dense near, sparse far).
 */
export function createTerrain(quality: 'low' | 'medium' | 'high'): THREE.Mesh {
  const segA = { low: 600, medium: 900, high: 1200 }[quality];
  const segR = { low: 180, medium: 240, high: 320 }[quality];
  const r1 = 3200;
  const verts = (segA + 1) * (segR + 1);
  const pos = new Float32Array(verts * 3);
  const snowA = new Float32Array(verts);
  const forestA = new Float32Array(verts);
  const mask = new Noise2D(23);

  for (let j = 0; j <= segR; j++) {
    const r = r1 * Math.pow(j / segR, 1.8);
    for (let i = 0; i <= segA; i++) {
      const a = (i / segA) * Math.PI * 2;
      const x = Math.sin(a) * r;
      const z = -Math.cos(a) * r;
      const y = terrainHeight(x, z);
      const k = j * (segA + 1) + i;
      pos[k * 3] = x;
      pos[k * 3 + 1] = y;
      pos[k * 3 + 2] = z;
    }
  }

  const index: number[] = [];
  for (let j = 0; j < segR; j++) {
    for (let i = 0; i < segA; i++) {
      const a = j * (segA + 1) + i;
      const b = a + 1;
      const c = a + (segA + 1);
      const d = c + 1;
      if (j > 0) index.push(a, b, c);
      index.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();

  // Snow and forest masks from height + slope.
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  for (let k = 0; k < verts; k++) {
    const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2];
    const ny = nrm.getY(k);
    const m = mask.fbm(x * 0.004, z * 0.004, 3);
    const flat = smoothstep(0.5, 0.82, ny);
    const high = smoothstep(-95 + m * 50, -25 + m * 50, y);
    snowA[k] = Math.max(flat * (0.55 + 0.45 * high), high * smoothstep(0.12, 0.42, ny));
    // Tree line: forests on low/mid slopes that aren't too steep.
    const belowLine = 1 - smoothstep(-105 + m * 40, -55 + m * 40, y);
    forestA[k] = belowLine * smoothstep(0.55, 0.8, ny) * smoothstep(-0.25, 0.2, m) * (y > WATER_LEVEL + 2 ? 1 : 0);
    // forests win over snow on the valley floor; clearings keep their snow
    snowA[k] *= 1 - forestA[k] * 0.75;
  }
  geo.setAttribute('aSnow', new THREE.BufferAttribute(snowA, 1));
  geo.setAttribute('aForest', new THREE.BufferAttribute(forestA, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: atmosphere,
    vertexShader: VERT,
    fragmentShader: FRAG,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'Terrain';
  mesh.frustumCulled = false;
  return mesh;
}
