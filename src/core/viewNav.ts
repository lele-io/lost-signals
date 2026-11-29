import type { CameraRig } from './CameraRig';

/**
 * Seated viewpoints at the desk, left to right. A / D (or arrows, or the HUD chips)
 * step through them; S / E stand up (handled by the game).
 */
export const SEATED = ['notebook', 'desk', 'window'] as const;
export const LABEL: Record<string, string> = { notebook: 'notebook', desk: 'radio', window: 'window' };

export function neighbours(cur: string | undefined): [string | null, string | null] {
  const i = SEATED.indexOf((cur ?? 'desk') as (typeof SEATED)[number]);
  if (i < 0) return [null, 'desk'];
  return [i > 0 ? SEATED[i - 1] : null, i < SEATED.length - 1 ? SEATED[i + 1] : null];
}

export function bindViewKeys(rig: CameraRig, isBlocked: () => boolean, onChange?: (name: string) => void) {
  window.addEventListener('keydown', (e) => {
    if (isBlocked() || e.repeat) return;
    const [l, r] = neighbours(rig.name);
    const k = e.key.toLowerCase();
    let next: string | null = null;
    if (k === 'a' || k === 'arrowleft') next = l;
    else if (k === 'd' || k === 'arrowright') next = r;
    if (next) {
      e.preventDefault();
      rig.go(next);
      onChange?.(next);
    }
  });
}
