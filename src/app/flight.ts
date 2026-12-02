// Smooth camera move to a point on the map (used by the municipality search).
import * as THREE from 'three';
import { exaggeration } from './dom.ts';
import { app } from './state.ts';
import { camera, controls } from './scene.ts';
import { project, heightKm } from '../map/hexmap.ts';

let flight: { from: THREE.Vector3[]; to: THREE.Vector3[]; t0: number } | null = null;

/** Fly to a lat/lon; `spanDeg` is the size (degrees) of the area to frame. */
export function flyToPoint(lat: number, lon: number, spanDeg: number): void {
  const map = app.hexMap;
  if (!map) return;
  const [x, z] = project(lat, lon);
  const h = map.indexOf(map.cellAt(lat, lon));
  const y = h >= 0 ? heightKm(map.rows[h][1], exaggeration()) : 0;
  const target = new THREE.Vector3(x, y, z);
  const dist = THREE.MathUtils.clamp(spanDeg * 111 * 2.5, 12, 90); // km
  const offset = camera.position.clone().sub(controls.target).setLength(dist);
  flight = { from: [controls.target.clone(), camera.position.clone()], to: [target, target.clone().add(offset)], t0: performance.now() };
}

export function cancelFlight(): void {
  flight = null;
}

/** Advance the flight; call once per frame. */
export function updateFlight(): void {
  if (!flight) return;
  const t = Math.min((performance.now() - flight.t0) / 900, 1);
  const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2; // ease in-out
  controls.target.lerpVectors(flight.from[0], flight.to[0], e);
  camera.position.lerpVectors(flight.from[1], flight.to[1], e);
  if (t === 1) flight = null;
}
