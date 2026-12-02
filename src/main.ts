// Catalunya Viva: entry point. Each feature lives in src/app/; this file only
// wires them together, runs the frame loop and starts the first load.
import { app } from './app/state.ts';
import { renderer, scene, camera, controls } from './app/scene.ts';
import { fetchJson, type Sources } from './app/data.ts';
import { showError } from './app/status.ts';
import { initAttribution, registerAttributionFiles, renderAttributionNow } from './app/attribution.ts';
import { renderLegend } from './app/legend-panel.ts';
import { renderLayerControls, refreshLayers, activeLayerFiles } from './app/layer-manager.ts';
import { initOverlayControls, overlayFiles } from './app/overlay-controller.ts';
import { loadRes, initMapControls, currentRes, mapFiles } from './app/map-loader.ts';
import { loadMunicipalities, initSelectionControls, MUNI_FILES } from './app/selection.ts';
import { updateFlight } from './app/flight.ts';
import { initPicking, updateHover } from './app/picking.ts';
import { initPanel } from './app/panel.ts';
import { initTour, tourFiles, updateTourFrame } from './app/tour-controller.ts';
import { initLanguage } from './app/language.ts';
import { initDevtools } from './app/devtools.ts';
import type { Legend } from './terrain.ts';

// Attribution lists these datasets, in this order.
registerAttributionFiles(mapFiles);
registerAttributionFiles(() => MUNI_FILES);
registerAttributionFiles(overlayFiles);
registerAttributionFiles(tourFiles);
registerAttributionFiles(activeLayerFiles);

initAttribution();
initMapControls();
initOverlayControls();
initSelectionControls();
initPicking();
initPanel();
initTour();
initLanguage(); // last: applies the texts to everything built above
if (import.meta.env.DEV) initDevtools();

let lastFrame = performance.now();
function frame(): void {
  const now = performance.now();
  const dt = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  updateFlight();
  if (!updateTourFrame(now, dt)) controls.update();
  app.sea?.update(now / 1000);
  updateHover();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

Promise.all([fetchJson<Sources>('data/sources.json'), fetchJson<Legend>('data/landcover-legend.json')])
  .then(([s, l]) => {
    app.sources = s;
    app.legend = l;
    renderLegend();
    renderLayerControls();
    return Promise.all([loadRes(currentRes()), loadMunicipalities()]);
  })
  .then(() => refreshLayers())
  .catch(showError);
frame();
