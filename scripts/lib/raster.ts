// Read the cached overview rasters written by fetch-rasters.ts.
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import proj4 from 'proj4';
import { fail } from './common.ts';
import type { RasterMeta } from '../fetch-rasters.ts';

// ETRS89 / UTM 31N. ETRS89 ≈ WGS84 (< 1 m in Catalonia), so no datum shift.
proj4.defs('EPSG:25831', '+proj=utm +zone=31 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs');
export const toUtm = proj4('EPSG:4326', 'EPSG:25831');

export interface Raster {
  meta: RasterMeta;
  data: Int16Array | Uint8Array;
  /** Raw stored value at UTM (x, y), or nodata if outside. */
  at(x: number, y: number): number;
}

export async function loadRaster(base: string): Promise<Raster> {
  if (!existsSync(base + '.bin') || !existsSync(base + '.json')) {
    fail(`${base}.bin missing — run "npm run data:rasters" first`);
  }
  const meta = JSON.parse(await readFile(base + '.json', 'utf8')) as RasterMeta;
  const buf = await readFile(base + '.bin');
  const expected = meta.width * meta.height * (meta.type === 'int16' ? 2 : 1);
  if (buf.byteLength !== expected) fail(`${base}.bin is ${buf.byteLength} bytes, expected ${expected}`);
  const data = meta.type === 'int16'
    ? new Int16Array(buf.buffer, buf.byteOffset, meta.width * meta.height)
    : new Uint8Array(buf.buffer, buf.byteOffset, meta.width * meta.height);
  const { originX, originY, pixelX, pixelY, width, height, nodata } = meta;
  return {
    meta,
    data,
    at(x, y) {
      const c = Math.floor((x - originX) / pixelX), r = Math.floor((originY - y) / pixelY);
      if (c < 0 || r < 0 || c >= width || r >= height) return nodata;
      return data[r * width + c];
    },
  };
}
