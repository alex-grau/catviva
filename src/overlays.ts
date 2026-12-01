// Overlay modes (SPEC "Overlay modes: colour hexes by any indicator instead of
// terrain"). Municipal indicators colour each hex by the municipality that
// contains its centre (hexes-r{res}.json column `municipality`); the reservoir
// overlay colours the hexes of each reservoir (column `water`) by its ACA
// reading. Heritage density is left out (no official source).
//
// Colours come from the dataviz reference palette and were checked with its
// validator against the map background (#1d2329):
//  - sequential (orange, one hue, dark = low → light = high; the second
//    sequential hue, because blue already means water on this map):
//    ordinal checks all pass.
//  - diverging around Catalonia = 100 (red ↔ blue, dark grey midpoint):
//    adjacent CVD ΔE ≥ 11.3, normal-vision ΔE ≥ 16.9.
//  - reservoir bins (same as the Layers dots): adjacent CVD ΔE ≥ 17.1.
// Bins: quintiles of the 947 municipalities for skewed figures; fixed steps
// around 100 for the socioeconomic index.
import type { HexRow } from './hexmap.ts';
import type { Municipality, MunicipalitiesFile, IndicatorKey } from './municipalities.ts';
import { RESERVOIR_BINS, RESERVOIR_NO_DATA, type WaterFile } from './layers.ts';

export const SEQUENTIAL = ['#9a3a14', '#c24c1e', '#eb6834', '#f2925f', '#f8bf9a'];
export const DIVERGING = ['#ef7a77', '#b5463f', '#3f3f3b', '#2f6cb8', '#86b6ef'];
export const NO_DATA = '#9aa0a6';
/** Hexes outside the overlay's subject (e.g. land in the reservoir view). */
export const BACKDROP = '#3a3f45';

export interface Bin {
  color: string;
  label: string;
}
export interface OverlayDef {
  id: string;
  ca: string;
  en: string;
  needs: 'municipalities' | 'water';
  /** Note under the legend (source, how it is computed). */
  note(d: OverlayData): string;
  /** Bins (built once from the data). */
  bins(d: OverlayData): Bin[];
  /** Colour and hover text for one hex. */
  hex(row: HexRow, d: OverlayData, bins: Bin[]): { color: string; text: string | null };
}
export interface OverlayData {
  muni: MunicipalitiesFile;
  byCode: Map<string, Municipality>;
  water: WaterFile | null;
}

const fmt = (v: number, d = 1) => v.toLocaleString('ca', { maximumFractionDigits: d });

/** Quintile breaks (4 inner cut points) of the values. */
function quintiles(values: number[]): number[] {
  const a = values.filter((v) => Number.isFinite(v)).sort((x, y) => x - y);
  return [0.2, 0.4, 0.6, 0.8].map((p) => a[Math.floor(p * (a.length - 1))]);
}
function binIndex(v: number, cuts: number[]): number {
  let i = 0;
  while (i < cuts.length && v >= cuts[i]) i++;
  return i;
}

/** A municipal indicator, binned and coloured per municipality. */
function municipal(opts: {
  id: string;
  ca: string;
  en: string;
  value: (m: Municipality) => number | null;
  unit: string;
  digits?: number;
  /** Indicators the figure is built from (for the source note). */
  from: IndicatorKey[];
  computed?: string;
  diverging?: { cuts: number[] };
}): OverlayDef {
  const cache = new WeakMap<OverlayData, number[]>();
  const cutsOf = (d: OverlayData) => {
    if (opts.diverging) return opts.diverging.cuts;
    let c = cache.get(d);
    if (!c) cache.set(d, (c = quintiles(d.muni.municipalities.map((m) => opts.value(m) ?? NaN))));
    return c;
  };
  const colors = opts.diverging ? DIVERGING : SEQUENTIAL;
  return {
    id: opts.id,
    ca: opts.ca,
    en: opts.en,
    needs: 'municipalities',
    note: (d) => {
      const parts = opts.from.map((k) => {
        const i = d.muni.indicators[k];
        return `${i.source || 'Idescat'} · ${i.year} · EMEX ${i.id}`;
      });
      const how = opts.diverging
        ? 'Trams fixos al voltant de Catalunya = 100 <em>/ Fixed steps around Catalonia = 100</em>'
        : 'Quintils dels 947 municipis <em>/ Quintiles of the 947 municipalities</em>';
      return `${how}<br>${opts.computed ? opts.computed + '<br>' : ''}Font <em>/ Source</em>: ${[...new Set(parts)].join('; ')}`;
    },
    bins: (d) => {
      const c = cutsOf(d);
      const dg = opts.digits ?? 1;
      const lab = [`< ${fmt(c[0], dg)}`, ...c.slice(1).map((v, i) => `${fmt(c[i], dg)} – ${fmt(v, dg)}`), `≥ ${fmt(c[c.length - 1], dg)}`];
      return colors.map((color, i) => ({ color, label: `${lab[i]}${opts.unit}` }));
    },
    hex: (row, d, bins) => {
      const m = d.byCode.get(row[5]);
      const v = m ? opts.value(m) : null;
      if (!m || v === null || !Number.isFinite(v)) return { color: NO_DATA, text: m ? `${m.name}: sense dades / no data` : null };
      return { color: bins[binIndex(v, cutsOf(d))].color, text: `${m.name}: ${fmt(v, opts.digits ?? 1)}${opts.unit}` };
    },
  };
}

const share = (part: (m: Municipality) => number | null) => (m: Municipality) => {
  const p = part(m);
  return p === null || !m.pop ? null : (100 * p) / m.pop;
};

export const OVERLAYS: OverlayDef[] = [
  municipal({
    id: 'density', ca: 'Densitat de població', en: 'Population density',
    value: (m) => m.density, unit: ' hab./km²', digits: 1, from: ['density'],
  }),
  municipal({
    id: 'age65', ca: 'Població de 65 anys i més (%)', en: 'Population aged 65+ (%)',
    value: share((m) => (m.age65_84 === null || m.age85plus === null ? null : m.age65_84 + m.age85plus)),
    unit: ' %', from: ['age65_84', 'age85plus', 'pop'],
    computed: '% calculat sobre la població (f171) <em>/ % computed against population (f171)</em>',
  }),
  municipal({
    id: 'abroad', ca: "Nascuts a l'estranger (%)", en: 'Born abroad (%)',
    value: share((m) => m.bornAbroad), unit: ' %', from: ['bornAbroad', 'pop'],
    computed: '% calculat sobre la població (f171) <em>/ % computed against population (f171)</em>',
  }),
  municipal({
    id: 'socio', ca: 'Índex socioeconòmic territorial', en: 'Socioeconomic index',
    value: (m) => m.socioIdx, unit: '', from: ['socioIdx'],
    diverging: { cuts: [85, 95, 105, 115] },
  }),
  {
    id: 'reservoirs', ca: 'Embassaments (% ple)', en: 'Reservoirs (% full)',
    needs: 'water',
    note: () =>
      "Hexàgons d'embassament segons la hidrografia de l'ICGC; lectura diària de l'ACA (9 embassaments de les conques internes). " +
      '<em>/ Reservoir hexes from ICGC hydrography; daily ACA reading (9 internal-basin reservoirs).</em>',
    bins: () => [
      ...RESERVOIR_BINS.map((b) => ({ color: b.color, label: b.label })),
      { color: RESERVOIR_NO_DATA, label: 'sense lectura / no reading' },
    ],
    hex: (row, d) => {
      const w = row[8] === null ? null : d.water?.standing[row[8]];
      if (!w || w.kind !== 'reservoir') return { color: BACKDROP, text: null };
      const pct = w.aca?.percentFull ?? null;
      if (pct === null) return { color: RESERVOIR_NO_DATA, text: `${w.name}: sense lectura / no reading` };
      const bin = RESERVOIR_BINS.find((b) => pct < b.max) ?? RESERVOIR_BINS[RESERVOIR_BINS.length - 1];
      return { color: bin.color, text: `${w.name}: ${fmt(pct)} % (ACA, ${w.aca!.date})` };
    },
  },
];
