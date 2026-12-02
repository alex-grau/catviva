// Dev-only handle for debugging the view from the browser console
// (window.__cv). Only installed when running `npm run dev`.
import * as THREE from 'three';
import { app } from './state.ts';
import { camera, controls, renderer, scene } from './scene.ts';
import { project } from '../map/hexmap.ts';

export function initDevtools(): void {
  const raycaster = new THREE.Raycaster();
  Object.assign(window, {
    __cv: {
      camera, controls, project, renderer, scene,
      getSea: () => app.sea,
      getHexMap: () => app.hexMap,
      probe: (x: number, y: number) => {
        const hexMap = app.hexMap;
        const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        const hits = hexMap ? raycaster.intersectObject(hexMap.mesh, false) : [];
        const bs = hexMap?.mesh.boundingSphere;
        const gbs = hexMap?.mesh.geometry.boundingSphere;
        return {
          n: hits.length, id: hits[0]?.instanceId, origin: raycaster.ray.origin.toArray(), dir: raycaster.ray.direction.toArray(),
          sphere: bs ? [bs.center.toArray(), bs.radius, raycaster.ray.intersectsSphere(bs)] : null,
          geomSphere: gbs ? [gbs.center.toArray(), gbs.radius] : null,
          near: raycaster.near, far: raycaster.far, layers: raycaster.layers.mask, meshLayers: hexMap?.mesh.layers.mask,
        };
      },
    },
  });
}
