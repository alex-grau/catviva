// Tour mode (SPEC "Tour mode: the camera auto-flies between places with
// captions (for a TV)"). Each stop is chosen from the data (e.g. the highest
// summit in peaks.json, the smallest municipality by Idescat area) and every
// number in a caption is read from the data files at runtime, with its
// source. The wording around the numbers is ours; the numbers never are.
import * as THREE from 'three';
import type { HexMap } from '../map/hexmap.ts';
import type { MunicipalitiesFile, Municipality } from './municipalities.ts';
import type { WaterFile } from '../map/layers.ts';
import type { Legend } from '../map/terrain.ts';
import { tr, t, fmt, type Bi } from '../i18n.ts';

export interface PeaksFile {
  elevationSource: string;
  peaks: { name: string; lon: number; lat: number; elevDem: number }[];
}
interface Line {
  ca: string;
  en: string;
  src: string | Bi;
}
export interface Stop {
  id: string;
  lat: number;
  lon: number;
  dist: number; // camera distance (km)
  az: number; // camera azimuth (deg): 0 = camera to the south, 90 = to the east
  polar: number; // camera angle from vertical (deg)
  title: { ca: string; en: string };
  lines: Line[];
  /** Municipality to outline while at this stop, if any. */
  muni?: string;
}

// Each caption is built in both languages, numbers formatted for each.
const n = (v: number, d = 0) => fmt(v, d, 'ca');
const ne = (v: number, d = 0) => fmt(v, d, 'en');
const ESC = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Build the stops from the data. Throws if a source no longer has what a
 *  stop needs, rather than showing an invented caption. */
export function buildStops(d: {
  muni: MunicipalitiesFile;
  peaks: PeaksFile;
  water: WaterFile;
  map: HexMap;
  legend: Legend;
  focus: (code: string) => { lon: number; lat: number } | null;
}): Stop[] {
  const ind = d.muni.indicators;
  const src = (k: keyof MunicipalitiesFile['indicators']) => `Idescat, EMEX ${ind[k].id} (${ind[k].year})`;
  const byName = (name: string): Municipality => {
    const m = d.muni.municipalities.find((x) => x.name === name);
    if (!m) throw new Error(`tour: municipality "${name}" not in municipalities.json`);
    return m;
  };
  const at = (m: Municipality) => {
    const f = d.focus(m.code);
    if (!f) throw new Error(`tour: no boundary for ${m.name}`);
    return f;
  };
  const demSrc: Bi = { ca: 'ICGC, MDE 5 m (2021-2023), llegit a 20 m', en: 'ICGC, DEM 5 m (2021-2023), read at 20 m' };
  const stops: Stop[] = [];

  // 1. Overview.
  const total = d.muni.municipalities.reduce((s, m) => s + (m.pop ?? 0), 0);
  stops.push({
    id: 'catalunya', lat: 41.7, lon: 1.75, dist: 0, az: 0, polar: 56.8,
    title: { ca: 'Catalunya', en: 'Catalonia' },
    lines: [
      { ca: `${n(d.muni.municipalities.length)} municipis`, en: `${ne(d.muni.municipalities.length)} municipalities`, src: 'ICGC, Divisions administratives' },
      { ca: `${n(total)} habitants (suma dels municipis)`, en: `${ne(total)} inhabitants (sum of municipalities)`, src: src('pop') },
    ],
  });

  // 2. Highest summit in the peaks data (by DEM height).
  const top = [...d.peaks.peaks].sort((a, b) => b.elevDem - a.elevDem)[0];
  if (!top) throw new Error('tour: peaks.json is empty');
  stops.push({
    id: 'summit', lat: top.lat, lon: top.lon, dist: 26, az: 15, polar: 46,
    title: { ca: top.name, en: top.name },
    lines: [
      { ca: `${n(top.elevDem)} m segons el MDE: el cim més alt del mapa`, en: `${ne(top.elevDem)} m per the DEM: the highest summit on the map`, src: { ca: `ICGC, Noms geogràfics; ${demSrc.ca}`, en: `ICGC, Noms geogràfics; ${demSrc.en}` } },
    ],
  });

  // 3. Pantà de Sau with its ACA reading.
  const sau = d.water.standing.find((w) => w.name === 'Pantà de Sau');
  if (sau?.aca?.percentFull != null) {
    const ring = sau.polygons.map((p) => p[0]).sort((a, b) => b.length - a.length)[0];
    const lon = ring.reduce((s, p) => s + p[0], 0) / ring.length;
    const lat = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    stops.push({
      id: 'sau', lat, lon, dist: 16, az: 330, polar: 58,
      title: { ca: 'Pantà de Sau', en: 'Sau reservoir' },
      lines: [
        { ca: `${n(sau.aca.percentFull, 1)} % ple · ${n(sau.aca.volumeHm3 ?? 0, 2)} hm³`, en: `${ne(sau.aca.percentFull, 1)} % full · ${ne(sau.aca.volumeHm3 ?? 0, 2)} hm³`, src: { ca: `ACA, lectura del ${sau.aca.date}`, en: `ACA, reading of ${sau.aca.date}` } },
      ],
    });
  }

  // 4. Montserrat: the Sant Jeroni summit (highest point with that name).
  const jeroni = d.peaks.peaks.filter((p) => p.name === 'Sant Jeroni').sort((a, b) => b.elevDem - a.elevDem)[0];
  if (jeroni) {
    stops.push({
      id: 'montserrat', lat: jeroni.lat, lon: jeroni.lon, dist: 18, az: 160, polar: 64,
      title: { ca: 'Montserrat — Sant Jeroni', en: 'Montserrat — Sant Jeroni' },
      lines: [{ ca: `${n(jeroni.elevDem)} m segons el MDE`, en: `${ne(jeroni.elevDem)} m per the DEM`, src: { ca: `ICGC, Noms geogràfics; ${demSrc.ca}`, en: `ICGC, Noms geogràfics; ${demSrc.en}` } }],
    });
  }

  // 5. Barcelona.
  const bcn = byName('Barcelona');
  stops.push({
    id: 'barcelona', ...at(bcn), dist: 24, az: 45, polar: 60, muni: bcn.code,
    title: { ca: 'Barcelona', en: 'Barcelona' },
    lines: [
      { ca: `${n(bcn.pop!)} habitants`, en: `${ne(bcn.pop!)} inhabitants`, src: src('pop') },
      { ca: `${n(bcn.density!, 1)} hab./km²`, en: `${ne(bcn.density!, 1)} inh./km²`, src: src('density') },
    ],
  });

  // 6. Delta de l'Ebre: mean hex elevation of its two delta municipalities.
  const delta = [byName('Deltebre'), byName("Sant Jaume d'Enveja")];
  const deltaHex = d.map.rows.filter((r) => delta.some((m) => m.code === r[5]));
  if (deltaHex.length) {
    const mean = deltaHex.reduce((s, r) => s + r[1], 0) / deltaHex.length;
    stops.push({
      id: 'delta', ...at(delta[0]), dist: 30, az: 60, polar: 55,
      title: { ca: "Delta de l'Ebre", en: 'Ebro Delta' },
      lines: [
        { ca: `Altitud mitjana de ${n(deltaHex.length)} hexàgons de Deltebre i Sant Jaume d'Enveja: ${n(mean, 1)} m`, en: `Mean elevation of ${ne(deltaHex.length)} hexes in Deltebre and Sant Jaume d'Enveja: ${ne(mean, 1)} m`, src: demSrc },
        { ca: `Nucli de Deltebre: ${n(delta[0].alt!)} m`, en: `Deltebre town centre: ${ne(delta[0].alt!)} m`, src: src('alt') },
      ],
    });
  }

  // 7. Lleida and the Segrià plain: share of arable-land hexes.
  const lleida = byName('Lleida');
  const segria = d.map.rows.filter((r) => r[6] === lleida.comarca);
  const arable = segria.filter((r) => r[4] !== null && d.legend[r[4]]?.terrain === 'cropland').length;
  stops.push({
    id: 'lleida', ...at(lleida), dist: 34, az: 30, polar: 60, muni: lleida.code,
    title: { ca: 'Lleida', en: 'Lleida' },
    lines: [
      { ca: `${n(lleida.pop!)} habitants`, en: `${ne(lleida.pop!)} inhabitants`, src: src('pop') },
      ...(segria.length
        ? [{
            ca: `${n((100 * arable) / segria.length)} % dels hexàgons del ${d.muni.comarques[lleida.comarca]} són conreus herbacis o horta`,
            en: `${ne((100 * arable) / segria.length)} % of the hexes in ${d.muni.comarques[lleida.comarca]} are arable land or market gardens`,
            src: { ca: 'ICGC/CREAF, Mapa de Cobertes del Sòl 2024 (coberta dominant)', en: 'ICGC/CREAF, Mapa de Cobertes del Sòl 2024 (dominant cover)' },
          }]
        : []),
    ],
  });

  // 8. Smallest municipality by area, 9. least populated.
  const smallest = [...d.muni.municipalities].filter((m) => m.area !== null).sort((a, b) => a.area! - b.area!)[0];
  stops.push({
    id: 'smallest', ...at(smallest), dist: 9, az: 210, polar: 55, muni: smallest.code,
    title: { ca: smallest.name, en: smallest.name },
    lines: [{ ca: `El municipi més petit: ${n(smallest.area!, 2)} km²`, en: `The smallest municipality: ${ne(smallest.area!, 2)} km²`, src: src('area') }],
  });
  const fewest = [...d.muni.municipalities].filter((m) => m.pop !== null).sort((a, b) => a.pop! - b.pop!)[0];
  stops.push({
    id: 'fewest', ...at(fewest), dist: 14, az: 250, polar: 58, muni: fewest.code,
    title: { ca: fewest.name, en: fewest.name },
    lines: [{ ca: `El municipi amb menys habitants: ${n(fewest.pop!)}`, en: `The municipality with the fewest inhabitants: ${ne(fewest.pop!)}`, src: src('pop') }],
  });
  return stops;
}

export function captionHtml(s: Stop, i: number, total: number): string {
  return `<div class="t-step">${i + 1} / ${total}</div>
    <h2>${ESC(tr(s.title))}</h2>
    ${s.lines.map((l) => `<p>${ESC(tr(l))}<span class="t-src">${t('source')}: ${ESC(typeof l.src === 'string' ? l.src : tr(l.src))}</span></p>`).join('')}`;
}

/** Camera choreography: fly to a stop, then orbit slowly until the next. */
export class TourCamera {
  private flight: { t0: number; dur: number; from: Pose; to: Pose } | null = null;
  private pose: Pose | null = null;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly target: THREE.Vector3;

  constructor(camera: THREE.PerspectiveCamera, target: THREE.Vector3) {
    this.camera = camera;
    this.target = target;
  }

  /** Start flying from the current view to `to`. */
  flyTo(to: Pose, now: number): void {
    const off = this.camera.position.clone().sub(this.target);
    const dist = off.length();
    const from: Pose = {
      target: this.target.clone(),
      dist,
      az: THREE.MathUtils.radToDeg(Math.atan2(off.x, off.z)),
      polar: THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(off.y / dist, -1, 1))),
    };
    // Turn the short way round.
    const daz = ((to.az - from.az) % 360 + 540) % 360 - 180;
    const hop = from.target.distanceTo(to.target);
    this.flight = { t0: now, dur: THREE.MathUtils.clamp(2500 + hop * 15, 3000, 6000), from, to: { ...to, az: from.az + daz } };
    this.pose = null;
  }

  get flying(): boolean {
    return this.flight !== null;
  }

  /** Advance the camera; `orbit` deg/s while dwelling. */
  update(now: number, dt: number, orbit = 2.5): void {
    if (this.flight) {
      const f = this.flight;
      const t = Math.min((now - f.t0) / f.dur, 1);
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      const hop = f.from.target.distanceTo(f.to.target);
      // Rise during long hops so the flight reads as a flight.
      const lift = 1 + Math.sin(Math.PI * e) * Math.min(hop / 60, 1.5);
      const p: Pose = {
        target: f.from.target.clone().lerp(f.to.target, e),
        dist: THREE.MathUtils.lerp(f.from.dist, f.to.dist, e) * lift,
        az: THREE.MathUtils.lerp(f.from.az, f.to.az, e),
        polar: THREE.MathUtils.lerp(f.from.polar, f.to.polar, e) - 12 * Math.sin(Math.PI * e) * Math.min(hop / 60, 1),
      };
      this.apply(p);
      if (t === 1) {
        this.pose = { ...f.to };
        this.flight = null;
      }
    } else if (this.pose) {
      this.pose.az += orbit * dt;
      this.apply(this.pose);
    }
  }

  private apply(p: Pose): void {
    const az = THREE.MathUtils.degToRad(p.az), po = THREE.MathUtils.degToRad(p.polar);
    this.target.copy(p.target);
    this.camera.position.set(
      p.target.x + p.dist * Math.sin(po) * Math.sin(az),
      p.target.y + p.dist * Math.cos(po),
      p.target.z + p.dist * Math.sin(po) * Math.cos(az),
    );
    this.camera.lookAt(p.target);
  }

  cancel(): void {
    this.flight = null;
    this.pose = null;
  }
}

export interface Pose {
  target: THREE.Vector3;
  dist: number;
  az: number;
  polar: number;
}
