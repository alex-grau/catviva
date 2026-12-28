// `npm run data:refresh`: the weekly refresh of fast-changing data only
// (run by .github/workflows/refresh-data.yml):
//  - Idescat EMEX municipal figures → municipalities.json
//  - ACA reservoir readings → the `aca` fields of water.json
// Terrain, land cover, boundaries, hydrography, coastline and the hex grid
// are not touched; rebuild those with the full `npm run data`.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const steps: [string, ...string[]][] = [
  ['fetch-municipalities.ts', '--refresh'],
  ['fetch-water.ts', '--aca-only'],
];
for (const [script, ...args] of steps) {
  try {
    execFileSync(process.execPath, [join(import.meta.dirname, script), ...args], { stdio: 'inherit' });
  } catch {
    console.error(`\n✖ npm run data:refresh stopped at ${script}`);
    process.exit(1);
  }
}
console.log('\n✔ fast-changing data refreshed');
