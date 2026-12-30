// RiderBike — styles régionaux (0.11.0) : couleurs des murs et des toits, pente des toits inventés,
// matériaux des façades, volets, colombages et bardages, essences d'arbres. Logique pure, testée
// (`tests/regions.test.ts`), lue par `city.ts` (bâtiments), `facade.ts` (aspect tiré par bâtiment)
// et `world.ts` (arbres).
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Essences d'arbres du monde 3D (voir `objectGeometry` dans world.ts). */
export type TreeKind = 'pin' | 'feuillu' | 'cypres' | 'buisson' | 'rocher' | 'pinmar' | 'chene' | 'peuplier' | 'feuillu2' | 'platane' | 'parasol' | 'cedre';

export type RegionId = 'tempere' | 'graves' | 'landes' | 'basque' | 'provence' | 'azur' | 'camargue' | 'charente' | 'alpes' | 'alsace' | 'loire' | 'perigord' | 'sarlat'
  | 'paris' | 'idf' | 'bretagne' | 'nord' | 'normandie' | 'champagne' | 'bourgogne' | 'pyrenees' | 'vosges' | 'lyon' | 'corse';

export interface RegionLook {
  id: RegionId;
  /** Nom affiché (journal, essais). */
  label: string;
  /** Couleurs des murs (sRGB), tirées par bâtiment. */
  walls: number[];
  /** Couleurs des toits sans LiDAR (sRGB), 5 au moins. */
  roofs: number[];
  /** Pente des toits à deux pans sans LiDAR (montée / demi-largeur), de … à. */
  pitch: [number, number];
  /** Poids des matériaux : enduit, pierre, moellon, brique. */
  material: [number, number, number, number];
  /** Couleurs de volets permises (indices de `SHUTTERS` dans facade.ts). */
  shutters: number[];
  /** Part des maisons à colombages (étages), 0 sinon. */
  timber: number;
  /** Colombages peints de la couleur des volets (Pays basque) au lieu de bois sombre. */
  timberPainted: boolean;
  /** Part des maisons à étage en bardage de bois (chalets). */
  boards: number;
  /** Part des maisons en brique hors ville. */
  brick: number;
  /** Essences en forêt (poids). */
  forest: [TreeKind, number][];
  /** Arbres isolés, haies et jardins (poids). */
  lonely: [TreeKind, number][];
  /** Grand arbre élancé (LiDAR : haut et étroit). */
  slender: TreeKind;
  /** Pins parasols et cèdres dans les jardins (arbres LiDAR hors forêt). */
  gardenPines: boolean;
  /** Cyprès isolés semés le long des routes. */
  cypress: boolean;
  /** Silhouettes lointaines : part de conifères et leur forme ('pinmar' ou sapin). */
  farConifer: number;
  farConKind: 'pinmar' | 'sapin';
}

const BASE = { timber: 0, timberPainted: false, boards: 0, brick: 0, gardenPines: false, cypress: true, slender: 'peuplier' as TreeKind };

export const REGIONS: Record<RegionId, RegionLook> = {
  tempere: {
    ...BASE, id: 'tempere', label: 'tempéré',
    walls: [0xf2f0ea, 0xa9bfd8, 0xe6d2a8, 0xefe0b2, 0xe9c9bb, 0xcfd0cc, 0xf4efe2, 0xb9cbe0],
    roofs: [0xb45c3a, 0xa04a30, 0x3f444b, 0x4c5057, 0x8f4430],
    pitch: [0.55, 0.8], material: [0.6, 0.22, 0.18, 0], shutters: [0, 1, 2, 4, 5, 6, 7, 3], brick: 0.28,
    forest: [['chene', 35], ['feuillu2', 30], ['feuillu', 20], ['pinmar', 7], ['buisson', 8]],
    lonely: [['chene', 40], ['feuillu', 25], ['peuplier', 20], ['feuillu2', 15]],
    farConifer: 0.12, farConKind: 'sapin',
  },
  graves: {
    ...BASE, id: 'graves', label: 'Graves et Libournais', gardenPines: true,
    walls: [0xe3d4b5, 0xd9c6a0, 0xebe1cb, 0xcfb78e, 0xe7ddcb, 0xd6c29b, 0xf0e8d8],
    roofs: [0xb7785a, 0xa96a4e, 0xc28a6a, 0x9f6249, 0xb98063],
    pitch: [0.3, 0.4], material: [0.45, 0.55, 0, 0], shutters: [2, 4, 0, 6, 5],
    forest: [['chene', 38], ['pinmar', 22], ['feuillu2', 18], ['feuillu', 12], ['buisson', 10]],
    lonely: [['chene', 45], ['pinmar', 15], ['feuillu', 20], ['feuillu2', 20]],
    farConifer: 0.25, farConKind: 'pinmar',
  },
  landes: {
    ...BASE, id: 'landes', label: 'Landes de Gascogne', gardenPines: true, cypress: false,
    walls: [0xe3d4b5, 0xd9c6a0, 0xebe1cb, 0xcfb78e, 0xe7ddcb, 0xd6c29b, 0xf0e8d8],
    roofs: [0xb7785a, 0xa96a4e, 0xc28a6a, 0x9f6249, 0xb98063],
    pitch: [0.3, 0.4], material: [0.45, 0.55, 0, 0], shutters: [2, 4, 0, 6, 5],
    forest: [['pinmar', 62], ['chene', 24], ['feuillu2', 8], ['buisson', 6]],
    lonely: [['chene', 40], ['pinmar', 25], ['peuplier', 20], ['feuillu', 15]],
    farConifer: 0.55, farConKind: 'pinmar',
  },
  basque: {
    ...BASE, id: 'basque', label: 'Pays basque', timber: 0.55, timberPainted: true,
    walls: [0xf5f3ed, 0xf1eee6, 0xeeeae0, 0xf7f4ee, 0xe9e5da],
    roofs: [0xa4523a, 0x9a4a34, 0xb05c40, 0x8f4430, 0xa85a3e],
    pitch: [0.42, 0.55], material: [1, 0, 0, 0], shutters: [3, 3, 1, 1, 4],
    forest: [['chene', 45], ['feuillu2', 35], ['feuillu', 12], ['buisson', 8]],
    lonely: [['chene', 40], ['feuillu', 25], ['feuillu2', 20], ['peuplier', 15]],
    farConifer: 0.15, farConKind: 'pinmar',
  },
  provence: {
    ...BASE, id: 'provence', label: 'Provence', slender: 'cypres', gardenPines: true,
    walls: [0xe8c9a0, 0xdcae7e, 0xe9d3b0, 0xd49a6a, 0xf0dcc0, 0xc98e62, 0xe3c08f, 0xead9bd],
    roofs: [0xb8714f, 0xa8664a, 0xc48466, 0x9c5e44, 0xb37a5c],
    pitch: [0.28, 0.36], material: [0.5, 0.22, 0.28, 0], shutters: [6, 7, 0, 2, 1, 4],
    forest: [['pinmar', 35], ['chene', 35], ['cypres', 8], ['buisson', 22]],
    lonely: [['cypres', 30], ['chene', 25], ['pinmar', 20], ['platane', 15], ['parasol', 10]],
    farConifer: 0.55, farConKind: 'pinmar',
  },
  azur: {
    ...BASE, id: 'azur', label: "Côte d'Azur", slender: 'cypres', gardenPines: true,
    walls: [0xf1d9b5, 0xeec7a4, 0xf3e3c6, 0xe8b48e, 0xf5ead6, 0xd9a17a, 0xf2cfa0],
    roofs: [0xbd7656, 0xb06a4c, 0xc98a6a, 0xa86048, 0xbb7c5e],
    pitch: [0.28, 0.36], material: [0.85, 0.1, 0.05, 0], shutters: [1, 6, 0, 4, 7],
    forest: [['pinmar', 30], ['parasol', 25], ['chene', 25], ['cypres', 10], ['buisson', 10]],
    lonely: [['parasol', 35], ['cypres', 30], ['pinmar', 15], ['chene', 20]],
    farConifer: 0.6, farConKind: 'pinmar',
  },
  camargue: {
    ...BASE, id: 'camargue', label: 'Camargue', slender: 'cypres', gardenPines: true,
    walls: [0xf6f3ea, 0xf1ece0, 0xece4d2, 0xe9dfc8, 0xf3eee3],
    roofs: [0xc08a6c, 0xb57e60, 0xc99678, 0xab7458, 0xbd8a70],
    pitch: [0.3, 0.38], material: [0.9, 0.1, 0, 0], shutters: [0, 6, 1, 4],
    forest: [['peuplier', 30], ['parasol', 25], ['buisson', 30], ['chene', 15]],
    lonely: [['parasol', 35], ['peuplier', 30], ['cypres', 15], ['buisson', 20]],
    farConifer: 0.35, farConKind: 'pinmar',
  },
  charente: {
    ...BASE, id: 'charente', label: 'Charente maritime', gardenPines: true,
    walls: [0xf7f5ef, 0xf3f0e6, 0xefebdf, 0xf5f1e4, 0xece6d6],
    roofs: [0xc08566, 0xb57a5c, 0xca9474, 0xa96f52, 0xbf8a6e],
    pitch: [0.28, 0.35], material: [1, 0, 0, 0], shutters: [1, 1, 6, 2, 0],
    forest: [['pinmar', 45], ['chene', 30], ['buisson', 25]],
    lonely: [['chene', 30], ['pinmar', 30], ['parasol', 25], ['cypres', 15]],
    farConifer: 0.45, farConKind: 'pinmar',
  },
  alpes: {
    ...BASE, id: 'alpes', label: 'Alpes du Nord', boards: 0.35, cypress: false,
    walls: [0xe9e4d8, 0xdcd6c8, 0xd2c7b2, 0xefe9db, 0xc8c3b8, 0xe2d6bd],
    roofs: [0x4a4d52, 0x5b5f64, 0x6b4a3a, 0x7a5240, 0x3f4246],
    pitch: [0.7, 0.95], material: [0.5, 0.3, 0.2, 0], shutters: [5, 1, 2, 4, 0],
    forest: [['feuillu2', 30], ['feuillu', 25], ['chene', 20], ['pin', 15], ['buisson', 10]],
    lonely: [['feuillu', 35], ['chene', 25], ['pin', 25], ['peuplier', 15]],
    farConifer: 0.45, farConKind: 'sapin',
  },
  alsace: {
    ...BASE, id: 'alsace', label: 'Alsace', timber: 0.6, cypress: false,
    walls: [0xf2d7c9, 0xf3e4b0, 0xcfe0e8, 0xd8e6c8, 0xf4ece0, 0xe9c0a8, 0xefd9a0],
    roofs: [0x9c4a32, 0x8a3f2c, 0xa85640, 0x7a3a2a, 0x94503a],
    pitch: [1.0, 1.25], material: [0.9, 0.1, 0, 0], shutters: [1, 5, 0, 6],
    forest: [['feuillu2', 30], ['chene', 30], ['feuillu', 20], ['pin', 12], ['buisson', 8]],
    lonely: [['feuillu', 35], ['peuplier', 20], ['chene', 25], ['feuillu2', 20]],
    farConifer: 0.3, farConKind: 'sapin',
  },
  loire: {
    ...BASE, id: 'loire', label: 'Val de Loire', cypress: false,
    walls: [0xf0ead8, 0xebe3cc, 0xf3eedf, 0xe5dcc2, 0xeee6d0],
    roofs: [0x3e4349, 0x464b52, 0x52575e, 0x3a3e44, 0x4b4f55],
    pitch: [0.85, 1.1], material: [0.35, 0.65, 0, 0], shutters: [2, 4, 0, 6],
    forest: [['chene', 40], ['feuillu2', 25], ['feuillu', 20], ['peuplier', 5], ['buisson', 10]],
    lonely: [['peuplier', 35], ['chene', 30], ['feuillu', 20], ['feuillu2', 15]],
    farConifer: 0.08, farConKind: 'sapin',
  },
  perigord: {
    ...BASE, id: 'perigord', label: 'Périgord',
    walls: [0xe2c48f, 0xd9b67c, 0xe8cfa0, 0xcfa86c, 0xdcbb85, 0xe6c999],
    roofs: [0x7d4a36, 0x6e4232, 0x8a5440, 0x5f5a55, 0x6a5e52],
    pitch: [1.0, 1.3], material: [0.1, 0.45, 0.45, 0], shutters: [5, 2, 0, 6],
    forest: [['chene', 45], ['feuillu2', 30], ['feuillu', 15], ['buisson', 10]],
    lonely: [['chene', 35], ['feuillu', 35], ['peuplier', 15], ['feuillu2', 15]],
    farConifer: 0.1, farConKind: 'sapin',
  },
  // 0.30.0 : Sarlat, pierre blonde dorée, lauzes gris-brun et tuiles brunes très pentues.
  sarlat: {
    ...BASE, id: 'sarlat', label: 'Sarlat, Périgord noir',
    walls: [0xd9c08c, 0xd2b783, 0xe2cc9c, 0xcaae7a, 0xd6bd88, 0xdfc794],
    roofs: [0x5d554b, 0x6a6055, 0x4f4a43, 0x74665a, 0x6e4634],
    pitch: [1.2, 1.5], material: [0.04, 0.16, 0.8, 0], shutters: [5, 2, 0, 6],
    forest: [['chene', 55], ['feuillu2', 22], ['feuillu', 15], ['buisson', 8]],
    lonely: [['chene', 45], ['feuillu', 30], ['peuplier', 10], ['feuillu2', 15]],
    farConifer: 0.1, farConKind: 'sapin',
  },
  // 0.15.0 : régions des nouveaux parcours.
  paris: {
    ...BASE, id: 'paris', label: 'Paris', cypress: false,
    walls: [0xe9dfc9, 0xe3d7bd, 0xefe6d2, 0xdcd0b6, 0xe6dcc5, 0xd8cbb0],
    roofs: [0x7d8790, 0x6f7982, 0x8a939b, 0x666f78, 0x5d4a40],
    pitch: [0.8, 1.0], material: [0.3, 0.7, 0, 0], shutters: [2, 4, 0],
    forest: [['feuillu', 35], ['platane', 30], ['chene', 20], ['feuillu2', 15]],
    lonely: [['platane', 50], ['feuillu', 30], ['feuillu2', 20]],
    farConifer: 0.05, farConKind: 'sapin',
  },
  idf: {
    ...BASE, id: 'idf', label: 'Île-de-France', cypress: false, brick: 0.15,
    walls: [0xeadfc8, 0xdcc9a6, 0xc9a77e, 0xf0e8d6, 0xd7c2a0, 0xe4d5b8],
    roofs: [0x8b4f3a, 0x7a4636, 0x4a4f56, 0x9a5a42, 0x5a5550],
    pitch: [0.7, 0.95], material: [0.55, 0.15, 0.3, 0], shutters: [2, 4, 0, 1, 5],
    forest: [['chene', 40], ['feuillu2', 30], ['feuillu', 20], ['pin', 4], ['buisson', 6]],
    lonely: [['chene', 35], ['feuillu', 30], ['peuplier', 15], ['feuillu2', 20]],
    farConifer: 0.08, farConKind: 'sapin',
  },
  bretagne: {
    ...BASE, id: 'bretagne', label: 'Bretagne', cypress: false,
    walls: [0xf4f2ec, 0xefece4, 0xd6d0c4, 0xc7c0b2, 0xf0ebdf, 0xe4ddd0],
    roofs: [0x3d4248, 0x464b52, 0x363a40, 0x4f545b, 0x41464d],
    pitch: [0.9, 1.15], material: [0.5, 0.25, 0.25, 0], shutters: [0, 4, 1, 3, 6],
    forest: [['chene', 35], ['pinmar', 25], ['feuillu2', 20], ['buisson', 20]],
    lonely: [['pinmar', 30], ['chene', 30], ['feuillu', 25], ['buisson', 15]],
    farConifer: 0.3, farConKind: 'pinmar',
  },
  nord: {
    ...BASE, id: 'nord', label: 'Hauts-de-France', cypress: false, brick: 0.7,
    walls: [0x8f5747, 0x835041, 0x966454, 0xa06e5c, 0xefe9dc, 0x764c40],
    roofs: [0x8a4032, 0x7a382c, 0x4a4f56, 0x96483a, 0x3f444b],
    pitch: [0.8, 1.0], material: [0.2, 0.05, 0, 0.75], shutters: [4, 0, 2, 1],
    forest: [['chene', 30], ['feuillu2', 30], ['feuillu', 20], ['peuplier', 12], ['buisson', 8]],
    lonely: [['peuplier', 35], ['feuillu', 30], ['chene', 20], ['feuillu2', 15]],
    farConifer: 0.05, farConKind: 'sapin',
  },
  normandie: {
    ...BASE, id: 'normandie', label: 'Normandie', cypress: false, timber: 0.4, brick: 0.2,
    walls: [0xf2ecdf, 0xeee3cc, 0xe6dbc6, 0xf5f1e8, 0xd9cbb0, 0xe9dfca],
    roofs: [0x3e4349, 0x4a4f56, 0x7a4a3a, 0x8a5a44, 0x52575e],
    pitch: [1.0, 1.3], material: [0.55, 0.15, 0.15, 0.15], shutters: [0, 4, 2, 1, 3],
    forest: [['chene', 40], ['feuillu2', 30], ['feuillu', 20], ['buisson', 10]],
    lonely: [['chene', 30], ['feuillu', 30], ['peuplier', 20], ['feuillu2', 20]],
    farConifer: 0.05, farConKind: 'sapin',
  },
  champagne: {
    ...BASE, id: 'champagne', label: 'Champagne', cypress: false, brick: 0.12,
    walls: [0xefe7d4, 0xe7dcc2, 0xf3ede0, 0xdccfb2, 0xe9e0cc],
    roofs: [0x8c5440, 0x7e4a38, 0x4a4f56, 0x9a6048, 0x55595f],
    pitch: [0.8, 1.0], material: [0.55, 0.3, 0.05, 0.1], shutters: [2, 4, 0, 5],
    forest: [['chene', 40], ['feuillu2', 30], ['feuillu', 20], ['buisson', 10]],
    lonely: [['feuillu', 35], ['chene', 30], ['peuplier', 20], ['feuillu2', 15]],
    farConifer: 0.05, farConKind: 'sapin',
  },
  bourgogne: {
    ...BASE, id: 'bourgogne', label: 'Bourgogne', cypress: false,
    walls: [0xe7dcc4, 0xdccfb0, 0xd4c3a0, 0xeee5d2, 0xc9b892, 0xe2d4b6],
    roofs: [0x8a4e3a, 0x7c4432, 0x9a5a40, 0x6a5a4e, 0x8c6a3a],
    pitch: [0.9, 1.2], material: [0.3, 0.45, 0.25, 0], shutters: [2, 5, 4, 0],
    forest: [['chene', 45], ['feuillu2', 30], ['feuillu', 15], ['buisson', 10]],
    lonely: [['chene', 35], ['feuillu', 30], ['peuplier', 15], ['feuillu2', 20]],
    farConifer: 0.06, farConKind: 'sapin',
  },
  pyrenees: {
    ...BASE, id: 'pyrenees', label: 'Pyrénées', cypress: false, boards: 0.05,
    walls: [0xe6e2da, 0xcfcac0, 0xbdb6aa, 0xeeeae2, 0xd8d0c2],
    roofs: [0x3a3e44, 0x43474d, 0x34383d, 0x4d5157, 0x3f4349],
    pitch: [0.8, 1.05], material: [0.35, 0.25, 0.4, 0], shutters: [5, 2, 1, 4],
    forest: [['feuillu2', 35], ['pin', 30], ['feuillu', 15], ['chene', 10], ['buisson', 10]],
    lonely: [['feuillu', 30], ['pin', 30], ['feuillu2', 25], ['chene', 15]],
    farConifer: 0.4, farConKind: 'sapin',
  },
  vosges: {
    ...BASE, id: 'vosges', label: 'Vosges saônoises', cypress: false, boards: 0.08,
    walls: [0xf0e6d4, 0xe8dcc4, 0xd9e0e4, 0xefe0c8, 0xe4d6bd, 0xf3ede2],
    roofs: [0x8a4a36, 0x7a4232, 0x9a5640, 0x5a5550, 0x6e4a3c],
    pitch: [0.75, 1.0], material: [0.8, 0.1, 0.1, 0], shutters: [5, 1, 2, 0, 4],
    forest: [['pin', 40], ['feuillu2', 30], ['feuillu', 15], ['chene', 8], ['buisson', 7]],
    lonely: [['feuillu', 30], ['pin', 30], ['feuillu2', 25], ['peuplier', 15]],
    farConifer: 0.6, farConKind: 'sapin',
  },
  lyon: {
    ...BASE, id: 'lyon', label: 'Lyon', cypress: false,
    walls: [0xe8c89a, 0xdcae86, 0xf0d9b0, 0xe6b8a0, 0xd9a274, 0xf2e2c4, 0xe9cfa8],
    roofs: [0xb06a4c, 0xa45e44, 0xbc7a58, 0x985640, 0xb27458],
    pitch: [0.3, 0.42], material: [0.85, 0.15, 0, 0], shutters: [2, 0, 1, 6, 4],
    forest: [['feuillu', 35], ['chene', 25], ['feuillu2', 25], ['platane', 15]],
    lonely: [['platane', 40], ['feuillu', 30], ['feuillu2', 20], ['peuplier', 10]],
    farConifer: 0.06, farConKind: 'sapin',
  },
  corse: {
    ...BASE, id: 'corse', label: 'Corse', slender: 'cypres', gardenPines: true,
    walls: [0xbdb2a2, 0xd8c7a8, 0xc9b79c, 0xe3d4b8, 0xa9a090, 0xd2b48e],
    roofs: [0x7c7268, 0x8a7e70, 0xae6a4c, 0x6e655c, 0xa46448],
    pitch: [0.3, 0.45], material: [0.3, 0.4, 0.3, 0], shutters: [1, 5, 2, 6],
    forest: [['chene', 30], ['pinmar', 25], ['buisson', 35], ['parasol', 10]],
    lonely: [['buisson', 30], ['chene', 25], ['pinmar', 20], ['cypres', 15], ['parasol', 10]],
    farConifer: 0.4, farConKind: 'pinmar',
  },
};

/** Région d'un parcours réel (par identifiant, sinon d'après son style). */
const BY_ID: Record<string, RegionId> = {
  graves: 'graves', 'saint-emilion': 'graves', medoc: 'graves',
  arcachon: 'landes', lacanau: 'landes', 'piste-arcachon': 'landes', 'gravel-landes': 'landes',
  'gravel-vercors': 'alpes', 'gravel-donon': 'vosges', 'gravel-aigoual': 'vosges', 'vtt-autrans': 'alpes', 'vtt-emparis': 'alpes', oisans: 'alpes',
  'cote-basque': 'basque',
  luberon: 'provence', ventoux: 'provence',
  'cap-ferrat': 'azur',
  camargue: 'camargue',
  'ile-de-re': 'charente',
  annecy: 'alpes', aiguebelette: 'alpes', paladru: 'alpes', 'alpe-huez': 'alpes',
  alsace: 'alsace',
  loire: 'loire',
  dordogne: 'perigord', sarlat: 'sarlat', campan: 'pyrenees',
  paris: 'paris', montmartre: 'paris', chevreuse: 'idf',
  'granit-rose': 'bretagne', carnac: 'bretagne',
  arenberg: 'nord', 'cote-opale': 'nord',
  'mont-saint-michel': 'normandie', etretat: 'normandie',
  champagne: 'champagne', bourgogne: 'bourgogne',
  tourmalet: 'pyrenees', 'aubisque-ossau': 'pyrenees', 'cotentin-moulin': 'normandie', 'planche-belles-filles': 'vosges',
  lyon: 'lyon', verdon: 'provence', piana: 'corse',
  oleron: 'charente', flandres: 'nord', 'baie-somme': 'nord', strasbourg: 'alsace', colmar: 'alsace', marseille: 'provence', nice: 'azur',
};

export function regionOf(id: string | undefined, style?: string): RegionLook {
  const r = id ? BY_ID[id] : undefined;
  if (r) return REGIONS[r];
  if (style === 'gironde') return REGIONS.landes;
  if (style === 'basque') return REGIONS.basque;
  return REGIONS.tempere;
}

/** Tirage pondéré : `t` dans [0, 1[. */
export function pickWeighted<T>(list: [T, number][], t: number): T {
  let sum = 0;
  for (const [, w] of list) sum += w;
  let acc = 0;
  for (const [k, w] of list) {
    acc += w / sum;
    if (t < acc) return k;
  }
  return list[list.length - 1][0];
}
