import { cosmetics, equipment, level, watchStreak } from '../game/workbench';
import type { SaveData } from '../save/SaveStore';

export class Workbench {
  private readonly dialog = document.createElement('dialog');
  onBuy?: (id: string) => void;
  onEquip?: (index: number) => void;

  constructor(parent: HTMLElement, private readonly data: SaveData) {
    this.dialog.className = 'ls-workbench';
    this.dialog.setAttribute('aria-label', 'Station workbench');
    this.dialog.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!button) return;
      if (button.dataset.buy) this.onBuy?.(button.dataset.buy);
      if (button.dataset.equip !== undefined) this.onEquip?.(Number(button.dataset.equip));
      if (button.dataset.close !== undefined) return this.dialog.close();
      this.render();
    });
    parent.append(this.dialog);
  }

  get isOpen() { return this.dialog.open; }

  show() {
    this.render();
    this.dialog.showModal();
  }

  dispose() { this.dialog.remove(); }

  private render() {
    const streak = watchStreak(this.data);
    const installed = this.data.progress.upgrades.finish ?? 0;
    const parts = Number.isFinite(this.data.progress.parts) ? this.data.progress.parts : 0;
    this.dialog.innerHTML = `
      <header><h2>Station workbench</h2><span>${parts} parts</span></header>
      <div class="ls-workbench__equipment">
        ${equipment.map((item) => {
          const current = level(this.data, item.id);
          const next = item.levels[current];
          return `<section><h3>${item.name}</h3><p>Installed · ${item.levels[current - 1]?.name ?? 'Factory stock'}</p>
            ${next ? `<p>${next.detail}</p><button type="button" data-buy="${item.id}" ${parts >= next.cost ? '' : 'disabled'}>${next.name} · ${next.cost} parts</button>`
              : '<p>Fully upgraded</p>'}</section>`;
        }).join('')}
      </div>
      <section class="ls-workbench__finishes">
        <h3>Lamp finishes</h3>
        <p>Longest watch · ${streak} consecutive days with a daily signal logged</p>
        <div>${cosmetics.map((finish, i) => `<button type="button" data-equip="${i}" ${i === installed || finish.streak > streak ? 'disabled' : ''}>${finish.name}${i === installed ? ' · fitted' : finish.streak > streak ? ` · ${finish.streak} nights` : ''}</button>`).join('')}</div>
      </section>
      <footer><button type="button" data-close>Close <kbd>Esc</kbd></button></footer>`;
  }
}
