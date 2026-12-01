// `npm run data`: run every data script in dependency order.
// Each step is idempotent; raw downloads are cached in /data-raw.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const steps = [
  'fetch-boundaries.ts',
  'fetch-municipalities.ts',
  'fetch-water.ts',
  'fetch-rasters.ts',
  'fetch-peaks.ts', // needs the DEM
  'build-hexes.ts', // needs everything above
  'build-sea.ts', // needs the boundaries
];
const t0 = Date.now();
for (const s of steps) {
  try {
    execFileSync(process.execPath, [join(import.meta.dirname, s)], { stdio: 'inherit' });
  } catch {
    console.error(`\n✖ npm run data stopped at ${s}`);
    process.exit(1);
  }
}
console.log(`\n✔ all data built in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
