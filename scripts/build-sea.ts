// Sea hexes for the animated sea (SPEC "animated sea"; DATA_PLAN.md §8).
//
// Source: ICGC "Línia de costa v1.0" (official coastline, CC BY 4.0), GeoJSON
// LineStrings in lon/lat (EPSG:4326, no `crs` member, same as the other
// json_unzip/ files). ICGC publishes one file per survey; we use the most
// recent *complete* survey (file name linia-costa-v1r0-YYYYMM-YYYYMM.json).
// Files with a suffix ("-temporal-<storm>", "-batimetria") are partial
// surveys and are skipped.
//
// A cell is sea when:
//   1. its centre is outside the ICGC 1:50 000 boundary of Catalonia,
//   2. its centre is within SEA_KM of the official coastline, and
//   3. the coast lies between it and Catalonia: stepping from the cell centre
//      past its nearest natural coastline point (by 0.05, 0.1, 0.3 or 1 km) lands
//      inside the Catalonia boundary. Port structures (SUBTRAM_TIPUS "Ports":
//      breakwaters, quays) are ignored for this test, because past a
//      breakwater there is harbour water, not land. This keeps French and Valencian land near the
//      border ends out of the sea, and
//   4. as a further safeguard at the two ends of the Catalan coast, it is not
//      north of the coastline's northernmost point (the French border at
//      Portbou), nor on the Valencian side of a line running south-east
//      (bearing 135°) from its southernmost point (the Sénia mouth).
// Then enclosed holes are filled: a connected group of at most 60 cells that
// are neither land (centre in Catalonia) nor sea, surrounded only by land and
// sea, and next to the sea or within 2 km of the coastline, becomes sea (harbour basins, the Delta bays, water around small
// islands). Land across the border joins France or Valencia, which never
// closes within 60 cells, so it is never filled.
// Rules 2–4 and the hole filling are presentation choices (how far out we draw the sea), not
// official data. Distances use a local equirectangular projection in km
// (lat0 = 41.7°), accurate to ~1% here.
import { latLngToCell, cellToLatLng, polygonToCells, gridDisk } from 'h3-js';
import {
  fetchCached, readJson, writeOutput, registerSources, downloadDate, fail, log, round, CC_BY_4,
} from './lib/common.ts';
import { polygonsOf, pointInPolygons } from './lib/geo.ts';
import { BOUNDARY_FILES, fetchBoundaryFile, rawBoundaryPath } from './fetch-boundaries.ts';
import { readFile } from 'node:fs/promises';

const COAST_DIR = 'https://datacloud.icgc.cat/datacloud/linia-costa/json_unzip/';
const COAST_META = 'https://catalegs.ide.cat/geonetwork/srv/cat/catalog.search#/metadata/linia-costa-v1r0';
const DIVISIONS_URL = 'https://datacloud.icgc.cat/datacloud/divisions-administratives/vigent/json_unzip/';
const RESOLUTIONS = (process.env.HEX_RES ?? '8,7').split(',').map(Number);
const SEA_KM = 25;

const LAT0 = 41.7;
const KY = 110.574;
const KX = 111.32 * Math.cos((LAT0 * Math.PI) / 180);
const toKm = (lon: number, lat: number): [number, number] => [lon * KX, lat * KY];

interface LineFeature {
  properties: Record<string, unknown>;
  geometry: { type: 'LineString'; coordinates: number[][] } | { type: 'MultiLineString'; coordinates: number[][][] };
}

/** Pick the latest complete survey from the directory listing. */
async function latestCoastFile(): Promise<string> {
  const listing = await fetchCached(COAST_DIR, 'linia-costa/_listing.html', { maxAgeHours: 24 * 7, expectType: /html/ });
  const html = await readFile(listing, 'utf8');
  const names = [...html.matchAll(/linia-costa-v1r0-(\d{6})-(\d{6})\.json"/g)].map((m) => ({ name: m[0].slice(0, -1), end: m[2] }));
  if (names.length === 0) fail(`no complete coastline survey (linia-costa-v1r0-YYYYMM-YYYYMM.json) listed at ${COAST_DIR} — format changed?`);
  names.sort((a, b) => a.end.localeCompare(b.end));
  return names[names.length - 1].name;
}

/** Coastline as segments in km, with a coarse grid for nearest-distance queries. */
class CoastIndex {
  private grid = new Map<string, number[]>(); // bucket → flat [x1,y1,x2,y2,...]
  private readonly cell = SEA_KM; // bucket size (km); searching 3×3 buckets covers SEA_KM
  constructor(lines: number[][][]) {
    for (const l of lines) {
      for (let i = 1; i < l.length; i++) {
        const [x1, y1] = toKm(l[i - 1][0], l[i - 1][1]);
        const [x2, y2] = toKm(l[i][0], l[i][1]);
        const key = this.key((x1 + x2) / 2, (y1 + y2) / 2);
        let b = this.grid.get(key);
        if (!b) this.grid.set(key, (b = []));
        b.push(x1, y1, x2, y2);
      }
    }
  }
  private key(x: number, y: number): string {
    return `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`;
  }
  /** Nearest coastline point (km) and its distance; d = Infinity if > cell size away. */
  nearest(x: number, y: number): { d: number; px: number; py: number } {
    const gx = Math.floor(x / this.cell), gy = Math.floor(y / this.cell);
    let best = Infinity, px = 0, py = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const b = this.grid.get(`${gx + dx},${gy + dy}`);
      if (!b) continue;
      for (let i = 0; i < b.length; i += 4) {
        const ax = b[i], ay = b[i + 1], ex = b[i + 2] - ax, ey = b[i + 3] - ay;
        const len2 = ex * ex + ey * ey;
        const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / len2)) : 0;
        const qx = ax + t * ex, qy = ay + t * ey;
        const d = Math.hypot(x - qx, y - qy);
        if (d < best) { best = d; px = qx; py = qy; }
      }
    }
    return { d: best, px, py };
  }
}

async function main() {
  console.log('▶ sea (ICGC coastline)');
  const file = await latestCoastFile();
  const rawRel = `linia-costa/${file}`;
  const coast = await readJson<{ type: string; features: LineFeature[] }>(await fetchCached(COAST_DIR + file, rawRel));
  if (coast.type !== 'FeatureCollection' || !Array.isArray(coast.features) || coast.features.length === 0) {
    fail(`${file} is not a non-empty FeatureCollection — format changed?`);
  }
  const lines: number[][][] = [];
  const natural: number[][][] = []; // everything except port structures
  for (const f of coast.features) {
    const g = f.geometry;
    const ls = g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : null;
    if (!ls) fail(`${file}: unexpected geometry type ${g?.type} — format changed?`);
    const kind = f.properties.SUBTRAM_TIPUS;
    if (typeof kind !== 'string') fail(`${file}: SUBTRAM_TIPUS missing — format changed?`);
    lines.push(...ls);
    if (kind !== 'Ports') natural.push(...ls);
  }
  if (natural.length === 0 || natural.length === lines.length) fail(`${file}: expected both port and non-port coastline segments`);
  // Extremes of the coastline: north end (French border) and south end (Sénia).
  let north = [0, -Infinity], south = [0, Infinity];
  for (const l of lines) for (const p of l) {
    if (!(p[0] > 0 && p[0] < 3.5 && p[1] > 40 && p[1] < 43)) fail(`${file}: coordinate (${p}) is not lon/lat in Catalonia — format changed?`);
    if (p[1] > north[1]) north = p;
    if (p[1] < south[1]) south = p;
  }
  // The complete coast runs from ~42.43°N (Portbou) to ~40.52°N (Sénia mouth).
  if (north[1] < 42.4 || south[1] > 40.6) fail(`${file} does not span the whole coast (lat ${south[1]}–${north[1]}) — not a complete survey?`);
  log(`${file}: ${coast.features.length} features; north end ${north.map((v) => v.toFixed(4))}, south end ${south.map((v) => v.toFixed(4))}`);

  const index = new CoastIndex(lines);
  const naturalIndex = new CoastIndex(natural);
  const [sx, sy] = toKm(south[0], south[1]);
  const dirX = Math.SQRT1_2, dirY = -Math.SQRT1_2; // bearing 135° (south-east)
  const seaSideOfSouthCut = (x: number, y: number) => dirX * (y - sy) - dirY * (x - sx) >= 0;

  const cat = await fetchBoundaryFile(BOUNDARY_FILES.catalunya50k);
  const catalonia = cat.features.flatMap((f) => polygonsOf(f));
  // Rule 3: continue from the cell centre through the nearest coast point.
  const landBeyondCoast = (x: number, y: number, px: number, py: number, d: number) => {
    if (d === 0) return false;
    for (const step of [0.05, 0.1, 0.3, 1.0]) {
      const k = (d + step) / d;
      const lon = (x + (px - x) * k) / KX, lat = (y + (py - y) * k) / KY;
      if (pointInPolygons(lon, lat, catalonia)) return true;
    }
    return false;
  };

  for (const res of RESOLUTIONS) {
    // Candidate cells: a box around the coast, padded by more than SEA_KM.
    const pad = 0.4;
    const box = [[
      [0.0, south[1] - pad], [north[0] + pad + 0.3, south[1] - pad],
      [north[0] + pad + 0.3, north[1]], [0.0, north[1]], [0.0, south[1] - pad],
    ]];
    const cells: [string, number][] = [];
    const nearCoast: string[] = []; // non-Catalonia cells within 2 km of the coast
    for (const h of polygonToCells(box, res, true)) {
      const [lat, lon] = cellToLatLng(h);
      if (lat > north[1]) continue; // rule 4, north cut
      const [x, y] = toKm(lon, lat);
      if (!seaSideOfSouthCut(x, y)) continue; // rule 4, south cut
      const { d } = index.nearest(x, y);
      if (d > SEA_KM) continue; // rule 2
      if (pointInPolygons(lon, lat, catalonia)) continue; // rule 1
      if (d <= 2) nearCoast.push(h);
      const nat = naturalIndex.nearest(x, y);
      if (!landBeyondCoast(x, y, nat.px, nat.py, nat.d)) continue; // rule 3
      cells.push([h, round(d, 1)]);
    }
    if (cells.length === 0) fail(`r${res}: no sea cells found`);
    // Fill enclosed holes (see header).
    const sea = new Map(cells);
    const isLand = new Map<string, boolean>();
    const land = (h: string) => {
      let v = isLand.get(h);
      if (v === undefined) {
        const [la, lo] = cellToLatLng(h);
        isLand.set(h, (v = pointInPolygons(lo, la, catalonia)));
      }
      return v;
    };
    // Flood each candidate hole through cells that are neither land nor sea;
    // a group that closes within MAX_HOLE cells is enclosed, so it becomes sea.
    const MAX_HOLE = 60;
    const notHole = new Set<string>();
    let filled = 0;
    // Start from every neighbour of the sea, and from cells near the coast
    // (a harbour basin can be enclosed by land alone).
    const starts = [...[...sea.keys()].flatMap((h) => gridDisk(h, 1)), ...nearCoast];
    {
      for (const start of starts) {
        if (sea.has(start) || notHole.has(start) || land(start)) continue;
        const group = new Set([start]);
        const queue = [start];
        let open = false;
        while (queue.length && !open) {
          for (const m of gridDisk(queue.pop()!, 1)) {
            if (group.has(m) || sea.has(m) || land(m)) continue;
            if (notHole.has(m) || group.size >= MAX_HOLE) { open = true; break; }
            group.add(m);
            queue.push(m);
          }
        }
        if (open) {
          for (const g of group) notHole.add(g);
          continue;
        }
        for (const g of group) {
          const [la, lo] = cellToLatLng(g);
          sea.set(g, round(index.nearest(...toKm(lo, la)).d, 1));
          filled++;
        }
      }
    }
    cells.length = 0;
    cells.push(...sea);
    log(`r${res}: filled ${filled} enclosed holes`);
    // Sanity: a point well offshore of Barcelona must be sea.
    const probe = latLngToCell(41.3, 2.3, res);
    if (!cells.some(([h]) => h === probe)) fail(`r${res}: the sea off Barcelona (41.3, 2.3) is not marked as sea`);
    cells.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    log(`r${res}: ${cells.length} sea cells within ${SEA_KM} km of the coast`);
    await writeOutput(`sea-r${res}.json`, {
      res,
      columns: ['h3', 'coastKm'],
      notes: {
        coastKm: 'distance (km) from the cell centre to the ICGC coastline',
        rule: `cell centre outside Catalonia, within ${SEA_KM} km of the coastline, with Catalonia just beyond its nearest coastline point, south of the coastline's northern end (French border) and on the sea side of a 135° line from its southern end (Sénia mouth)`,
      },
      cells,
    });
    await registerSources(`sea-r${res}.json`, [
      {
        name: 'Línia de costa v1.0',
        publisher: 'Institut Cartogràfic i Geològic de Catalunya (ICGC)',
        url: COAST_DIR + file,
        licence: CC_BY_4,
        downloaded: await downloadDate(rawRel),
        note: `Most recent complete survey. Metadata: ${COAST_META}`,
      },
      {
        name: 'Divisions administratives de Catalunya, 1:50 000',
        publisher: 'Institut Cartogràfic i Geològic de Catalunya (ICGC)',
        url: DIVISIONS_URL + BOUNDARY_FILES.catalunya50k,
        licence: CC_BY_4,
        downloaded: await downloadDate(rawBoundaryPath(BOUNDARY_FILES.catalunya50k)),
      },
    ]);
  }
}

if (import.meta.main) await main();
