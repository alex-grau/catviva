// Idescat EMEX statistics for all municipalities (DATA_PLAN.md §4).
// Uses the documented bulk mode: dades.json?i=<≤5 indicators>&tipus=mun,
// which returns all 947 municipalities in one response. Joined to ICGC
// boundaries by CODIMUNI (6-digit INE code incl. check digit).
//
// POPULATION: the app uses ONLY f171 (see DATA_PLAN.md). Do not add f321.
// Density is Idescat's official f262. In bulk mode it equals f171 / f271
// (checked 2026-12-01 for all 947 municipalities); the script fails if that
// ever stops holding, because then f262 would rest on another population figure.
import {
  fetchCached, readJson, writeOutput, registerSources, downloadDate, fail, log, round, IDESCAT_TERMS,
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
  { id: 'f262', key: 'density' },      // Densitat, hab./km² (official; = f171 / f271)
] as const;
type IndicatorKey = (typeof INDICATORS)[number]['key'];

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

async function main() {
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
  const mun = await fetchBoundaryFile(BOUNDARY_FILES.municipis50k);
  const icgc = new Map(mun.features.map((f) => [String(f.properties.CODIMUNI), f.properties]));
  for (const code of values.keys()) if (!icgc.has(code)) fail(`EMEX municipality ${code} not in ICGC boundaries`);
  for (const code of icgc.keys()) if (!values.has(code)) fail(`ICGC municipality ${code} not in EMEX`);

  const comarques: Record<string, string> = {};
  const municipalities = [...icgc.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, p]) => {
      const v = values.get(code)! as Record<IndicatorKey, number | null>;
      comarques[String(p.CODICOMAR)] = String(p.NOMCOMAR);
      // f262 must be consistent with the single population figure f171.
      if (v.density !== null && v.pop !== null && v.area) {
        const calc = v.pop / v.area;
        if (Math.abs(calc - v.density) > Math.max(0.1, calc * 0.001)) {
          fail(`f262 density ${v.density} for ${code} != f171/f271 = ${round(calc, 1)} — Idescat now bases density on a different population; review DATA_PLAN.md §4`);
        }
      }
      return {
        code,
        name: String(p.NOMMUNI),
        comarca: String(p.CODICOMAR),
        ...v,
      };
    });

  await writeOutput('municipalities.json', {
    populationIndicator: 'f171',
    indicators: meta,
    comarques,
    municipalities,
    emexLink: 'https://www.idescat.cat/emex/?id={code}&lang={lang}',
  });

  const totalPop = municipalities.reduce((s, m) => s + (m.pop ?? 0), 0);
  log(`${municipalities.length} municipalities, total f171 population ${totalPop.toLocaleString('en')}`);
  for (const k of INDICATORS) {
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
