import * as THREE from 'three';
import eventData from '../data/skyEvents.json';
import type { Sky } from '../world/sky/Sky';
import { hashString, mulberry32 } from '../util/random';
import { localDay } from './daily';
import type { StoryDef } from './signals';

type EventId = 'shower' | 'storm' | 'comet' | 'eclipse' | 'transit';
interface EventDef {
  id: EventId;
  name: string;
  chance: number;
  start: number;
  end: number;
  signal?: Omit<StoryDef, 'id'>;
}

const events = eventData.events as EventDef[];

export function skyWatch(now: Date, preview: string | null) {
  const day = localDay(now);
  const hour = now.getHours();
  let roll = mulberry32(hashString('sky:' + day))();
  const event = preview
    ? events.find((event) => event.id === preview)
    : events.find((event) => (roll -= event.chance) < 0);
  if (!event) return;
  const active = !!preview || (hour >= event.start && hour < event.end);
  const signal: StoryDef | undefined = active && event.signal
    ? { ...event.signal, id: `sky:${day}:${event.id}` }
    : undefined;
  return {
    event,
    active,
    signal,
    key: `${day}:${event.id}`,
    label: active ? event.name : hour < event.start ? `${event.name} · ${event.start}:00–${event.end}:00 local` : '',
    seconds: preview ? 120 : Math.max(0, (event.end - hour) * 3600 - now.getMinutes() * 60 - now.getSeconds()),
  };
}

export function startSkyWatch(sky: Sky, id: EventId, seconds: number) {
  switch (id) {
    case 'shower': sky.startMeteorShower(seconds, 48); break;
    case 'storm': sky.setAurora(2.2, 4); break;
    case 'comet': sky.setComet(new THREE.Vector3(-0.52, 0.45, -0.75), new THREE.Vector3(0.4, 0.8, 0), 3); break;
    case 'eclipse': sky.setEclipse(1, 8); break;
    case 'transit': sky.startTransit(42); break;
  }
}
