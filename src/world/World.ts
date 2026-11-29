import * as THREE from 'three';
import { Sky } from './sky/Sky';
import { atmosphere } from './atmosphere';
import { createTerrain } from './landscape/Terrain';
import { createTrees } from './landscape/Trees';
import { createCloudBanks, createLake, createTownLights } from './landscape/Valley';
import { Station } from './Station';
import { settings, type Quality } from '../settings/settings';
import { createSnow } from './snow';

/** Height of the observatory room floor above the summit (it is the station's upper floor). */
export const STATION_Y = 6;

/** Everything outside (sky + landscape) and, for now, the placeholder window. */
export class World {
  readonly sky: Sky;
  readonly pixelRatio = { value: 1 };
  private quality: Quality;
  private landscape = new THREE.Group();
  private snow = createSnow();
  /** Room-space group: everything inside the observatory, offset to STATION_Y. */
  readonly station = new THREE.Group();
  readonly moonLight: THREE.DirectionalLight;
  readonly stationModel = new Station();
  /** Resolves when the station model has loaded. */
  readonly ready: Promise<void>;

  constructor(readonly scene: THREE.Scene, opts: { onProgress?: (p: number) => void } = {}) {
    this.quality = settings.get().quality;
    this.sky = new Sky(this.quality);
    scene.add(this.sky.group);

    this.buildLandscape();
    scene.add(this.landscape);
    this.snow.position.y = STATION_Y;
    scene.add(this.snow);

    this.station.name = 'Station';
    this.station.position.y = STATION_Y;
    scene.add(this.station);

    // Cool moonlight through the window; casts the mullion shadows across the room.
    this.moonLight = new THREE.DirectionalLight('#8fa6e8', 1.6);
    this.moonLight.position.copy(atmosphere.uMoonDir.value).multiplyScalar(12).add(new THREE.Vector3(0, STATION_Y, 0));
    this.moonLight.target.position.set(0, STATION_Y, 0);
    this.moonLight.castShadow = true;
    this.moonLight.shadow.mapSize.set(2048, 2048);
    this.moonLight.shadow.autoUpdate = false;
    const sc = this.moonLight.shadow.camera;
    sc.left = -4; sc.right = 4; sc.top = 4; sc.bottom = -4; sc.near = 1; sc.far = 30;
    this.moonLight.shadow.bias = -0.0008;
    scene.add(this.moonLight, this.moonLight.target);
    scene.add(new THREE.HemisphereLight('#5a4c9c', '#2a1a2a', 1.0));

    const url = `${import.meta.env.BASE_URL}models/station.glb`;
    this.ready = this.stationModel.load(url, opts.onProgress).then(() => {
      this.station.add(this.stationModel.root);
    });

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
        if (m.material instanceof THREE.ShaderMaterial) {
          const atlas = m.material.uniforms.uMap?.value;
          if (atlas instanceof THREE.Texture) atlas.dispose();
          m.material.dispose();
        }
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
    this.snow.material.uniforms.pixelRatio.value = pr;
    this.sky.setPixelRatio(pr);
  }

  setWeather(clouds: number, snow: number) {
    this.sky.setCloudCover(clouds);
    this.snow.material.uniforms.amount.value = snow;
    this.snow.visible = snow > 0;
  }

  update(dt: number, t: number) {
    atmosphere.uTime.value = t;
    this.snow.material.uniforms.time.value = t;
    this.sky.update(dt, t);
    this.stationModel.update(t);
  }
}
