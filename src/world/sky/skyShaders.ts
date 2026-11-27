import { NOISE_GLSL, SKY_GRADIENT_GLSL } from './glsl';

/** Dome vertex shader: centred on the camera, pushed to the far plane. */
export const DOME_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.999995, p.w);
}
`;

/* ------------------------------------------------------------------ */
/* Base layer: gradient, milky way, faint star dust                    */
/* ------------------------------------------------------------------ */
/** One-time bake of the milky way into an equatorial equirect texture (rgb = colour, a = core density). */
export const MW_BAKE_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export const MW_BAKE_FRAG = /* glsl */ `
${NOISE_GLSL}
uniform vec3 uGalPole;
uniform vec3 uGalCenter;
varying vec2 vUv;
void main() {
  float ra = vUv.x * 6.2831853;
  float dec = (vUv.y - 0.5) * 3.14159265;
  vec3 e = vec3(cos(dec) * cos(ra), cos(dec) * sin(ra), sin(dec));
  float b = dot(e, uGalPole);
  vec3 gy = cross(uGalPole, uGalCenter);
  float l = atan(dot(e, gy), dot(e, uGalCenter));
  float wobble = (fbm3(e * 2.0) - 0.5) * 0.2;
  float bb = b + wobble;
  float band = exp(-bb * bb / 0.06);
  float core = exp(-bb * bb / 0.012);
  float n1 = fbm3(e * 4.0 + 1.7);
  float n2 = fbm3(e * 12.0 + 7.3);
  float n3 = fbm3(e * 26.0 + 3.1);
  float clouds = smoothstep(0.32, 0.85, n1 * 0.65 + n2 * 0.4 + n3 * 0.15);
  float lanes = smoothstep(0.46, 0.72, fbm3(e * 7.0 + 13.0) * 0.8 + n3 * 0.25) * exp(-bb * bb / 0.005);
  float centre = 0.5 + 0.5 * pow(0.5 + 0.5 * cos(l), 2.0);
  float mw = (band * 0.32 + core * clouds * 1.25) * centre * (1.0 - lanes * 0.85);
  vec3 col = mix(vec3(0.30, 0.16, 0.62), vec3(0.66, 0.46, 0.95), clouds);
  col = mix(col, vec3(0.36, 0.52, 1.0), smoothstep(0.55, 0.9, n2) * 0.45);
  col = mix(col, vec3(0.85, 0.5, 0.85), smoothstep(0.6, 0.85, n3) * core * 0.35);
  gl_FragColor = vec4(col * mw, core * clouds * centre + band * 0.3);
}
`;

export const BASE_FRAG = /* glsl */ `
${NOISE_GLSL}
${SKY_GRADIENT_GLSL}
uniform mat3 uEqFromWorld;
uniform sampler2D uMilkyWayTex;
uniform float uMilkyWay;
uniform float uStarBrightness;
varying vec3 vDir;

void main() {
  vec3 d = normalize(vDir);
  vec3 col = skyGradient(d);
  vec3 e = uEqFromWorld * d;
  float ext = smoothstep(-0.03, 0.3, d.y);

  vec2 uv = vec2(fract(atan(e.y, e.x) / 6.2831853), asin(clamp(e.z, -1.0, 1.0)) / 3.14159265 + 0.5);
  vec4 mw = texture2D(uMilkyWayTex, uv);
  col += mw.rgb * uMilkyWay * ext * 0.5 * uStarBrightness;

  // Star dust: sub-pixel stars, denser inside the milky way.
  float h = hash13(floor(e * 640.0));
  float dens = 0.006 + 0.10 * mw.a;
  float dust = step(1.0 - dens, h) * pow(fract(h * 97.31), 2.0);
  col += vec3(0.75, 0.8, 1.0) * dust * 0.35 * ext * uStarBrightness;

  col += (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

/* ------------------------------------------------------------------ */
/* Stars as points (real catalogue + procedural field)                 */
/* ------------------------------------------------------------------ */
export const STAR_VERT = /* glsl */ `
attribute float aMag;
attribute vec3 aColor;
attribute float aPhase;
uniform mat3 uWorldFromEq;
uniform float uTime;
uniform float uPixelRatio;
uniform float uStarBrightness;
uniform vec3 uMoonDir;
uniform float uMoonSize;
varying vec3 vColor;
varying float vSpike;

void main() {
  vec3 w = uWorldFromEq * position;
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(w, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.999995, p.w);

  float alt = w.y;
  float flux = pow(10.0, -0.4 * (aMag - 1.5));
  // Scintillation: stronger near the horizon.
  float amp = mix(0.55, 0.18, smoothstep(0.0, 0.7, alt));
  float tw = 1.0 + amp * sin(uTime * (1.7 + aPhase * 4.0) + aPhase * 50.0) * sin(uTime * (0.9 + aPhase * 2.3) + aPhase * 17.0);
  float ext = smoothstep(-0.04, 0.22, alt);
  float moon = smoothstep(cos(uMoonSize * 1.08), cos(uMoonSize * 1.6), dot(w, uMoonDir));
  float bright = flux * tw * ext * moon * uStarBrightness;

  float size = clamp(2.2 + 4.5 * sqrt(flux), 2.2, 22.0);
  gl_PointSize = size * uPixelRatio;
  // Keep total energy roughly independent of sprite size.
  vColor = aColor * bright * (6.0 / (size * size)) * 4.2;
  vSpike = smoothstep(0.9, 4.0, flux);
  if (bright < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const STAR_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vSpike;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  float core = exp(-r2 * 14.0);
  float glow = exp(-r2 * 3.5) * 0.18;
  float spikes = vSpike * 0.5 * (exp(-abs(p.x) * 22.0) * exp(-p.y * p.y * 2.5) + exp(-abs(p.y) * 22.0) * exp(-p.x * p.x * 2.5));
  float a = core + glow + spikes;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor * a, 1.0);
}
`;

/* ------------------------------------------------------------------ */
/* Overlay: moon, aurora, meteors, comet, transit, clouds              */
/* ------------------------------------------------------------------ */
export const OVERLAY_FRAG = /* glsl */ `
${NOISE_GLSL}
${SKY_GRADIENT_GLSL}
uniform float uTime;
uniform float uMoonSize;
uniform float uEclipse;
uniform float uAuroraSpeed;
uniform float uCloud;
uniform vec2 uWind;
uniform vec3 uMetHead[4];
uniform vec3 uMetTail[4];
uniform float uMetBright[4];
uniform vec3 uCometDir;
uniform vec3 uCometTail;
uniform float uComet;
uniform vec2 uTransitPos;
uniform float uTransit;
varying vec3 vDir;

#ifndef AURORA_STEPS
#define AURORA_STEPS 40
#endif

vec3 auroraRamp(float f) {
  vec3 a = vec3(0.02, 1.00, 0.52);   // green-teal base
  vec3 b = vec3(0.02, 0.78, 0.85);   // teal
  vec3 c = vec3(0.42, 0.16, 1.00);   // violet
  vec3 d = vec3(0.90, 0.12, 0.78);   // magenta fringe
  vec3 col = mix(a, b, smoothstep(0.0, 0.25, f));
  col = mix(col, c, smoothstep(0.18, 0.45, f));
  return mix(col, d, smoothstep(0.5, 0.9, f));
}

float curtain(vec2 p, float t, float fi) {
  float x = p.x;
  // Base line of the hanging sheet, in the horizontal plane. It comes much
  // closer on the west (left) so the ribbon sweeps down from upper-left.
  float zc = -2.9 - 0.75 * x
    + 0.95 * sin(x * 0.55 + t * 0.035)
    + 0.35 * sin(x * 1.7 - t * 0.09 + 2.0)
    + 0.50 * (vnoise(vec2(x * 0.5, t * 0.025)) - 0.5);
  float dz = p.y - zc;
  float sheet = exp(-dz * dz * 24.0);
  // a fainter second curtain further north
  float zc2 = zc - 1.6 + 0.5 * sin(x * 1.1 + t * 0.05 + 1.0);
  float dz2 = p.y - zc2;
  sheet += 0.3 * exp(-dz2 * dz2 * 16.0);
  // Fine vertical rays drifting along the curtain.
  float u = x * 3.0 + fi * 0.25;
  float r1 = vnoise(vec2(u * 7.0 + t * 0.30, t * 0.10 + fi * 0.3));
  float r2 = vnoise(vec2(u * 23.0 - t * 0.7, 3.3));
  float rays = (0.15 + 0.85 * r1 * r1) * (0.55 + 0.45 * r2);
  float pulse = 0.6 + 0.4 * smoothstep(0.2, 0.8, vnoise(vec2(x * 0.3 - t * 0.04, 7.0)));
  return sheet * rays * pulse;
}

vec3 aurora(vec3 d, float dither) {
  if (d.y < 0.015 || uAurora < 0.002) return vec3(0.0);
  float t = uTime * uAuroraSpeed;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < AURORA_STEPS; i++) {
    float fi = (float(i) + dither) / float(AURORA_STEPS);
    float h = 0.7 + fi * 2.0;
    vec2 p = d.xz * (h / d.y);
    float f = curtain(p, t, fi);
    // bright lower edge, long soft fade upward
    float fall = exp(-fi * 3.4) * smoothstep(0.0, 0.04, fi);
    acc += auroraRamp(fi) * f * fall;
  }
  return acc * (10.0 / float(AURORA_STEPS)) * uAurora * smoothstep(0.015, 0.12, d.y);
}

// Moon disk (premultiplied rgb, alpha = coverage) plus halo (additive).
vec4 moon(vec3 d, out vec3 halo) {
  vec3 m = uMoonDir;
  vec3 mx = normalize(cross(m, vec3(0.0, 1.0, 0.0)));
  vec3 my = cross(mx, m);
  float sR = sin(uMoonSize);
  vec2 q = vec2(dot(d, mx), dot(d, my)) / sR;
  float r = length(q);
  float ang = acos(clamp(dot(d, m), -1.0, 1.0));

  // Halo: tight corona + soft wide glow.
  float hz = max(ang - uMoonSize, 0.0);
  float glow = 0.9 * exp(-hz / 0.008) + 0.28 * exp(-hz / 0.045) + 0.09 * exp(-hz / 0.16);
  halo = vec3(0.62, 0.70, 1.0) * glow * mix(1.0, 0.12, uEclipse);

  float aa = fwidth(r) * 1.5;
  float disk = 1.0 - smoothstep(1.0 - aa, 1.0, r);
  halo *= 1.0 - disk;
  if (disk <= 0.0) return vec4(0.0);

  float z = sqrt(max(1.0 - r * r, 0.0));
  vec3 sp = vec3(q, z);
  float maria = smoothstep(0.42, 0.6, fbm3(sp * 2.1 + 4.0));
  float craters = smoothstep(0.6, 0.78, fbm3(sp * 8.0 + 1.0)) * 0.22;
  float speck = smoothstep(0.7, 0.85, vnoise3(sp * 40.0)) * 0.08;
  float albedo = 1.0 - maria * 0.38 - craters - speck;
  float limb = mix(0.72, 1.0, pow(z, 0.4));
  // Kept below the tone-mapper's shoulder so the surface reads; the halo carries the glow.
  vec3 base = mix(vec3(0.62, 0.68, 0.95), vec3(1.05, 1.08, 1.2), albedo) * limb * 1.0;
  vec3 blood = vec3(0.55, 0.14, 0.08) * albedo * limb * 0.9;
  vec3 col = mix(base, blood, uEclipse);

  // Transit event: something vast, long and segmented crosses the disk.
  if (uTransit > 0.0) {
    vec2 o = q - uTransitPos;
    o = vec2(0.94 * o.x - 0.34 * o.y, 0.34 * o.x + 0.94 * o.y);
    float along = o.x / 1.6;
    float thick = 0.045 + 0.025 * sin(o.x * 7.0 + 1.3) + 0.03 * vnoise(vec2(o.x * 12.0, 2.0));
    thick *= smoothstep(1.0, 0.55, abs(along));
    float body = 1.0 - smoothstep(thick - 0.008, thick + 0.008, abs(o.y));
    float seams = smoothstep(0.86, 0.9, fract(o.x * 5.0)) * step(thick * 0.45, abs(o.y));
    body *= 1.0 - seams;
    float spine = (1.0 - smoothstep(0.0, 0.004, abs(o.y))) * step(0.93, fract(o.x * 11.0 + 0.3)) * step(abs(along), 0.8);
    col = mix(col, vec3(0.015, 0.015, 0.04), body * uTransit);
    col += vec3(0.35, 1.0, 0.8) * spine * uTransit * 1.6;
  }
  return vec4(col * disk, disk);
}

vec3 meteors(vec3 d) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    float br = uMetBright[i];
    if (br <= 0.0) continue;
    vec3 a = uMetTail[i], b = uMetHead[i];
    vec3 ab = b - a;
    float s = clamp(dot(d - a, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
    float dist = length(d - (a + ab * s));
    float w = 0.0011 + 0.0009 * s;
    float core = exp(-dist * dist / (w * w));
    acc += mix(vec3(0.55, 0.85, 1.0), vec3(1.0, 0.95, 0.85), s) * core * s * s * br * 3.0;
  }
  return acc;
}

vec3 comet(vec3 d) {
  if (uComet <= 0.0) return vec3(0.0);
  vec3 v = d - uCometDir;
  float along = dot(v, uCometTail);
  float perp = length(v - along * uCometTail);
  float head = exp(-dot(v, v) / 0.00002) * 4.0 + exp(-dot(v, v) / 0.0004) * 0.6;
  float tail = 0.0;
  if (along > 0.0) {
    float w = 0.004 + along * 0.18;
    float n = 0.75 + 0.25 * vnoise(vec2(along * 40.0 - uTime * 0.3, perp * 300.0));
    tail = exp(-perp * perp / (w * w)) * exp(-along / 0.14) * n;
  }
  return (vec3(0.75, 0.95, 1.0) * head + vec3(0.45, 0.75, 1.0) * tail * 0.9) * uComet;
}

vec4 clouds(vec3 d) {
  if (d.y < -0.02) return vec4(0.0);
  vec2 p = d.xz / (d.y + 0.10) * 0.9 + uWind * uTime;
  float n = fbm2(p * 0.6);
  float thr = mix(0.70, 0.28, uCloud);
  float dens = smoothstep(thr, thr + 0.28, n);
  // In clear weather only thin wisps near the horizon survive.
  dens *= smoothstep(-0.01, 0.06, d.y) * mix(1.0 - smoothstep(0.08, 0.35, d.y), 1.0, uCloud);
  float m = pow(max(dot(d, uMoonDir), 0.0), 8.0);
  vec3 c = mix(vec3(0.09, 0.09, 0.22), vec3(0.24, 0.23, 0.46), smoothstep(0.3, 0.9, n));
  c += vec3(0.45, 0.5, 0.8) * m * 0.45;
  c *= uSkyBrightness;
  float a = dens * 0.88;
  return vec4(c * a, a);
}

void main() {
  vec3 d = normalize(vDir);
  float dither = hash12(gl_FragCoord.xy + fract(uTime) * 37.0);
  vec3 halo;
  vec4 mdisk = moon(d, halo);
  vec3 add = halo + aurora(d, dither) + meteors(d) + comet(d);
  vec4 layer = vec4(mdisk.rgb * (1.0 - 0.0) + add, mdisk.a);
  vec4 cl = clouds(d);
  vec3 rgb = cl.rgb + layer.rgb * (1.0 - cl.a);
  float a = cl.a + layer.a * (1.0 - cl.a);
  gl_FragColor = vec4(rgb, a);
}
`;
