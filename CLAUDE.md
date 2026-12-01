# Catalunya Viva

Interactive 3D explorer of Catalonia in the style of a Civilization hex map,
built only from official open data. The full project description and the
step-by-step plan are in `SPEC.md`; verified data sources are in
`DATA_PLAN.md` (once it exists).

## Data rules (always apply)
- Data comes ONLY from official sources: ICGC, Idescat, Dades Obertes de
  Catalunya (analisi.transparenciacatalunya.cat, Socrata API), ACA, Meteocat,
  CREAF, gencat. Ebre basin data may come from the Confederación
  Hidrográfica del Ebro (CHE).
- NEVER invent an endpoint, dataset id, indicator code or number. Discover
  datasets through the official catalogues/APIs and verify that each URL
  actually responds before using it. If something can't be found, stop and
  tell me instead of guessing.
- Only use endpoints listed in `DATA_PLAN.md`. To add a new source, verify
  it first and add it to `DATA_PLAN.md`.
- Data is fetched and processed by scripts in `/scripts`, run with
  `npm run data`. Raw downloads are cached in `/data-raw` (gitignored);
  outputs go to `/public/data` as compact JSON/GeoJSON.
- `/public/data/sources.json` lists, for every output file: source, URL,
  licence and download date.
- Scripts are idempotent and fail loudly with a clear message if a source
  changes format. Never silently fall back to made-up or sample data.
- The site shows attribution for every source (ICGC data is CC BY 4.0).

## Tech stack
- Vite + TypeScript + Three.js; H3 (h3-js) for the hex grid.
- Static site, no backend. Hosted on GitHub Pages (see `.github/workflows/`).
- Coordinates: official data is usually EPSG:25831; reproject explicitly
  and document it in the script.

## Working habits
- Work in small steps. After each change, run the app (or the script),
  check the result, fix errors, then commit with a clear message.
- Keep the hex map rendering efficient: one InstancedMesh, no per-hex meshes.
- UI text in Catalan, with English as a second language. Code, comments and
  commit messages in English.
- When a step in `SPEC.md` is finished, mark it as done there.
