// Three.js scene, camera, orbit controls and lights. Created once at import.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { $ } from './dom.ts';

export const canvas = $<HTMLCanvasElement>('scene');

export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1d2329);

export const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 5000);
export const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.zoomToCursor = true;
controls.maxPolarAngle = Math.PI * 0.47;
controls.minDistance = 5;
controls.maxDistance = 900;

scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(-150, 200, -100); // from the north-west, like a classic relief map
scene.add(sun);

function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

/** Initial view: from the south, far enough to fit Catalonia (~140 km radius)
 *  in the narrower of the vertical and horizontal fields of view. */
export function overviewDistance(): number {
  const radiusKm = 140;
  const vfov = THREE.MathUtils.degToRad(camera.fov);
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
  return radiusKm / Math.sin(Math.min(vfov, hfov) / 2);
}
function frameCatalonia(): void {
  camera.position.set(0, 190, 290).setLength(overviewDistance());
  controls.target.set(0, 0, 0);
  controls.update();
}
frameCatalonia();
