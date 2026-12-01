// Municipality picking and the municipality panel (SPEC "Click: show the
// municipality panel"). Picking hit-tests the ICGC municipality polygons
// (boundaries-municipis.json), never the hexes: a hex belongs to the
// municipality containing its centre, so small municipalities can have no hex
// at all (Puigdàlber at r8, 21 at r7). The search box reaches all 947.
import type { BoundaryFile } from './layers.ts';

type Ring = number[][];

export interface IndicatorMeta {
  id: string; // EMEX indicator id, e.g. f171
  label: { ca: string; en: string };
  unit: { ca: string; en: string };
  year: string;
  source: string; // as returned by the EMEX bulk API (may be empty)
}
export type IndicatorKey =
  | 'pop' | 'area' | 'alt' | 'bornAbroad' | 'socioIdx' | 'age0_14' | 'age65_84'
  | 'age85plus' | 'unemployed' | 'hotelBeds' | 'agriArea' | 'density';
export interface Municipality extends Record<IndicatorKey, number | null> {
  code: string;
  name: string;
  comarca: string;
}
export interface MunicipalitiesFile {
  populationIndicator: string;
  indicators: Record<IndicatorKey, IndicatorMeta>;
  comarques: Record<string, string>;
  municipalities: Municipality[];
  emexLink: string;
}

interface Entry {
  code: string;
  polys: Ring[][];
  bbox: [number, number, number, number];
}

function inRing(x: number, y: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Point-in-polygon lookup over the municipality boundaries (lon/lat). */
export class MunicipalityIndex {
  private readonly entries: Entry[];
  private readonly byCode = new Map<string, Entry>();

  constructor(file: BoundaryFile) {
    this.entries = file.features.map((f) => {
      const polys = f.geometry.coordinates;
      const bbox: Entry['bbox'] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const p of polys) for (const [x, y] of p[0]) {
        bbox[0] = Math.min(bbox[0], x); bbox[1] = Math.min(bbox[1], y);
        bbox[2] = Math.max(bbox[2], x); bbox[3] = Math.max(bbox[3], y);
      }
      const e = { code: f.properties.codimuni, polys, bbox };
      this.byCode.set(e.code, e);
      return e;
    });
  }

  /** CODIMUNI of the municipality containing the point, if any. */
  find(lon: number, lat: number): string | null {
    for (const e of this.entries) {
      const b = e.bbox;
      if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) continue;
      for (const p of e.polys) {
        if (!inRing(lon, lat, p[0])) continue;
        let hole = false;
        for (let k = 1; k < p.length; k++) if (inRing(lon, lat, p[k])) { hole = true; break; }
        if (!hole) return e.code;
      }
    }
    return null;
  }

  /** Outer rings, for drawing the selection outline. */
  rings(code: string): Ring[] {
    return this.byCode.get(code)?.polys.map((p) => p[0]) ?? [];
  }

  /** Centroid of the largest ring (lon, lat) and the bbox size in degrees. */
  focus(code: string): { lon: number; lat: number; span: number } | null {
    const e = this.byCode.get(code);
    if (!e) return null;
    let best: Ring = e.polys[0][0], bestA = 0;
    for (const p of e.polys) {
      let a = 0;
      const r = p[0];
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
      if (Math.abs(a) > bestA) { bestA = Math.abs(a); best = r; }
    }
    let cx = 0, cy = 0, a2 = 0;
    for (let i = 0, j = best.length - 1; i < best.length; j = i++) {
      const f = best[j][0] * best[i][1] - best[i][0] * best[j][1];
      a2 += f;
      cx += (best[j][0] + best[i][0]) * f;
      cy += (best[j][1] + best[i][1]) * f;
    }
    const span = Math.max(e.bbox[2] - e.bbox[0], e.bbox[3] - e.bbox[1]);
    if (a2 === 0) return { lon: (e.bbox[0] + e.bbox[2]) / 2, lat: (e.bbox[1] + e.bbox[3]) / 2, span };
    return { lon: cx / (3 * a2), lat: cy / (3 * a2), span };
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmt = (v: number, digits = 1) => v.toLocaleString('ca', { maximumFractionDigits: digits });

/** Panel HTML for one municipality. Every figure carries its source. */
export function municipalityPanel(m: Municipality, file: MunicipalitiesFile): string {
  const ind = file.indicators;
  const src = (k: IndicatorKey) => {
    const i = ind[k];
    return `${esc(i.source || 'Idescat')} · ${esc(i.year)} · EMEX ${i.id}`;
  };
  const unit = (k: IndicatorKey) => (ind[k].unit.ca ? ` ${esc(ind[k].unit.ca)}` : '');
  const pop = m.pop;
  // Shares are computed by us against f171, the app's only population figure.
  const share = (v: number | null) =>
    v !== null && pop ? ` <span class="share">${fmt((100 * v) / pop)} %</span>` : '';
  const row = (k: IndicatorKey, withShare = false) => {
    const v = m[k];
    const value = v === null ? '<span class="nodata">sense dades <em>/ no data</em></span>' : `${fmt(v)}${unit(k)}${withShare ? share(v) : ''}`;
    return `<div class="row"><div class="label">${esc(ind[k].label.ca)} <em>/ ${esc(ind[k].label.en)}</em></div>` +
      `<div class="value">${value}</div><div class="src">${src(k)}</div></div>`;
  };
  const link = file.emexLink.replace('{code}', m.code).replace('{lang}', 'ca');
  return `
    <h2>${esc(m.name)}</h2>
    <p class="sub">${esc(file.comarques[m.comarca] ?? '')} · INE ${m.code}</p>
    ${row('pop')}
    ${row('area')}
    ${row('density')}
    ${row('alt')}
    <h3>Població <em>/ Population</em></h3>
    ${row('age0_14', true)}
    ${row('age65_84', true)}
    ${row('age85plus', true)}
    ${row('bornAbroad', true)}
    <p class="note">% calculat sobre la població (${ind.pop.id}) <em>/ % computed against population (${ind.pop.id})</em></p>
    <h3>Economia <em>/ Economy</em></h3>
    ${row('socioIdx')}
    ${row('unemployed')}
    ${row('hotelBeds')}
    ${row('agriArea')}
    <p class="more"><a href="${link}" target="_blank" rel="noopener">Idescat — El municipi en xifres ↗</a></p>`;
}
