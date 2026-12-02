// JSON loading for the files in public/data (relative URLs, see vite.config.ts).

export interface Source {
  name: string;
  publisher: string;
  url: string;
  licence: string;
  downloaded: string;
}
export type Sources = Record<string, Source[]>;

// Each file is fetched once and shared (e.g. the municipality boundaries are
// used both by picking and by the municipal borders layer).
const jsonCache = new Map<string, Promise<unknown>>();
export function fetchJson<T>(path: string): Promise<T> {
  let p = jsonCache.get(path);
  if (!p) {
    p = fetch(path).then(async (r) => {
      if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
      return r.json();
    });
    p.catch(() => jsonCache.delete(path)); // allow a retry after a failure
    jsonCache.set(path, p);
  }
  return p as Promise<T>;
}
