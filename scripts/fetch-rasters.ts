// ICGC terrain model and MCSC land cover (DATA_PLAN.md §1, §3).
// Both are Cloud Optimized GeoTIFFs in EPSG:25831. We read ONE overview level
// of each with HTTP range requests (geotiff.js) instead of downloading the
// whole file, and cache it in data-raw/rasters as a raw array + JSON header:
//   - DEM: 20 m overview of the 5 m LiDAR model → Int16, decimetres (0.1 m),
//     nodata -32768 (source nodata is -9999). Max elevation 3143 m fits.
//   - Land cover: 16 m overview (nearest-neighbour, checked) → UInt8 class
//     codes 1–41, 0 = nodata.
// No reprojection here: build-hexes projects hex geometry into EPSG:25831.
import { open, mkdir, rename, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fromUrl, type GeoTIFF, type GeoTIFFImage } from 'geotiff';
import { RAW_DIR, fail, log } from './lib/common.ts';

export const DEM_URL = 'https://datacloud.icgc.cat/datacloud/model-elevacions-terreny/tif_unzip/model-elevacions-terreny-lidar-catalunya-5m-2021-2023.tif';
export const LC_URL = 'https://datacloud.icgc.cat/datacloud/cobertes-sol/vigent/tif_unzip/cobertes-sol.tif';
const DIR = join(RAW_DIR, 'rasters');

export interface RasterMeta {
  url: string;
  overview: number;
  width: number;
  height: number;
  originX: number; // EPSG:25831, top-left corner
  originY: number;
  pixelX: number; // metres
  pixelY: number;
  type: 'int16' | 'uint8';
  scale: number; // stored value * scale = physical value
  nodata: number;
  crs: 'EPSG:25831';
  downloaded: string;
}

export const DEM_FILE = join(DIR, 'dem-20m');
export const LC_FILE = join(DIR, 'landcover-16m');

async function checkCrs(img: GeoTIFFImage, url: string) {
  const keys = img.getGeoKeys() as Record<string, unknown> | null;
  const epsg = keys?.ProjectedCSTypeGeoKey;
  if (epsg !== 25831) fail(`${url}: ProjectedCSTypeGeoKey is ${String(epsg)}, expected 25831`);
}

async function pickOverview(tiff: GeoTIFF, url: string, targetPixel: number) {
  const full = await tiff.getImage(0);
  await checkCrs(full, url);
  const [ox, oy] = full.getOrigin();
  const [rx, ry] = full.getResolution();
  const n = await tiff.getImageCount();
  for (let i = 0; i < n; i++) {
    const img = await tiff.getImage(i);
    const px = (rx * full.getWidth()) / img.getWidth();
    if (Math.abs(px - targetPixel) / targetPixel < 0.01) {
      return { img, index: i, originX: ox, originY: oy, pixelX: px, pixelY: (Math.abs(ry) * full.getHeight()) / img.getHeight() };
    }
  }
  fail(`${url}: no overview with ~${targetPixel} m pixels — file structure changed?`);
}

async function fetchOverview(opts: {
  url: string; out: string; target: number; type: 'int16' | 'uint8';
  convert: (src: ArrayLike<number>, dst: Int16Array | Uint8Array) => void; nodata: number; scale: number;
}) {
  if (existsSync(opts.out + '.bin') && existsSync(opts.out + '.json')) {
    log(`cached  ${opts.out.replace(RAW_DIR + '/', '')}`);
    return;
  }
  log(`open    ${opts.url}`);
  const tiff = await fromUrl(opts.url, { allowFullFile: false });
  const ov = await pickOverview(tiff, opts.url, opts.target);
  const W = ov.img.getWidth(), H = ov.img.getHeight();
  const tileH = ov.img.getTileHeight();
  const bytes = opts.type === 'int16' ? 2 : 1;
  log(`overview #${ov.index}: ${W}×${H} px at ${ov.pixelX.toFixed(3)} m, ${((W * H * bytes) / 1e6).toFixed(0)} MB`);

  await mkdir(DIR, { recursive: true });
  const fh = await open(opts.out + '.bin.part', 'w');
  const strips: number[] = [];
  for (let y = 0; y < H; y += tileH) strips.push(y);
  let done = 0;
  const t0 = Date.now();
  const worker = async () => {
    while (strips.length) {
      const y0 = strips.shift()!;
      const y1 = Math.min(H, y0 + tileH);
      let data: ArrayLike<number> | undefined;
      for (let attempt = 1; attempt <= 4 && !data; attempt++) {
        try {
          data = (await ov.img.readRasters({ window: [0, y0, W, y1], interleave: true })) as unknown as ArrayLike<number>;
        } catch (e) {
          if (attempt === 4) fail(`reading rows ${y0}-${y1} of ${opts.url}: ${(e as Error).message}`);
          await new Promise((r) => setTimeout(r, 2000 * attempt));
        }
      }
      const dst = opts.type === 'int16' ? new Int16Array(W * (y1 - y0)) : new Uint8Array(W * (y1 - y0));
      opts.convert(data!, dst);
      await fh.write(new Uint8Array(dst.buffer), 0, dst.byteLength, y0 * W * bytes);
      done++;
      if (done % 4 === 0 || done === Math.ceil(H / tileH)) {
        log(`  ${done}/${Math.ceil(H / tileH)} strips (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  await fh.close();
  await rename(opts.out + '.bin.part', opts.out + '.bin');
  const meta: RasterMeta = {
    url: opts.url, overview: ov.index, width: W, height: H,
    originX: ov.originX, originY: ov.originY, pixelX: ov.pixelX, pixelY: ov.pixelY,
    type: opts.type, scale: opts.scale, nodata: opts.nodata, crs: 'EPSG:25831',
    downloaded: new Date().toISOString().slice(0, 10),
  };
  await writeFile(opts.out + '.json', JSON.stringify(meta, null, 2));
}

async function main() {
  console.log('▶ rasters (ICGC DEM + MCSC land cover)');
  await fetchOverview({
    url: DEM_URL, out: DEM_FILE, target: 20, type: 'int16', scale: 0.1, nodata: -32768,
    convert: (src, dst) => {
      for (let i = 0; i < dst.length; i++) {
        const v = src[i];
        if (v <= -9999 || !Number.isFinite(v)) dst[i] = -32768;
        else {
          if (v < -100 || v > 3200) fail(`DEM value ${v} m out of plausible range — format changed?`);
          dst[i] = Math.round(v * 10);
        }
      }
    },
  });
  await fetchOverview({
    url: LC_URL, out: LC_FILE, target: 16, type: 'uint8', scale: 1, nodata: 0,
    convert: (src, dst) => {
      for (let i = 0; i < dst.length; i++) {
        const v = src[i];
        if (v > 41) fail(`land-cover class ${v} not in the 41-class legend — format changed?`);
        dst[i] = v;
      }
    },
  });
}

if (import.meta.main) await main();
