import data from '../data/daily.json';
import type { StoryDef } from './signals';
import { hashString, mulberry32 } from '../util/random';

export const DAY_MS = 86_400_000;
const weather = {
  clear: { name: 'Clear', clouds: 0.08, noise: 0, snow: 0 },
  cloudy: { name: 'Cloudy', clouds: 0.62, noise: 0.05, snow: 0 },
  snow: { name: 'Snowfall', clouds: 0.74, noise: 0.09, snow: 1 },
  storm: { name: 'Storm', clouds: 0.94, noise: 0.18, snow: 1.7 },
};
type Weather = keyof typeof weather;
type Template = Omit<StoryDef, 'id' | 'freq'>;

export function localDay(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, i) => String(part).padStart(i === 0 ? 4 : 2, '0')).join('-');
}

export function dailySet(date: Date) {
  const day = localDay(date);
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const rand = mulberry32(hashString(day));
  const pool = [...data.regular] as Template[];
  const signal = (template: Template, label: string, base: number): StoryDef => ({
    ...template,
    id: `daily:${day}:${label}`,
    freq: Number((base + rand() * 0.7).toFixed(3)),
  });
  // Keep these ranges clear of the fixed story carriers.
  const regular = [3, 7.45, 13.6].map((base, i) => {
    const [template] = pool.splice(Math.floor(rand() * pool.length), 1);
    return signal(template, String(i + 1), base);
  });
  const ordinal = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
  const urgent = signal(data.urgent[Math.floor(rand() * data.urgent.length)] as Template, 'urgent', 26 + (ordinal % 2));
  const timed = signal(data.timed[Math.floor(rand() * data.timed.length)] as Template, 'timed', 28);
  const window = data.windows[date.getDay()];
  const kind = data.weather[Math.floor(rand() * data.weather.length)] as Weather;
  return { day, regular, urgent, timed, window, weather: weather[kind], expires: start + DAY_MS };
}

export const clearWeather = weather.clear;
