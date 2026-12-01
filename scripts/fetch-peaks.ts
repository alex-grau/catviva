// Peaks from the ICGC INSPIRE geographical names (DATA_PLAN.md §6b).
// NamedPlace points with localType "Elevació 2 (cim, pic, tossal, turó...)".
// GML is EPSG:4258 lat lon (swapped; ETRS89 treated as WGS84, < 1 m).
// The names data has no heights: each peak's elevation is sampled from the
// ICGC DEM (20 m overview, max within ±1 pixel) and labelled as such.
import { readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  fetchCached, writeOutput, registerSources, downloadDate, fail, log, round, RAW_DIR, CC_BY_4,
} from './lib/common.ts';
import { readFeatures, find, findAll, textOf, posListLonLat, assert4258 } from './lib/gml.ts';
import { loadRaster, toUtm } from './lib/raster.ts';
import { DEM_FILE, DEM_URL } from './fetch-rasters.ts';

const NAMES_URL = 'https://datacloud.ide.cat/geodades/inspire-noms-geografics/inspire-noms-geografics-etrs89-geo.zip';
const NAMES_REL = 'icgc-noms/inspire-noms-geografics-etrs89-geo.zip';
const PEAK_TYPE = 'Elevació 2 (cim, pic, tossal, turó...)';

async function main() {
  console.log('▶ peaks (ICGC geographical names + DEM)');
  const zip = await fetchCached(NAMES_URL, NAMES_REL, { maxAgeHours: 24 * 30 });
  const dir = join(RAW_DIR, 'icgc-noms', 'unzipped');
  if (!existsSync(dir) || (await readdir(dir)).length === 0) {
    try {
      execFileSync('unzip', ['-o', '-q', zip, '-d', dir]);
    } catch (e) {
      fail(`could not unzip ${zip} (is "unzip" installed?): ${(e as Error).message}`);
    }
  }
  const files = (await readdir(dir)).filter((f) => f.endsWith('.gml')).sort();
  if (files.length < 40) fail(`expected ~43 comarca GML files in the names zip, found ${files.length}`);

  const peaks = new Map<string, { id: string; name: string; lon: number; lat: number }>();
  let places = 0;
  for (const f of files) {
    places += await readFeatures(join(dir, f), (el) => {
      if (!el.name.endsWith('NamedPlace')) return;
      const lt = find(el, 'localType');
      if (textOf(lt && find(lt, 'LocalisedCharacterString')) !== PEAK_TYPE) return;
      const pt = find(el, 'Point');
      if (!pt) return;
      assert4258(pt);
      const [[lon, lat]] = posListLonLat({ ...find(pt, 'pos')!, attrs: { srsDimension: '2' } });
      const id = el.attrs['gml:id'];
      const name = textOf(findAll(el, 'text')[0]);
      if (!name) fail(`peak ${id} has no name`);
      peaks.set(id, { id, name, lon, lat }); // de-duplicates peaks listed in two comarques
    });
  }
  log(`${places} named places in ${files.length} files, ${peaks.size} peaks`);
  if (peaks.size < 1000) fail(`only ${peaks.size} peaks found — format changed?`);

  const dem = await loadRaster(DEM_FILE);
  const out = [...peaks.values()].map((p) => {
    const [x, y] = toUtm.forward([p.lon, p.lat]);
    let best = -Infinity;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const v = dem.at(x + dx * dem.meta.pixelX, y + dy * dem.meta.pixelY);
      if (v !== dem.meta.nodata && v > best) best = v;
    }
    return { name: p.name, lon: round(p.lon, 5), lat: round(p.lat, 5), elevDem: best === -Infinity ? null : round(best * dem.meta.scale) };
  }).sort((a, b) => (b.elevDem ?? -1) - (a.elevDem ?? -1));

  const estats = out.find((p) => p.name === "Pica d'Estats");
  if (!estats) fail("Pica d'Estats not found among peaks");
  log(`highest: ${out.slice(0, 5).map((p) => `${p.name} ${p.elevDem} m`).join(', ')}`);
  log(`Pica d'Estats: ${estats.elevDem} m (DEM)`);

  await writeOutput('peaks.json', { elevationSource: 'ICGC DEM 20 m overview (max within ±20 m)', peaks: out });
  await registerSources('peaks.json', [
    {
      name: 'Noms geogràfics INSPIRE de Catalunya', publisher: 'Institut Cartogràfic i Geològic de Catalunya (ICGC)',
      url: NAMES_URL, licence: CC_BY_4, downloaded: await downloadDate(NAMES_REL),
      note: `NamedPlace with localType "${PEAK_TYPE}"`,
    },
    {
      name: "Model d'elevacions del terreny de Catalunya 5 m (2021-2023)", publisher: 'Institut Cartogràfic i Geològic de Catalunya (ICGC)',
      url: DEM_URL, licence: CC_BY_4, downloaded: dem.meta.downloaded, note: 'Peak heights sampled from the 20 m overview',
    },
  ]);
}

if (import.meta.main) await main();
