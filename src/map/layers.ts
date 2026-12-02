// Toggleable map layers (SPEC "Toggleable layers"): comarca borders,
// municipality borders, rivers and reservoirs. Heritage sites are left out
// (no official Catalonia-wide source, DATA_PLAN.md §7).
//
// Lines are draped over the hexes: each line is cut into short pieces and
// every vertex is lifted to the top of the hex under it, so borders and
// rivers follow the stepped relief and the exaggeration slider. One
// LineSegments2 per layer (a single draw call each).
import * as THREE from 'three';
import { latLngToCell } from 'h3-js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { project, heightKm, type HexMap } from './hexmap.ts';

type Ring = number[][]; // [lon, lat][]

export interface BoundaryFile {
  features: { properties: Record<string, string>; geometry: { type: 'MultiPolygon'; coordinates: Ring[][] } }[];
}
export interface RiversFile {
  minLengthKm: number;
  rivers: { id: string; km: number; line: number[][] }[];
}
export interface WaterFile {
  standing: {
    id: string;
    name: string;
    kind: 'reservoir' | 'lake';
    polygons: Ring[][];
    aca: { station: string; date: string; percentFull: number | null; volumeHm3: number | null; levelM: number | null } | null;
  }[];
}

const LIFT_KM = 0.03; // lines float just above the hex tops
const SEA_TOP_KM = 0.05;

/** Lines draped over the hex tops. */
export class DrapedLines {
  readonly object: LineSegments2;
  private readonly xz: Float32Array; // per vertex (segment ends, in pairs)
  private readonly hex: Int32Array; // hex row under each vertex, -1 = none
  private readonly map: HexMap;
  private readonly lift: number;

  /** `lines`: polylines in lon/lat. Shared segments (borders between two
   *  areas) are drawn once. */
  constructor(
    lines: number[][][],
    map: HexMap,
    opts: { color: string; width: number; opacity?: number; lift?: number; clip?: boolean },
  ) {
    this.map = map;
    this.lift = opts.lift ?? LIFT_KM;
    const step = map.radius * 0.5; // densify so lines follow the hex steps
    const seen = new Set<string>();
    const xz: number[] = [];
    const hex: number[] = [];
    const cell = (lon: number, lat: number) => map.indexOf(latLngToCell(lat, lon, map.res));
    for (const line of lines) {
      for (let i = 1; i < line.length; i++) {
        const [ax, ay] = line[i - 1], [bx, by] = line[i];
        const ka = `${ax},${ay}`, kb = `${bx},${by}`;
        const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const [x0, z0] = project(ay, ax), [x1, z1] = project(by, bx);
        const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step));
        for (let k = 0; k < n; k++) {
          const t0 = k / n, t1 = (k + 1) / n;
          const h0 = cell(ax + (bx - ax) * t0, ay + (by - ay) * t0);
          const h1 = cell(ax + (bx - ax) * t1, ay + (by - ay) * t1);
          // clip: drop pieces with both ends outside the map (e.g. rivers in France)
          if (opts.clip && h0 < 0 && h1 < 0) continue;
          xz.push(x0 + (x1 - x0) * t0, z0 + (z1 - z0) * t0, x0 + (x1 - x0) * t1, z0 + (z1 - z0) * t1);
          hex.push(h0, h1);
        }
      }
    }
    this.xz = new Float32Array(xz);
    this.hex = new Int32Array(hex);
    const mat = new LineMaterial({
      color: opts.color,
      linewidth: opts.width, // pixels
      transparent: (opts.opacity ?? 1) < 1,
      opacity: opts.opacity ?? 1,
    });
    this.object = new LineSegments2(new LineSegmentsGeometry(), mat);
    this.object.renderOrder = 2;
  }

  get vertexCount(): number {
    return this.hex.length;
  }

  setExaggeration(exaggeration: number): void {
    const n = this.hex.length;
    const pos = new Float32Array(n * 3);
    const top = (h: number) => (h < 0 ? -1 : heightKm(this.map.rows[h][1], exaggeration));
    for (let i = 0; i < n; i += 2) {
      // A vertex outside Catalonia (on the land border or the coast) takes
      // the height of the other end of its segment, or sea level.
      let ya = top(this.hex[i]), yb = top(this.hex[i + 1]);
      if (ya < 0) ya = yb >= 0 ? yb : SEA_TOP_KM;
      if (yb < 0) yb = ya;
      pos[i * 3] = this.xz[i * 2];
      pos[i * 3 + 1] = ya + this.lift;
      pos[i * 3 + 2] = this.xz[i * 2 + 1];
      pos[i * 3 + 3] = this.xz[i * 2 + 2];
      pos[i * 3 + 4] = yb + this.lift;
      pos[i * 3 + 5] = this.xz[i * 2 + 3];
    }
    const geom = new LineSegmentsGeometry();
    geom.setPositions(pos);
    this.object.geometry.dispose();
    this.object.geometry = geom;
  }

  dispose(): void {
    this.object.geometry.dispose();
    (this.object.material as THREE.Material).dispose();
  }
}

/** Outer rings of every polygon, as polylines. */
export function boundaryLines(file: BoundaryFile): number[][][] {
  return file.features.flatMap((f) => f.geometry.coordinates.map((poly) => poly[0]));
}

// --- Reservoirs ------------------------------------------------------------

/** % full bins, low → high. Colours are a presentation choice. */
export const RESERVOIR_BINS: { max: number; color: string; label: string }[] = [
  { max: 25, color: '#c8433a', label: '0–25 %' },
  { max: 50, color: '#e8954a', label: '25–50 %' },
  { max: 75, color: '#7fb8d8', label: '50–75 %' },
  { max: 100.0001, color: '#2b6cb0', label: '75–100 %' },
];
export const RESERVOIR_NO_DATA = '#9aa0a6';

export function reservoirColor(pct: number | null): string {
  if (pct === null) return RESERVOIR_NO_DATA;
  return (RESERVOIR_BINS.find((b) => pct < b.max) ?? RESERVOIR_BINS[RESERVOIR_BINS.length - 1]).color;
}

function dotTexture(): THREE.Texture {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.arc(s / 2, s / 2, s / 2 - 3, 0, Math.PI * 2);
  g.fillStyle = '#ffffff';
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = '#1d2329';
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Reservoirs as fixed-size dots (always on top), coloured by % full. */
export class Reservoirs {
  readonly object: THREE.Points;
  readonly items: WaterFile['standing'];
  private readonly xz: Float32Array;
  private readonly hex: Int32Array;
  private readonly map: HexMap;
  private readonly world = new THREE.Vector3();

  constructor(file: WaterFile, map: HexMap) {
    this.map = map;
    this.items = file.standing.filter((s) => s.kind === 'reservoir');
    const n = this.items.length;
    this.xz = new Float32Array(n * 2);
    this.hex = new Int32Array(n);
    const colors = new Float32Array(n * 3);
    const c = new THREE.Color();
    this.items.forEach((s, i) => {
      // Mean vertex of the largest polygon's outer ring.
      const ring = s.polygons.map((p) => p[0]).sort((a, b) => b.length - a.length)[0];
      let lon = 0, lat = 0;
      for (const [x, y] of ring) { lon += x; lat += y; }
      lon /= ring.length;
      lat /= ring.length;
      const [x, z] = project(lat, lon);
      this.xz[i * 2] = x;
      this.xz[i * 2 + 1] = z;
      this.hex[i] = map.indexOf(latLngToCell(lat, lon, map.res));
      c.set(reservoirColor(s.aca?.percentFull ?? null)).toArray(colors, i * 3);
    });
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 16,
      sizeAttenuation: false, // same size on screen at any zoom
      vertexColors: true,
      map: dotTexture(),
      alphaTest: 0.5,
      depthTest: false,
    });
    this.object = new THREE.Points(geom, mat);
    this.object.renderOrder = 10;
  }

  setExaggeration(exaggeration: number): void {
    const pos = this.object.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < this.items.length; i++) {
      const h = this.hex[i];
      const y = h < 0 ? SEA_TOP_KM : heightKm(this.map.rows[h][1], exaggeration);
      pos.setXYZ(i, this.xz[i * 2], y + 0.1, this.xz[i * 2 + 1]);
    }
    pos.needsUpdate = true;
    this.object.geometry.computeBoundingSphere();
  }

  /** Index of the reservoir drawn within `px` pixels of a screen point. */
  pick(clientX: number, clientY: number, camera: THREE.Camera, width: number, height: number, px = 10): number {
    const pos = this.object.geometry.getAttribute('position') as THREE.BufferAttribute;
    let best = -1, bestD = px;
    for (let i = 0; i < this.items.length; i++) {
      this.world.fromBufferAttribute(pos, i).project(camera);
      if (this.world.z > 1) continue; // behind the camera
      const sx = ((this.world.x + 1) / 2) * width, sy = ((1 - this.world.y) / 2) * height;
      const d = Math.hypot(sx - clientX, sy - clientY);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  dispose(): void {
    this.object.geometry.dispose();
    const m = this.object.material as THREE.PointsMaterial;
    m.map?.dispose();
    m.dispose();
  }
}
