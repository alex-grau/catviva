// Pointer interaction with the map: hover (place info under the cursor) and
// click / tap (select a municipality).
import * as THREE from 'three';
import { isCompact } from './dom.ts';
import { app } from './state.ts';
import { camera, canvas } from './scene.ts';
import { select, setHover } from './selection.ts';
import { unproject } from '../map/hexmap.ts';
import { TERRAIN_STYLE } from '../map/terrain.ts';
import { t, tr, fmt, lang } from '../i18n.ts';

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerDirty = false;
let clientX = 0, clientY = 0;
const PICK_PX = 10;
const PICK_PX_TOUCH = 18; // bigger target for fingers

/** Re-compute the hover line on the next frame (e.g. after a language change). */
export function markHoverDirty(): void {
  pointerDirty = true;
}

function toNdc(x: number, y: number, out = new THREE.Vector2()): THREE.Vector2 {
  return out.set((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
}

/** Municipality under a screen point: hex surface hit → lon/lat → polygon. */
function municipalityAt(ndc: THREE.Vector2): string | null {
  if (!app.hexMap || !app.muniIndex) return null;
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObject(app.hexMap.mesh, false)[0];
  if (!hit) return null;
  const [lat, lon] = unproject(hit.point.x, hit.point.z);
  return app.muniIndex.find(lon, lat);
}

/** Update the place info for the pointer position; call once per frame. */
export function updateHover(): void {
  const map = app.hexMap;
  if (!pointerDirty || !map) return;
  pointerDirty = false;
  // Reservoir dots are drawn on top, so they win over the hex underneath.
  const ri = app.reservoirs
    ? app.reservoirs.pick(clientX, clientY, camera, window.innerWidth, window.innerHeight, isCompact() ? PICK_PX_TOUCH : PICK_PX)
    : -1;
  if (app.reservoirs && ri >= 0) {
    const r = app.reservoirs.items[ri];
    const a = r.aca;
    setHover(a && a.percentFull !== null
      ? `<b>${r.name}</b><br>${fmt(a.percentFull)} % ${t('full')} · ` +
        `${a.volumeHm3 !== null ? fmt(a.volumeHm3, 2) : '–'} hm³ · ${a.date}<br><em>${t('source')}: ACA</em>`
      : `<b>${r.name}</b><br>${t('noReading')}<br><em>${t('noReadingWhy')}</em>`);
    return;
  }
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObject(map.mesh, false)[0];
  if (hit?.instanceId === undefined) {
    setHover('&nbsp;');
    return;
  }
  const [, mean, min, max, cls] = map.rows[hit.instanceId];
  const [hlat, hlon] = unproject(hit.point.x, hit.point.z);
  const mcode = app.muniIndex?.find(hlon, hlat);
  const mname = mcode ? app.muniByCode.get(mcode)?.name : undefined;
  const lc = cls === null ? null : app.legend[cls];
  // MCSC class names are official (Catalan); in English, lead with our group name.
  const cover = !lc
    ? t('noData')
    : lang() === 'ca'
      ? `${lc.name} <em>(MCSC ${lc.code})</em>`
      : `${TERRAIN_STYLE[lc.terrain].en} <em>(MCSC ${lc.code}: ${lc.name})</em>`;
  // In an overlay, say what colours this hex (its centre's municipality, or
  // its reservoir), which can differ from the municipality under the pointer.
  const overlay = app.overlay;
  const ov = overlay ? overlay.def.hex(map.rows[hit.instanceId], overlay.data, overlay.bins).text : null;
  setHover(
    (mname ? `<b>${mname}</b><br>` : '') +
      (overlay && ov ? `${tr(overlay.def)} — ${ov}<br>` : '') +
      `${t('elevation')}: ${fmt(mean, 0)} m (${fmt(min, 0)}–${fmt(max, 0)} m)<br>` +
      `${t('mainCover')}: ${cover}`,
  );
}

export function initPicking(): void {
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return; // touch drags orbit the map; taps fill the card
    clientX = e.clientX;
    clientY = e.clientY;
    toNdc(e.clientX, e.clientY, pointer);
    pointerDirty = true;
  });

  // A click is a press and release without dragging (dragging orbits the map).
  let down: { x: number; y: number; t: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const quick = performance.now() - down.t < 500;
    down = null;
    if (moved > 6 || !quick) return;
    const ndc = toNdc(e.clientX, e.clientY);
    if (isCompact()) {
      // Touch has no hover: fill the place card from the tapped point.
      pointer.copy(ndc);
      clientX = e.clientX;
      clientY = e.clientY;
      pointerDirty = true;
      if (app.reservoirs && app.reservoirs.pick(e.clientX, e.clientY, camera, window.innerWidth, window.innerHeight, PICK_PX_TOUCH) >= 0) return;
      select(municipalityAt(ndc), false, false);
    } else {
      select(municipalityAt(ndc));
    }
  });
}
