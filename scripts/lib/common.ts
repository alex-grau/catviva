// Shared helpers for the data scripts: cached downloads, loud failures,
// output writing and the sources registry (public/data/sources.json).
import { mkdir, readFile, writeFile, stat, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '..', '..');
export const RAW_DIR = join(ROOT, 'data-raw');
export const OUT_DIR = join(ROOT, 'public', 'data');

/** Abort the whole run with a clear message. Never fall back to fake data. */
export function fail(msg: string): never {
  console.error(`\n✖ DATA ERROR: ${msg}\n`);
  process.exit(1);
}

export function log(msg: string): void {
  console.log(`  ${msg}`);
}

const META_FILE = join(RAW_DIR, '_downloads.json');
type DownloadMeta = Record<string, { url: string; downloaded: string; bytes: number }>;

async function readMeta(): Promise<DownloadMeta> {
  if (!existsSync(META_FILE)) return {};
  return JSON.parse(await readFile(META_FILE, 'utf8')) as DownloadMeta;
}

// Serialise read-modify-write of the metadata file (downloads run in parallel).
let metaLock: Promise<void> = Promise.resolve();
function writeMetaEntry(rel: string, url: string, bytes: number): Promise<void> {
  metaLock = metaLock.then(async () => {
    await mkdir(RAW_DIR, { recursive: true });
    const meta = await readMeta();
    meta[rel] = { url, downloaded: new Date().toISOString(), bytes };
    await writeFile(META_FILE, JSON.stringify(meta, null, 2));
  });
  return metaLock;
}

/** Date (YYYY-MM-DD) on which a cached raw file was downloaded. */
export async function downloadDate(rel: string): Promise<string> {
  const m = (await readMeta())[rel];
  if (!m) fail(`no download record for ${rel}`);
  return m.downloaded.slice(0, 10);
}

/**
 * Download `url` to data-raw/<rel> unless already cached (and younger than
 * maxAgeHours, if given). Returns the absolute path of the cached file.
 */
export async function fetchCached(
  url: string,
  rel: string,
  opts: { maxAgeHours?: number; expectType?: RegExp } = {},
): Promise<string> {
  const path = join(RAW_DIR, rel);
  if (existsSync(path)) {
    const age = (Date.now() - (await stat(path)).mtimeMs) / 3.6e6;
    if (opts.maxAgeHours === undefined || age < opts.maxAgeHours) {
      log(`cached  ${rel}`);
      return path;
    }
  }
  log(`fetch   ${url}`);
  let res: Response;
  try {
    res = await fetch(url, { headers: { 'User-Agent': 'catalunya-viva-data-scripts' } });
  } catch (e) {
    // fetch() only says "fetch failed"; the reason (timeout, DNS…) is in `cause`.
    const cause = (e as Error).cause as { code?: string; message?: string } | undefined;
    const why = cause ? ` (${cause.code ?? cause.message})` : '';
    fail(`network error fetching ${url}: ${(e as Error).message}${why}`);
  }
  if (!res.ok) fail(`HTTP ${res.status} for ${url} — has the source moved? Check DATA_PLAN.md`);
  const type = res.headers.get('content-type') ?? '';
  if (opts.expectType && !opts.expectType.test(type)) {
    fail(`unexpected content-type "${type}" for ${url} (expected ${opts.expectType})`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path + '.part', buf);
  await rename(path + '.part', path);
  await writeMetaEntry(rel, url, buf.length);
  return path;
}

export async function readJson<T>(path: string): Promise<T> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch (e) {
    fail(`cannot parse JSON ${path}: ${(e as Error).message}`);
  }
}

/** Write a compact JSON output to public/data/<name>. */
export async function writeOutput(name: string, data: unknown): Promise<void> {
  const path = join(OUT_DIR, name);
  await mkdir(dirname(path), { recursive: true });
  const text = JSON.stringify(data);
  await writeFile(path, text);
  log(`wrote   public/data/${name} (${(text.length / 1024).toFixed(0)} kB)`);
}

export interface SourceRef {
  name: string; // human-readable dataset name
  publisher: string;
  url: string;
  licence: string;
  downloaded: string; // YYYY-MM-DD
  note?: string;
}

/** Record which sources an output file was built from. */
export async function registerSources(output: string, sources: SourceRef[]): Promise<void> {
  const path = join(OUT_DIR, 'sources.json');
  const all = existsSync(path) ? await readJson<Record<string, SourceRef[]>>(path) : {};
  all[output] = sources;
  const sorted = Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)));
  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(path, JSON.stringify(sorted, null, 2));
}

export const CC_BY_4 = 'CC BY 4.0';
export const GENCAT_OPEN = "Llicència oberta d'ús d'informació – Catalunya";
export const IDESCAT_TERMS = "Idescat API terms of use (attribution required)";

/** Round to n decimals (keeps output compact). */
export const round = (x: number, n = 0): number => {
  const f = 10 ** n;
  return Math.round(x * f) / f;
};
