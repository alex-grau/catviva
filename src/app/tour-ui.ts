// Tour mode (for a TV): the controller that runs the stops from ../features/tour.ts,
// its on-screen controls and keyboard shortcuts.
import * as THREE from 'three';
import { $, exaggeration } from './dom.ts';
import { app } from './state.ts';
import { camera, canvas, controls, overviewDistance } from './scene.ts';
import { fetchJson } from './data.ts';
import { showError } from './status.ts';
import { renderAttributionNow } from './attribution.ts';
import { cancelFlight } from './flight.ts';
import { setPanelOpen } from './panel.ts';
import { select, setHover, outlineSelection, clearOutline } from './selection.ts';
import { project, heightKm } from '../map/hexmap.ts';
import type { MunicipalitiesFile } from '../features/municipalities.ts';
import type { WaterFile } from '../map/layers.ts';
import { buildStops, captionHtml, TourCamera, type PeaksFile, type Stop } from '../features/tour.ts';
import { t } from '../i18n.ts';

const DWELL_MS = 11000; // time at each stop after arriving
const tourEl = $<HTMLElement>('tour');
const tourCaption = $<HTMLElement>('tour-caption');
const tourPause = $<HTMLButtonElement>('tour-pause');
let tour: { stops: Stop[]; i: number; paused: boolean; arrived: number | null } | null = null;
const tourCam = new TourCamera(camera, controls.target);

export function tourActive(): boolean {
  return tour !== null;
}

/** Data files the tour reads (for the attribution footer). */
export function tourFiles(): string[] {
  return tour ? ['water.json', 'peaks.json'] : [];
}

async function startTour(): Promise<void> {
  if (!app.hexMap || !app.muniIndex) return;
  const [muni, peaks, water] = await Promise.all([
    fetchJson<MunicipalitiesFile>('data/municipalities.json'),
    fetchJson<PeaksFile>('data/peaks.json'),
    fetchJson<WaterFile>('data/water.json'),
  ]);
  const idx = app.muniIndex;
  const stops = buildStops({ muni, peaks, water, map: app.hexMap, legend: app.legend, focus: (c) => idx.focus(c) });
  select(null);
  setPanelOpen(false);
  setHover('&nbsp;');
  cancelFlight();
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
  const map = app.hexMap;
  if (!tour || !map) return;
  const n = tour.stops.length;
  tour.i = ((i % n) + n) % n;
  tour.arrived = null;
  const s = tour.stops[tour.i];
  const overview = s.id === 'catalunya';
  const [x, z] = overview ? [0, 0] : project(s.lat, s.lon);
  const h = overview ? -1 : map.indexOf(map.cellAt(s.lat, s.lon));
  const y = h >= 0 ? heightKm(map.rows[h][1], exaggeration()) : 0;
  tourCam.flyTo({ target: new THREE.Vector3(x, y, z), dist: overview ? overviewDistance() : s.dist, az: s.az, polar: s.polar }, performance.now());
  tourCaption.innerHTML = captionHtml(s, tour.i, n);
  tourCaption.classList.remove('show');
  if (s.muni) outlineSelection(s.muni);
  else clearOutline();
}

function setTourPaused(p: boolean): void {
  if (!tour) return;
  tour.paused = p;
  tourPause.textContent = p ? '▶' : '❚❚';
  tourPause.setAttribute('aria-label', t(p ? 'resume' : 'pause'));
  controls.enabled = p; // explore freely while paused
  if (!p) goToStop(tour.i); // resume: fly back to the current stop
}

/** Advance the tour camera; call once per frame. Returns false when the tour
 *  is not driving the camera (off or paused), so the caller updates the orbit controls. */
export function updateTourFrame(now: number, dt: number): boolean {
  if (!tour || tour.paused) return false;
  tourCam.update(now, dt);
  if (!tourCam.flying && tour.arrived === null) {
    tour.arrived = now;
    tourCaption.classList.add('show');
  }
  if (tour.arrived !== null && now - tour.arrived > DWELL_MS) goToStop(tour.i + 1);
  return true;
}

/** Re-render the tour texts after a language change. */
export function refreshTourText(): void {
  if (!tour) return;
  tourCaption.innerHTML = captionHtml(tour.stops[tour.i], tour.i, tour.stops.length);
  tourPause.setAttribute('aria-label', t(tour.paused ? 'resume' : 'pause'));
}

export function initTour(): void {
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
}
