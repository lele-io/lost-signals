import * as THREE from 'three';
import { Sky } from './sky/Sky';
import { atmosphere } from './atmosphere';
import { createTerrain } from './landscape/Terrain';
import { createTrees } from './landscape/Trees';
import { createCloudBanks, createLake, createTownLights } from './landscape/Valley';
import { createWindowPlaceholder } from './WindowPlaceholder';
import { settings, type Quality } from '../settings/settings';

/** Height of the observatory room floor above the summit (it is the station's upper floor). */
export const STATION_Y = 6;

/** Everything outside (sky + landscape) and, for now, the placeholder window. */
export class World {
  readonly sky: Sky;
  readonly pixelRatio = { value: 1 };
  private quality: Quality;
  private landscape = new THREE.Group();
  /** Room-space group: everything inside the observatory, offset to STATION_Y. */
  readonly station = new THREE.Group();
  readonly moonLight: THREE.DirectionalLight;
  readonly lamp: THREE.PointLight;

  constructor(readonly scene: THREE.Scene, opts: { wall?: boolean } = {}) {
    this.quality = settings.get().quality;
    this.sky = new Sky(this.quality);
    scene.add(this.sky.group);

    this.buildLandscape();
    scene.add(this.landscape);

    this.station.name = 'Station';
    this.station.position.y = STATION_Y;
    scene.add(this.station);
    if (opts.wall !== false) this.station.add(createWindowPlaceholder());

    // Cool moonlight through the window.
    this.moonLight = new THREE.DirectionalLight('#8fa6e8', 1.1);
    this.moonLight.position.copy(atmosphere.uMoonDir.value).multiplyScalar(10);
    this.moonLight.target.position.set(0, 0, 0);
    scene.add(this.moonLight, this.moonLight.target);

    // Warm desk lamp (key light), behind and left of the viewer.
    this.lamp = new THREE.PointLight('#FFB066', 7, 10, 1.6);
    this.lamp.position.set(-1.1, 1.75, 0.2);
    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.set(1024, 1024);
    this.lamp.shadow.bias = -0.002;
    this.station.add(this.lamp);
    scene.add(new THREE.HemisphereLight('#3C3489', '#141826', 0.45));

    settings.subscribe((s) => {
      if (s.quality !== this.quality) {
        this.quality = s.quality;
        this.sky.setQuality(s.quality);
        this.buildLandscape();
      }
    });
  }

  private buildLandscape() {
    this.landscape.children.slice().forEach((c) => {
      this.landscape.remove(c);
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
      });
    });
    this.landscape.add(
      createTerrain(this.quality),
      createTrees(this.quality),
      createLake(),
      createTownLights(this.pixelRatio),
      createCloudBanks(),
    );
  }

  setPixelRatio(pr: number) {
    this.pixelRatio.value = pr;
    this.sky.setPixelRatio(pr);
  }

  update(dt: number, t: number) {
    atmosphere.uTime.value = t;
    this.sky.update(dt, t);
    // the lamp breathes very slightly, like a warm filament
    this.lamp.intensity = 7 + Math.sin(t * 2.3) * 0.06 + Math.sin(t * 7.1) * 0.04;
  }
}
