import * as THREE from 'three';

/**
 * A sagging string of warm bulbs along the ring beam (skipping the window),
 * with a few soft point lights so the back of the room reads warm, not black.
 * Room-local coordinates (game axes: -Z is north / the window).
 */
export function createFairyLights(radius = 2.55, height = 3.35): { group: THREE.Group; update: (t: number) => void } {
  const group = new THREE.Group();
  group.name = 'FairyLights';
  const windowHalf = 0.8; // radians of arc kept clear around north
  const start = -Math.PI / 2 - Math.PI + windowHalf; // angle measured from +X
  const pts: THREE.Vector3[] = [];
  const spans = 7;
  const span = (2 * Math.PI - 2 * windowHalf) / spans;
  const perSpan = 9;
  for (let s = 0; s < spans; s++) {
    for (let i = 0; i <= perSpan; i++) {
      if (s > 0 && i === 0) continue;
      const u = i / perSpan;
      const a = start + (s + u) * span;
      const sag = Math.sin(Math.PI * u) * 0.22;
      pts.push(new THREE.Vector3(Math.cos(a) * radius, height - sag, Math.sin(a) * radius));
    }
  }
  // wire
  const wire = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color: '#1b1418' }),
  );
  group.add(wire);

  // bulbs (skip the hook points)
  const bulbPos = pts.filter((_, i) => i % perSpan !== 0);
  const geo = new THREE.SphereGeometry(0.022, 10, 8);
  const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
  const bulbs = new THREE.InstancedMesh(geo, mat, bulbPos.length);
  const m = new THREE.Matrix4();
  const base = new THREE.Color('#ffc277').multiplyScalar(4.5);
  bulbPos.forEach((p, i) => {
    m.makeTranslation(p.x, p.y - 0.03, p.z);
    bulbs.setMatrixAt(i, m);
    bulbs.setColorAt(i, base);
  });
  group.add(bulbs);

  // three soft warm fills spread around the back of the room
  const lights: THREE.PointLight[] = [];
  for (const a of [Math.PI * 0.15, Math.PI * 0.5, Math.PI * 0.85]) {
    const l = new THREE.PointLight('#ffb36b', 0.9, 5, 1.2);
    l.position.set(Math.cos(a) * radius * 0.85, height - 0.25, Math.sin(a) * radius * 0.85);
    lights.push(l);
    group.add(l);
  }

  const c = new THREE.Color();
  return {
    group,
    update(t: number) {
      // gentle, slightly uneven twinkle like old filament bulbs
      for (let i = 0; i < bulbPos.length; i++) {
        const k = 0.82 + 0.18 * Math.sin(t * (0.7 + (i % 5) * 0.13) + i * 1.7);
        c.copy(base).multiplyScalar(k);
        bulbs.setColorAt(i, c);
      }
      bulbs.instanceColor!.needsUpdate = true;
    },
  };
}
