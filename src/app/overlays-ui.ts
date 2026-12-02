// Overlay modes: the "colour by" select, the decorations checkbox and the
// logic that repaints the hexes. (The overlay definitions are in ../features/overlays.ts.)
import { $ } from './dom.ts';
import { app } from './state.ts';
import { fetchJson } from './data.ts';
import { showError } from './status.ts';
import { renderAttributionNow } from './attribution.ts';
import { showLegend } from './legend-panel.ts';
import { OVERLAYS, type OverlayData } from '../features/overlays.ts';
import type { MunicipalitiesFile } from '../features/municipalities.ts';
import type { WaterFile } from '../map/layers.ts';
import { t, tr } from '../i18n.ts';

const overlaySelect = $<HTMLSelectElement>('overlay');
const decoInput = $<HTMLInputElement>('deco');
let decoBeforeOverlay: boolean | null = null; // restore the user's choice later

/** Data files the active overlay reads (for the attribution footer). */
export function overlayFiles(): string[] {
  return app.overlay?.def.needs === 'water' ? ['water.json'] : [];
}

export async function applyOverlay(): Promise<void> {
  const def = OVERLAYS.find((o) => o.id === overlaySelect.value) ?? null;
  if (!def) {
    app.overlay = null;
    app.hexMap?.showTerrain();
    showLegend(null, []);
    if (decoBeforeOverlay !== null) {
      decoInput.checked = decoBeforeOverlay;
      decoBeforeOverlay = null;
      if (app.decorations) app.decorations.group.visible = decoInput.checked;
    }
    renderAttributionNow();
    return;
  }
  const [muni, water] = await Promise.all([
    fetchJson<MunicipalitiesFile>('data/municipalities.json'),
    def.needs === 'water' ? fetchJson<WaterFile>('data/water.json') : Promise.resolve(null),
  ]);
  const map = app.hexMap;
  if (overlaySelect.value !== def.id || !map) return; // changed while loading
  const data: OverlayData = { muni, byCode: new Map(muni.municipalities.map((m) => [m.code, m])), water };
  const bins = def.bins(data);
  app.overlay = { def, bins, data };
  map.paint((row) => def.hex(row, data, bins).color);
  showLegend(def, bins, def.note(data));
  // Decorations hide the colours; switch them off while an overlay is shown.
  if (decoBeforeOverlay === null) decoBeforeOverlay = decoInput.checked;
  decoInput.checked = false;
  if (app.decorations) app.decorations.group.visible = false;
  renderAttributionNow();
}

export function renderOverlayOptions(): void {
  const v = overlaySelect.value || 'terrain';
  overlaySelect.innerHTML =
    `<option value="terrain">${t('landCover')}</option>` +
    OVERLAYS.map((o) => `<option value="${o.id}">${tr(o)}</option>`).join('');
  overlaySelect.value = v;
}

export function initOverlayControls(): void {
  renderOverlayOptions();
  overlaySelect.addEventListener('change', () => {
    applyOverlay().catch(showError);
  });
  decoInput.addEventListener('change', () => {
    if (app.overlay) decoBeforeOverlay = null; // the user decided; don't restore later
    if (app.decorations) app.decorations.group.visible = decoInput.checked;
  });
}

/** Whether the decorations checkbox is ticked (used when the map is rebuilt). */
export function decorationsEnabled(): boolean {
  return decoInput.checked;
}
