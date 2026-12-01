# Catalunya Viva: specification

An interactive 3D explorer of Catalonia in the style of a Civilization hex
map, built ONLY from official open data downloaded by our own scripts.
The data rules in `CLAUDE.md` apply to everything below.

## Data to fetch
1. **Terrain:** ICGC terrain elevation model (15x15 m is enough for the whole
   country). Download the files (the WCS service has small request limits,
   so don't rely on it for bulk data) and reproject from EPSG:25831 as needed.
2. **Boundaries:** ICGC administrative divisions (Catalonia, vegueries,
   comarques, municipis).
3. **Land cover:** the official land-cover map of Catalonia (Mapa de
   Cobertes del Sòl, ICGC/CREAF). Verify the official download first.
4. **Statistics per municipality:** Idescat EMEX API (population f171, plus
   area, altitude and other indicators found via the `nodes` operation and
   the indicator list). Join to boundaries by official INE code.
5. **Water:** ACA reservoir levels (Socrata dataset gn9e-3qhr) and, if
   feasible, Ebre basin reservoirs in Catalonia from CHE.
6. **Rivers and peaks:** ICGC hydrography and toponymy (the highest point in
   Catalonia is Pica d'Estats).
7. ~~**Heritage:** search Dades Obertes for the cultural heritage inventory
   (monuments, BCIN) with coordinates.~~ *Deferred: no official
   Catalonia-wide source found (see `DATA_PLAN.md` §7). All heritage
   features below are left out for now.*

## Hex map (Civilization style)
- Represent Catalonia as a hexagonal grid using H3 (h3-js), resolution
  configurable (default 8, about 40,000 cells; 7 for a low-detail mode).
- Data script `scripts/build-hexes`: for every H3 cell inside the official
  ICGC boundary of Catalonia, compute from the downloaded official data:
  - mean, min and max elevation (ICGC terrain model)
  - dominant land-cover class (land-cover map)
  - municipality and comarca (INE code), river/reservoir/heritage flags
  Output: `public/data/hexes-r{res}.json` (compact, one record per cell).
- Rendering: Three.js with ONE InstancedMesh of hexagonal prisms;
  height = elevation (with an exaggeration slider), colour = terrain type.
  Low-poly decorations per type (trees, peaks, buildings), animated sea.
- Hover a hex: show its values and sources. Click: show the municipality
  panel (Idescat figures, each with its source).
- **Municipality selection must work from the municipality boundaries
  (`boundaries-municipis.json`), not only from hexes.** A hex belongs to the
  municipality containing its centre, so some small municipalities have no
  hex at all: 1 at r8 (Puigdàlber, 0.4 km²) and 21 at r7 (up to 7.6 km²,
  e.g. Castellfollit de la Roca, Premià de Mar). Picking on the map must hit-test
  the boundary polygons (or offer search/a list), so every one of the
  947 municipalities can be selected at either resolution.
- Overlay modes: colour hexes by any indicator (population, % reservoir
  full, heritage density) instead of terrain.

## App
- Vite + TypeScript + Three.js. Static site, hosted on GitHub Pages (built
  and deployed by a GitHub Action on every push to `main`).
- A weekly GitHub Action refreshes only the fast-changing data (Idescat
  figures, ACA reservoir levels: `npm run data:refresh`), commits it and
  redeploys. Rebuilding terrain, land cover and the hex grid (`npm run data`)
  stays manual: run it locally or trigger the same workflow by hand with
  "full".
- Toggleable layers: comarca borders, municipality borders, rivers,
  reservoirs (coloured by % full), heritage sites.
- Tour mode: the camera auto-flies between places with captions (for a TV).
- UI in Catalan, with English as a second language. Works on mobile.

## Process
- [x] **1. Data plan.** Investigate the sources and write `DATA_PLAN.md`
  with the exact endpoints/datasets you verified (URL, format, licence,
  coordinate system, update frequency). Then STOP and wait for my OK.
- [x] **2. Data scripts.** Build the scripts and show me sample outputs
  (a few hex records, a few municipalities).
- [x] **3. Grey hex map.** Build the hex view with ONLY elevation, all hexes
  grey. Check that the Pyrenees are high and the Delta de l'Ebre is flat
  before going on.
- [x] **4. Features, one at a time:**
  - [x] land-cover colours
  - [x] decorations and animated sea
  - [x] layers (heritage sites left out, see step 7 above)
  - [x] municipality panel
  - [x] overlay modes (heritage density left out)
  - [x] tour mode
  - [x] Catalan/English UI
- [x] **5. Deploy.** GitHub Pages (instead of Netlify/Vercel):
  `.github/workflows/deploy.yml` builds and deploys on every push to `main`;
  `.github/workflows/refresh-data.yml` runs the weekly fast refresh (or a full
  rebuild by hand), commits changed data and redeploys.

After each step: run the app, fix errors, commit with a clear message, and
tick the step here.
