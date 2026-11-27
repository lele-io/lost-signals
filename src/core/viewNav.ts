import type { CameraRig } from './CameraRig';

/**
 * Keyboard navigation between fixed viewpoints (WASD / arrows).
 * Left/right walk around the room; up looks out (desk -> window -> roof);
 * down comes back toward the desk.
 */
const RING = ['corkboard', 'notebook', 'desk', 'window'];
const UP: Record<string, string> = { desk: 'window', notebook: 'desk', window: 'roof', corkboard: 'desk' };
const DOWN: Record<string, string> = { window: 'desk', roof: 'window', desk: 'notebook', corkboard: 'desk' };

export function bindViewKeys(rig: CameraRig, isBlocked: () => boolean, onChange?: (name: string) => void) {
  window.addEventListener('keydown', (e) => {
    if (isBlocked() || e.repeat) return;
    const cur = rig.name ?? 'desk';
    let next: string | undefined;
    const k = e.key.toLowerCase();
    if (k === 'a' || k === 'arrowleft') {
      const i = RING.indexOf(cur);
      next = i > 0 ? RING[i - 1] : i === 0 ? undefined : 'desk';
    } else if (k === 'd' || k === 'arrowright') {
      const i = RING.indexOf(cur);
      next = i >= 0 && i < RING.length - 1 ? RING[i + 1] : i < 0 ? 'desk' : undefined;
    } else if (k === 'w' || k === 'arrowup') next = UP[cur];
    else if (k === 's' || k === 'arrowdown') next = DOWN[cur];
    if (next) {
      e.preventDefault();
      rig.go(next);
      onChange?.(next);
    }
  });
}
