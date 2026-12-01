// Low-poly decorations on top of the hexes (SPEC "Low-poly decorations per
// type"). One InstancedMesh per kind of decoration, never one mesh per hex.
// Which hexes get what comes from the hex data (dominant MCSC land-cover
// class and DEM elevation); placement inside a hex is a fixed pseudo-random
// pattern seeded by the H3 index, so it never changes between loads.
//
//   conifers    MCSC 221, 225 (dense / open needle-leaf forest)
//   broadleaf   MCSC 222, 223, 226, 227, 229 (other forest classes)
//   buildings   MCSC 341, 342, 343, 345 (urban fabric)
//   sheds       MCSC 347 (industrial, commercial and service areas)
//   mountains   elevMean ≥ 1200 m and elevMax − elevMean ≥ 250 m; the cone's
//               tip sits at the hex's maximum DEM elevation.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightKm, type HexMap } from './hexmap.ts';
import type { Legend } from './terrain.ts';

const CONIFER = new Set([221, 225]);
const BROADLEAF = new Set([222, 223, 226, 227, 229]);
const BUILDINGS = new Set([341, 342, 343, 345]);
const DENSE_URBAN = new Set([341, 342]); // casc urbà, eixample: taller blocks
const SHEDS = new Set([347]);
const PEAK_MIN_MEAN = 1200;
const PEAK_MIN_RELIEF = 250;

/** Small deterministic RNG (mulberry32) seeded from a string. */
function rng(seed: string): () => number {
  let a = 2166136261;
  for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Paint a whole geometry one colour (as a vertex colour attribute). */
function paint(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(color);
  const n = ng.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
  ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return ng;
}

/** Unit-size models, base at y = 0, about 1 unit tall. */
function coniferGeometry(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.07, 0.09, 0.3, 5).translate(0, 0.15, 0);
  const crown = new THREE.ConeGeometry(0.32, 0.85, 6).translate(0, 0.25 + 0.425, 0);
  return mergeGeometries([paint(trunk, '#5b4332'), paint(crown, '#2f5a2b')])!;
}
function broadleafGeometry(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.07, 0.09, 0.4, 5).translate(0, 0.2, 0);
  const crown = new THREE.IcosahedronGeometry(0.34, 0).translate(0, 0.62, 0);
  return mergeGeometries([paint(trunk, '#5b4332'), paint(crown, '#4f7f37')])!;
}
function buildingGeometry(wall: string, roof: string): THREE.BufferGeometry {
  // Box with a differently coloured top face.
  const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0).toNonIndexed();
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const w = new THREE.Color(wall), r = new THREE.Color(roof);
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) (nrm.getY(i) > 0.5 ? r : w).toArray(arr, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
function mountainGeometry(): THREE.BufferGeometry {
  // Rock cone, darker at the foot and paler towards the summit.
  const g = new THREE.ConeGeometry(1, 1, 5).translate(0, 0.5, 0).toNonIndexed();
  const pos = g.getAttribute('position');
  const lo = new THREE.Color('#6f675e'), hi = new THREE.Color('#d8d2c8');
  const c = new THREE.Color();
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) c.copy(lo).lerp(hi, pos.getY(i) ** 1.5).toArray(arr, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** One kind of decoration: an InstancedMesh plus how to place each instance. */
class Kind {
  mesh!: THREE.InstancedMesh; // created by finish()
  private readonly geom: THREE.BufferGeometry;
  private readonly byRelief: boolean;
  private hex: number[] = [];
  private ox: number[] = []; // offset from the hex centre (km)
  private oz: number[] = [];
  private rot: number[] = [];
  private sxz: number[] = []; // horizontal size (km)
  private sy: number[] = []; // height (km), or fraction of relief for mountains
  constructor(geom: THREE.BufferGeometry, byRelief = false) {
    this.geom = geom;
    this.byRelief = byRelief;
  }
  add(hex: number, ox: number, oz: number, rot: number, sxz: number, sy: number): void {
    this.hex.push(hex);
    this.ox.push(ox);
    this.oz.push(oz);
    this.rot.push(rot);
    this.sxz.push(sxz);
    this.sy.push(sy);
  }
  /** Allocate the instance buffer once all instances are added. */
  finish(): void {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85 });
    this.mesh = new THREE.InstancedMesh(this.geom, mat, Math.max(this.hex.length, 1));
    this.mesh.count = this.hex.length;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  place(map: HexMap, exaggeration: number): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    for (let i = 0; i < this.hex.length; i++) {
      const h = this.hex[i];
      const row = map.rows[h];
      const top = heightKm(row[1], exaggeration);
      // Mountains rise from the hex top to the hex's maximum elevation.
      const sy = this.byRelief ? ((row[3] - row[1]) / 1000) * exaggeration * this.sy[i] : this.sy[i];
      pos.set(map.xz[h * 2] + this.ox[i], top, map.xz[h * 2 + 1] + this.oz[i]);
      q.setFromAxisAngle(up, this.rot[i]);
      scale.set(this.sxz[i], sy, this.sxz[i]);
      this.mesh.setMatrixAt(i, m.compose(pos, q, scale));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.computeBoundingSphere();
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

export class Decorations {
  readonly group = new THREE.Group();
  private readonly kinds: Kind[];
  readonly counts: Record<string, number> = {};
  private readonly map: HexMap;

  constructor(map: HexMap, legend: Legend, exaggeration: number) {
    this.map = map;
    const conifers = new Kind(coniferGeometry());
    const broadleaf = new Kind(broadleafGeometry());
    const buildings = new Kind(buildingGeometry('#efe6d2', '#7a3029'));
    const sheds = new Kind(buildingGeometry('#c9c6cf', '#7f8a99'));
    const mountains = new Kind(mountainGeometry(), true);
    this.kinds = [conifers, broadleaf, buildings, sheds, mountains];

    const r = map.radius;
    // Bigger hexes (r7) get more, not bigger, trees and buildings.
    const perHex = map.res >= 8 ? 1 : 2.5;
    const treeKm = 0.28; // tree height, constant across resolutions
    for (let i = 0; i < map.rows.length; i++) {
      const row = map.rows[i];
      const rand = rng(row[0]);
      const spot = (spread: number): [number, number] => {
        const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r * spread;
        return [Math.cos(a) * d, Math.sin(a) * d];
      };
      if (row[1] >= PEAK_MIN_MEAN && row[3] - row[1] >= PEAK_MIN_RELIEF) {
        mountains.add(i, 0, 0, rand() * 6.3, r * 0.7, 1); // main summit at elevMax
        const [ox, oz] = spot(0.45);
        mountains.add(i, ox, oz, rand() * 6.3, r * 0.45, 0.55); // shoulder
        continue; // no trees or buildings on a mountain hex
      }
      const code = row[4] === null ? null : legend[row[4]]?.code ?? null;
      if (code === null) continue;
      if (CONIFER.has(code) || BROADLEAF.has(code)) {
        const kind = CONIFER.has(code) ? conifers : broadleaf;
        const n = Math.round(3 * perHex);
        for (let k = 0; k < n; k++) {
          const [ox, oz] = spot(0.7);
          const s = treeKm * (0.75 + rand() * 0.5);
          kind.add(i, ox, oz, rand() * 6.3, s, s);
        }
      } else if (BUILDINGS.has(code)) {
        const n = Math.round((DENSE_URBAN.has(code) ? 4 : 2) * perHex);
        const tall = DENSE_URBAN.has(code) ? 0.3 : 0.12;
        for (let k = 0; k < n; k++) {
          const [ox, oz] = spot(0.65);
          const w = r * (0.16 + rand() * 0.12);
          buildings.add(i, ox, oz, rand() * 6.3, w, tall * (0.6 + rand() * 0.8));
        }
      } else if (SHEDS.has(code)) {
        const n = Math.round(2 * perHex);
        for (let k = 0; k < n; k++) {
          const [ox, oz] = spot(0.55);
          sheds.add(i, ox, oz, rand() * 6.3, r * (0.25 + rand() * 0.15), 0.06);
        }
      }
    }
    const names = ['conifers', 'broadleaf', 'buildings', 'sheds', 'mountains'];
    this.kinds.forEach((k, j) => {
      k.finish();
      this.counts[names[j]] = k.mesh.count;
      this.group.add(k.mesh);
    });
    this.setExaggeration(exaggeration);
  }

  setExaggeration(exaggeration: number): void {
    for (const k of this.kinds) k.place(this.map, exaggeration);
  }

  dispose(): void {
    for (const k of this.kinds) k.dispose();
  }
}
