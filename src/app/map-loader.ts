// Building the map for a resolution (hexes, sea, decorations, layers) and the
// panel controls that change it: resolution and vertical exaggeration.
import { $, exagInput, exaggeration } from './dom.ts';
import { app } from './state.ts';
import { scene } from './scene.ts';
import { fetchJson } from './data.ts';
import { showError, showLoading, setHexCount } from './status.ts';
import { disposeLayers, refreshLayers, setLayersExaggeration } from './layers-ui.ts';
import { applyOverlay, decorationsEnabled } from './overlays-ui.ts';
import { outlineSelection, setSelectionExaggeration } from './selection.ts';
import { HexMap, type HexFile } from '../map/hexmap.ts';
import { Sea, type SeaFile } from '../map/sea.ts';
import { Decorations } from '../map/decorations.ts';
import type * as THREE from 'three';

const resSelect = $<HTMLSelectElement>('res');
const exagValue = $<HTMLElement>('exag-value');

let baseFiles: string[] = [];

/** Resolution currently selected in the panel. */
export const currentRes = (): number => Number(resSelect.value);

/** Hex and sea files on screen (for the attribution footer). */
export function mapFiles(): string[] {
  return baseFiles;
}

export async function loadRes(res: number): Promise<void> {
  showLoading();
  const file = `hexes-r${res}.json`;
  const seaFile = `sea-r${res}.json`;
  const [data, seaData] = await Promise.all([fetchJson<HexFile>(`data/${file}`), fetchJson<SeaFile>(`data/${seaFile}`)]);
  if (app.hexMap) {
    scene.remove(app.hexMap.mesh);
    app.hexMap.dispose();
  }
  if (app.sea) {
    scene.remove(app.sea.mesh);
    app.sea.dispose();
  }
  if (app.decorations) {
    scene.remove(app.decorations.group);
    app.decorations.dispose();
  }
  disposeLayers(); // layer heights depend on the hex map; they are rebuilt below
  const exag = exaggeration();
  app.hexMap = new HexMap(data, app.legend, exag);
  app.sea = new Sea(seaData, scene.background as THREE.Color);
  app.decorations = new Decorations(app.hexMap, app.legend, exag);
  app.decorations.group.visible = decorationsEnabled();
  scene.add(app.hexMap.mesh, app.sea.mesh, app.decorations.group);
  if (import.meta.env.DEV) console.info('decorations', app.decorations.counts);
  baseFiles = [file, seaFile];
  await refreshLayers();
  if (app.selected) outlineSelection(app.selected.code); // rebuild on the new hexes
  if (app.overlay) await applyOverlay(); // repaint the new hexes
  setHexCount(data.cells.length);
}

function updateExagLabel(): void {
  exagValue.textContent = `×${exagInput.value}`;
}

export function initMapControls(): void {
  exagInput.addEventListener('input', () => {
    updateExagLabel();
    const e = exaggeration();
    app.hexMap?.setExaggeration(e);
    app.decorations?.setExaggeration(e);
    setLayersExaggeration(e);
    setSelectionExaggeration(e);
  });
  resSelect.addEventListener('change', () => {
    loadRes(currentRes()).catch(showError);
  });
  updateExagLabel();
}
