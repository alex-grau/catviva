# Data plan

Every endpoint below was checked by hand on **2026-12-01**: it responded, and
its format, size and coordinate system were inspected. Scripts may use ONLY
these endpoints (see `CLAUDE.md`). To add a source, verify it first and add it
here.

Notes on reprojection: EPSG:4258 (ETRS89 geographic) and EPSG:4326 (WGS84)
differ by less than 1 m in Catalonia, which is far below the resolution of our
hex map. We treat them as the same and say so in each script. EPSG:25831
(ETRS89 / UTM 31N) is reprojected to lon/lat with `proj4`.

## Summary

| # | Data | Publisher | Status |
|---|------|-----------|--------|
| 1 | Terrain (DEM) | ICGC | ✅ 5 m COG, read at 20 m (ICGC has no 15 m file, see below) |
| 2 | Boundaries | ICGC | ✅ |
| 3 | Land cover (MCSC 2024) | ICGC/CREAF | ✅ legend confirmed in step 2 (41-class spec, Annex D) |
| 4 | Municipal statistics | Idescat EMEX | ✅ |
| 5a | Reservoirs, internal basins | ACA (Dades Obertes) | ✅ |
| 5b | Reservoirs, Ebre basin | CHE | ❌ not feasible (PDF only) |
| 6a | Rivers and lakes | ICGC (INSPIRE hydrography) | ✅ |
| 6b | Peaks | ICGC (INSPIRE geographical names) | ✅ |
| 7 | Heritage (monuments, BCIN) | — | ⏸ not found; **left out for now** (decided 2026-12-01) |
| 8 | Coastline (for the sea hexes) | ICGC | ✅ added in step 4 (2026-12-01) |

---

## 1. Terrain: ICGC elevation model

- **Dataset:** Model d'elevacions del terreny de Catalunya 5 m, 2021-2023 (LiDAR)
- **Metadata:** https://catalegs.ide.cat/geonetwork/srv/cat/catalog.search#/metadata/model-elevacions-terreny-lidar-catalunya-5m-2021-2023
- **File:** https://datacloud.icgc.cat/datacloud/model-elevacions-terreny/tif_unzip/model-elevacions-terreny-lidar-catalunya-5m-2021-2023.tif
- **Format:** Cloud Optimized GeoTIFF, Float32, DEFLATE, 512×512 tiles, nodata -9999.
  53800 × 52400 px, origin (259000, 4749000), 4.37 GB. Server supports HTTP range requests.
- **Overviews:** 10 m, **20 m (26900→13450 × 13100 px)**, 40 m, 80 m, …
- **CRS:** EPSG:25831
- **Licence:** CC BY 4.0 (ICGC)
- **Updates:** static product (file last modified 2026-05-04)

**No 15 m file:** the ICGC datacloud and IDEC catalogue have no 15×15 m model
any more (`/datacloud/met15/` returns 401, and a catalogue search for "15 m"
finds nothing). Instead, the script reads **only the 20 m overview** of the
5 m COG with range requests (about 1/16 of the file, roughly 270 MB). It does
not use the WCS. 20 m is finer than 15 m would need: an H3 r8 cell is about
0.74 km², so each cell has about 1,800 samples.

Plan: `scripts/fetch-dem` reads the 20 m overview tiles into `/data-raw`.
`build-hexes` samples the DEM in EPSG:25831 at each hex's cells and outputs the
mean, min and max. Peak heights (section 6b) are also sampled from this DEM.

## 2. Boundaries: ICGC administrative divisions

- **Dataset:** Divisions administratives (current version v2r2, 2026-01-20)
- **Metadata:** https://catalegs.ide.cat/geonetwork/srv/cat/catalog.search#/metadata/divisions-administratives-v2r2-20260120
- **Folder (always the current version):** https://datacloud.icgc.cat/datacloud/divisions-administratives/vigent/json_unzip/
- **Files used (GeoJSON, lon/lat, scale 1:50 000):**
  - `divisions-administratives-catalunya-50000.json` (1.8 MB): outer boundary, used for the hex mask
  - `divisions-administratives-vegueries-50000.json` (2.5 MB)
  - `divisions-administratives-comarques-50000.json` (3.6 MB)
  - `divisions-administratives-municipis-50000.json` (9.5 MB)
  - The 1:1 000 000 versions (0.6 to 3 MB) are simplified enough to draw borders in the browser.
- **CRS:** EPSG:4326 lon/lat in `json_unzip/` (no `crs` member). EPSG:25831 is also available in `json_unzip_EPSG25831/`.
- **Attributes (checked):** `CODIMUNI` (6-digit INE code with check digit, e.g. `080018`), `NOMMUNI`, `CODICOMAR`, `NOMCOMAR`, `CODIVEGUE`, `NOMVEGUE`, `CODIPROV`, `AREAM5000`
- **Count:** 947 municipalities (matches Idescat)
- **Licence:** CC BY 4.0 (ICGC)
- **Updates:** irregular, when boundaries change

## 3. Land cover: Mapa de Cobertes del Sòl de Catalunya (MCSC)

- **Dataset:** MCSC v1.0, 2024 (ICGC/CREAF)
- **Metadata:** https://catalegs.ide.cat/geonetwork/srv/cat/catalog.search#/metadata/cobertes-sol-v1r0-2024
- **File (current):** https://datacloud.icgc.cat/datacloud/cobertes-sol/vigent/tif_unzip/cobertes-sol.tif
  - The same data with a year in the name: `.../cobertes-sol/tif_unzip/cobertes-sol-v1r0-2024.tif`
  - Vector alternative: `.../cobertes-sol/vigent/gpkg_unzip/cobertes-sol.gpkg` (1.7 GB, not used)
- **Format:** COG, UInt8 class codes, LZW, 256×256 tiles, nodata 0, 1 m pixels.
  267243 × 259209 px, origin (260160, 4747976), 1.79 GB. Overviews at 2, 4, 8, **16 m**, 32 m, …
- **CRS:** EPSG:25831
- **Licence:** CC BY 4.0
- **Updates:** yearly (file last modified 2026-03-12)
- **Legend specification:** https://datacloud.ide.cat/especificacions/cobertes-sol-v1r0-esp-01ca-20160919.pdf (PDF, responds 200)

**Checked in step 2 (2026-12-01):**
- **Overviews:** they use nearest-neighbour resampling. In 2048×2048 m windows (Montseny,
  Lleida plain, Barcelona), every 16 m overview value is a class present at full
  resolution, and 79–89% match the top-left full-resolution pixel of their block. We use the
  **16 m overview** (16703 × 16201 px, ~270 MB uncompressed).
- **Legend:** the 2016 spec above uses 3-digit codes (111…660), but the raster holds
  **pixel values 1–41**. The mapping comes from the spec of the simplified 41-class map:
  https://datacloud.ide.cat/especificacions/cobertes-sol-2009-simplificat-v1r0-esp-02ca-20191113.pdf
  (§2.1.1 says the GeoTIFF values follow the 41 classes "entre parèntesi a la columna Codi
  nivell 2" of Annex D, and §2.3 gives the names). Annex D, as extracted: 111→1 … 116→6,
  221→7 … 234→20, 341→21 … 355→35, 461→36 … 466→41. The table is in `scripts/lib/landcover.ts`.
- **The 2024 raster uses the same coding:** spot checks gave Pantà de Sau = 36
  (embassaments), Estany de Banyoles = 37 (llacs), El Prat airport = 33 (zones
  aeroportuàries), Pica d'Estats = 18 (roquissars i congestes), Plaça de Catalunya = 26
  (zones verdes).
- The sea is **0 = nodata** in the 2024 raster (class 41 "mar" doesn't appear).

Plan: dominant class per hex = the mode of the pixels in a 16 m overview (or
sampled at full resolution if needed). Classes are grouped into about 8 map
terrain types in a documented lookup table.

## 4. Municipal statistics: Idescat EMEX API v1

- **Docs:** https://www.idescat.cat/dev/api/emex/?lang=en
- **List of municipalities:** `https://api.idescat.cat/emex/v1/nodes.json?lang=en`
  returns 947 `mun` nodes nested by comarca. IDs are the same 6-digit code as ICGC `CODIMUNI`.
- **Bulk query, used by the scripts:** `https://api.idescat.cat/emex/v1/dades.json?i={up to 5 ids}&tipus=mun&lang={ca|en}`
  - The docs (§1.2.1.2, Ex. 3) say: "Data can also be requested for a limited number
    of indicators (5) for all territorial areas". `tipus=mun` limits the response to municipalities.
  - Checked 2026-12-01: `i=f171,f321,f271,f262,f258&tipus=mun` returns HTTP 200, 78 kB,
    and 947 `cols` with a 947-value vector per indicator. A 6th indicator happened to work too,
    but we stay within the documented 5 per call.
  - So all indicators take **⌈N/5⌉ requests** per language (3 for the list below), cached in `/data-raw`.
- **Bulk format:** `fitxes.cols.col[]` = the municipalities in order (`id`, `content` = name).
  `fitxes.indicadors.i[]` = one entry per indicator with `id`, `c` (label), `u` (unit),
  `r` (reference year), `s` (source text) and `v` = comma-separated values in the same order as `cols`.
  `_` means no data. Bulk entries have no per-municipality `l` link.
- **Common-source caveat (from the docs):** in bulk mode the API uses the source common
  to all areas, so the year/source can differ from a single-municipality request.
  For example, on 2026-12-01 bulk f271 was labelled 2025, but for Barcelona alone it was 2026 (p)
  (since 2026-12-28 the bulk response also says 2026 (p)).
  We store `r` and `s` exactly as returned by the bulk response.
- **Single-municipality query (not used by the scripts):** `https://api.idescat.cat/emex/v1/dades.json?id={CODIMUNI}&lang={ca|en}`
  returns all 232 indicators. It was used once, for Barcelona (080193), to find the indicator IDs below.

### Population indicator: **f171 only**

The whole app (panel, hover, overlays, tour captions and any derived figures)
uses **one** population figure: **`f171` "Població" (total, from the "Població.
Per grups d'edat" table), source: "Idescat, a partir del Cens de població
anual de l'INE", reference year 2025** (as returned on 2026-12-01).
`f321` (population by sex) is **not** fetched, so no second population figure
can sneak in.

**Density is calculated, not fetched:** `density = round(f171 / f271, 1)`
inh./km², in `fetch-municipalities.ts`. It is `null` if either input is missing.
In `municipalities.json` its indicator entry has id `f171 / f271` and the year
and source of f171, so the site attributes it to the population it rests on.

Idescat's own density, `f262` ("Densitat"), is **not used** (decided 2026-12-28).
On 2026-12-01 the bulk response labelled f262 2025 and it equalled
`round(f171 / f271, 1)` for all 947 municipalities. Checked 2026-12-28: bulk
f262 (and f271) are now labelled "2026 (p)" while f171 is still 2025, and f262
differs from f171 / f271 for 802 of 947 municipalities, so it rests on another
population figure. Using it would break the one-population rule above.

### Indicators fetched

| Batch | id | Indicator | Unit |
|-------|----|-----------|------|
| 1 | f171 | **Population (the only population figure)** | people |
| 1 | f271 | Surface area | km² |
| 1 | f258 | Altitude of the town centre | m |
| 1 | f73 | Population born abroad | people |
| 1 | f385 | Small-area socioeconomic index | index |
| 2 | f167 | Population aged 0–14 | people |
| 2 | f28 | Population aged 65–84 | people |
| 2 | f29 | Population aged 85+ | people |
| 2 | f308 | Registered unemployment, annual mean | people |
| 2 | f216 | Hotel beds | beds |
| 3 | f345 | Used agricultural area | ha |
| – | *(derived)* | Density = f171 / f271, calculated by the script | inh./km² |

The age groups (f167, f28, f29) and f73 come from the same census as f171,
so their shares are computed against f171. Missing values stay `null` and are
never filled.

- **Join:** `CODIMUNI` (ICGC) = the EMEX `cols` `id`. The script fails if any
  of the 947 codes doesn't match.
- **Licence / terms:** Idescat API terms of use. You must credit the source by linking
  to idescat.cat. The municipality panel links to `https://www.idescat.cat/emex/?id={CODIMUNI}&lang=ca`
  (checked: 200, "El municipi en xifres"). Requests are kept to a minimum (3 calls) and cached.
- **Updates:** depends on the indicator (yearly or monthly). Each field has an `updated` timestamp.

## 5a. Reservoirs: ACA, Catalonia's internal basins

- **Dataset:** "Quantitat d'aigua als embassaments de les Conques Internes de Catalunya (dades diàries)"
- **Portal page:** https://analisi.transparenciacatalunya.cat/d/gn9e-3qhr
- **API (Socrata SODA):** `https://analisi.transparenciacatalunya.cat/resource/gn9e-3qhr.json`
  - Latest values: `?$order=dia DESC&$limit=50`
  - Metadata: `https://analisi.transparenciacatalunya.cat/api/views/gn9e-3qhr.json`
- **Columns:** `dia` (date), `estaci` (reservoir name), `nivell_absolut` (m a.s.l.),
  `percentatge_volum_embassat` (%), `volum_embassat` (hm³)
- **Reservoirs (9):** Darnius Boadella, Foix, la Baells, la Llosa del Cavall,
  Riudecanyes, Sant Ponç, Sau, Siurana, Susqueda. There is also one stray entry,
  "Central - CHS2289 Embassament de Sant Ponç…", with only 9 rows. It is ignored
  and logged.
- **No coordinates in the dataset.** Locations come from the ICGC hydrography
  `StandingWater` polygons (section 6a). All 9 names match by hand
  (e.g. "Embassament de Sau (Vilanova de Sau)" ↔ "Pantà de Sau"). The script
  keeps an explicit 9-row name table and fails if a name doesn't match.
- **Licence:** Llicència oberta d'ús d'informació – Catalunya (https://web.gencat.cat/ca/generalitat/dades-indicadors/dades-obertes/llicencies). Attribution: ACA.
- **Updates:** daily (the previous day's data). Checked: the latest `dia` is 2026-12-01.
- Also available but not planned: `vjx7-6kcp` (real-time version of the same data).

## 5b. Reservoirs: Ebre basin (CHE): not feasible

- https://www.chebro.es/web/guest/embalses1 only publishes a **weekly PDF/JPG report**,
  for example `.../Parte+Embalses+Cuenca+del+Ebro_20261130.pdf`. Its URL contains a
  random ID that changes every week.
- SAIH Ebro (https://www.saihebro.com/) returns **401** to automated clients.
- No machine-readable feed was found. **Proposal:** skip it. The big Ebre-basin reservoirs
  in Catalonia (Rialb, Canelles, Riba-roja, Mequinensa…) are still drawn as water
  from the ICGC hydrography, but without a % full value.

## 6a. Rivers and lakes: ICGC INSPIRE hydrography

- **Metadata:** https://catalegs.ide.cat/geonetwork/srv/cat/catalog.search#/metadata/inspire-hidrografia
- **ATOM feed:** https://geoserveis.ide.cat/servei/catalunya/inspire-hidrografia/atom/inspire-hidrografia-dataset.atom.xml
- **File:** https://datacloud.ide.cat/geodades/inspire-hidrografia/inspire-hidrografia-fisica-etrs89-geo.gml (GML 3.2, 44 MB)
- **Contents (counted):** 3302 `Watercourse`, 137 `StandingWater` (reservoirs and lakes,
  named, e.g. "Pantà de Sau"), 67 `Wetland`, 75 `DamOrWeir`, 18 `Falls`, 765 `ShorelineConstruction`
- **CRS:** EPSG:4258. **Axis order is lat, lon**, so the parser must swap.
- **Licence:** CC BY 4.0 (ICGC)
- **Updates:** rarely. The file is from 2021-11-29.

Used for the hex river/reservoir flags, the rivers layer and the reservoir locations.

## 6b. Peaks: ICGC INSPIRE geographical names

- **Metadata:** https://catalegs.ide.cat/geonetwork/srv/cat/catalog.search#/metadata/inspire-noms-geografics
- **ATOM feed:** https://geoserveis.ide.cat/servei/catalunya/inspire-noms-geografics/atom/inspire-noms-geografics-dataset.atom.xml
- **File:** https://datacloud.ide.cat/geodades/inspire-noms-geografics/inspire-noms-geografics-etrs89-geo.zip
  (24 MB zip with 43 GML files, one per comarca, about 900 MB unzipped). Source: "Base de dades de toponímia de Catalunya".
- **Peaks:** `NamedPlace` points with `gn:localType` = "Elevació 2 (cim, pic, tossal, turó...)".
  Checked: **Pica d'Estats** (`ID.GN.137525`, lat 42.66695, lon 1.39789, Pallars Sobirà).
- **No height attribute.** Peak heights are sampled from the DEM (section 1) and labelled as DEM values.
- **CRS:** EPSG:4258, `gml:pos` is lat lon
- **Licence:** CC BY 4.0 (ICGC)
- **Updates:** occasional. The data version is 2025-05-22.

## 7. Heritage inventory: NOT FOUND ❌

Searched and **not found** as a Catalonia-wide dataset with coordinates:
- Dades Obertes catalogue (`/api/catalog/v1`) for "patrimoni", "patrimoni cultural",
  "inventari patrimoni arquitectònic", "béns culturals", "BCIN", "monuments" and
  "patrimoni arqueològic". The only hit was `mnw2-hjsc`, which is an external link to
  **L'Hospitalet de Llobregat's** heritage list (opendata.l-h.cat), not Catalonia's.
  The Departament de Cultura publishes 20 datasets there, and none is a heritage inventory.
- IDEC catalogue (CSW, titles with "patrimoni"): only municipal catalogues
  (Granollers, Mataró, Sant Cugat…).

**Decision (2026-12-01): heritage is left out for now.** There is no heritage
hex flag, heritage layer or heritage-density overlay. If an official
Catalonia-wide source turns up later, verify it, add it here, and re-enable
those features.

## 8. Coastline: ICGC Línia de costa (added in step 4, for the animated sea)

The boundary files (§2) don't say which parts of Catalonia's edge are coast and
which are land borders, and the GeoPackage of the same dataset has only the same
polygon layers. So the sea needs its own source.

- **Dataset:** Línia de costa v1.0 (ICGC): the line between sea and land along the Catalan
  coast, classified by shore type. Found with a CSW title search of the IDEC catalogue.
- **Metadata:** https://catalegs.ide.cat/geonetwork/srv/cat/catalog.search#/metadata/linia-costa-v1r0
- **Specification:** https://datacloud.ide.cat/especificacions/linia-costa-v1r0-20250213.pdf
- **Folder:** https://datacloud.icgc.cat/datacloud/linia-costa/json_unzip/ (responds 200, HTML listing)
  - One GeoJSON per survey, e.g. `linia-costa-v1r0-202602-202602.json` (7.9 MB).
  - Files with a suffix (`-temporal-<storm>`, `-batimetria`) are partial or special surveys.
    The script uses the **latest file named `linia-costa-v1r0-YYYYMM-YYYYMM.json`** (no suffix).
- **Format (checked 2026-12-01 on the 2025-01, 2025-10 and 2026-02 surveys):** FeatureCollection
  of LineStrings, lon/lat EPSG:4326 (no `crs` member, like the other `json_unzip/` files).
  Properties `TRAM`, `SUBTRAM`, `SUBTRAM_TIPUS` (Platja, Roques, Ports), `TIPOLOGIA`
  (Sorra, Roca, Escullera, Moll, Riu), `DATA_INICI`, `DATA_FI`. Each survey spans the whole
  coast: north end 42.4389, 3.1746 (French border), south end 40.5231, 0.5147 (Sénia mouth).
- **Licence:** CC BY 4.0 (ICGC), as stated in the metadata record
- **Updates:** several surveys a year

Plan (`scripts/build-sea.ts`): sea cells are H3 cells whose centre is outside the
Catalonia boundary, within 25 km of the coastline, and with Catalonia just past their
nearest non-port coastline point, plus enclosed holes (harbours, Delta bays) filled in.
The rules are documented in the script. The 25 km band and the cut-offs at the two border
ends are presentation choices, not official data. Known limit: two r8 cells just north of
Portbou are outside the boundary but pass the rules, so they may be French hillside drawn as sea.

## Processing decisions (made in step 2)

- **DEM cache:** the 20 m overview is stored as Int16 decimetres (0.1 m precision,
  nodata -32768) in `data-raw/rasters/dem-20m.bin`.
- **Main rivers:** INSPIRE `Watercourse` features have **no names and no stream
  order**, and they don't share endpoints. But each feature is a whole river from
  source to mouth or confluence (e.g. `EBSE00300`, 275.5 km = Segre; `TE0000100`,
  215.5 km = Ter). So "main river" = **length ≥ 20 km** (156 of 3302). The same rule
  is used for the rivers layer and the hex river flag.
- **Hex membership:** a cell belongs to Catalonia if its centre is inside the ICGC
  1:50 000 boundary (h3-js `polygonToCells`). That gives 45,221 cells at r8 and
  6,453 at r7. The municipality is the one containing the cell centre.
- **Hex land cover:** the mode of the 16 m pixels inside the cell, ignoring nodata. The
  hex's `water` flag is computed separately from the hydrography polygons, so a
  reservoir hex can be mostly forest and still be marked as water.
- **Peak heights:** the maximum DEM value within ±1 pixel (±20 m) of the named point.
  They are labelled "DEM" in the output. Pica d'Estats comes out at 3139 m (official
  summit height 3143 m; the gap is the 20 m resolution).

## Output files (in `/public/data`)

| File | From | Size |
|------|------|------|
| `hexes-r8.json`, `hexes-r7.json` | 1, 2, 3, 6a: one row per cell `[h3, elevMean, elevMin, elevMax, landcover, municipality, comarca, flags, water]` | 2.5 MB / 0.35 MB |
| `landcover-legend.json` | 3: pixel class → official code, name, our terrain group | 3 kB |
| `boundaries-catalunya.json` | 2 (1:250 000) | 0.6 MB |
| `boundaries-comarques.json`, `boundaries-municipis.json` | 2 (1:1 000 000, 4 decimals) | 0.8 / 2.3 MB |
| `municipalities.json` | 4 (f171 as the only population figure; density calculated as f171 / f271) | 0.2 MB |
| `water.json` | 6a standing water (42 reservoirs, 95 lakes) + 5a ACA readings | 0.2 MB |
| `rivers.json` | 6a, rivers ≥ 20 km, simplified to ~30 m | 0.4 MB |
| `peaks.json` | 6b + 1 (11,088 peaks) | 0.8 MB |
| `sea-r8.json`, `sea-r7.json` | 8 + 2: sea cells `[h3, coastKm]` (13,793 / 1,966) | 0.33 MB / 0.05 MB |
| `sources.json` | source, URL, licence and download date for every file above | 8 kB |

## Refresh schedule

- **Weekly (automatic):** `npm run data:refresh`, run by
  `.github/workflows/refresh-data.yml` on Mondays. It refreshes only the
  fast-changing sources: Idescat EMEX (§4) → `municipalities.json`, and ACA
  readings (§5a) → the `aca` fields of `water.json`. With `--aca-only`,
  `fetch-water.ts` keeps `water.json`'s polygons and order exactly as they
  are (the hex files index into that order). `sources.json` download dates
  are updated for those two files only.
- **Manual:** `npm run data` rebuilds everything (DEM, land cover,
  boundaries, hydrography, coastline, peaks, hexes, sea). Run it locally, or
  trigger the "Refresh data" workflow by hand with **full** ticked.

## Tooling notes

- There's no GDAL on this machine. Plan: the Node scripts use `geotiff`
  (COG range reads), `proj4` (EPSG:25831 ↔ lon/lat), `h3-js` and a streaming XML
  parser for the GML. No system dependencies.
