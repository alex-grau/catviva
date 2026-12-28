// Idescat EMEX statistics for all municipalities (DATA_PLAN.md §4).
// Uses the documented bulk mode: dades.json?i=<≤5 indicators>&tipus=mun,
// which returns all 947 municipalities in one response. Joined to ICGC
// boundaries by CODIMUNI (6-digit INE code incl. check digit).
//
// POPULATION: the app uses ONLY f171 (see DATA_PLAN.md). Do not add f321.
// Density is calculated here as f171 / f271, rounded to 0.1 inh./km². Idescat's
// own density (f262) is NOT used: since late 2026 the bulk response gives the
// "2026 (p)" figure, which rests on a different population than f171.
//
// `--refresh` (used by the weekly refresh, `npm run data:refresh`): update only
// the Idescat figures. The ICGC-derived fields (name, comarca) are kept from
// the committed public/data/municipalities.json instead of downloading the
// boundaries again: they only change with a full `npm run data`, and
// datacloud.icgc.cat does not answer from GitHub-hosted runners (connection
// timeout). The EMEX municipality list must still match exactly.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  fetchCached, readJson, writeOutput, registerSources, downloadDate, fail, log, round, IDESCAT_TERMS, OUT_DIR,
} from './lib/common.ts';
import { BOUNDARY_FILES, fetchBoundaryFile } from './fetch-boundaries.ts';

const API = 'https://api.idescat.cat/emex/v1/dades.json';
const MAX_PER_CALL = 5; // documented limit for the all-areas query

/** Indicators fetched, in output order. key = field name in municipalities.json. */
export const INDICATORS = [
  { id: 'f171', key: 'pop' },          // Població (the ONLY population figure)
  { id: 'f271', key: 'area' },         // Superfície, km²
  { id: 'f258', key: 'alt' },          // Altitud, m
  { id: 'f73', key: 'bornAbroad' },    // Població nascuda a l'estranger
  { id: 'f385', key: 'socioIdx' },     // Índex socioeconòmic territorial
  { id: 'f167', key: 'age0_14' },      // Població de 0 a 14 anys
  { id: 'f28', key: 'age65_84' },      // Població de 65 a 84 anys
  { id: 'f29', key: 'age85plus' },     // Població de 85 anys i més
  { id: 'f308', key: 'unemployed' },   // Atur registrat (mitjana anual)
  { id: 'f216', key: 'hotelBeds' },    // Places d'hotels
  { id: 'f345', key: 'agriArea' },     // Superfície agrícola utilitzada, ha
] as const;
type IndicatorKey = (typeof INDICATORS)[number]['key'];

/** Density is derived, not fetched: f171 / f271 (see the header comment). */
const DENSITY_ID = 'f171 / f271';
const DENSITY_LABEL = { ca: 'Densitat de població', en: 'Population density' };
const DENSITY_UNIT = { ca: 'hab./km²', en: 'inh./km²' };

interface EmexIndicator { id: string; c: string; u?: string; r: string; s?: string; v: string; updated?: string }
interface EmexBulk {
  fitxes: {
    cols: { col: { id: string; content: string; scheme: string }[] };
    indicadors: { i: EmexIndicator | EmexIndicator[] };
  };
}

async function fetchBatch(ids: string[], lang: 'ca' | 'en') {
  const url = `${API}?i=${ids.join(',')}&tipus=mun&lang=${lang}`;
  const rel = `idescat-emex/${lang}-${ids.join('_')}.json`;
  const path = await fetchCached(url, rel, { maxAgeHours: 24 * 6, expectType: /json/ });
  const data = await readJson<EmexBulk>(path);
  const cols = data?.fitxes?.cols?.col;
  const raw = data?.fitxes?.indicadors?.i;
  if (!Array.isArray(cols) || !raw) fail(`EMEX response for ${ids} has no cols/indicadors — format changed?`);
  const inds = Array.isArray(raw) ? raw : [raw];
  for (const id of ids) {
    const ind = inds.find((x) => x.id === id);
    if (!ind) fail(`EMEX did not return indicator ${id}`);
    if (ind.v.split(',').length !== cols.length) fail(`EMEX ${id}: ${ind.v.split(',').length} values for ${cols.length} municipalities`);
  }
  return { url, rel, cols, inds };
}

function parseValue(s: string, id: string): number | null {
  if (s === '_') return null;
  const n = Number(s);
  if (!Number.isFinite(n)) fail(`EMEX ${id}: non-numeric value "${s}"`);
  return n;
}

interface IcgcProps { NOMMUNI: string; CODICOMAR: string; NOMCOMAR: string }

/** Municipality code → ICGC name and comarca, from the 1:50 000 boundaries. */
async function icgcFromBoundaries(): Promise<Map<string, IcgcProps>> {
  const mun = await fetchBoundaryFile(BOUNDARY_FILES.municipis50k);
  return new Map(mun.features.map((f) => [String(f.properties.CODIMUNI), {
    NOMMUNI: String(f.properties.NOMMUNI),
    CODICOMAR: String(f.properties.CODICOMAR),
    NOMCOMAR: String(f.properties.NOMCOMAR),
  }]));
}

/** The same, read back from the committed municipalities.json (`--refresh`). */
async function icgcFromPreviousOutput(): Promise<Map<string, IcgcProps>> {
  const path = join(OUT_DIR, 'municipalities.json');
  if (!existsSync(path)) fail('--refresh needs an existing public/data/municipalities.json — run the full `npm run data` first');
  const prev = await readJson<{
    comarques?: Record<string, string>;
    municipalities?: { code?: string; name?: string; comarca?: string }[];
  }>(path);
  if (!prev.comarques || !Array.isArray(prev.municipalities) || prev.municipalities.length !== 947) {
    fail('public/data/municipalities.json does not have 947 municipalities and a comarques table — run the full `npm run data`');
  }
  const out = new Map<string, IcgcProps>();
  for (const m of prev.municipalities) {
    const nomComar = m.comarca === undefined ? undefined : prev.comarques[m.comarca];
    if (!m.code || !m.name || !m.comarca || !nomComar) fail(`public/data/municipalities.json: incomplete entry ${JSON.stringify(m).slice(0, 80)}`);
    out.set(m.code, { NOMMUNI: m.name, CODICOMAR: m.comarca, NOMCOMAR: nomComar });
  }
  log('names and comarques kept from public/data/municipalities.json (--refresh)');
  return out;
}

async function main() {
  const refresh = process.argv.includes('--refresh');
  console.log('▶ municipalities (Idescat EMEX)');
  const batches: string[][] = [];
  for (let i = 0; i < INDICATORS.length; i += MAX_PER_CALL) {
    batches.push(INDICATORS.slice(i, i + MAX_PER_CALL).map((x) => x.id));
  }

  // Values by municipality code, plus per-indicator metadata in ca and en.
  const values = new Map<string, Record<string, number | null>>();
  const names = new Map<string, string>();
  const meta: Record<string, { id: string; label: { ca: string; en: string }; unit: { ca: string; en: string }; year: string; source: string }> = {};
  const usedUrls: { url: string; rel: string }[] = [];

  for (const lang of ['ca', 'en'] as const) {
    for (const ids of batches) {
      const { url, rel, cols, inds } = await fetchBatch(ids, lang);
      usedUrls.push({ url, rel });
      for (const id of ids) {
        const ind = inds.find((x) => x.id === id)!;
        const key = INDICATORS.find((x) => x.id === id)!.key;
        meta[key] ??= { id, label: { ca: '', en: '' }, unit: { ca: '', en: '' }, year: ind.r, source: ind.s ?? '' };
        meta[key].label[lang] = ind.c;
        meta[key].unit[lang] = ind.u ?? '';
        if (lang === 'ca') {
          meta[key].year = ind.r;
          meta[key].source = ind.s ?? '';
          const vals = ind.v.split(',');
          cols.forEach((c, k) => {
            if (c.scheme !== 'mun') fail(`EMEX column ${c.id} is not a municipality`);
            names.set(c.id, c.content);
            const rec = values.get(c.id) ?? {};
            rec[key] = parseValue(vals[k], id);
            values.set(c.id, rec);
          });
        }
      }
    }
  }

  // Join to ICGC municipalities by CODIMUNI; every code must match both ways.
  const icgc = refresh ? await icgcFromPreviousOutput() : await icgcFromBoundaries();
  const hint = refresh ? ' — the municipality list changed; run the full `npm run data`' : '';
  for (const code of values.keys()) if (!icgc.has(code)) fail(`EMEX municipality ${code} not in ICGC boundaries${hint}`);
  for (const code of icgc.keys()) if (!values.has(code)) fail(`ICGC municipality ${code} not in EMEX${hint}`);

  const comarques: Record<string, string> = {};
  const municipalities = [...icgc.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, p]) => {
      const v = values.get(code)! as Record<IndicatorKey, number | null>;
      comarques[p.CODICOMAR] = p.NOMCOMAR;
      // Density from the single population figure; null if either input is missing.
      if (v.area !== null && v.area <= 0) fail(`EMEX f271: area ${v.area} for ${code} is not positive`);
      const density = v.pop !== null && v.area !== null ? round(v.pop / v.area, 1) : null;
      return {
        code,
        name: p.NOMMUNI,
        comarca: p.CODICOMAR,
        ...v,
        density,
      };
    });

  // Attributed to the population source and year, since that is what it rests on.
  const indicators = {
    ...meta,
    density: { id: DENSITY_ID, label: DENSITY_LABEL, unit: DENSITY_UNIT, year: meta.pop.year, source: meta.pop.source },
  };

  await writeOutput('municipalities.json', {
    populationIndicator: 'f171',
    indicators,
    comarques,
    municipalities,
    emexLink: 'https://www.idescat.cat/emex/?id={code}&lang={lang}',
  });

  const totalPop = municipalities.reduce((s, m) => s + (m.pop ?? 0), 0);
  log(`${municipalities.length} municipalities, total f171 population ${totalPop.toLocaleString('en')}`);
  for (const k of [...INDICATORS, { id: DENSITY_ID, key: 'density' as const }]) {
    const missing = municipalities.filter((m) => m[k.key] === null).length;
    if (missing) log(`${k.id} (${k.key}): ${missing} municipalities without data (kept as null)`);
  }

  await registerSources(
    'municipalities.json',
    await Promise.all(
      usedUrls.filter((u) => u.rel.includes('/ca-')).map(async (u) => ({
        name: `Idescat, El municipi en xifres (EMEX) — ${u.url.match(/i=([^&]+)/)![1]}`,
        publisher: 'Institut d\'Estadística de Catalunya (Idescat)',
        url: u.url,
        licence: IDESCAT_TERMS,
        downloaded: await downloadDate(u.rel),
      })),
    ),
  );
}

if (import.meta.main) await main();
