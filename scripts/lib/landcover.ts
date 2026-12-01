// MCSC land-cover legend (DATA_PLAN.md §3).
// Pixel value → official class, from Annex D / §2.3 of
// https://datacloud.ide.cat/especificacions/cobertes-sol-2009-simplificat-v1r0-esp-02ca-20191113.pdf
// Spot-checked against the 2024 raster (Sau=36, Banyoles=37, El Prat=33, Pica d'Estats=18).
// 0 = nodata (includes the sea in the 2024 raster).
//
// `terrain` groups the 41 classes into the hex map's terrain types. This
// grouping is our own presentation choice, not official data.

export type Terrain =
  | 'cropland' | 'vineyard_orchard' | 'forest' | 'shrub_grass' | 'bare_rock'
  | 'wetland_beach' | 'urban' | 'industry_infra' | 'water';

export const TERRAINS: Terrain[] = [
  'cropland', 'vineyard_orchard', 'forest', 'shrub_grass', 'bare_rock',
  'wetland_beach', 'urban', 'industry_infra', 'water',
];

export const LANDCOVER: Record<number, { code: number; name: string; terrain: Terrain }> = {
  1: { code: 111, name: 'Conreus herbacis', terrain: 'cropland' },
  2: { code: 112, name: 'Horta, vivers i conreus forçats', terrain: 'cropland' },
  3: { code: 113, name: 'Vinyes', terrain: 'vineyard_orchard' },
  4: { code: 114, name: 'Oliverars', terrain: 'vineyard_orchard' },
  5: { code: 115, name: 'Altres conreus llenyosos', terrain: 'vineyard_orchard' },
  6: { code: 116, name: 'Conreus en transformació', terrain: 'cropland' },
  7: { code: 221, name: "Boscos densos d'aciculifolis", terrain: 'forest' },
  8: { code: 222, name: 'Boscos densos de caducifolis, planifolis', terrain: 'forest' },
  9: { code: 223, name: "Boscos densos d'esclerofil·les i laurifolis", terrain: 'forest' },
  10: { code: 224, name: 'Matollar', terrain: 'shrub_grass' },
  11: { code: 225, name: "Boscos clars d'aciculifolis", terrain: 'forest' },
  12: { code: 226, name: 'Boscos clars de caducifolis, planifolis', terrain: 'forest' },
  13: { code: 227, name: "Boscos clars d'esclerofil·les i laurifolis", terrain: 'forest' },
  14: { code: 228, name: 'Prats i herbassars', terrain: 'shrub_grass' },
  15: { code: 229, name: 'Bosc de ribera', terrain: 'forest' },
  16: { code: 230, name: 'Sòl nu forestal', terrain: 'bare_rock' },
  17: { code: 231, name: 'Zones cremades', terrain: 'bare_rock' },
  18: { code: 232, name: 'Roquissars i congestes', terrain: 'bare_rock' },
  19: { code: 233, name: 'Platges', terrain: 'wetland_beach' },
  20: { code: 234, name: 'Zones humides', terrain: 'wetland_beach' },
  21: { code: 341, name: 'Casc urbà', terrain: 'urban' },
  22: { code: 342, name: 'Eixample', terrain: 'urban' },
  23: { code: 343, name: 'Zones urbanes laxes', terrain: 'urban' },
  24: { code: 344, name: "Edificacions aïllades en l'espai rural", terrain: 'urban' },
  25: { code: 345, name: 'Àrees residencials aïllades', terrain: 'urban' },
  26: { code: 346, name: 'Zones verdes', terrain: 'urban' },
  27: { code: 347, name: 'Zones industrials, comercials i/o serveis', terrain: 'industry_infra' },
  28: { code: 348, name: 'Zones esportives i de lleure', terrain: 'urban' },
  29: { code: 349, name: "Zones d'extracció minera i/o abocadors", terrain: 'industry_infra' },
  30: { code: 350, name: 'Zones en transformació', terrain: 'industry_infra' },
  31: { code: 351, name: 'Xarxa viària', terrain: 'industry_infra' },
  32: { code: 352, name: 'Sòl nu urbà', terrain: 'industry_infra' },
  33: { code: 353, name: 'Zones aeroportuàries', terrain: 'industry_infra' },
  34: { code: 354, name: 'Xarxa ferroviària', terrain: 'industry_infra' },
  35: { code: 355, name: 'Zones portuàries', terrain: 'industry_infra' },
  36: { code: 461, name: 'Embassaments', terrain: 'water' },
  37: { code: 462, name: 'Llacs i llacunes', terrain: 'water' },
  38: { code: 463, name: "Cursos d'aigua", terrain: 'water' },
  39: { code: 464, name: 'Basses', terrain: 'water' },
  40: { code: 465, name: 'Canals artificials', terrain: 'water' },
  41: { code: 466, name: 'Mar', terrain: 'water' },
};
export const LANDCOVER_NODATA = 0;
