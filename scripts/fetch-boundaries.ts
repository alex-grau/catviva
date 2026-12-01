// ICGC administrative divisions (DATA_PLAN.md §2).
// Source files are GeoJSON in EPSG:4326 lon/lat (json_unzip/ folder), so no
// reprojection is needed. Outputs simplified display boundaries; build-hexes
// reads the 1:50 000 raw files directly for accurate hex assignment.
import {
  fetchCached, readJson, writeOutput, registerSources, downloadDate, fail, log, CC_BY_4,
} from './lib/common.ts';
import { type FeatureCollection, polygonsOf, roundPolygons } from './lib/geo.ts';

const BASE = 'https://datacloud.icgc.cat/datacloud/divisions-administratives/vigent/json_unzip/';
const META = 'https://catalegs.ide.cat/geonetwork/srv/cat/catalog.search#/metadata/divisions-administratives-v2r2-20260120';

export const BOUNDARY_FILES = {
  catalunya50k: 'divisions-administratives-catalunya-50000.json',
  municipis50k: 'divisions-administratives-municipis-50000.json',
  comarques1m: 'divisions-administratives-comarques-1000000.json',
  municipis1m: 'divisions-administratives-municipis-1000000.json',
  catalunya250k: 'divisions-administratives-catalunya-250000.json',
} as const;

export const rawBoundaryPath = (f: string) => `icgc-divisions/${f}`;

export async function fetchBoundaryFile(f: string): Promise<FeatureCollection> {
  const p = await fetchCached(BASE + f, rawBoundaryPath(f));
  const fc = await readJson<FeatureCollection>(p);
  if (fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) fail(`${f} is not a FeatureCollection`);
  // Sanity check: first coordinate must look like lon/lat in Catalonia.
  const [x, y] = polygonsOf(fc.features[0])[0][0][0];
  if (!(x > 0 && x < 3.5 && y > 40 && y < 43)) fail(`${f}: coordinates (${x}, ${y}) are not lon/lat in Catalonia — format changed?`);
  return fc;
}

function requireProps(fc: FeatureCollection, file: string, props: string[]): void {
  for (const p of props) {
    if (!fc.features.every((f) => f.properties[p] !== undefined && f.properties[p] !== null)) {
      fail(`${file}: property ${p} missing on some features — format changed?`);
    }
  }
}

async function main() {
  console.log('▶ boundaries (ICGC)');
  const files = Object.values(BOUNDARY_FILES);
  const fcs = Object.fromEntries(await Promise.all(files.map(async (f) => [f, await fetchBoundaryFile(f)] as const)));

  const mun50 = fcs[BOUNDARY_FILES.municipis50k];
  requireProps(mun50, BOUNDARY_FILES.municipis50k, ['CODIMUNI', 'NOMMUNI', 'CODICOMAR', 'NOMCOMAR']);
  if (mun50.features.length !== 947) fail(`expected 947 municipalities, got ${mun50.features.length}`);
  const cat = fcs[BOUNDARY_FILES.catalunya50k];
  if (cat.features.length < 1) fail('Catalonia boundary is empty');

  // Display boundaries: 1:1 000 000, 4 decimals (~10 m), code-only properties.
  const com1m = fcs[BOUNDARY_FILES.comarques1m];
  requireProps(com1m, BOUNDARY_FILES.comarques1m, ['CODICOMAR', 'NOMCOMAR']);
  const mun1m = fcs[BOUNDARY_FILES.municipis1m];
  requireProps(mun1m, BOUNDARY_FILES.municipis1m, ['CODIMUNI']);
  const cat250 = fcs[BOUNDARY_FILES.catalunya250k];

  const slim = (fc: FeatureCollection, keep: string[]) => ({
    type: 'FeatureCollection',
    features: fc.features.map((f) => ({
      type: 'Feature',
      properties: Object.fromEntries(keep.map((k) => [k.toLowerCase(), f.properties[k]])),
      geometry: { type: 'MultiPolygon', coordinates: roundPolygons(polygonsOf(f), 4) },
    })),
  });

  await writeOutput('boundaries-catalunya.json', slim(cat250, []));
  await writeOutput('boundaries-comarques.json', slim(com1m, ['CODICOMAR', 'NOMCOMAR']));
  await writeOutput('boundaries-municipis.json', slim(mun1m, ['CODIMUNI']));
  log(`${com1m.features.length} comarques, ${mun1m.features.length} municipalities`);

  const src = async (f: string, scale: string) => ({
    name: `Divisions administratives de Catalunya, ${scale}`,
    publisher: 'Institut Cartogràfic i Geològic de Catalunya (ICGC)',
    url: BASE + f,
    licence: CC_BY_4,
    downloaded: await downloadDate(rawBoundaryPath(f)),
    note: `Metadata: ${META}`,
  });
  await registerSources('boundaries-catalunya.json', [await src(BOUNDARY_FILES.catalunya250k, '1:250 000')]);
  await registerSources('boundaries-comarques.json', [await src(BOUNDARY_FILES.comarques1m, '1:1 000 000')]);
  await registerSources('boundaries-municipis.json', [await src(BOUNDARY_FILES.municipis1m, '1:1 000 000')]);
}

if (import.meta.main) await main();
