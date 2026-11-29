import catalog from '../data/workbench.json';
import type { SaveData } from '../save/SaveStore';

export const equipment = catalog.items;
export const cosmetics = catalog.cosmetics;
export const almanac = catalog.book;
export const antennaLimits = [30, 36, 44];

export function level(data: SaveData, id: string) {
  const max = equipment.find((item) => item.id === id)?.levels.length ?? 0;
  const value = data.progress.upgrades[id];
  return Number.isInteger(value) ? Math.min(max, Math.max(0, value)) : 0;
}

/** Longest run of local dates with at least one decoded daily transmission. */
export function watchStreak(data: SaveData) {
  const days = new Set<number>();
  for (const entry of data.log) {
    if (!entry.complete || !/^daily:\d{4}-\d{2}-\d{2}:/.test(entry.id)) continue;
    days.add(Date.parse(entry.id.slice(6, 16)) / 86_400_000);
  }
  let previous = -Infinity;
  let streak = 0;
  let longest = 0;
  for (const day of [...days].sort((a, b) => a - b)) {
    streak = day === previous + 1 ? streak + 1 : 1;
    longest = Math.max(streak, longest);
    previous = day;
  }
  return longest;
}
