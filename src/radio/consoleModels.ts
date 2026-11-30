import type * as THREE from 'three';
import { Station } from '../world/Station';

export type ConsoleVariant = 'a' | 'b';

const cache = new Map<ConsoleVariant, Promise<THREE.Object3D>>();

/**
 * Load (once) a rigged radio console: public/models/console-<variant>.glb, built by
 * tools/blender/rig_console_variants.py. Both share part names and desk placement,
 * so either can be bound by Console3D and swapped at runtime (Settings → Radio console).
 */
export function loadConsole(station: Station, variant: ConsoleVariant, progress?: (ratio: number) => void): Promise<THREE.Object3D> {
  let p = cache.get(variant);
  if (!p) {
    p = Station.gltf(`${import.meta.env.BASE_URL}models/console-${variant}.glb`, progress).then((gltf) => {
      const root = gltf.scene;
      root.name = `Console_${variant.toUpperCase()}`;
      station.prepare(root, []);
      return root;
    });
    p.catch(() => cache.delete(variant));
    cache.set(variant, p);
  }
  return p;
}
