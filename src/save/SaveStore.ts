/**
 * Versioned save slots in localStorage (every access wrapped in try/catch so the game
 * still runs with storage blocked). Three slots plus a pointer to the last one used.
 *
 * SAVE SCHEMA v1 — frozen after milestone 6: changing it needs the owner's approval
 * (docs/GAME_SPEC.md §12). Add new optional fields with defaults in `migrate()` instead.
 */

export const SAVE_VERSION = 1;
export const SLOT_COUNT = 3;
const KEY = (slot: number) => `lost-signals:slot:${slot}`;
const LAST = 'lost-signals:last-slot';

export interface LogEntry {
  id: string;              // signal id
  sender: string;          // sender key from src/data/senders.json ('unknown' until identified)
  kind: string;            // morse | cipher | pattern | coords | image
  freq: number;            // MHz
  receivedAt: string;      // ISO time it was locked
  decodedAt?: string;      // ISO time it was fully decoded
  transcript: string;      // decoded text so far (partial decodes keep what the player typed)
  complete: boolean;
  hintsUsed: number;
  located?: boolean;       // plotted on the star map + confirmed with the dish
}

export interface SaveData {
  version: 1;
  slot: number;
  createdAt: string;
  updatedAt: string;
  playSeconds: number;
  radio: {
    coarse: number;
    fineKhz: number;
    gain: number;
    filterLo: number;
    filterHi: number;
    switches: Record<string, boolean>;
  };
  /** decoded and partially decoded messages, newest last */
  log: LogEntry[];
  /** ids of signals whose story beats have been delivered (prevents repeats) */
  seen: string[];
  /** star map: source ids located on the map; ids confirmed with the dish */
  stars: { plotted: string[]; confirmed: string[] };
  dish: { az: number; el: number };
  /** currency + story flags (milestones 10/11) */
  progress: { parts: number; flags: Record<string, boolean>; upgrades: Record<string, number> };
  /** notebook page the player last had open */
  notebookPage: number;
}

export function freshSave(slot: number): SaveData {
  const now = new Date().toISOString();
  return {
    version: SAVE_VERSION,
    slot,
    createdAt: now,
    updatedAt: now,
    playSeconds: 0,
    radio: { coarse: 7.0, fineKhz: 0, gain: 0.5, filterLo: 0.15, filterHi: 0.75, switches: {} },
    log: [],
    seen: [],
    stars: { plotted: [], confirmed: [] },
    dish: { az: 0, el: 30 },
    progress: { parts: 0, flags: {}, upgrades: {} },
    notebookPage: 0,
  };
}

/** Fill gaps in an older or partial save with defaults. */
export function migrate(raw: unknown, slot: number): SaveData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<SaveData>;
  if (typeof r.version !== 'number' || r.version > SAVE_VERSION) return null;
  const base = freshSave(slot);
  return {
    ...base,
    ...r,
    version: SAVE_VERSION,
    slot,
    radio: { ...base.radio, ...(r.radio ?? {}) },
    stars: { ...base.stars, ...(r.stars ?? {}) },
    dish: { ...base.dish, ...(r.dish ?? {}) },
    progress: { ...base.progress, ...(r.progress ?? {}) },
    log: Array.isArray(r.log) ? r.log : [],
    seen: Array.isArray(r.seen) ? r.seen : [],
  };
}

export const saves = {
  read(slot: number): SaveData | null {
    try {
      const t = localStorage.getItem(KEY(slot));
      return t ? migrate(JSON.parse(t), slot) : null;
    } catch {
      return null;
    }
  },
  write(data: SaveData): boolean {
    if (data.slot < 1) return true; // slot 0 is the tutorial: never stored
    data.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(KEY(data.slot), JSON.stringify(data));
      localStorage.setItem(LAST, String(data.slot));
      return true;
    } catch {
      return false;
    }
  },
  remove(slot: number) {
    try {
      localStorage.removeItem(KEY(slot));
    } catch {
      /* ignore */
    }
  },
  lastSlot(): number | null {
    try {
      const v = Number(localStorage.getItem(LAST));
      return v >= 1 && v <= SLOT_COUNT && this.read(v) ? v : null;
    } catch {
      return null;
    }
  },
  all(): (SaveData | null)[] {
    return Array.from({ length: SLOT_COUNT }, (_, i) => this.read(i + 1));
  },
  /** Download a save as a .json file. */
  exportFile(data: SaveData) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `lost-signals-slot${data.slot}-${data.updatedAt.slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  /** Ask for a .json file and parse it into the given slot (not written yet). */
  importFile(slot: number): Promise<SaveData | null> {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/json,.json';
      input.onchange = async () => {
        const f = input.files?.[0];
        if (!f) return resolve(null);
        try {
          resolve(migrate(JSON.parse(await f.text()), slot));
        } catch {
          resolve(null);
        }
      };
      input.click();
    });
  },
};

export function describeSave(s: SaveData): string {
  const mins = Math.round(s.playSeconds / 60);
  const decoded = s.log.filter((l) => l.complete).length;
  const when = new Date(s.updatedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return `${decoded} decoded · ${mins} min · ${when}`;
}
