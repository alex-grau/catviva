import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { HexMap, project, unproject, heightKm, type HexFile } from './hexmap.ts';
import { TERRAIN_STYLE, type Legend } from './terrain.ts';
import { Sea, type SeaFile } from './sea.ts';
import { Decorations } from './decorations.ts';
import {
  DrapedLines, Reservoirs, boundaryLines, RESERVOIR_BINS, RESERVOIR_NO_DATA,
  type BoundaryFile, type RiversFile, type WaterFile,
} from './layers.ts';
import { MunicipalityIndex, municipalityPanel, type MunicipalitiesFile, type Municipality } from './municipalities.ts';
import { OVERLAYS, type OverlayDef, type OverlayData, type Bin } from './overlays.ts';
import { buildStops, captionHtml, TourCamera, type PeaksFile, type Stop } from './tour.ts';
import { t, tr, fmt, lang, setLang, onLangChange, applyStatic, type Key, type Lang } from './i18n.ts';

interface Source {
  name: string;
  publisher: string;
  url: string;
  licence: string;
  downloaded: string;
}
type Sources = Record<string, Source[]>;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('scene');
const exagInput = $<HTMLInputElement>('exag');
const exagValue = $<HTMLElement>('exag-value');
const resSelect = $<HTMLSelectElement>('res');
const hoverEl = $<HTMLElement>('hover');
const statusEl = $<HTMLElement>('status');
const attributionEl = $<HTMLElement>('attribution');
const legendEl = $<HTMLElement>('legend');
const decoInput = $<HTMLInputElement>('deco');
const layersEl = $<HTMLElement>('layers');
const muniEl = $<HTMLElement>('muni');
const muniBody = $<HTMLElement>('muni-body');
const searchInput = $<HTMLInputElement>('search');
const overlaySelect = $<HTMLSelectElement>('overlay');
const legendTitle = $<HTMLElement>('legend-title');
const legendNote = $<HTMLElement>('legend-note');
const muniList = $<HTMLDataListElement>('muni-list');
const menuBtn = $<HTMLButtonElement>('menu-btn');
const infoEl = $<HTMLElement>('info');
const infoText = $<HTMLElement>('info-text');
const infoMore = $<HTMLButtonElement>('info-more');

// Compact layout: narrow screens, or short ones (landscape phones). Keep in
// step with the media query in style.css.
const compactQuery = window.matchMedia('(max-width: 767px), (max-height: 500px)');
const isCompact = (): boolean => compactQuery.matches;

// --- Scene ---------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1d2329);

const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 5000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.zoomToCursor = true;
controls.maxPolarAngle = Math.PI * 0.47;
controls.minDistance = 5;
controls.maxDistance = 900;

scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(-150, 200, -100); // from the north-west, like a classic relief map
scene.add(sun);

function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

/** Initial view: from the south, far enough to fit Catalonia (~140 km radius)
 *  in the narrower of the vertical and horizontal fields of view. */
function overviewDistance(): number {
  const radiusKm = 140;
  const vfov = THREE.MathUtils.degToRad(camera.fov);
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
  return radiusKm / Math.sin(Math.min(vfov, hfov) / 2);
}
function frameCatalonia(): void {
  camera.position.set(0, 190, 290).setLength(overviewDistance());
  controls.target.set(0, 0, 0);
  controls.update();
}
frameCatalonia();

// --- Data ----------------------------------------------------------------
let sources: Sources = {};
let legend: Legend = {};
let hexMap: HexMap | null = null;
let sea: Sea | null = null;
let decorations: Decorations | null = null;

function renderLegend(): void {
  // Start collapsed on phones so the legend doesn't cover the map.
  if (isCompact()) {
    $<HTMLDetailsElement>('legend-box').open = false;
    $<HTMLDetailsElement>('layers-box').open = false;
  }
  showLegend(null, []);
}

/** Legend for the land-cover colours (overlay = null) or for an overlay. */
function showLegend(o: OverlayDef | null, bins: Bin[], note = ''): void {
  const items = o ? bins.map((b) => ({ color: b.color, label: b.label })) : Object.values(TERRAIN_STYLE).map((s) => ({ color: s.color, label: tr(s) }));
  legendTitle.textContent = o ? tr(o) : t('landCover');
  legendEl.innerHTML = items.map((s) => `<li><i style="background:${s.color}"></i><span>${s.label}</span></li>`).join('');
  legendNote.innerHTML = note;
  legendNote.hidden = !note;
}

// --- Overlays ----------------------------------------------------------------
let overlay: { def: OverlayDef; bins: Bin[]; data: OverlayData } | null = null;
let decoBeforeOverlay: boolean | null = null; // restore the user's choice later

async function applyOverlay(): Promise<void> {
  const def = OVERLAYS.find((o) => o.id === overlaySelect.value) ?? null;
  if (!def) {
    overlay = null;
    hexMap?.showTerrain();
    showLegend(null, []);
    if (decoBeforeOverlay !== null) {
      decoInput.checked = decoBeforeOverlay;
      decoBeforeOverlay = null;
      if (decorations) decorations.group.visible = decoInput.checked;
    }
    renderAttributionNow();
    return;
  }
  const [muni, water] = await Promise.all([
    fetchJson<MunicipalitiesFile>('data/municipalities.json'),
    def.needs === 'water' ? fetchJson<WaterFile>('data/water.json') : Promise.resolve(null),
  ]);
  if (overlaySelect.value !== def.id || !hexMap) return; // changed while loading
  const data: OverlayData = { muni, byCode: new Map(muni.municipalities.map((m) => [m.code, m])), water };
  const bins = def.bins(data);
  overlay = { def, bins, data };
  hexMap.paint((row) => def.hex(row, data, bins).color);
  showLegend(def, bins, def.note(data));
  // Decorations hide the colours; switch them off while an overlay is shown.
  if (decoBeforeOverlay === null) decoBeforeOverlay = decoInput.checked;
  decoInput.checked = false;
  if (decorations) decorations.group.visible = false;
  renderAttributionNow();
}

// Each file is fetched once and shared (e.g. the municipality boundaries are
// used both by picking and by the municipal borders layer).
const jsonCache = new Map<string, Promise<unknown>>();
function fetchJson<T>(path: string): Promise<T> {
  let p = jsonCache.get(path);
  if (!p) {
    p = fetch(path).then(async (r) => {
      if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
      return r.json();
    });
    p.catch(() => jsonCache.delete(path)); // allow a retry after a failure
    jsonCache.set(path, p);
  }
  return p as Promise<T>;
}

function renderAttribution(files: string[]): void {
  // Each dataset once, even if several loaded files use it.
  const seen = new Set<string>();
  const list = files.flatMap((f) => sources[f] ?? []).filter((s) => !seen.has(s.name) && seen.add(s.name));
  if (document.body.classList.contains('touring')) {
    // TV mode: the same datasets, grouped by publisher to keep it short.
    const groups = new Map<string, string[]>();
    for (const s of list) {
      const k = `${s.publisher} (${s.licence})`;
      groups.set(k, [...(groups.get(k) ?? []), s.name]);
    }
    attributionEl.innerHTML = `${t('sources')}: ` + [...groups].map(([k, names]) => `${k}: ${[...new Set(names)].join(', ')}`).join(' · ');
  } else {
    const full = list
      .map((s) => `<a href="${s.url}" target="_blank" rel="noopener">${s.name}</a> (${s.publisher}, ${s.licence})`)
      .join(' · ');
    if (isCompact()) {
      // Phones: one line naming every publisher; tap for the full list.
      const pubs = [...new Set(list.map((s) => s.publisher.match(/\(([^)]+)\)$/)?.[1] ?? s.publisher))];
      const open = attributionEl.querySelector('details')?.open ? ' open' : '';
      attributionEl.innerHTML = `<details${open}><summary>${t('sources')}: ${pubs.join(' · ')}</summary>${full}</details>`;
    } else {
      attributionEl.innerHTML = `${t('sources')}: ${full}`;
    }
  }
  // Keep floating UI (tour captions) clear of the footer, whatever its height.
  document.documentElement.style.setProperty('--footer-h', `${attributionEl.offsetHeight}px`);
}
window.addEventListener('resize', () => renderAttributionNow());
attributionEl.addEventListener('toggle', () =>
  document.documentElement.style.setProperty('--footer-h', `${attributionEl.offsetHeight}px`), true);

async function loadRes(res: number): Promise<void> {
  statusEl.textContent = t('loading');
  const file = `hexes-r${res}.json`;
  const seaFile = `sea-r${res}.json`;
  const [data, seaData] = await Promise.all([fetchJson<HexFile>(`data/${file}`), fetchJson<SeaFile>(`data/${seaFile}`)]);
  if (hexMap) {
    scene.remove(hexMap.mesh);
    hexMap.dispose();
  }
  if (sea) {
    scene.remove(sea.mesh);
    sea.dispose();
  }
  if (decorations) {
    scene.remove(decorations.group);
    decorations.dispose();
  }
  disposeLayers();
  const exag = Number(exagInput.value);
  hexMap = new HexMap(data, legend, exag);
  sea = new Sea(seaData, scene.background as THREE.Color);
  decorations = new Decorations(hexMap, legend, exag);
  decorations.group.visible = decoInput.checked;
  scene.add(hexMap.mesh, sea.mesh, decorations.group);
  if (import.meta.env.DEV) console.info('decorations', decorations.counts);
  baseFiles = [file, seaFile];
  for (const l of LAYERS) l.built = null; // heights depend on the hex map
  await refreshLayers();
  if (selected) outlineSelection(selected.code); // rebuild on the new hexes
  if (overlay) await applyOverlay(); // repaint the new hexes
  hexCount = data.cells.length;
  renderStatus();
}

let hexCount = 0;
function renderStatus(): void {
  statusEl.textContent = hexCount ? t('hexCount', { n: fmt(hexCount, 0) }) : t('loading');
}

// --- Layers --------------------------------------------------------------
type Built = { object: THREE.Object3D; setExaggeration(e: number): void; dispose(): void };
interface Layer {
  id: string;
  file: string;
  label: Key;
  swatch: string; // CSS for the legend swatch
  on: boolean;
  build(data: unknown, map: HexMap): Built;
  data?: unknown; // cached file contents
  built: Built | null;
}
let baseFiles: string[] = [];
let reservoirs: Reservoirs | null = null;

const LAYERS: Layer[] = [
  {
    id: 'comarques', file: 'boundaries-comarques.json', label: 'lyrComarques',
    swatch: 'height:3px;background:#f5f1e6', on: true, built: null,
    build: (d, m) => new DrapedLines(boundaryLines(d as BoundaryFile), m, { color: '#f5f1e6', width: 2, opacity: 0.9 }),
  },
  {
    id: 'municipis', file: 'boundaries-municipis.json', label: 'lyrMunicipis',
    swatch: 'height:1px;background:#f5f1e6', on: false, built: null,
    build: (d, m) => new DrapedLines(boundaryLines(d as BoundaryFile), m, { color: '#f5f1e6', width: 1, opacity: 0.7, lift: 0.02 }),
  },
  {
    id: 'rivers', file: 'rivers.json', label: 'lyrRivers',
    swatch: 'height:3px;background:#3d8fd6', on: true, built: null,
    build: (d, m) => new DrapedLines((d as RiversFile).rivers.map((r) => r.line), m, { color: '#3d8fd6', width: 2, lift: 0.04, clip: true }),
  },
  {
    id: 'reservoirs', file: 'water.json', label: 'lyrReservoirs',
    swatch: `width:10px;height:10px;border-radius:50%;background:${RESERVOIR_BINS[3].color}`, on: true, built: null,
    build: (d, m) => {
      const r = new Reservoirs(d as WaterFile, m);
      reservoirs = r;
      return r;
    },
  },
];

function renderLayerControls(): void {
  const bins = RESERVOIR_BINS.map((b) => `<span><i style="background:${b.color}"></i>${b.label}</span>`).join('');
  layersEl.innerHTML =
    LAYERS.map(
      (l) => `<label class="check"><input type="checkbox" data-layer="${l.id}" ${l.on ? 'checked' : ''} />` +
        `<i class="sw" style="${l.swatch}"></i><span>${t(l.label)}</span></label>` +
        (l.id === 'reservoirs'
          ? `<div class="bins">${bins}<span><i style="background:${RESERVOIR_NO_DATA}"></i>${t('noData')}</span></div>`
          : ''),
    ).join('');
  layersEl.querySelectorAll<HTMLInputElement>('input[data-layer]').forEach((input) =>
    input.addEventListener('change', () => {
      LAYERS.find((l) => l.id === input.dataset.layer)!.on = input.checked;
      refreshLayers().catch(showError);
    }),
  );
}

/** Load, build and show the layers that are on; hide the others. */
async function refreshLayers(): Promise<void> {
  if (!hexMap) return;
  const map = hexMap;
  await Promise.all(LAYERS.filter((l) => l.on && l.data === undefined).map(async (l) => {
    l.data = await fetchJson<unknown>(`data/${l.file}`);
  }));
  if (map !== hexMap) return; // the resolution changed while loading
  for (const l of LAYERS) {
    if (l.on && !l.built) {
      l.built = l.build(l.data, map);
      l.built.setExaggeration(Number(exagInput.value));
      scene.add(l.built.object);
    } else if (!l.on && l.built) {
      scene.remove(l.built.object);
      l.built.dispose();
      if (l.id === 'reservoirs') reservoirs = null;
      l.built = null;
    }
  }
  renderAttributionNow();
}

function renderAttributionNow(): void {
  const overlayFiles = overlay?.def.needs === 'water' || tour ? ['water.json'] : [];
  if (tour) overlayFiles.push('peaks.json');
  renderAttribution([...baseFiles, ...muniFiles, ...overlayFiles, ...LAYERS.filter((l) => l.on).map((l) => l.file)]);
}

/** Drop every built layer (before the hex map is replaced). */
function disposeLayers(): void {
  for (const l of LAYERS) {
    if (!l.built) continue;
    scene.remove(l.built.object);
    l.built.dispose();
    l.built = null;
  }
  reservoirs = null;
}

// --- Municipalities --------------------------------------------------------
// Picking hit-tests the municipality polygons (not the hexes), so every one of
// the 947 municipalities can be selected at either resolution.
const muniFiles = ['boundaries-municipis.json', 'municipalities.json'];
let muniIndex: MunicipalityIndex | null = null;
let muniData: MunicipalitiesFile | null = null;
let muniByCode = new Map<string, Municipality>();
let selected: Municipality | null = null;
let selectionLine: DrapedLines | null = null;

async function loadMunicipalities(): Promise<void> {
  const [b, d] = await Promise.all([
    fetchJson<BoundaryFile>('data/boundaries-municipis.json'),
    fetchJson<MunicipalitiesFile>('data/municipalities.json'),
  ]);
  muniIndex = new MunicipalityIndex(b);
  muniData = d;
  muniByCode = new Map(d.municipalities.map((m) => [m.code, m]));
  const names = [...d.municipalities].sort((a, b) => a.name.localeCompare(b.name, 'ca'));
  muniList.innerHTML = names.map((m) => `<option value="${m.name.replace(/"/g, '&quot;')}"></option>`).join('');
  searchInput.disabled = false;
}

function outlineSelection(code: string): void {
  if (selectionLine) {
    scene.remove(selectionLine.object);
    selectionLine.dispose();
    selectionLine = null;
  }
  if (!hexMap || !muniIndex) return;
  selectionLine = new DrapedLines(muniIndex.rings(code), hexMap, { color: '#ffd54a', width: 3, lift: 0.08 });
  selectionLine.setExaggeration(Number(exagInput.value));
  selectionLine.object.renderOrder = 5;
  scene.add(selectionLine.object);
}

/** Show the figures panel (a side panel on desktop, a bottom sheet when compact). */
function showMuniSheet(): void {
  if (!selected || !muniData) return;
  muniBody.innerHTML = municipalityPanel(selected, muniData);
  muniEl.hidden = false;
  muniEl.scrollTop = 0;
  document.body.classList.add('muni-open');
  updateInfoMore();
}
/** Hide the figures panel but keep the place selected. */
function closeMuniSheet(): void {
  muniEl.hidden = true;
  document.body.classList.remove('muni-open');
  updateInfoMore();
}

/** `sheet`: open the figures panel. On a compact screen a tap passes false and
 *  shows only the small place card, with a button for the full figures. */
function select(code: string | null, fly = false, sheet = true): void {
  const m = code ? muniByCode.get(code) ?? null : null;
  selected = m;
  if (!m || !muniData) {
    closeMuniSheet();
    if (selectionLine) {
      scene.remove(selectionLine.object);
      selectionLine.dispose();
      selectionLine = null;
    }
    return;
  }
  outlineSelection(m.code);
  if (sheet) showMuniSheet();
  else closeMuniSheet();
  if (fly) flyTo(m.code);
}

// Smooth camera move to a municipality (used by the search box).
let flight: { from: THREE.Vector3[]; to: THREE.Vector3[]; t0: number } | null = null;
function flyTo(code: string): void {
  const f = muniIndex?.focus(code);
  if (!f || !hexMap) return;
  const [x, z] = project(f.lat, f.lon);
  const h = hexMap.indexOf(hexMap.cellAt(f.lat, f.lon));
  const y = h >= 0 ? heightKm(hexMap.rows[h][1], Number(exagInput.value)) : 0;
  const target = new THREE.Vector3(x, y, z);
  const dist = THREE.MathUtils.clamp(f.span * 111 * 2.5, 12, 90); // km
  const offset = camera.position.clone().sub(controls.target).setLength(dist);
  flight = { from: [controls.target.clone(), camera.position.clone()], to: [target, target.clone().add(offset)], t0: performance.now() };
}
function updateFlight(): void {
  if (!flight) return;
  const t = Math.min((performance.now() - flight.t0) / 900, 1);
  const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2; // ease in-out
  controls.target.lerpVectors(flight.from[0], flight.to[0], e);
  camera.position.lerpVectors(flight.from[1], flight.to[1], e);
  if (t === 1) flight = null;
}

/** Municipality under a screen point: hex surface hit → lon/lat → polygon. */
function municipalityAt(ndc: THREE.Vector2): string | null {
  if (!hexMap || !muniIndex) return null;
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObject(hexMap.mesh, false)[0];
  if (!hit) return null;
  const [lat, lon] = unproject(hit.point.x, hit.point.z);
  return muniIndex.find(lon, lat);
}

// Desktop: × deselects. Compact: × closes the sheet, the place stays selected.
$<HTMLButtonElement>('muni-close').addEventListener('click', () => (isCompact() ? closeMuniSheet() : select(null)));
searchInput.addEventListener('change', () => {
  const q = searchInput.value.trim().toLocaleLowerCase('ca');
  const m = muniData?.municipalities.find((x) => x.name.toLocaleLowerCase('ca') === q);
  if (m) {
    setPanelOpen(false); // one sheet at a time
    select(m.code, true);
    searchInput.blur();
  }
});

// --- Compact layout: floating menu, bottom sheets, place card ---------------
function setPanelOpen(open: boolean): void {
  const on = open && isCompact();
  document.body.classList.toggle('panel-open', on);
  menuBtn.setAttribute('aria-expanded', String(on));
}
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
  if (!isCompact() && selected && muniEl.hidden) showMuniSheet();
  renderAttributionNow();
});

function updateInfoMore(): void {
  infoMore.hidden = !(selected && muniEl.hidden);
}
/** Place info: shown in the panel (desktop) and in the small card (compact). */
function setHover(html: string): void {
  hoverEl.innerHTML = html;
  const blank = html === '&nbsp;';
  infoText.innerHTML = blank ? '' : html;
  infoEl.hidden = blank;
  updateInfoMore();
}
infoMore.addEventListener('click', showMuniSheet);
$<HTMLButtonElement>('info-close').addEventListener('click', () => {
  setHover('&nbsp;');
  select(null);
});

// A click is a press and release without dragging (dragging orbits the map).
let down: { x: number; y: number; t: number } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  down = { x: e.clientX, y: e.clientY, t: performance.now() };
});
canvas.addEventListener('pointerup', (e) => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  const quick = performance.now() - down.t < 500;
  down = null;
  if (moved > 6 || !quick) return;
  const ndc = new THREE.Vector2((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  if (isCompact()) {
    // Touch has no hover: fill the place card from the tapped point.
    pointer.copy(ndc);
    clientX = e.clientX;
    clientY = e.clientY;
    pointerDirty = true;
    if (reservoirs && reservoirs.pick(e.clientX, e.clientY, camera, window.innerWidth, window.innerHeight, PICK_PX_TOUCH) >= 0) return;
    select(municipalityAt(ndc), false, false);
  } else {
    select(municipalityAt(ndc));
  }
});

// --- UI ------------------------------------------------------------------
function updateExagLabel(): void {
  exagValue.textContent = `×${exagInput.value}`;
}
exagInput.addEventListener('input', () => {
  updateExagLabel();
  hexMap?.setExaggeration(Number(exagInput.value));
  decorations?.setExaggeration(Number(exagInput.value));
  for (const l of LAYERS) l.built?.setExaggeration(Number(exagInput.value));
  selectionLine?.setExaggeration(Number(exagInput.value));
});
function renderOverlayOptions(): void {
  const v = overlaySelect.value || 'terrain';
  overlaySelect.innerHTML =
    `<option value="terrain">${t('landCover')}</option>` +
    OVERLAYS.map((o) => `<option value="${o.id}">${tr(o)}</option>`).join('');
  overlaySelect.value = v;
}
renderOverlayOptions();
overlaySelect.addEventListener('change', () => {
  applyOverlay().catch(showError);
});
decoInput.addEventListener('change', () => {
  if (overlay) decoBeforeOverlay = null; // the user decided; don't restore later
  if (decorations) decorations.group.visible = decoInput.checked;
});
resSelect.addEventListener('change', () => {
  loadRes(Number(resSelect.value)).catch(showError);
});
updateExagLabel();

// Hover: report the elevation of the hex under the pointer.
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerDirty = false;
let clientX = 0, clientY = 0;
const PICK_PX = 10;
const PICK_PX_TOUCH = 18; // bigger target for fingers
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') return; // touch drags orbit the map; taps fill the card
  clientX = e.clientX;
  clientY = e.clientY;
  pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  pointerDirty = true;
});

function updateHover(): void {
  if (!pointerDirty || !hexMap) return;
  pointerDirty = false;
  // Reservoir dots are drawn on top, so they win over the hex underneath.
  const ri = reservoirs
    ? reservoirs.pick(clientX, clientY, camera, window.innerWidth, window.innerHeight, isCompact() ? PICK_PX_TOUCH : PICK_PX)
    : -1;
  if (reservoirs && ri >= 0) {
    const r = reservoirs.items[ri];
    const a = r.aca;
    setHover(a && a.percentFull !== null
      ? `<b>${r.name}</b><br>${fmt(a.percentFull)} % ${t('full')} · ` +
        `${a.volumeHm3 !== null ? fmt(a.volumeHm3, 2) : '–'} hm³ · ${a.date}<br><em>${t('source')}: ACA</em>`
      : `<b>${r.name}</b><br>${t('noReading')}<br><em>${t('noReadingWhy')}</em>`);
    return;
  }
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObject(hexMap.mesh, false)[0];
  if (hit?.instanceId === undefined) {
    setHover('&nbsp;');
    return;
  }
  const [, mean, min, max, cls] = hexMap.rows[hit.instanceId];
  const [hlat, hlon] = unproject(hit.point.x, hit.point.z);
  const mcode = muniIndex?.find(hlon, hlat);
  const mname = mcode ? muniByCode.get(mcode)?.name : undefined;
  const lc = cls === null ? null : legend[cls];
  // MCSC class names are official (Catalan); in English, lead with our group name.
  const cover = !lc
    ? t('noData')
    : lang() === 'ca'
      ? `${lc.name} <em>(MCSC ${lc.code})</em>`
      : `${TERRAIN_STYLE[lc.terrain].en} <em>(MCSC ${lc.code}: ${lc.name})</em>`;
  // In an overlay, say what colours this hex (its centre's municipality, or
  // its reservoir), which can differ from the municipality under the pointer.
  const ov = overlay ? overlay.def.hex(hexMap.rows[hit.instanceId], overlay.data, overlay.bins).text : null;
  setHover(
    (mname ? `<b>${mname}</b><br>` : '') +
      (overlay && ov ? `${tr(overlay.def)} — ${ov}<br>` : '') +
      `${t('elevation')}: ${fmt(mean, 0)} m (${fmt(min, 0)}–${fmt(max, 0)} m)<br>` +
      `${t('mainCover')}: ${cover}`,
  );
}

function showError(err: unknown): void {
  console.error(err);
  statusEl.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
}

// Dev-only handle for debugging the view from the browser console.
if (import.meta.env.DEV) Object.assign(window, { __cv: { camera, controls, project, renderer, scene, getSea: () => sea, getHexMap: () => hexMap,
  probe: (x: number, y: number) => {
    const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hits = hexMap ? raycaster.intersectObject(hexMap.mesh, false) : [];
    const bs = hexMap?.mesh.boundingSphere;
    const gbs = hexMap?.mesh.geometry.boundingSphere;
    return {
      n: hits.length, id: hits[0]?.instanceId, origin: raycaster.ray.origin.toArray(), dir: raycaster.ray.direction.toArray(),
      sphere: bs ? [bs.center.toArray(), bs.radius, raycaster.ray.intersectsSphere(bs)] : null,
      geomSphere: gbs ? [gbs.center.toArray(), gbs.radius] : null,
      near: raycaster.near, far: raycaster.far, layers: raycaster.layers.mask, meshLayers: hexMap?.mesh.layers.mask,
    };
  } } });

// --- Tour mode (for a TV) ---------------------------------------------------
const DWELL_MS = 11000; // time at each stop after arriving
const tourEl = $<HTMLElement>('tour');
const tourCaption = $<HTMLElement>('tour-caption');
const tourPause = $<HTMLButtonElement>('tour-pause');
let tour: { stops: Stop[]; i: number; paused: boolean; arrived: number | null } | null = null;
const tourCam = new TourCamera(camera, controls.target);
let lastFrame = performance.now();

async function startTour(): Promise<void> {
  if (!hexMap || !muniIndex) return;
  const [muni, peaks, water] = await Promise.all([
    fetchJson<MunicipalitiesFile>('data/municipalities.json'),
    fetchJson<PeaksFile>('data/peaks.json'),
    fetchJson<WaterFile>('data/water.json'),
  ]);
  const idx = muniIndex;
  const stops = buildStops({ muni, peaks, water, map: hexMap, legend, focus: (c) => idx.focus(c) });
  select(null);
  setPanelOpen(false);
  setHover('&nbsp;');
  flight = null;
  tour = { stops, i: -1, paused: false, arrived: null };
  document.body.classList.add('touring');
  tourEl.hidden = false;
  controls.enabled = false;
  renderAttributionNow();
  goToStop(0);
}

function stopTour(): void {
  if (!tour) return;
  tour = null;
  tourCam.cancel();
  tourEl.hidden = true;
  document.body.classList.remove('touring');
  select(null);
  controls.enabled = true;
  controls.update();
  renderAttributionNow();
}

function goToStop(i: number): void {
  if (!tour || !hexMap) return;
  const n = tour.stops.length;
  tour.i = ((i % n) + n) % n;
  tour.arrived = null;
  const s = tour.stops[tour.i];
  const overview = s.id === 'catalunya';
  const [x, z] = overview ? [0, 0] : project(s.lat, s.lon);
  const h = overview ? -1 : hexMap.indexOf(hexMap.cellAt(s.lat, s.lon));
  const y = h >= 0 ? heightKm(hexMap.rows[h][1], Number(exagInput.value)) : 0;
  tourCam.flyTo({ target: new THREE.Vector3(x, y, z), dist: overview ? overviewDistance() : s.dist, az: s.az, polar: s.polar }, performance.now());
  tourCaption.innerHTML = captionHtml(s, tour.i, n);
  tourCaption.classList.remove('show');
  if (s.muni) outlineSelection(s.muni);
  else if (selectionLine) {
    scene.remove(selectionLine.object);
    selectionLine.dispose();
    selectionLine = null;
  }
}

function setTourPaused(p: boolean): void {
  if (!tour) return;
  tour.paused = p;
  tourPause.textContent = p ? '▶' : '❚❚';
  tourPause.setAttribute('aria-label', t(p ? 'resume' : 'pause'));
  controls.enabled = p; // explore freely while paused
  if (!p) goToStop(tour.i); // resume: fly back to the current stop
}

function updateTour(now: number, dt: number): void {
  if (!tour || tour.paused) return;
  tourCam.update(now, dt);
  if (!tourCam.flying && tour.arrived === null) {
    tour.arrived = now;
    tourCaption.classList.add('show');
  }
  if (tour.arrived !== null && now - tour.arrived > DWELL_MS) goToStop(tour.i + 1);
}

$<HTMLButtonElement>('tour-start').addEventListener('click', () => {
  startTour().catch(showError);
});
$<HTMLButtonElement>('tour-exit').addEventListener('click', stopTour);
$<HTMLButtonElement>('tour-next').addEventListener('click', () => tour && goToStop(tour.i + 1));
$<HTMLButtonElement>('tour-prev').addEventListener('click', () => tour && goToStop(tour.i - 1));
tourPause.addEventListener('click', () => tour && setTourPaused(!tour.paused));
window.addEventListener('keydown', (e) => {
  if (!tour) return;
  if (e.key === 'Escape') stopTour();
  else if (e.key === 'ArrowRight') goToStop(tour.i + 1);
  else if (e.key === 'ArrowLeft') goToStop(tour.i - 1);
  else if (e.key === ' ') {
    e.preventDefault();
    setTourPaused(!tour.paused);
  }
});
// Touching the map during the tour pauses it, so people can explore.
canvas.addEventListener('pointerdown', () => {
  if (tour && !tour.paused) setTourPaused(true);
});

// --- Language ------------------------------------------------------------
function renderLangButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.lang === lang()));
  });
  $<HTMLButtonElement>('tour-lang').textContent = lang() === 'ca' ? 'EN' : 'CA';
}
document.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) =>
  b.addEventListener('click', () => setLang(b.dataset.lang as Lang)),
);
$<HTMLButtonElement>('tour-lang').addEventListener('click', () => setLang(lang() === 'ca' ? 'en' : 'ca'));
window.addEventListener('keydown', (e) => {
  if (tour && (e.key === 'l' || e.key === 'L')) setLang(lang() === 'ca' ? 'en' : 'ca');
});

/** Re-render every piece of text in the new language. */
onLangChange(() => {
  applyStatic();
  renderLangButtons();
  renderStatus();
  renderLayerControls();
  renderOverlayOptions();
  if (overlay) applyOverlay().catch(showError); // bins carry formatted numbers
  else showLegend(null, []);
  if (selected && muniData) muniBody.innerHTML = municipalityPanel(selected, muniData);
  if (tour) {
    tourCaption.innerHTML = captionHtml(tour.stops[tour.i], tour.i, tour.stops.length);
    tourPause.setAttribute('aria-label', t(tour.paused ? 'resume' : 'pause'));
  }
  pointerDirty = true; // refresh the hover line
  renderAttributionNow();
});
applyStatic();
renderLangButtons();

function frame(): void {
  const now = performance.now();
  const dt = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  updateFlight();
  if (tour && !tour.paused) updateTour(now, dt);
  else controls.update();
  sea?.update(performance.now() / 1000);
  updateHover();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

Promise.all([fetchJson<Sources>('data/sources.json'), fetchJson<Legend>('data/landcover-legend.json')])
  .then(([s, l]) => {
    sources = s;
    legend = l;
    renderLegend();
    renderLayerControls();
    return Promise.all([loadRes(Number(resSelect.value)), loadMunicipalities()]);
  })
  .then(() => refreshLayers())
  .catch(showError);
frame();
