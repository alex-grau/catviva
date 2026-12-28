# Catalunya Viva

An interactive 3D explorer of Catalonia, drawn as a Civilization-style hex
map and built only from official open data.

**Live site: https://alex-grau.github.io/catviva/**

Every hexagon carries the real terrain height, land cover, municipality and
comarca of that spot. On top of the map you can browse municipal statistics,
reservoir levels, rivers and peaks, switch between overlays, and follow a
guided tour. The interface is in Catalan and English.

## Data

All data comes from official sources, downloaded and processed by the
scripts in `scripts/`:

- **ICGC**: terrain elevation, administrative boundaries, land cover (with
  CREAF), hydrography, place names and coastline (CC BY 4.0).
- **Idescat**: municipal statistics from "El municipi en xifres" (EMEX).
- **ACA**, via Dades Obertes de Catalunya: reservoir readings.

`DATA_PLAN.md` documents every endpoint and how it was verified.
`public/data/sources.json` lists the source, URL, licence and download date
of every data file the site uses.

The fast-changing figures (Idescat, ACA) are refreshed every Monday by a
GitHub Actions workflow, which then redeploys the site.

## Development

Requires Node 26 (see `.nvmrc`).

```bash
npm ci
npm run dev           # local dev server
npm run build         # type-check and build to dist/
npm run data:refresh  # refresh Idescat and ACA data
npm run data          # full rebuild of all data (downloads about 1 GB from ICGC)
```

Built with Vite, TypeScript, Three.js and H3 (`h3-js`). It is a static site
with no backend, hosted on GitHub Pages.

The project description and plan are in `SPEC.md`.

## Licence

The code is released under the [MIT License](LICENSE).

The data in `public/data` is not covered by it: each file keeps the licence
of its official source (for example CC BY 4.0 for ICGC data), as listed in
`public/data/sources.json`.
