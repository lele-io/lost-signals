import type * as THREE from 'three';
import { Station } from '../world/Station';

export type ConsoleVariant = 'a' | 'b';

const cache = new Map<ConsoleVariant, Promise<THREE.Object3D>>();

/**
 * Load (once) a rigged console model: public/models/console-<variant>.glb, built by
 * tools/blender/rig_console_variants.py. Both share part names and world placement,
 * so either can be dropped into the station and bound by Console3D.
 */
export function loadConsole(station: Station, variant: ConsoleVariant): Promise<THREE.Object3D> {
  let p = cache.get(variant);
  if (!p) {
    p = Station.gltf(`${import.meta.env.BASE_URL}models/console-${variant}.glb`).then((gltf) => {
      const root = gltf.scene;
      root.name = `Console_${variant.toUpperCase()}`;
      station.prepare(root, ['Console_Body']);
      return root;
    });
    cache.set(variant, p);
  }
  return p;
}
