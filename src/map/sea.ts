// Animated sea: one InstancedMesh of thin hexagonal plates, one per sea cell
// from public/data/sea-r{res}.json (built by scripts/build-sea.ts from the
// ICGC coastline). Colour goes from light near the coast to deep blue
// offshore and fades into the background at the edge of the 25 km band.
// The waves are drawn in the vertex shader, so animating them costs no CPU.
import * as THREE from 'three';
import { placeCell, hexRadiusKm } from './hexmap.ts';

export interface SeaFile {
  res: number;
  columns: string[];
  cells: [h3: string, coastKm: number][];
}

const SEA_KM = 25; // must match scripts/build-sea.ts
const PLATE_KM = 0.06; // plate thickness
const TOP_KM = -0.02; // still-water top, just under sea-level land hexes (0.05 km)
const WAVE_KM = 0.02; // wave amplitude

const NEAR = new THREE.Color('#5fb3c9'); // shallow, near the coast
const FAR = new THREE.Color('#1f4f86'); // offshore

export class Sea {
  readonly mesh: THREE.InstancedMesh;
  private readonly uniforms = { uTime: { value: 0 } };

  constructor(file: SeaFile, background: THREE.Color) {
    const n = file.cells.length;
    const r = hexRadiusKm(file.res);
    const geom = new THREE.CylinderGeometry(r, r, PLATE_KM, 6, 1, false);
    geom.translate(0, TOP_KM - PLATE_KM / 2, 0);

    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 0.35, metalness: 0.05 });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying float vWave;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          // Two travelling waves, phased by the plate's position (km).
          vec2 ip = instanceMatrix[3].xz;
          float w = 0.6 * sin(uTime * 0.9 + ip.x * 0.16 + ip.y * 0.10)
                  + 0.4 * sin(uTime * 1.4 - ip.x * 0.07 + ip.y * 0.21);
          transformed.y += w * ${WAVE_KM.toFixed(4)};
          vWave = w;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vWave;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 1.0 + 0.3 * vWave;');
    };

    this.mesh = new THREE.InstancedMesh(geom, mat, n);
    this.mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const [h, coastKm] = file.cells[i];
      const [x, z, rot] = placeCell(h);
      this.mesh.setMatrixAt(i, m.compose(pos.set(x, 0, z), q.setFromAxisAngle(up, rot), one));
      // Shallow → deep over the first 12 km, then fade into the background.
      const t = Math.min(coastKm / 12, 1);
      c.copy(NEAR).lerp(FAR, t);
      const fade = THREE.MathUtils.smoothstep(coastKm, SEA_KM * 0.6, SEA_KM);
      c.lerp(background, fade * 0.85);
      this.mesh.setColorAt(i, c);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    this.mesh.computeBoundingSphere();
  }

  /** Advance the waves; `t` in seconds. */
  update(t: number): void {
    this.uniforms.uTime.value = t;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
