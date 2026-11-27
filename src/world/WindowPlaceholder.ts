import * as THREE from 'three';
import { mulberry32 } from '../util/random';

/**
 * Milestone 2 placeholder: an arched, mullioned window in a wooden wall.
 * Replaced by the Blender-built room in milestone 3. Built from beveled
 * extrusions with a painted plank texture, not raw primitives.
 */

const W = 3.4;          // opening width
const SILL = 0.82;      // opening bottom (world y)
const SPRING = 2.35;    // where the arch starts
const R = W / 2;        // arch radius
const WALL_Z = -2.1;

function archShape(width: number, sill: number, spring: number, inset = 0): THREE.Shape {
  const r = width / 2 - inset;
  const s = new THREE.Shape();
  s.moveTo(-r, sill + inset);
  s.lineTo(r, sill + inset);
  s.lineTo(r, spring);
  s.absarc(0, spring, r, 0, Math.PI, false);
  s.lineTo(-r, sill + inset);
  return s;
}

function plankTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;
  const rnd = mulberry32(5);
  const planks = 8;
  for (let i = 0; i < planks; i++) {
    const x = (i / planks) * 512;
    const base = 0.75 + rnd() * 0.35;
    g.fillStyle = `rgb(${Math.round(150 * base)}, ${Math.round(98 * base)}, ${Math.round(62 * base)})`;
    g.fillRect(x, 0, 512 / planks, 512);
    // brushy grain
    for (let k = 0; k < 40; k++) {
      g.strokeStyle = `rgba(${rnd() < 0.5 ? '40,22,20' : '150,100,70'}, ${0.08 + rnd() * 0.12})`;
      g.lineWidth = 1 + rnd() * 2.5;
      const gx = x + rnd() * (512 / planks);
      g.beginPath();
      g.moveTo(gx, 0);
      g.bezierCurveTo(gx + (rnd() - 0.5) * 10, 170, gx + (rnd() - 0.5) * 10, 340, gx + (rnd() - 0.5) * 8, 512);
      g.stroke();
    }
    // knots
    if (rnd() < 0.6) {
      g.fillStyle = 'rgba(35,20,18,0.5)';
      g.beginPath();
      g.ellipse(x + 20 + rnd() * 20, rnd() * 512, 3 + rnd() * 3, 7 + rnd() * 5, 0, 0, Math.PI * 2);
      g.fill();
    }
    // seam shadow
    g.fillStyle = 'rgba(15,8,10,0.85)';
    g.fillRect(x, 0, 3, 512);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

export function toonRamp(steps = [0.32, 0.62, 1.0]): THREE.DataTexture {
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((s, i) => data.set([s * 255, s * 255, s * 255, 255], i * 4));
  const t = new THREE.DataTexture(data, steps.length, 1);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

export function createWindowPlaceholder(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'WindowPlaceholder';
  const ramp = toonRamp();
  const planks = plankTexture();

  // Wall with an arched hole.
  const wallShape = new THREE.Shape();
  wallShape.moveTo(-6, -1);
  wallShape.lineTo(6, -1);
  wallShape.lineTo(6, 6);
  wallShape.lineTo(-6, 6);
  wallShape.lineTo(-6, -1);
  wallShape.holes.push(archShape(W + 0.02, SILL - 0.01, SPRING));
  const wallGeo = new THREE.ShapeGeometry(wallShape, 48);
  const uv = wallGeo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.28, uv.getY(i) * 0.28);
  planks.repeat.set(1, 1);
  const wallMat = new THREE.MeshToonMaterial({ map: planks, gradientMap: ramp, color: '#9c7a6c' });
  const wall = new THREE.Mesh(wallGeo, wallMat);
  wall.position.z = WALL_Z;
  wall.receiveShadow = true;
  group.add(wall);

  // Frame: arch ring with depth and bevels.
  const frameMat = new THREE.MeshToonMaterial({ gradientMap: ramp, color: '#5e3c2c' });
  const outer = archShape(W + 0.36, SILL - 0.18, SPRING);
  outer.holes.push(archShape(W, SILL, SPRING));
  const frameGeo = new THREE.ExtrudeGeometry(outer, {
    depth: 0.22, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 3, curveSegments: 64,
  });
  const frame = new THREE.Mesh(frameGeo, frameMat);
  frame.position.z = WALL_Z - 0.12;
  frame.castShadow = true;
  group.add(frame);

  // Mullions (dark iron), beveled rounded bars clipped to the arch.
  const ironMat = new THREE.MeshToonMaterial({ color: '#2a2433', gradientMap: ramp });
  const bar = (x0: number, y0: number, x1: number, y1: number, t = 0.045) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const s = new THREE.Shape();
    s.moveTo(-t / 2, 0);
    s.lineTo(t / 2, 0);
    s.lineTo(t / 2, len);
    s.lineTo(-t / 2, len);
    s.lineTo(-t / 2, 0);
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 0.06, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 2,
    });
    const m = new THREE.Mesh(geo, ironMat);
    m.position.set(x0, y0, WALL_Z - 0.02);
    m.rotation.z = -Math.atan2(x1 - x0, y1 - y0);
    m.castShadow = true;
    group.add(m);
  };
  const archTop = (x: number) => SPRING + Math.sqrt(Math.max(R * R - x * x, 0));
  for (const x of [-1.15, -0.4, 0.4, 1.15]) bar(x, SILL, x, archTop(x) - 0.01);
  for (const y of [1.6, 2.35]) {
    const half = y > SPRING ? Math.sqrt(R * R - (y - SPRING) ** 2) : R;
    bar(-half, y, half, y);
  }
  // inner arch ring
  const ring = archShape(W - 0.55, SILL, SPRING, 0);
  const ringHole = archShape(W - 0.65, SILL, SPRING, 0);
  ring.holes.push(ringHole);
  const ringGeo = new THREE.ExtrudeGeometry(ring, { depth: 0.05, bevelEnabled: false, curveSegments: 64 });
  const ringMesh = new THREE.Mesh(ringGeo, ironMat);
  ringMesh.position.z = WALL_Z - 0.01;
  // only the curved part matters; hide the straight sides below the spring line
  ringMesh.scale.y = 1;
  group.add(ringMesh);

  // Sill board.
  const sillShape = new THREE.Shape();
  sillShape.moveTo(-W / 2 - 0.35, 0);
  sillShape.lineTo(W / 2 + 0.35, 0);
  sillShape.lineTo(W / 2 + 0.35, 0.07);
  sillShape.lineTo(-W / 2 - 0.35, 0.07);
  const sillGeo = new THREE.ExtrudeGeometry(sillShape, {
    depth: 0.42, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 3,
  });
  const sill = new THREE.Mesh(sillGeo, frameMat);
  sill.position.set(0, SILL - 0.08, WALL_Z - 0.15);
  sill.receiveShadow = true;
  sill.castShadow = true;
  group.add(sill);

  return group;
}
