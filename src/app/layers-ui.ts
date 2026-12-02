// Optional map layers (borders, rivers, reservoirs): the checkbox list, lazy
// loading of their data files, and building / disposing their 3D objects.
import type * as THREE from 'three';
import { $, exaggeration } from './dom.ts';
import { app } from './state.ts';
import { scene } from './scene.ts';
import { fetchJson } from './data.ts';
import { showError } from './status.ts';
import { renderAttributionNow } from './attribution.ts';
import type { HexMap } from '../map/hexmap.ts';
import {
  DrapedLines, Reservoirs, boundaryLines, RESERVOIR_BINS, RESERVOIR_NO_DATA,
  type BoundaryFile, type RiversFile, type WaterFile,
} from '../map/layers.ts';
import { t, type Key } from '../i18n.ts';

const layersEl = $<HTMLElement>('layers');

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
      app.reservoirs = r;
      return r;
    },
  },
];

/** Data files of the layers that are switched on (for the attribution footer). */
export function activeLayerFiles(): string[] {
  return LAYERS.filter((l) => l.on).map((l) => l.file);
}

export function renderLayerControls(): void {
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

function dropBuilt(l: Layer): void {
  if (!l.built) return;
  scene.remove(l.built.object);
  l.built.dispose();
  if (l.id === 'reservoirs') app.reservoirs = null;
  l.built = null;
}

/** Load, build and show the layers that are on; hide the others. */
export async function refreshLayers(): Promise<void> {
  if (!app.hexMap) return;
  const map = app.hexMap;
  await Promise.all(LAYERS.filter((l) => l.on && l.data === undefined).map(async (l) => {
    l.data = await fetchJson<unknown>(`data/${l.file}`);
  }));
  if (map !== app.hexMap) return; // the resolution changed while loading
  for (const l of LAYERS) {
    if (l.on && !l.built) {
      l.built = l.build(l.data, map);
      l.built.setExaggeration(exaggeration());
      scene.add(l.built.object);
    } else if (!l.on) {
      dropBuilt(l);
    }
  }
  renderAttributionNow();
}

/** Drop every built layer (before the hex map is replaced; heights depend on it). */
export function disposeLayers(): void {
  for (const l of LAYERS) dropBuilt(l);
  app.reservoirs = null;
}

export function setLayersExaggeration(e: number): void {
  for (const l of LAYERS) l.built?.setExaggeration(e);
}
