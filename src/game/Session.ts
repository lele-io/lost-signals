import type { World } from '../world/World';
import type { CameraRig } from '../core/CameraRig';
import type { Hud } from '../ui/Hud';
import type { NotebookReader } from '../ui/NotebookReader';
import type { Interaction } from '../core/Interaction';
import type { Console3D } from '../radio/Console3D';
import type { SwitchId } from '../radio/RadioState';
import { saves, type SaveData } from '../save/SaveStore';

export interface SessionDeps {
  world: World;
  rig: CameraRig;
  hud: Hud;
  book: NotebookReader;
  interaction: Interaction;
  console: Console3D;
  ui: HTMLElement;
  goSeated: () => void;
}

/**
 * One loaded save slot in play: owns the save data, keeps the receiver in sync with
 * it, and runs the night's signals, decoding, log, star map and dish (milestones 5-8).
 */
export class Session {
  overlayOpen = false;
  private saveTimer = 0;

  constructor(readonly data: SaveData, protected deps: SessionDeps) {}

  /** Restore knob / slider / switch positions from the save. */
  applyToRadio() {
    const r = this.deps.console.radio;
    const s = this.data.radio;
    r.coarse = s.coarse;
    r.fineKhz = s.fineKhz;
    r.gain = s.gain;
    r.filterLo = s.filterLo;
    r.filterHi = s.filterHi;
    for (const [k, v] of Object.entries(s.switches)) r.switches[k as SwitchId] = v;
  }

  private captureRadio() {
    const r = this.deps.console.radio;
    this.data.radio = {
      coarse: r.coarse,
      fineKhz: r.fineKhz,
      gain: r.gain,
      filterLo: r.filterLo,
      filterHi: r.filterHi,
      switches: { ...r.switches },
    };
  }

  save(): boolean {
    this.captureRadio();
    return saves.write(this.data);
  }

  /** Context prompt for the HUD while seated (null = default prompt). */
  prompt(): string | null {
    return null;
  }

  openStarMap() {
    this.deps.hud.toast('The star map comes online soon.');
  }

  update(dt: number, _t: number) {
    this.data.playSeconds += dt;
    this.saveTimer += dt;
  }

  dispose() {}
}
