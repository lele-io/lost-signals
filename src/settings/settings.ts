// Versioned, localStorage-backed player settings. All storage access is wrapped
// in try/catch so the game still runs in private windows or with storage blocked.

export type Quality = 'low' | 'medium' | 'high';

export interface Settings {
  version: 1;
  quality: Quality;
  bloom: boolean;
  filmGrain: boolean;
  volume: { master: number; music: number; static: number };
  textSize: 'small' | 'normal' | 'large';
  /** Which AI-generated radio console model sits on the desk (art comparison toggle). */
  consoleModel: 'a' | 'b';
  systems: {
    urgentSignals: boolean;
    timedSignals: boolean;
    skyEvents: boolean;
    weather: boolean;
  };
}

const STORAGE_KEY = 'lost-signals:settings';

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  quality: 'medium',
  bloom: true,
  filmGrain: true,
  volume: { master: 0.6, music: 0.6, static: 0.5 },
  textSize: 'normal',
  consoleModel: 'b',
  systems: { urgentSignals: true, timedSignals: true, skyEvents: true, weather: true },
};

type Listener = (s: Settings) => void;

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Merge a stored (possibly partial or older) object over the defaults. */
function migrate(raw: unknown): Settings {
  const base = clone(DEFAULT_SETTINGS);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<Settings>;
  return {
    ...base,
    ...r,
    version: 1,
    volume: { ...base.volume, ...(r.volume ?? {}) },
    systems: { ...base.systems, ...(r.systems ?? {}) },
  };
}

class SettingsStore {
  private current: Settings;
  private listeners = new Set<Listener>();

  constructor() {
    this.current = this.load();
  }

  get(): Readonly<Settings> {
    return this.current;
  }

  update(mutator: (s: Settings) => void): void {
    const next = clone(this.current);
    mutator(next);
    this.current = next;
    this.save();
    this.listeners.forEach((l) => l(this.current));
  }

  reset(): void {
    this.update((s) => Object.assign(s, clone(DEFAULT_SETTINGS)));
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private load(): Settings {
    try {
      const text = localStorage.getItem(STORAGE_KEY);
      return migrate(text ? JSON.parse(text) : null);
    } catch {
      return clone(DEFAULT_SETTINGS);
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.current));
    } catch {
      /* storage unavailable: settings stay in memory for this session */
    }
  }
}

export const settings = new SettingsStore();

/** Per-quality render parameters. */
export function qualityProfile(q: Quality) {
  switch (q) {
    case 'low':
      return { pixelRatio: 1, bloomResolution: 0.35, msaa: 0 };
    case 'high':
      return { pixelRatio: Math.min(window.devicePixelRatio, 2), bloomResolution: 0.75, msaa: 4 };
    default:
      return { pixelRatio: Math.min(window.devicePixelRatio, 1.5), bloomResolution: 0.5, msaa: 2 };
  }
}
