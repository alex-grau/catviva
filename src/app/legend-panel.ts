// The legend box in the side panel.
import { $, isCompact } from './dom.ts';
import { TERRAIN_STYLE } from '../map/terrain.ts';
import type { OverlayDef, Bin } from '../features/overlays.ts';
import { t, tr } from '../i18n.ts';

const legendEl = $<HTMLElement>('legend');
const legendTitle = $<HTMLElement>('legend-title');
const legendNote = $<HTMLElement>('legend-note');

/** First render: show the land-cover legend. */
export function renderLegend(): void {
  // Start collapsed on phones so the legend doesn't cover the map.
  if (isCompact()) {
    $<HTMLDetailsElement>('legend-box').open = false;
    $<HTMLDetailsElement>('layers-box').open = false;
  }
  showLegend(null, []);
}

/** Legend for the land-cover colours (overlay = null) or for an overlay. */
export function showLegend(o: OverlayDef | null, bins: Bin[], note = ''): void {
  const items = o ? bins.map((b) => ({ color: b.color, label: b.label })) : Object.values(TERRAIN_STYLE).map((s) => ({ color: s.color, label: tr(s) }));
  legendTitle.textContent = o ? tr(o) : t('landCover');
  legendEl.innerHTML = items.map((s) => `<li><i style="background:${s.color}"></i><span>${s.label}</span></li>`).join('');
  legendNote.innerHTML = note;
  legendNote.hidden = !note;
}
