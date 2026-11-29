import * as THREE from 'three';

/**
 * Curved-CRT look for any canvas: barrel distortion, scanlines, phosphor bloom
 * (output > 1 so the post bloom catches it), vignette and a faint glass sheen.
 */
export function crtMaterial(map: THREE.Texture, tint = new THREE.Color('#5DCAA5')): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uTint: { value: tint },
      uTime: { value: 0 },
      uPower: { value: 1 },
      uBright: { value: 1.6 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform vec3 uTint; uniform float uTime; uniform float uPower; uniform float uBright;
      varying vec2 vUv;
      vec2 barrel(vec2 uv) {
        vec2 c = uv * 2.0 - 1.0;
        c *= 1.0 + 0.09 * dot(c, c);
        return c * 0.5 + 0.5;
      }
      void main() {
        vec2 uv = barrel(vUv);
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { gl_FragColor = vec4(0.008, 0.012, 0.01, 1.0); return; }
        vec3 c = texture2D(uMap, uv).rgb;
        // cheap phosphor glow: a few taps around the pixel
        vec2 px = vec2(1.0 / 512.0, 1.0 / 320.0) * 1.6;
        vec3 glow = texture2D(uMap, uv + vec2(px.x, 0)).rgb + texture2D(uMap, uv - vec2(px.x, 0)).rgb
                  + texture2D(uMap, uv + vec2(0, px.y)).rgb + texture2D(uMap, uv - vec2(0, px.y)).rgb;
        c = c + glow * 0.18;
        float scan = 0.78 + 0.22 * sin(uv.y * 320.0 * 3.14159);
        float flick = 0.97 + 0.03 * sin(uTime * 60.0);
        vec2 d = vUv - 0.5;
        float vig = smoothstep(0.75, 0.25, length(d * vec2(1.0, 1.25)));
        vec3 col = c * scan * flick * vig * uBright * uPower;
        // dark glass with a faint sheen even when off
        col += vec3(0.02, 0.035, 0.03) + vec3(0.05, 0.06, 0.07) * smoothstep(0.45, 0.0, length(d - vec2(-0.22, 0.25)));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

export function makeScreenCanvas(w = 512, h = 320) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false; // screen planes carry glTF (top-left origin) UVs
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return { canvas, ctx: canvas.getContext('2d')!, tex };
}
