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
| 3 | Land cover (MCSC 2024) | ICGC/CREAF | ✅ legend still to be confirmed in step 2 |
| 4 | Municipal statistics | Idescat EMEX | ✅ |
| 5a | Reservoirs, internal basins | ACA (Dades Obertes) | ✅ |
| 5b | Reservoirs, Ebre basin | CHE | ❌ not feasible (PDF only) |
| 6a | Rivers and lakes | ICGC (INSPIRE hydrography) | ✅ |
| 6b | Peaks | ICGC (INSPIRE geographical names) | ✅ |
| 7 | Heritage (monuments, BCIN) | — | ❌ **not found, needs a decision** |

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

**To check in step 2:**
- Whether the overviews were built with nearest/mode resampling. "Average"
  resampling would produce invalid class codes, so we would have to read
  full-resolution windows instead.
- That the class codes in the 2016 spec PDF match the codes in the 2024 raster.
  If they don't, I'll stop and ask.

Plan: dominant class per hex = the mode of the pixels in a 16 m overview (or
sampled at full resolution if needed). Classes are grouped into about 8 map
terrain types in a documented lookup table.

## 4. Municipal statistics: Idescat EMEX API v1

- **Docs:** https://www.idescat.cat/dev/api/emex/?lang=en
- **List of municipalities:** `https://api.idescat.cat/emex/v1/nodes.json?lang=en`
  returns 947 `mun` nodes nested by comarca. IDs are the same 6-digit code as ICGC `CODIMUNI`.
- **Data for one municipality (all indicators):** `https://api.idescat.cat/emex/v1/dades.json?id={CODIMUNI}&lang={ca|en}`
- **Data for chosen indicators:** `https://api.idescat.cat/emex/v1/dades.json?id={CODIMUNI}&i=f171,f271&lang=en`
- **Format:** JSON. Groups `gg.g[]` → tables `tt.t[]` → fields `ff.f[]`. Each field has
  `id`, `c` (label), `u` (unit), `r` (reference year) and `v` = `"municipality,comarca,Catalonia"`.
  `_` means no data. Each table has an `l` link to the Idescat source page, which we use for attribution.
- **Indicators checked** (listed from the full response for Barcelona, 080193; 232 indicators in total):

  | id | Indicator | Unit | Ref. year |
  |----|-----------|------|-----------|
  | f171 | Population, total (by age groups) | people | 2025 |
  | f321 | Population, total (by sex) | people | 2026 |
  | f271 | Surface area | km² | 2026 (p) |
  | f262 | Density | inh./km² | 2026 (p) |
  | f258 | Altitude | m | 2013 |
  | f328 / f329 | Longitude / latitude | ° | 2013 |
  | f167, f27, f28, f29 | Population 0–14, 15–64, 65–84, 85+ | people | 2025 |
  | f73 | Population born abroad | people | 2025 |
  | f187 / f188 | Births / deaths | people | 2025 |
  | f385 | Small-area socioeconomic index | index | 2024 (p) |
  | f308 | Registered unemployment, total | people | 2025 |
  | f216 | Hotel beds | beds | 2025 |
  | f345 | Used agricultural area | ha | 2020 |

  `f3`/`f4` (GDP per capita) is only available for some municipalities.
  Barcelona has a value, but the comarca value is `_`.
  The script will store whatever exists and never fill gaps.
- **Join:** `CODIMUNI` (ICGC) = EMEX `id`.
- **Licence / terms:** Idescat API terms of use. You must credit the source
  (link to idescat.cat or the `l` links). Requests must be rate-limited and
  cached. So: 947 requests, one at a time, with a delay, cached in `/data-raw`.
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

Not used, per the data rules. **Options for you to choose from:**
1. Leave heritage out for now (remove the heritage layer, flag and overlay).
2. Point me to an official source you know of (e.g. the Departament de Cultura's
   Inventari del Patrimoni Arquitectònic, if it has a download/API), and I'll verify it.
3. Use the ICGC toponymy class "Catedral, basílica, santuari, església, ermita"
   (section 6b) as a *religious buildings* layer, clearly labelled as such and not
   as "heritage".

## Output files (planned, in `/public/data`)

| File | From |
|------|------|
| `hexes-r8.json`, `hexes-r7.json` | 1, 2, 3, 6a, (7) |
| `boundaries-comarques.json`, `boundaries-municipis.json` | 2 (simplified) |
| `municipalities.json` | 4 |
| `reservoirs.json` | 5a + 6a |
| `rivers.json` | 6a (simplified) |
| `peaks.json` | 6b + 1 |
| `sources.json` | everything: source, URL, licence, download date |

## Tooling notes

- There's no GDAL on this machine. Plan: the Node scripts use `geotiff`
  (COG range reads), `proj4` (EPSG:25831 ↔ lon/lat), `h3-js` and a streaming XML
  parser for the GML. No system dependencies.
