/* Shared GLSL chunks for the sky and every outdoor material. */

export const NOISE_GLSL = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x),
             mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}
float vnoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(hash13(i), hash13(i + vec3(1,0,0)), u.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), u.x), u.y);
  float b = mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), u.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), u.x), u.y);
  return mix(a, b, u.z);
}
float fbm2(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s / 0.96875;
}
float fbm3(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * vnoise3(p); p = p * 2.02 + vec3(11.3, 5.7, 3.1); a *= 0.5; }
  return s / 0.96875;
}
`;

/**
 * Sky colour for a world direction. Used by the dome AND by distance fog on
 * terrain/trees/water so far geometry dissolves into exactly the sky behind it.
 */
export const SKY_GRADIENT_GLSL = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uHorizonGlow;
uniform vec3 uMoonDir;
uniform vec3 uMoonGlowColor;
uniform float uSkyBrightness;
uniform float uAurora;
uniform vec3 uAuroraTint;

vec3 skyGradient(vec3 d) {
  float y = d.y;
  vec3 c = mix(uHorizon, uZenith, pow(smoothstep(-0.05, 0.75, y), 0.75));
  c += uHorizonGlow * exp(-abs(y - 0.02) * 10.0);
  // broad moon glow: haze lit by the moon
  float m = max(dot(d, uMoonDir), 0.0);
  c += uMoonGlowColor * (pow(m, 10.0) * 0.30 + pow(m, 60.0) * 0.35);
  // the aurora faintly lights the lower northern sky
  c += uAuroraTint * uAurora * 0.10 * exp(-abs(y - 0.12) * 5.0) * smoothstep(0.2, -0.9, d.z);
  return c * uSkyBrightness;
}
`;

/** Atmospheric perspective + valley mist. Needs SKY_GRADIENT_GLSL. */
export const FOG_GLSL = /* glsl */ `
uniform float uFogDensity;
uniform float uMistHeight;
uniform vec3 uMistColor;

vec3 applyAtmosphere(vec3 col, vec3 worldPos) {
  vec3 v = worldPos - cameraPosition;
  float dist = length(v);
  vec3 dir = v / dist;
  float f = 1.0 - exp(-dist * uFogDensity);
  vec3 fogCol = skyGradient(dir);
  col = mix(col, fogCol, f);
  // low valley mist: thicker the lower and further it is
  float mist = exp(-max(worldPos.y - uMistHeight, 0.0) / 45.0) * (1.0 - exp(-dist * 0.0045));
  col = mix(col, uMistColor * uSkyBrightness, clamp(mist, 0.0, 0.92));
  return col;
}
`;
