import type * as THREE from 'three';
import { Station } from '../world/Station';

/**
 * Load the rigged radio console: public/models/console-a.glb, built by
 * tools/blender/rig_console_variants.py (parts share names with Console3D's bindings).
 */
export function loadConsole(station: Station, progress?: (ratio: number) => void): Promise<THREE.Object3D> {
  return Station.gltf(`${import.meta.env.BASE_URL}models/console-a.glb`, progress).then((gltf) => {
    const root = gltf.scene;
    root.name = 'Console';
    station.prepare(root, []);
    return root;
  });
}
