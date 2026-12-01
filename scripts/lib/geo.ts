// Minimal GeoJSON helpers (no external GIS dependency).
export type Ring = number[][]; // [lon, lat][]
export type Polygon = Ring[]; // outer ring + holes
export interface Feature<P = Record<string, unknown>> {
  type: 'Feature';
  properties: P;
  geometry: { type: 'Polygon'; coordinates: Polygon } | { type: 'MultiPolygon'; coordinates: Polygon[] };
}
export interface FeatureCollection<P = Record<string, unknown>> {
  type: 'FeatureCollection';
  features: Feature<P>[];
}

export function polygonsOf(f: Feature): Polygon[] {
  return f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
}

export type BBox = [number, number, number, number];

export function bboxOf(polys: Polygon[]): BBox {
  const b: BBox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of polys) for (const [x, y] of p[0]) {
    if (x < b[0]) b[0] = x;
    if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x;
    if (y > b[3]) b[3] = y;
  }
  return b;
}

function inRing(x: number, y: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInPolygons(x: number, y: number, polys: Polygon[]): boolean {
  for (const p of polys) {
    if (!inRing(x, y, p[0])) continue;
    let hole = false;
    for (let k = 1; k < p.length; k++) if (inRing(x, y, p[k])) { hole = true; break; }
    if (!hole) return true;
  }
  return false;
}

/** Spatial lookup: which feature contains a point. Uses bbox pre-filter. */
export class PolygonIndex<T> {
  private items: { bbox: BBox; polys: Polygon[]; value: T }[] = [];
  add(polys: Polygon[], value: T): void {
    this.items.push({ bbox: bboxOf(polys), polys, value });
  }
  find(x: number, y: number): T | undefined {
    for (const it of this.items) {
      const b = it.bbox;
      if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
      if (pointInPolygons(x, y, it.polys)) return it.value;
    }
    return undefined;
  }
}

/** Round coordinates to `d` decimals and drop consecutive duplicates. */
export function roundPolygons(polys: Polygon[], d: number): Polygon[] {
  const f = 10 ** d;
  return polys
    .map((p) =>
      p
        .map((ring) => {
          const out: Ring = [];
          for (const [x, y] of ring) {
            const q = [Math.round(x * f) / f, Math.round(y * f) / f];
            const last = out[out.length - 1];
            if (!last || last[0] !== q[0] || last[1] !== q[1]) out.push(q);
          }
          return out;
        })
        .filter((r) => r.length >= 4),
    )
    .filter((p) => p.length > 0);
}

/** Douglas–Peucker simplification in degrees (tolerance ~ metres / 111 000). */
export function simplifyLine(pts: number[][], tol: number): number[][] {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  const kx = Math.cos((41.7 * Math.PI) / 180); // lon scale at Catalonia's latitude
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = (bx - ax) * kx, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let maxD = -1, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = (pts[i][0] - ax) * kx, py = pts[i][1] - ay;
      let t = len2 ? (px * dx + py * dy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const ex = px - t * dx, ey = py - t * dy;
      const d = ex * ex + ey * ey;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol * tol) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

export const roundCoords = (pts: number[][], d = 4) => {
  const f = 10 ** d;
  return pts.map(([x, y]) => [Math.round(x * f) / f, Math.round(y * f) / f]);
};
