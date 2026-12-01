// Build the H3 hex grid of Catalonia (SPEC.md "Hex map").
// For every H3 cell whose centre lies inside the ICGC boundary of Catalonia
// (1:50 000), compute from the cached official data:
//   - mean / min / max elevation (ICGC DEM, 20 m overview)
//   - dominant land-cover class (MCSC 2024, 16 m overview; mode, nodata ignored)
//   - municipality and comarca (ICGC 1:50 000, by cell centre)
//   - flags: river (watercourse >= MIN_RIVER_KM crosses the cell),
//            standing water (cell centre inside a lake/reservoir polygon, or
//            the polygon is too small to contain any cell centre and this
//            cell holds its first vertex)
// Hex geometry (lon/lat from h3-js) is projected to EPSG:25831 with proj4 so
// that raster pixels are tested in the rasters' own CRS.
import { polygonToCells, cellToBoundary, cellToLatLng, latLngToCell, getHexagonAreaAvg, UNITS } from 'h3-js';
import { readJson, writeOutput, registerSources, downloadDate, fail, log, round, CC_BY_4 } from './lib/common.ts';
import { type Feature, polygonsOf, PolygonIndex, pointInPolygons, type Polygon } from './lib/geo.ts';
import { loadRaster, toUtm, type Raster } from './lib/raster.ts';
import { LANDCOVER, LANDCOVER_NODATA } from './lib/landcover.ts';
import { BOUNDARY_FILES, fetchBoundaryFile } from './fetch-boundaries.ts';
import { DEM_FILE, LC_FILE, DEM_URL, LC_URL } from './fetch-rasters.ts';
import { WATER_DERIVED, MIN_RIVER_KM, type WaterDerived } from './fetch-water.ts';
import { existsSync } from 'node:fs';

const RESOLUTIONS = (process.env.HEX_RES ?? '8,7').split(',').map(Number);
const FLAG_RIVER = 1;
const FLAG_WATER = 2;

/** Pixel centres of `r` inside the (UTM) polygon `poly`. */
function forEachPixelIn(r: Raster, poly: number[][], fn: (v: number) => void) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of poly) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const { originX, originY, pixelX, pixelY, width, height } = r.meta;
  const c0 = Math.max(0, Math.floor((minX - originX) / pixelX));
  const c1 = Math.min(width - 1, Math.floor((maxX - originX) / pixelX));
  const r0 = Math.max(0, Math.floor((originY - maxY) / pixelY));
  const r1 = Math.min(height - 1, Math.floor((originY - minY) / pixelY));
  const n = poly.length;
  for (let row = r0; row <= r1; row++) {
    const y = originY - (row + 0.5) * pixelY;
    // Scanline: x-intervals where the row crosses the polygon.
    const xs: number[] = [];
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y)) xs.push(xi + ((y - yi) * (xj - xi)) / (yj - yi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const ca = Math.max(c0, Math.ceil((xs[k] - originX) / pixelX - 0.5));
      const cb = Math.min(c1, Math.floor((xs[k + 1] - originX) / pixelX - 0.5));
      const base = row * width;
      for (let c = ca; c <= cb; c++) fn(r.data[base + c]);
    }
  }
}

function densify(line: number[][], stepDeg: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const [x0, y0] = line[i], [x1, y1] = line[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / stepDeg));
    for (let k = 0; k < n; k++) out.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
  }
  out.push(line[line.length - 1]);
  return out;
}

async function buildRes(res: number, ctx: {
  catalonia: Polygon[]; munIndex: PolygonIndex<{ code: string; comarca: string }>;
  dem: Raster; lc: Raster; water: WaterDerived; waterIds: Map<string, number>;
}) {
  const t0 = Date.now();
  const cells = new Set<string>();
  for (const poly of ctx.catalonia) for (const c of polygonToCells(poly, res, true)) cells.add(c);
  const list = [...cells].sort();
  log(`r${res}: ${list.length} cells (avg ${getHexagonAreaAvg(res, UNITS.km2).toFixed(3)} km²)`);

  // River flags: sample main rivers every ~50 m.
  const riverCells = new Set<string>();
  for (const r of ctx.water.rivers) {
    if (r.km < MIN_RIVER_KM) continue;
    for (const [lon, lat] of densify(r.line, 50 / 111000)) riverCells.add(latLngToCell(lat, lon, res));
  }
  // Standing water: cell centres inside polygons; tiny lakes get their first vertex's cell.
  const waterOf = new Map<string, number>();
  for (const s of ctx.water.standing) {
    const idx = ctx.waterIds.get(s.id)!;
    let any = false;
    for (const p of s.polygons) for (const c of polygonToCells(p, res, true)) { waterOf.set(c, idx); any = true; }
    if (!any) {
      const [lon, lat] = s.polygons[0][0][0];
      const c = latLngToCell(lat, lon, res);
      if (!waterOf.has(c)) waterOf.set(c, idx);
    }
  }

  const rows: (string | number | null)[][] = [];
  let noMuni = 0, noDem = 0, noLc = 0;
  const counts = new Uint32Array(42);
  for (const h of list) {
    const ring = cellToBoundary(h, true).map(([lon, lat]) => toUtm.forward([lon, lat]));
    // Elevation (stored as decimetres).
    let sum = 0, n = 0, mn = Infinity, mx = -Infinity;
    const demNd = ctx.dem.meta.nodata;
    forEachPixelIn(ctx.dem, ring, (v) => {
      if (v === demNd) return;
      sum += v; n++;
      if (v < mn) mn = v; if (v > mx) mx = v;
    });
    // Land cover mode.
    counts.fill(0);
    forEachPixelIn(ctx.lc, ring, (v) => { counts[v]++; });
    let best = LANDCOVER_NODATA, bestN = 0;
    for (let k = 1; k <= 41; k++) if (counts[k] > bestN) { best = k; bestN = counts[k]; }
    // Municipality by cell centre.
    const [lat, lon] = cellToLatLng(h);
    const mun = ctx.munIndex.find(lon, lat);
    if (!mun) noMuni++;
    if (!n) noDem++;
    if (!bestN) noLc++;
    const flags = (riverCells.has(h) ? FLAG_RIVER : 0) | (waterOf.has(h) ? FLAG_WATER : 0);
    rows.push([
      h,
      n ? round((sum / n) * 0.1) : null,
      n ? round(mn * 0.1) : null,
      n ? round(mx * 0.1) : null,
      bestN ? best : null,
      mun?.code ?? null,
      mun?.comarca ?? null,
      flags,
      waterOf.get(h) ?? null,
    ]);
  }
  log(`r${res}: built in ${((Date.now() - t0) / 1000).toFixed(1)} s; ` +
    `${riverCells.size} river cells, ${waterOf.size} water cells; ` +
    `missing: municipality ${noMuni}, elevation ${noDem}, land cover ${noLc}`);
  // Cell centres are inside Catalonia, so every cell must have a municipality
  // and elevation. A few coastal cells may have no land-cover pixels (sea = nodata).
  if (noMuni > list.length * 0.001) fail(`r${res}: ${noMuni} cells without municipality`);
  if (noDem > list.length * 0.001) fail(`r${res}: ${noDem} cells without elevation`);

  await writeOutput(`hexes-r${res}.json`, {
    res,
    columns: ['h3', 'elevMean', 'elevMin', 'elevMax', 'landcover', 'municipality', 'comarca', 'flags', 'water'],
    flags: { river: FLAG_RIVER, water: FLAG_WATER },
    notes: {
      elev: 'metres, ICGC DEM 20 m overview; null = no DEM pixels',
      landcover: 'MCSC pixel class 1–41 (see landcover-legend.json); mode of 16 m pixels; null = only nodata (sea)',
      municipality: 'ICGC CODIMUNI of the cell centre',
      water: 'index into water.json "standing" array',
      river: `watercourse >= ${MIN_RIVER_KM} km crosses the cell`,
    },
    cells: rows,
  });
  return rows;
}

async function main() {
  console.log('▶ hexes');
  if (!existsSync(WATER_DERIVED)) fail('water data missing — run "npm run data:water" first');
  const [cat, mun] = await Promise.all([
    fetchBoundaryFile(BOUNDARY_FILES.catalunya50k),
    fetchBoundaryFile(BOUNDARY_FILES.municipis50k),
  ]);
  const catalonia = cat.features.flatMap((f) => polygonsOf(f));
  const munIndex = new PolygonIndex<{ code: string; comarca: string }>();
  for (const f of mun.features as Feature<{ CODIMUNI: string; CODICOMAR: string }>[]) {
    munIndex.add(polygonsOf(f), { code: f.properties.CODIMUNI, comarca: f.properties.CODICOMAR });
  }
  const water = await readJson<WaterDerived>(WATER_DERIVED);
  // water.json keeps hydro order, so the index matches its "standing" array.
  const waterIds = new Map(water.standing.map((s, i) => [s.id, i]));
  const [dem, lc] = await Promise.all([loadRaster(DEM_FILE), loadRaster(LC_FILE)]);

  for (const res of RESOLUTIONS) await buildRes(res, { catalonia, munIndex, dem, lc, water, waterIds });

  await writeOutput('landcover-legend.json', LANDCOVER);
  const icgc = 'Institut Cartogràfic i Geològic de Catalunya (ICGC)';
  const sources = [
    { name: "Model d'elevacions del terreny de Catalunya 5 m (2021-2023)", publisher: icgc, url: DEM_URL, licence: CC_BY_4, downloaded: dem.meta.downloaded, note: '20 m overview' },
    { name: 'Mapa de Cobertes del Sòl de Catalunya (MCSC) 2024', publisher: 'ICGC / CREAF', url: LC_URL, licence: CC_BY_4, downloaded: lc.meta.downloaded, note: '16 m overview' },
    { name: 'Divisions administratives de Catalunya, 1:50 000', publisher: icgc, url: 'https://datacloud.icgc.cat/datacloud/divisions-administratives/vigent/json_unzip/', licence: CC_BY_4, downloaded: await downloadDate(`icgc-divisions/${BOUNDARY_FILES.municipis50k}`) },
    { name: 'Hidrografia INSPIRE de Catalunya (física)', publisher: icgc, url: 'https://datacloud.ide.cat/geodades/inspire-hidrografia/inspire-hidrografia-fisica-etrs89-geo.gml', licence: CC_BY_4, downloaded: await downloadDate('icgc-hidrografia/inspire-hidrografia-fisica-etrs89-geo.gml') },
  ];
  for (const res of RESOLUTIONS) await registerSources(`hexes-r${res}.json`, sources);
  await registerSources('landcover-legend.json', [{
    name: 'Mapa de Cobertes del Sòl de Catalunya de 2009 amb llegenda simplificada a 41 classes — especificacions tècniques (Annex D)',
    publisher: 'ICGC / CREAF', url: 'https://datacloud.ide.cat/especificacions/cobertes-sol-2009-simplificat-v1r0-esp-02ca-20191113.pdf',
    licence: CC_BY_4, downloaded: lc.meta.downloaded, note: '"terrain" grouping is our own presentation choice',
  }]);
}

if (import.meta.main) await main();
