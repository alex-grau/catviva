// Cross-module application state. Everything that more than one module reads
// or replaces lives here, in one place; state private to a module stays in it.
import type { HexMap } from '../hexmap.ts';
import type { Sea } from '../sea.ts';
import type { Decorations } from '../decorations.ts';
import type { Reservoirs } from '../layers.ts';
import type { Legend } from '../terrain.ts';
import type { MunicipalityIndex, MunicipalitiesFile, Municipality } from '../municipalities.ts';
import type { OverlayDef, OverlayData, Bin } from '../overlays.ts';
import type { Sources } from './data.ts';

export interface ActiveOverlay {
  def: OverlayDef;
  bins: Bin[];
  data: OverlayData;
}

export const app: {
  sources: Sources;
  legend: Legend;
  hexMap: HexMap | null;
  sea: Sea | null;
  decorations: Decorations | null;
  reservoirs: Reservoirs | null; // set while the reservoirs layer is on
  muniIndex: MunicipalityIndex | null;
  muniData: MunicipalitiesFile | null;
  muniByCode: Map<string, Municipality>;
  selected: Municipality | null;
  overlay: ActiveOverlay | null; // null = land-cover colours
} = {
  sources: {},
  legend: {},
  hexMap: null,
  sea: null,
  decorations: null,
  reservoirs: null,
  muniIndex: null,
  muniData: null,
  muniByCode: new Map(),
  selected: null,
  overlay: null,
};
