import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { HexMap, project, type HexFile } from './hexmap.ts';
import { TERRAIN_STYLE, type Legend } from './terrain.ts';
import { Sea, type SeaFile } from './sea.ts';
import { Decorations } from './decorations.ts';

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
function frameCatalonia(): void {
  const radiusKm = 140;
  const vfov = THREE.MathUtils.degToRad(camera.fov);
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
  const dist = radiusKm / Math.sin(Math.min(vfov, hfov) / 2);
  camera.position.set(0, 190, 290).setLength(dist);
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
  if (window.innerWidth < 600) $<HTMLDetailsElement>('legend-box').open = false;
  legendEl.innerHTML = Object.values(TERRAIN_STYLE)
    .map((s) => `<li><i style="background:${s.color}"></i><span>${s.ca} <em>/ ${s.en}</em></span></li>`)
    .join('');
}

async function fetchJson<T>(path: string): Promise<T> {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

function renderAttribution(files: string[]): void {
  // Each dataset once, even if several loaded files use it.
  const seen = new Set<string>();
  const list = files.flatMap((f) => sources[f] ?? []).filter((s) => !seen.has(s.name) && seen.add(s.name));
  attributionEl.innerHTML =
    'Fonts / Sources: ' +
    list
      .map((s) => `<a href="${s.url}" target="_blank" rel="noopener">${s.name}</a> (${s.publisher}, ${s.licence})`)
      .join(' · ');
}

async function loadRes(res: number): Promise<void> {
  statusEl.innerHTML = 'Carregant… <em>/ Loading…</em>';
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
  const exag = Number(exagInput.value);
  hexMap = new HexMap(data, legend, exag);
  sea = new Sea(seaData, scene.background as THREE.Color);
  decorations = new Decorations(hexMap, legend, exag);
  decorations.group.visible = decoInput.checked;
  scene.add(hexMap.mesh, sea.mesh, decorations.group);
  if (import.meta.env.DEV) console.info('decorations', decorations.counts);
  renderAttribution([file, seaFile]);
  statusEl.innerHTML = `${data.cells.length.toLocaleString('ca')} hexàgons <em>/ hexagons</em>`;
}

// --- UI ------------------------------------------------------------------
function updateExagLabel(): void {
  exagValue.textContent = `×${exagInput.value}`;
}
exagInput.addEventListener('input', () => {
  updateExagLabel();
  hexMap?.setExaggeration(Number(exagInput.value));
  decorations?.setExaggeration(Number(exagInput.value));
});
decoInput.addEventListener('change', () => {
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
canvas.addEventListener('pointermove', (e) => {
  pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  pointerDirty = true;
});

function updateHover(): void {
  if (!pointerDirty || !hexMap) return;
  pointerDirty = false;
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObject(hexMap.mesh, false)[0];
  if (hit?.instanceId === undefined) {
    hoverEl.innerHTML = '&nbsp;';
    return;
  }
  const [, mean, min, max, cls] = hexMap.rows[hit.instanceId];
  const lc = cls === null ? null : legend[cls];
  const cover = lc
    ? `${lc.name} <em>(MCSC ${lc.code})</em>`
    : 'Sense dades <em>/ No data</em>';
  hoverEl.innerHTML =
    `Altitud <em>/ Elevation</em>: ${mean} m (${min}–${max} m)<br>` +
    `Coberta dominant <em>/ Main land cover</em>: ${cover}`;
}

function showError(err: unknown): void {
  console.error(err);
  statusEl.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
}

// Dev-only handle for debugging the view from the browser console.
if (import.meta.env.DEV) Object.assign(window, { __cv: { camera, controls, project, renderer, scene, getSea: () => sea } });

function frame(): void {
  controls.update();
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
    return loadRes(Number(resSelect.value));
  })
  .catch(showError);
frame();
