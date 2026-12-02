// Map colours for the terrain groups in public/data/landcover-legend.json.
// The legend (pixel class → official MCSC class and our terrain group) is
// built by scripts/lib/landcover.ts. The grouping and the colours are our own
// presentation choice, not official data.

export type Terrain =
  | 'cropland' | 'vineyard_orchard' | 'forest' | 'shrub_grass' | 'bare_rock'
  | 'wetland_beach' | 'urban' | 'industry_infra' | 'water';

export interface LegendEntry {
  code: number; // official MCSC code (e.g. 221)
  name: string; // official class name (Catalan)
  terrain: Terrain;
}
export type Legend = Record<string, LegendEntry>;

/** In legend display order. */
export const TERRAIN_STYLE: Record<Terrain, { color: string; ca: string; en: string }> = {
  forest: { color: '#3f6b35', ca: 'Bosc', en: 'Forest' },
  shrub_grass: { color: '#8fae5a', ca: 'Matollar i prats', en: 'Shrubland and grassland' },
  cropland: { color: '#d8c278', ca: 'Conreus herbacis i horta', en: 'Arable crops and market gardens' },
  vineyard_orchard: { color: '#a39a45', ca: 'Vinyes, oliverars i fruiters', en: 'Vineyards, olive groves and orchards' },
  bare_rock: { color: '#bdb6aa', ca: 'Roca, congestes i sòl nu', en: 'Rock, snow and bare soil' },
  wetland_beach: { color: '#8fc0a9', ca: 'Zones humides i platges', en: 'Wetlands and beaches' },
  urban: { color: '#b5574b', ca: 'Zones urbanes', en: 'Urban areas' },
  industry_infra: { color: '#6f6b78', ca: 'Indústria i infraestructures', en: 'Industry and infrastructure' },
  water: { color: '#3d7fb8', ca: 'Aigua', en: 'Water' },
};

/** Colour for hexes whose land cover is null (only nodata pixels). */
export const NO_DATA_COLOR = '#9a9a9a';
