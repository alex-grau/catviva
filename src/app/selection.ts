// Municipality selection: the outline on the map, the figures panel (side
// panel on desktop, bottom sheet when compact), the small place card, and the
// municipality list behind the search box.
// Picking hit-tests the municipality polygons (not the hexes), so every one of
// the 947 municipalities can be selected at either resolution.
import { $, exaggeration, isCompact } from './dom.ts';
import { app } from './state.ts';
import { scene } from './scene.ts';
import { fetchJson } from './data.ts';
import { flyToPoint } from './flight.ts';
import { DrapedLines, type BoundaryFile } from '../map/layers.ts';
import { MunicipalityIndex, municipalityPanel, type MunicipalitiesFile } from '../features/municipalities.ts';

export const MUNI_FILES = ['boundaries-municipis.json', 'municipalities.json'];

const muniEl = $<HTMLElement>('muni');
const muniBody = $<HTMLElement>('muni-body');
const muniList = $<HTMLDataListElement>('muni-list');
const searchInput = $<HTMLInputElement>('search');
const infoEl = $<HTMLElement>('info');
const infoText = $<HTMLElement>('info-text');
const infoMore = $<HTMLButtonElement>('info-more');
const hoverEl = $<HTMLElement>('hover');

let selectionLine: DrapedLines | null = null;

export async function loadMunicipalities(): Promise<void> {
  const [b, d] = await Promise.all([
    fetchJson<BoundaryFile>('data/boundaries-municipis.json'),
    fetchJson<MunicipalitiesFile>('data/municipalities.json'),
  ]);
  app.muniIndex = new MunicipalityIndex(b);
  app.muniData = d;
  app.muniByCode = new Map(d.municipalities.map((m) => [m.code, m]));
  const names = [...d.municipalities].sort((a, b) => a.name.localeCompare(b.name, 'ca'));
  muniList.innerHTML = names.map((m) => `<option value="${m.name.replace(/"/g, '&quot;')}"></option>`).join('');
  searchInput.disabled = false;
}

// --- Outline ---------------------------------------------------------------
/** Remove the yellow outline of the selected municipality. */
export function clearOutline(): void {
  if (!selectionLine) return;
  scene.remove(selectionLine.object);
  selectionLine.dispose();
  selectionLine = null;
}

/** Outline a municipality (also used by the tour). */
export function outlineSelection(code: string): void {
  clearOutline();
  if (!app.hexMap || !app.muniIndex) return;
  selectionLine = new DrapedLines(app.muniIndex.rings(code), app.hexMap, { color: '#ffd54a', width: 3, lift: 0.08 });
  selectionLine.setExaggeration(exaggeration());
  selectionLine.object.renderOrder = 5;
  scene.add(selectionLine.object);
}

export function setSelectionExaggeration(e: number): void {
  selectionLine?.setExaggeration(e);
}

// --- Figures panel -----------------------------------------------------------
/** Show the figures panel (a side panel on desktop, a bottom sheet when compact). */
export function showMuniSheet(): void {
  if (!app.selected || !app.muniData) return;
  muniBody.innerHTML = municipalityPanel(app.selected, app.muniData);
  muniEl.hidden = false;
  muniEl.scrollTop = 0;
  document.body.classList.add('muni-open');
  updateInfoMore();
}

/** Hide the figures panel but keep the place selected. */
export function closeMuniSheet(): void {
  muniEl.hidden = true;
  document.body.classList.remove('muni-open');
  updateInfoMore();
}

/** Is the figures panel currently hidden? */
export function muniSheetHidden(): boolean {
  return Boolean(muniEl.hidden);
}

/** Re-render the figures panel (after a language change). */
export function refreshMuniPanel(): void {
  if (app.selected && app.muniData) muniBody.innerHTML = municipalityPanel(app.selected, app.muniData);
}

/** `sheet`: open the figures panel. On a compact screen a tap passes false and
 *  shows only the small place card, with a button for the full figures. */
export function select(code: string | null, fly = false, sheet = true): void {
  const m = code ? app.muniByCode.get(code) ?? null : null;
  app.selected = m;
  if (!m || !app.muniData) {
    closeMuniSheet();
    clearOutline();
    return;
  }
  outlineSelection(m.code);
  if (sheet) showMuniSheet();
  else closeMuniSheet();
  if (fly) flyTo(m.code);
}

function flyTo(code: string): void {
  const f = app.muniIndex?.focus(code);
  if (f) flyToPoint(f.lat, f.lon, f.span);
}

// --- Place card ----------------------------------------------------------------
function updateInfoMore(): void {
  infoMore.hidden = !(app.selected && muniEl.hidden);
}

/** Place info: shown in the panel (desktop) and in the small card (compact). */
export function setHover(html: string): void {
  hoverEl.innerHTML = html;
  const blank = html === '&nbsp;';
  infoText.innerHTML = blank ? '' : html;
  infoEl.hidden = blank;
  updateInfoMore();
}

export function initSelectionControls(): void {
  // Desktop: × deselects. Compact: × closes the sheet, the place stays selected.
  $<HTMLButtonElement>('muni-close').addEventListener('click', () => (isCompact() ? closeMuniSheet() : select(null)));
  infoMore.addEventListener('click', showMuniSheet);
  $<HTMLButtonElement>('info-close').addEventListener('click', () => {
    setHover('&nbsp;');
    select(null);
  });
}
