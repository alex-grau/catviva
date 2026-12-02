// The side panel and its compact (phone) behaviour: floating menu button,
// bottom sheets, tap-outside scrim, Escape, and the municipality search box.
import { $, isCompact, compactQuery } from './dom.ts';
import { app } from './state.ts';
import { renderAttributionNow } from './attribution.ts';
import { select, closeMuniSheet, showMuniSheet, muniSheetHidden } from './selection.ts';

const menuBtn = $<HTMLButtonElement>('menu-btn');
const searchInput = $<HTMLInputElement>('search');

export function setPanelOpen(open: boolean): void {
  const on = open && isCompact();
  document.body.classList.toggle('panel-open', on);
  menuBtn.setAttribute('aria-expanded', String(on));
}

export function initPanel(): void {
  searchInput.addEventListener('change', () => {
    const q = searchInput.value.trim().toLocaleLowerCase('ca');
    const m = app.muniData?.municipalities.find((x) => x.name.toLocaleLowerCase('ca') === q);
    if (m) {
      setPanelOpen(false); // one sheet at a time
      select(m.code, true);
      searchInput.blur();
    }
  });
  menuBtn.addEventListener('click', () => {
    if (!document.body.classList.contains('panel-open')) closeMuniSheet(); // one sheet at a time
    setPanelOpen(!document.body.classList.contains('panel-open'));
  });
  $<HTMLButtonElement>('panel-close').addEventListener('click', () => setPanelOpen(false));
  $<HTMLElement>('scrim').addEventListener('pointerdown', () => {
    setPanelOpen(false);
    closeMuniSheet();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isCompact()) return;
    setPanelOpen(false);
    closeMuniSheet();
  });
  compactQuery.addEventListener('change', () => {
    setPanelOpen(false); // start collapsed after a rotation or resize
    // Leaving compact: the figures panel is a side panel again, so show it.
    if (!isCompact() && app.selected && muniSheetHidden()) showMuniSheet();
    renderAttributionNow();
  });
}
