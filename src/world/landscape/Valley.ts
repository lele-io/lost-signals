import * as THREE from 'three';
import { atmosphere } from '../atmosphere';
import { FOG_GLSL, NOISE_GLSL, SKY_GRADIENT_GLSL } from '../sky/glsl';
import { terrainHeight, WATER_LEVEL } from './terrainHeight';
import { mulberry32 } from '../../util/random';

/* ------------------------------- lake ------------------------------- */

const WATER_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WATER_FRAG = /* glsl */ `
${NOISE_GLSL}
${SKY_GRADIENT_GLSL}
${FOG_GLSL}
uniform float uTime;
varying vec3 vWorld;
void main() {
  vec3 V = normalize(vWorld - cameraPosition);
  // gentle ripples
  vec2 p = vWorld.xz * 0.05;
  float nx = vnoise(p * 3.0 + vec2(uTime * 0.05, 0.0)) - 0.5;
  float nz = vnoise(p * 3.0 + vec2(5.0, uTime * 0.04)) - 0.5;
  vec3 n = normalize(vec3(nx * 0.06, 1.0, nz * 0.06));
  vec3 R = reflect(V, n);
  R.y = abs(R.y);
  vec3 refl = skyGradient(R);
  // stretched moon glint
  float g = max(dot(normalize(vec3(R.x, R.y * 0.25, R.z)), normalize(vec3(uMoonDir.x, uMoonDir.y * 0.25, uMoonDir.z))), 0.0);
  refl += vec3(0.7, 0.78, 1.0) * pow(g, 400.0) * 2.5;
  // aurora reflection, approximated as a tinted band
  refl += uAuroraTint * uAurora * 0.10 * smoothstep(0.0, 0.4, R.y) * smoothstep(0.3, -0.8, R.z);
  float fres = 0.25 + 0.75 * pow(1.0 - max(-V.y, 0.0), 4.0);
  vec3 deep = vec3(0.02, 0.03, 0.08);
  vec3 col = mix(deep, refl, fres);
  col = applyAtmosphere(col, vWorld);
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createLake(): THREE.Mesh {
  const geo = new THREE.CircleGeometry(1400, 96);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: atmosphere,
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
  });
  const lake = new THREE.Mesh(geo, mat);
  lake.position.y = WATER_LEVEL;
  lake.name = 'Lake';
  return lake;
}

/* ---------------------------- town lights ---------------------------- */

const LIGHT_VERT = /* glsl */ `
${SKY_GRADIENT_GLSL}
uniform float uTime;
uniform float uPixelRatio;
uniform float uFogDensity;
attribute float aPhase;
attribute float aSize;
varying vec3 vColor;
void main() {
  vec4 mv = viewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = length(position - cameraPosition);
  float fog = exp(-dist * uFogDensity * 0.9);
  float mist = 1.0 - 0.5 * exp(-max(position.y + 140.0, 0.0) / 45.0);
  float flick = 0.85 + 0.15 * sin(uTime * (0.6 + aPhase * 2.0) + aPhase * 30.0);
  // a few lights switch off and on through the night
  float on = step(0.08, fract(aPhase * 13.7 + floor(uTime / 47.0 + aPhase) * 0.37));
  vColor = vec3(1.0, 0.72, 0.38) * 2.6 * fog * mist * flick * on;
  gl_PointSize = aSize * uPixelRatio;
}
`;

const LIGHT_FRAG = /* glsl */ `
varying vec3 vColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float a = exp(-dot(p, p) * 5.0);
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

export function createTownLights(pixelRatio: { value: number }): THREE.Points {
  const rnd = mulberry32(777);
  const pos: number[] = [];
  const phase: number[] = [];
  const size: number[] = [];

  const add = (x: number, z: number) => {
    const y = terrainHeight(x, z);
    if (y < WATER_LEVEL + 0.5 || y > WATER_LEVEL + 40) return;
    pos.push(x, y + 1.5, z);
    phase.push(rnd());
    size.push(2.0 + rnd() * 2.2);
  };

  // Villages scattered on the valley floor, mostly along the lake shore.
  const villages = 7;
  for (let v = 0; v < villages; v++) {
    const a = (rnd() - 0.5) * 2.6;
    const r = 450 + rnd() * 520;
    const cx = Math.sin(a) * r, cz = -Math.cos(a) * r;
    const count = 12 + Math.floor(rnd() * 30);
    for (let i = 0; i < count; i++) {
      const rr = Math.pow(rnd(), 0.6) * (20 + rnd() * 25);
      const aa = rnd() * Math.PI * 2;
      add(cx + Math.cos(aa) * rr, cz + Math.sin(aa) * rr);
    }
  }
  // A road of sparse lights winding along the valley.
  for (let i = 0; i < 140; i++) {
    const t = i / 140;
    const a = -1.4 + t * 2.8;
    const r = 680 + Math.sin(t * 9.0) * 110 + 50 * Math.sin(t * 23.0);
    if (rnd() < 0.55) add(Math.sin(a) * r, -Math.cos(a) * r);
  }
  // Isolated farms.
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 350 + rnd() * 750;
    add(Math.sin(a) * r, -Math.cos(a) * r);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aPhase', new THREE.Float32BufferAttribute(phase, 1));
  geo.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...atmosphere, uPixelRatio: pixelRatio },
    vertexShader: LIGHT_VERT,
    fragmentShader: LIGHT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.name = 'TownLights';
  pts.frustumCulled = false;
  return pts;
}

/* ------------------------- low cloud banks ------------------------- */

const CLOUD_VERT = /* glsl */ `
varying vec3 vWorld;
varying vec2 vUv;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CLOUD_FRAG = /* glsl */ `
${NOISE_GLSL}
${SKY_GRADIENT_GLSL}
${FOG_GLSL}
uniform float uTime;
uniform float uOpacity;
uniform float uSeed;
varying vec3 vWorld;
varying vec2 vUv;
void main() {
  float ang = atan(vWorld.x, -vWorld.z);
  vec2 p = vec2(ang * 9.0 + uTime * 0.004 + uSeed, vUv.y * 2.2);
  float n = fbm2(p * vec2(1.0, 1.6));
  float shape = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y));
  float d = smoothstep(0.42, 0.75, n) * shape;
  if (d < 0.01) discard;
  vec3 V = normalize(vWorld - cameraPosition);
  float m = pow(max(dot(V, uMoonDir), 0.0), 4.0);
  vec3 col = mix(vec3(0.16, 0.15, 0.36), vec3(0.40, 0.40, 0.70), smoothstep(0.5, 0.9, n) * vUv.y);
  col += vec3(0.4, 0.45, 0.8) * m * 0.6;
  col = applyAtmosphere(col * uSkyBrightness, vWorld);
  gl_FragColor = vec4(col, d * uOpacity);
}
`;

export function createCloudBanks(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CloudBanks';
  const bands: [number, number, number, number][] = [
    // radius, bottom y, height, opacity
    [640, -162, 36, 0.55],
    [1350, -150, 90, 0.5],
    [2350, -20, 170, 0.45],
  ];
  bands.forEach(([r, y, h, op], i) => {
    const geo = new THREE.CylinderGeometry(r, r, h, 160, 1, true);
    geo.translate(0, h / 2, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...atmosphere, uOpacity: { value: op }, uSeed: { value: i * 17.3 } },
      vertexShader: CLOUD_VERT,
      fragmentShader: CLOUD_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    m.renderOrder = 2;
    group.add(m);
  });
  return group;
}
