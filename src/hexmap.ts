// Hex map geometry: one InstancedMesh of hexagonal prisms, one instance per
// H3 cell. Height = mean elevation, colour = land-cover terrain group.
import * as THREE from 'three';
import { cellToLatLng, cellToBoundary, getHexagonEdgeLengthAvg, latLngToCell, UNITS } from 'h3-js';
import { TERRAIN_STYLE, NO_DATA_COLOR, type Legend, type Terrain } from './terrain.ts';

/** Row layout of public/data/hexes-r{res}.json (see scripts/build-hexes.ts). */
export type HexRow = [
  h3: string,
  elevMean: number,
  elevMin: number,
  elevMax: number,
  landcover: number | null,
  municipality: string,
  comarca: string,
  flags: number,
  water: number | null,
];

export interface HexFile {
  res: number;
  columns: string[];
  cells: HexRow[];
}

// Projection: the hex file stores H3 cells (lon/lat, WGS84; ETRS89 is treated
// as identical, see DATA_PLAN.md). For display we use a local equirectangular
// projection centred on Catalonia, in kilometres: x = east, z = south, y = up.
// Distortion over Catalonia's ~2.5° of latitude is under 2%, which is fine for
// a stylised hex map. (The source DEM was EPSG:25831; it was already sampled
// per cell by build-hexes, so no reprojection happens in the browser.)
const LAT0 = 41.7;
const LON0 = 1.75; // centre of the Catalonia bounding box (0.16–3.33°E, 40.52–42.86°N)
const KM_PER_DEG_LAT = 110.574;
const KM_PER_DEG_LON = 111.32 * Math.cos((LAT0 * Math.PI) / 180);

export function project(lat: number, lon: number): [x: number, z: number] {
  return [(lon - LON0) * KM_PER_DEG_LON, -(lat - LAT0) * KM_PER_DEG_LAT];
}

/** Inverse of project(): km → [lat, lon]. */
export function unproject(x: number, z: number): [lat: number, lon: number] {
  return [LAT0 - z / KM_PER_DEG_LAT, LON0 + x / KM_PER_DEG_LON];
}

/** Centre (km) and rotation of an H3 cell, so a regular prism lines up with it. */
export function placeCell(h: string): [x: number, z: number, rot: number] {
  const [lat, lon] = cellToLatLng(h);
  const [x, z] = project(lat, lon);
  // Turn the prism so its first vertex points at the cell's first vertex.
  const [vlat, vlon] = cellToBoundary(h)[0];
  const [vx, vz] = project(vlat, vlon);
  return [x, z, Math.atan2(vx - x, vz - z)];
}

/** Circumradius (km) of the drawn hexagons at an H3 resolution. Slightly
 *  smaller than the real cells so the hex edges read like a board game. */
export function hexRadiusKm(res: number): number {
  return getHexagonEdgeLengthAvg(res, UNITS.km) * 0.96;
}

/** Prism height (km) for an elevation in metres. */
const BASE_KM = 0.05; // minimum thickness so sea-level hexes stay visible
export function heightKm(elevM: number, exaggeration: number): number {
  return BASE_KM + (Math.max(elevM, 0) / 1000) * exaggeration;
}

export class HexMap {
  readonly mesh: THREE.InstancedMesh;
  readonly rows: HexRow[];
  readonly res: number;
  readonly xz: Float32Array; // projected centre per instance
  readonly rot: Float32Array; // rotation about y per instance
  readonly radius: number;

  constructor(file: HexFile, legend: Legend, exaggeration: number) {
    this.rows = file.cells;
    this.res = file.res;
    const n = this.rows.length;

    // Regular hexagon with H3's average edge length (circumradius = edge).
    this.radius = hexRadiusKm(file.res);
    // CylinderGeometry with 6 segments is a hexagonal prism; its first vertex
    // points to +z. Shift it so y = 0 is the base and y = 1 the top.
    const geom = new THREE.CylinderGeometry(this.radius, this.radius, 1, 6, 1, false);
    geom.translate(0, 0.5, 0);

    // White base colour; each instance gets its terrain colour (setColorAt).
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 0.9 });
    this.mesh = new THREE.InstancedMesh(geom, mat, n);
    this.mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    this.applyLandCover(legend);

    this.xz = new Float32Array(n * 2);
    this.rot = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const [x, z, rot] = placeCell(this.rows[i][0]);
      this.xz[i * 2] = x;
      this.xz[i * 2 + 1] = z;
      this.rot[i] = rot;
    }
    this.setExaggeration(exaggeration);
    this.mesh.computeBoundingSphere();
  }

  private cellIndex: Map<string, number> | null = null;

  /** H3 cell at this map's resolution containing a point. */
  cellAt(lat: number, lon: number): string {
    return latLngToCell(lat, lon, this.res);
  }

  /** Row index of an H3 cell, or -1 if the cell is not part of the map. */
  indexOf(h3: string): number {
    if (!this.cellIndex) this.cellIndex = new Map(this.rows.map((r, i) => [r[0], i]));
    return this.cellIndex.get(h3) ?? -1;
  }

  /** Colour every hex by the terrain group of its dominant MCSC class. */
  private applyLandCover(legend: Legend): void {
    const colors = new Map<Terrain, THREE.Color>();
    for (const [t, s] of Object.entries(TERRAIN_STYLE)) colors.set(t as Terrain, new THREE.Color(s.color));
    const noData = new THREE.Color(NO_DATA_COLOR);
    for (let i = 0; i < this.rows.length; i++) {
      const cls = this.rows[i][4];
      if (cls === null) {
        this.mesh.setColorAt(i, noData);
        continue;
      }
      const entry = legend[cls];
      const color = entry && colors.get(entry.terrain);
      // A class missing from the legend means the data and the app disagree:
      // fail loudly instead of guessing a colour.
      if (!color) throw new Error(`Land-cover class ${cls} (hex ${this.rows[i][0]}) is not in landcover-legend.json`);
      this.mesh.setColorAt(i, color);
    }
    this.mesh.instanceColor!.needsUpdate = true;
    this.terrainColors = new Float32Array(this.mesh.instanceColor!.array);
  }

  private terrainColors: Float32Array | null = null;

  /** Back to land-cover colours. */
  showTerrain(): void {
    if (!this.terrainColors) return;
    (this.mesh.instanceColor!.array as Float32Array).set(this.terrainColors);
    this.mesh.instanceColor!.needsUpdate = true;
  }

  /** Recolour every hex (overlay modes). `colorOf` returns a CSS colour. */
  paint(colorOf: (row: HexRow, i: number) => string): void {
    const cache = new Map<string, THREE.Color>();
    for (let i = 0; i < this.rows.length; i++) {
      const css = colorOf(this.rows[i], i);
      let c = cache.get(css);
      if (!c) cache.set(css, (c = new THREE.Color(css)));
      this.mesh.setColorAt(i, c);
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  setExaggeration(exaggeration: number): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < this.rows.length; i++) {
      pos.set(this.xz[i * 2], 0, this.xz[i * 2 + 1]);
      q.setFromAxisAngle(up, this.rot[i]);
      scale.set(1, heightKm(this.rows[i][1], exaggeration), 1);
      this.mesh.setMatrixAt(i, m.compose(pos, q, scale));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.computeBoundingBox();
    this.mesh.computeBoundingSphere();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
