import * as THREE from 'three';

/**
 * Milestone 1 pipeline test. Not game art; it only checks that the renderer,
 * HDR emissive bloom, ACES tone mapping, vignette, grain, the toon gradient
 * map and shadows all work. Milestone 2 replaces it with the sky dome and window.
 */
export function createPipelineTestScene(scene: THREE.Scene) {
  // Night gradient backdrop (#0B1230 -> #3C3489) on a large inward sphere.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(500, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color('#0B1230') },
        horizon: { value: new THREE.Color('#3C3489') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top; uniform vec3 horizon;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y * 1.4 + 0.15, 0.0, 1.0);
          gl_FragColor = vec4(mix(horizon, top, pow(h, 0.7)), 1.0);
        }`,
    }),
  );
  scene.add(sky);
  scene.fog = new THREE.FogExp2('#141826', 0.035);

  // 3-step toon ramp shared by props (the real toon shader comes in milestone 3).
  const ramp = new THREE.DataTexture(new Uint8Array([40, 40, 40, 255, 140, 140, 140, 255, 255, 255, 255, 255]), 3, 1);
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
  ramp.needsUpdate = true;

  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(4, 64),
    new THREE.MeshToonMaterial({ color: '#2A2233', gradientMap: ramp }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const orb = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.45, 5),
    new THREE.MeshToonMaterial({ color: '#FAC775', gradientMap: ramp }),
  );
  orb.position.set(-0.7, 0.9, 0);
  orb.castShadow = true;
  scene.add(orb);

  // HDR emissive ring: color * intensity > 1 so it crosses the bloom threshold.
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.035, 24, 128),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#5DCAA5').multiplyScalar(4) }),
  );
  ring.position.set(0.75, 1.0, 0);
  scene.add(ring);

  // Warm "lamp" key + cool moon fill.
  const lamp = new THREE.PointLight('#EF9F27', 6, 8, 1.6);
  lamp.position.set(-1.6, 2.2, 1.2);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024);
  lamp.shadow.radius = 4;
  scene.add(lamp);

  const moon = new THREE.DirectionalLight('#85B7EB', 0.9);
  moon.position.set(3, 4, -2);
  scene.add(moon);
  scene.add(new THREE.HemisphereLight('#3C3489', '#141826', 0.35));

  return {
    update(_dt: number, t: number) {
      ring.rotation.y = t * 0.6;
      ring.rotation.x = Math.sin(t * 0.4) * 0.3;
      orb.position.y = 0.9 + Math.sin(t * 0.8) * 0.05;
    },
  };
}
