// Rivers, lakes and reservoirs (DATA_PLAN.md §5a, §6a).
//  - ICGC INSPIRE hydrography GML (EPSG:4258, axis order lat lon → swapped
//    to lon/lat; ETRS89 treated as WGS84, < 1 m difference).
//  - ACA daily reservoir levels (Socrata gn9e-3qhr), joined to the ICGC
//    StandingWater polygons through an explicit name table.
//
// `--aca-only` (used by the weekly refresh, `npm run data:refresh`): keep
// water.json's polygons and order exactly as they are (the hex files index
// into that order) and update only the ACA readings and their source entry.
//
// Main rivers: each INSPIRE Watercourse feature is a whole river from source
// to mouth/confluence (e.g. Segre 275 km). Features have no names or stream
// order, so "main river" = length >= MIN_RIVER_KM. Used for both the river
// layer and the hex river flag.
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  fetchCached, writeOutput, registerSources, downloadDate, fail, log, round, RAW_DIR, OUT_DIR, CC_BY_4, GENCAT_OPEN,
  readJson, type SourceRef,
} from './lib/common.ts';
import { readFeatures, find, findAll, textOf, posListLonLat, assert4258 } from './lib/gml.ts';
import { simplifyLine, roundCoords, type Polygon } from './lib/geo.ts';

export const MIN_RIVER_KM = 20;
const HYDRO_URL = 'https://datacloud.ide.cat/geodades/inspire-hidrografia/inspire-hidrografia-fisica-etrs89-geo.gml';
const HYDRO_REL = 'icgc-hidrografia/inspire-hidrografia-fisica-etrs89-geo.gml';
const ACA_API = 'https://analisi.transparenciacatalunya.cat/resource/gn9e-3qhr.json';
const ACA_PAGE = 'https://analisi.transparenciacatalunya.cat/d/gn9e-3qhr';
export const WATER_DERIVED = join(RAW_DIR, 'derived', 'water.json');

/** ACA station name → ICGC StandingWater name. Checked by hand 2026-12-01. */
const ACA_TO_ICGC: Record<string, string> = {
  'Embassament de Darnius Boadella (Darnius)': 'Pantà de Darnius Boadella',
  'Embassament de Foix (Castellet i la Gornal)': 'Pantà de Foix',
  'Embassament de la Baells (Cercs)': 'Pantà de la Baells',
  'Embassament de la Llosa del Cavall (Navès)': 'Pantà de la Llosa del Cavall',
  'Embassament de Riudecanyes': 'Pantà de Riudecanyes',
  'Embassament de Sant Ponç (Clariana de Cardener)': 'Pantà de Sant Ponç',
  'Embassament de Sau (Vilanova de Sau)': 'Pantà de Sau',
  'Embassament de Siurana (Cornudella de Montsant)': 'Pantà de Siurana',
  'Embassament de Susqueda (Osor)': 'Pantà de Susqueda',
};
/** Known stray ACA entry with only a handful of rows (DATA_PLAN.md §5a). */
const ACA_IGNORED = /^Central - /;

export interface WaterDerived {
  rivers: { id: string; km: number; line: number[][] }[];
  standing: { id: string; name: string; kind: string; polygons: Polygon[] }[];
}

/** localType is double-encoded XML in this file: extract the inner value. */
function localTypeOf(f: Parameters<typeof find>[0]): string {
  const lt = find(f, 'localType');
  const raw = textOf(lt && find(lt, 'LocalisedCharacterString'));
  const m = raw.match(/>([^<>]+)<\/gmd:LocalisedCharacterString>\s*$/);
  const v = (m ? m[1] : raw).trim();
  if (!v) fail(`StandingWater ${f.attrs['gml:id']}: empty localType — format changed?`);
  return v;
}

async function parseHydro(path: string): Promise<WaterDerived> {
  const rivers: WaterDerived['rivers'] = [];
  const standing: WaterDerived['standing'] = [];
  const counts: Record<string, number> = {};
  await readFeatures(path, (f) => {
    const type = f.name.split(':')[1];
    counts[type] = (counts[type] ?? 0) + 1;
    const id = f.attrs['gml:id'];
    if (type === 'Watercourse') {
      const ls = find(f, 'LineString');
      const pl = ls && find(ls, 'posList');
      const len = find(f, 'length');
      if (!ls || !pl || !len) fail(`Watercourse ${id} lacks LineString/posList/length`);
      assert4258(ls);
      rivers.push({ id, km: Number(textOf(len)) / 1000, line: posListLonLat(pl) });
    } else if (type === 'StandingWater') {
      const surf = find(f, 'Surface') ?? find(f, 'Polygon') ?? find(f, 'MultiSurface');
      if (!surf) fail(`StandingWater ${id} has no surface geometry`);
      const srsEl = surf.attrs.srsName ? surf : find(f, 'Surface')!;
      assert4258(srsEl);
      const polygons: Polygon[] = [];
      for (const patch of [...findAll(surf, 'PolygonPatch'), ...findAll(surf, 'Polygon')]) {
        const ext = find(patch, 'exterior');
        if (!ext) continue;
        const rings = [posListLonLat(find(ext, 'posList')!)];
        for (const inner of findAll(patch, 'interior')) rings.push(posListLonLat(find(inner, 'posList')!));
        polygons.push(rings);
      }
      if (!polygons.length) fail(`StandingWater ${id}: no polygon rings found`);
      standing.push({ id, name: textOf(find(f, 'text')), kind: localTypeOf(f), polygons });
    }
  });
  log(`hydrography features: ${JSON.stringify(counts)}`);
  if (!counts.Watercourse || !counts.StandingWater) fail('hydrography GML has no Watercourse/StandingWater — format changed?');
  return { rivers, standing };
}

interface AcaRow { dia: string; estaci: string; nivell_absolut?: string; percentatge_volum_embassat?: string; volum_embassat?: string }

async function fetchAca() {
  // Last 14 days is plenty to find each station's latest reading.
  const since = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  const url = `${ACA_API}?$where=${encodeURIComponent(`dia >= '${since}'`)}&$order=dia DESC&$limit=1000`;
  const rel = 'aca/gn9e-3qhr-latest.json';
  const path = await fetchCached(url, rel, { maxAgeHours: 12, expectType: /json/ });
  const rows = JSON.parse(await readFile(path, 'utf8')) as AcaRow[];
  if (!Array.isArray(rows) || !rows.length) fail('ACA gn9e-3qhr returned no rows for the last 14 days');
  for (const k of ['dia', 'estaci', 'percentatge_volum_embassat', 'volum_embassat'] as const) {
    if (!(k in rows[0])) fail(`ACA gn9e-3qhr: column ${k} missing — format changed?`);
  }
  const latest = new Map<string, AcaRow>();
  for (const r of rows) {
    if (ACA_IGNORED.test(r.estaci)) continue;
    if (!(r.estaci in ACA_TO_ICGC)) fail(`ACA station "${r.estaci}" not in the name table — add it after checking`);
    const prev = latest.get(r.estaci);
    if (!prev || r.dia > prev.dia) latest.set(r.estaci, r);
  }
  for (const s of Object.keys(ACA_TO_ICGC)) if (!latest.has(s)) fail(`ACA station "${s}" has no reading in the last 14 days`);
  return { url, rel, latest };
}

const num = (s?: string) => (s === undefined || s === '' ? null : Number(s));
const acaRecord = (r: AcaRow) => ({
  station: r.estaci,
  date: r.dia.slice(0, 10),
  percentFull: num(r.percentatge_volum_embassat),
  volumeHm3: num(r.volum_embassat),
  levelM: num(r.nivell_absolut),
});
const acaSource = async (acaUrl: string, acaRel: string): Promise<SourceRef> => ({
  name: "Quantitat d'aigua als embassaments de les Conques Internes de Catalunya (dades diàries)",
  publisher: "Agència Catalana de l'Aigua (ACA)",
  url: ACA_PAGE,
  licence: GENCAT_OPEN,
  downloaded: await downloadDate(acaRel),
  note: `Latest reading per reservoir. API: ${acaUrl}`,
});

/** Weekly refresh: new ACA readings into the existing water.json. */
async function acaOnly() {
  console.log('▶ water: ACA readings only');
  const path = join(OUT_DIR, 'water.json');
  const water = await readJson<{ standing: { name: string; aca: unknown }[] }>(path);
  if (!Array.isArray(water.standing) || !water.standing.length) fail('public/data/water.json has no standing water — run the full `npm run data` first');
  const { url, rel, latest } = await fetchAca();
  for (const [aca, icgc] of Object.entries(ACA_TO_ICGC)) {
    const matches = water.standing.filter((s) => s.name === icgc);
    if (matches.length !== 1) fail(`water.json: expected one "${icgc}" (for ACA "${aca}"), found ${matches.length}`);
    matches[0].aca = acaRecord(latest.get(aca)!);
  }
  await writeOutput('water.json', water);
  const all = await readJson<Record<string, SourceRef[]>>(join(OUT_DIR, 'sources.json'));
  const src = all['water.json'];
  if (!src) fail('sources.json has no entry for water.json');
  const i = src.findIndex((s) => s.url === ACA_PAGE);
  if (i < 0) fail('sources.json: water.json has no ACA source entry');
  src[i] = await acaSource(url, rel);
  await registerSources('water.json', src);
  const dates = [...latest.values()].map((r) => r.dia.slice(0, 10)).sort();
  log(`${latest.size} ACA readings, ${dates[0]} … ${dates[dates.length - 1]}`);
}

async function main() {
  console.log('▶ water (ICGC hydrography + ACA)');
  const hydroPath = await fetchCached(HYDRO_URL, HYDRO_REL, { maxAgeHours: 24 * 30 });
  const hydro = await parseHydro(hydroPath);
  await mkdir(join(RAW_DIR, 'derived'), { recursive: true });
  await writeFile(WATER_DERIVED, JSON.stringify(hydro));

  // Rivers layer: main rivers only, simplified to ~30 m.
  const main = hydro.rivers.filter((r) => r.km >= MIN_RIVER_KM);
  const rivers = {
    minLengthKm: MIN_RIVER_KM,
    rivers: main
      .sort((a, b) => b.km - a.km)
      .map((r) => ({ id: r.id.replace('ID.HY.waterCourse.', ''), km: round(r.km, 1), line: roundCoords(simplifyLine(r.line, 30 / 111000)) })),
  };
  log(`${main.length} rivers >= ${MIN_RIVER_KM} km (of ${hydro.rivers.length})`);
  await writeOutput('rivers.json', rivers);

  // Standing water + ACA levels.
  const { url: acaUrl, rel: acaRel, latest } = await fetchAca();
  const byName = new Map(hydro.standing.map((s) => [s.name, s]));
  const levels = new Map<string, AcaRow>();
  for (const [aca, icgc] of Object.entries(ACA_TO_ICGC)) {
    if (!byName.has(icgc)) fail(`ICGC StandingWater "${icgc}" (for ACA "${aca}") not found`);
    levels.set(icgc, latest.get(aca)!);
  }
  const kinds: Record<string, number> = {};
  const water = hydro.standing.map((s) => {
    kinds[s.kind] = (kinds[s.kind] ?? 0) + 1;
    const r = levels.get(s.name);
    return {
      id: s.id.replace('ID.HY.standingWater.', ''),
      name: s.name,
      kind: s.kind,
      polygons: s.polygons.map((p) => p.map((ring) => roundCoords(simplifyLine(ring, 15 / 111000)))),
      aca: r ? acaRecord(r) : null,
    };
  });
  log(`standing water kinds: ${JSON.stringify(kinds)}`);
  await writeOutput('water.json', { standing: water });

  const hydroSrc = {
    name: 'Hidrografia INSPIRE de Catalunya (física)',
    publisher: 'Institut Cartogràfic i Geològic de Catalunya (ICGC)',
    url: HYDRO_URL,
    licence: CC_BY_4,
    downloaded: await downloadDate(HYDRO_REL),
  };
  await registerSources('rivers.json', [{ ...hydroSrc, note: `Watercourses >= ${MIN_RIVER_KM} km, simplified to ~30 m` }]);
  await registerSources('water.json', [
    { ...hydroSrc, note: 'StandingWater polygons, simplified to ~15 m' },
    await acaSource(acaUrl, acaRel),
  ]);
}

if (import.meta.main) await (process.argv.includes('--aca-only') ? acaOnly() : main());
