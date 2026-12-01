// UI language: Catalan (default) with English as the second language.
// One language is shown at a time. The choice comes from ?lang=ca|en, then
// the last choice saved in this browser, then Catalan.
//
// Official names stay as published, whatever the UI language: MCSC class
// names, Idescat source texts, dataset titles and place names are
// citations, not UI text.

export type Lang = 'ca' | 'en';
export type Bi = { ca: string; en: string };

const STRINGS = {
  exag: { ca: 'Exageració vertical', en: 'Vertical exaggeration' },
  resolution: { ca: 'Resolució', en: 'Resolution' },
  resHigh: { ca: 'Alta (H3 r8)', en: 'High (H3 r8)' },
  resLow: { ca: 'Baixa (H3 r7)', en: 'Low (H3 r7)' },
  colourBy: { ca: 'Color dels hexàgons', en: 'Colour hexes by' },
  landCover: { ca: 'Coberta del sòl', en: 'Land cover' },
  search: { ca: 'Cerca un municipi', en: 'Find a municipality' },
  searchPlaceholder: { ca: 'p. ex. Puigdàlber', en: 'e.g. Puigdàlber' },
  decorations: { ca: 'Decoracions', en: 'Decorations' },
  layers: { ca: 'Capes', en: 'Layers' },
  tour: { ca: '▶ Tour (mode TV)', en: '▶ Tour (TV mode)' },
  loading: { ca: 'Carregant…', en: 'Loading…' },
  hexCount: { ca: '{n} hexàgons', en: '{n} hexagons' },
  close: { ca: 'Tanca', en: 'Close' },
  menu: { ca: 'Opcions', en: 'Controls' },
  moreData: { ca: 'Dades del municipi ›', en: 'Municipality data ›' },
  prev: { ca: 'Anterior', en: 'Previous' },
  next: { ca: 'Següent', en: 'Next' },
  pause: { ca: 'Pausa', en: 'Pause' },
  resume: { ca: 'Continua', en: 'Resume' },
  exit: { ca: 'Surt', en: 'Exit' },
  sources: { ca: 'Fonts', en: 'Sources' },
  source: { ca: 'Font', en: 'Source' },
  noData: { ca: 'sense dades', en: 'no data' },
  elevation: { ca: 'Altitud', en: 'Elevation' },
  mainCover: { ca: 'Coberta dominant', en: 'Main land cover' },
  // Layers
  lyrComarques: { ca: 'Límits de comarca', en: 'County borders' },
  lyrMunicipis: { ca: 'Límits municipals', en: 'Municipal borders' },
  lyrRivers: { ca: 'Rius (≥ 20 km)', en: 'Rivers (≥ 20 km)' },
  lyrReservoirs: { ca: 'Embassaments (% ple)', en: 'Reservoirs (% full)' },
  full: { ca: 'ple', en: 'full' },
  noReading: { ca: 'Sense lectura oberta', en: 'No open reading' },
  noReadingWhy: {
    ca: "Les dades de l'ACA cobreixen 9 embassaments de les conques internes; la CHE (conca de l'Ebre) no publica dades obertes.",
    en: "ACA's data covers 9 internal-basin reservoirs; CHE (Ebre basin) has no open data feed.",
  },
  // Municipality panel
  population: { ca: 'Població', en: 'Population' },
  economy: { ca: 'Economia', en: 'Economy' },
  shareNote: { ca: '% calculat sobre la població ({id})', en: '% computed against population ({id})' },
  emexLink: { ca: 'Idescat — El municipi en xifres ↗', en: 'Idescat — The municipality in figures ↗' },
  // Overlays
  quintiles: { ca: 'Quintils dels 947 municipis', en: 'Quintiles of the 947 municipalities' },
  fixedSteps: { ca: 'Trams fixos al voltant de Catalunya = 100', en: 'Fixed steps around Catalonia = 100' },
  noReadingShort: { ca: 'sense lectura', en: 'no reading' },
  reservoirNote: {
    ca: "Hexàgons d'embassament segons la hidrografia de l'ICGC; lectura diària de l'ACA (9 embassaments de les conques internes).",
    en: 'Reservoir hexes from ICGC hydrography; daily ACA reading (9 internal-basin reservoirs).',
  },
} satisfies Record<string, Bi>;
export type Key = keyof typeof STRINGS;

const STORE_KEY = 'catviva-lang';
const listeners: (() => void)[] = [];

function initialLang(): Lang {
  const q = new URLSearchParams(location.search).get('lang');
  if (q === 'ca' || q === 'en') return q;
  try {
    const s = localStorage.getItem(STORE_KEY);
    if (s === 'ca' || s === 'en') return s;
  } catch {
    /* storage blocked: fall back to Catalan */
  }
  return 'ca';
}

let current: Lang = initialLang();
document.documentElement.lang = current;

export const lang = (): Lang => current;

export function setLang(l: Lang): void {
  if (l === current) return;
  current = l;
  document.documentElement.lang = l;
  try {
    localStorage.setItem(STORE_KEY, l);
  } catch {
    /* not saved; still works for this visit */
  }
  for (const f of listeners) f();
}

export function onLangChange(f: () => void): void {
  listeners.push(f);
}

/** UI string in the current language, with {name} placeholders. */
export function t(key: Key, vars: Record<string, string | number> = {}): string {
  return STRINGS[key][current].replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

/** Pick the current language from a {ca, en} pair. */
export const tr = (b: Bi): string => b[current];

/** Number in the current language's format (ca: 1.234,5 · en: 1,234.5). */
export function fmt(v: number, digits = 1, l: Lang = current): string {
  return v.toLocaleString(l === 'ca' ? 'ca' : 'en-GB', { maximumFractionDigits: digits });
}

/** Fill elements marked data-i18n / data-i18n-aria / data-i18n-placeholder. */
export function applyStatic(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n as Key);
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria as Key));
  });
  root.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder as Key);
  });
}
