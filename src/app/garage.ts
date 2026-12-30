// RiderBike — progression et garage (0.8.8). XP gagnée en roulant (1 point par kJ : la durée et
// l'intensité comptent), niveaux 1 à 30, équipements débloqués par niveau. Cadres et roues ont un
// vrai effet dans la physique (masse, CdA, inertie). Idée de progression vue chez Rouvy et Zwift ;
// barème, noms et objets propres à RiderBike. Partie pure testée dans tests/garage.test.ts.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { sponsorOf } from './sponsors';
import { DRIVETRAIN, resistance } from './physics';
import { profile } from './profile';
import { HELMETS } from './helmets';

// ------------------------------------------------------------------ niveaux

export const MAX_LEVEL = 30;

/** XP totale pour atteindre le niveau n (niveau 1 = 0). */
export function xpForLevel(n: number): number {
  const k = Math.max(1, Math.min(MAX_LEVEL, Math.floor(n)));
  return 150 * (k - 1) * k;
}

export interface LevelInfo {
  level: number;
  /** XP gagnée dans le niveau, XP qu'il faut pour le finir (0 au niveau maximal), part 0–1. */
  into: number;
  need: number;
  pct: number;
}

export function levelOf(xp: number): LevelInfo {
  let level = 1;
  while (level < MAX_LEVEL && xp >= xpForLevel(level + 1)) level++;
  if (level === MAX_LEVEL) return { level, into: xp - xpForLevel(level), need: 0, pct: 1 };
  const into = xp - xpForLevel(level);
  const need = xpForLevel(level + 1) - xpForLevel(level);
  return { level, into, need, pct: into / need };
}

/** Résultat de course pour les bonus (rempli par le monde 3D à l'arrivée, lu à l'enregistrement). */
export interface RaceBonus {
  rank: number;
  field: number;
  green: boolean;
  kom: boolean;
}

export interface RideXp {
  total: number;
  /** Détail : libellé, points. */
  parts: [string, number][];
}

/** Coefficient de difficulté d'un parcours : +1 % par 0,4 m de D+ au km, plafonné à +50 %. */
export function courseFactor(km: number, dplus: number): number {
  if (!(km > 0)) return 1;
  return 1 + Math.min(0.5, Math.max(0, dplus / km) / 40);
}

export const PODIUM_XP = [500, 300, 200];
export const JERSEY_XP = 150;

/**
 * XP d'une sortie : 1 point par kJ produit (durée × intensité), × difficulté du parcours ;
 * en course : +10 % de participation, podium 500 / 300 / 200, maillot vert ou à pois gardé 150.
 */
export function xpOfRide(kJ: number, factor = 1, race: RaceBonus | null = null): RideXp {
  const base = Math.max(0, Math.round(kJ));
  const parts: [string, number][] = [['Effort (1 point par kJ)', base]];
  const hill = Math.round(base * (factor - 1));
  if (hill > 0) parts.push([`Parcours difficile (+${Math.round((factor - 1) * 100)} %)`, hill]);
  if (race && base > 0) {
    parts.push(['Course (+10 %)', Math.round(base * 0.1)]);
    if (race.rank >= 1 && race.rank <= 3) parts.push([race.rank === 1 ? 'Victoire' : `Podium (${race.rank}e)`, PODIUM_XP[race.rank - 1]]);
    if (race.green) parts.push(['Maillot vert', JERSEY_XP]);
    if (race.kom) parts.push(['Maillot à pois', JERSEY_XP]);
  }
  return { total: parts.reduce((a, [, v]) => a + v, 0), parts };
}

/** XP gagnée en direct pendant une sortie (effort × parcours, +10 % en course ; places et maillots à l'arrivée). */
export function liveXp(kJ: number, factor = 1, racing = false): number {
  const base = Math.max(0, Math.round(kJ));
  return base + Math.max(0, Math.round(base * (factor - 1))) + (racing ? Math.round(base * 0.1) : 0);
}

/** Bonus de la dernière course, en attente de l'enregistrement de la sortie. */
export const pending: { race: RaceBonus | null } = { race: null };

// ------------------------------------------------------------------ cadres et roues

/**
 * Dessin du cadre (0.8.22, étendu en 0.20.0) : r = rayon des tubes (1 = carbone classique),
 * sx = largeur latérale (< 1 : profil en aile tronquée), drop = haubans plus bas sur le tube de
 * selle, tt = prolongateurs intégrés (contre-la-montre), stem = potence et tige profilées ;
 * slope = tube horizontal plongeant (m de baisse au tube de selle), welds = soudures alu
 * visibles, lugs = raccords brasés (acier), finish = finition de la peinture.
 */
export interface FrameShape {
  r: number;
  sx: number;
  drop: number;
  tt: boolean;
  stem: boolean;
  decor: 'bandes' | 'filet' | 'fleche' | 'chrono' | 'biseau' | 'degrade' | 'bicolore' | 'rayure';
  slope?: number;
  welds?: boolean;
  lugs?: boolean;
  finish?: 'brillant' | 'mat' | 'satin' | 'brut';
  /** VTT (0.26.0) : fourche suspendue, pneus à crampons, cintre plat. */
  mtb?: boolean;
}

export type FrameFamily = 'route' | 'grimpeur' | 'aero' | 'endurance' | 'gravel' | 'chrono' | 'classique';
export type FrameMaterial = 'carbone' | 'alu' | 'acier' | 'titane';

export interface FrameSpec {
  id: string;
  name: string;
  desc: string;
  /** Vélo sans les roues (kg) ; CdA cycliste compris (m²). */
  kg: number;
  cda: number;
  level: number;
  /** Marque inventée (`BIKE_BRANDS`), famille, matériau (0.20.0). */
  brand: string;
  family: FrameFamily;
  mat: FrameMaterial;
  shape: FrameShape;
  /** Confort sur route abîmée et pavés : × résistance « rough » (1 = cadre de course rigide). */
  comfort?: number;
  /** Coloris d'origine proposé (cadre, rappel). */
  paint: [string, string];
}

/** Marques de vélos inventées (0.20.0) ; aucune marque réelle. Les autres pièces signent avec `SPONSORS`. */
export interface BikeBrand { id: string; name: string; bg: string; fg: string; what: string }
export const BIKE_BRANDS: BikeBrand[] = [
  { id: 'traverse', name: 'TRAVERSE', bg: '#ff7a1a', fg: '#111111', what: 'Cadres aluminium hydroformés' },
  { id: 'alturo', name: 'ALTURO', bg: '#efe9dc', fg: '#1b1b1b', what: 'Vélos de grimpeur' },
  { id: 'sillage', name: 'SILLAGE', bg: '#111111', fg: '#ff4d4d', what: 'Vélos aéro et chrono' },
  { id: 'ravelle', name: 'RAVELLE', bg: '#0d3b66', fg: '#f4d35e', what: 'Vélos d’endurance' },
  { id: 'forge', name: 'FORGE 1923', bg: '#2b2b2b', fg: '#c9a46a', what: 'Cadres acier brasés' },
  { id: 'aubrac', name: 'AUBRAC TITANE', bg: '#8d9096', fg: '#ffffff', what: 'Cadres titane' },
];

export const FRAMES: FrameSpec[] = [
  // Route polyvalente.
  { id: 'polyvalent', name: 'Polyvalent', brand: 'pedalor', family: 'route', mat: 'carbone', kg: 6.35, cda: 0.32, level: 1, paint: ['#1a1c21', '#d33a26'], shape: { r: 1, sx: 1, drop: 0, tt: false, stem: false, decor: 'bandes' }, desc: 'Cadre carbone de tous les jours, position classique mains sur les cocottes.' },
  { id: 'al-sport', name: 'AL Sport', brand: 'traverse', family: 'route', mat: 'alu', kg: 7.55, cda: 0.322, level: 2, paint: ['#e9ecef', '#ff7a1a'], shape: { r: 1.28, sx: 1, drop: 0, tt: false, stem: false, decor: 'bandes', slope: 0.04, welds: true }, desc: 'Gros tubes ronds en aluminium soudé, géométrie compacte : le premier vrai vélo de route.' },
  { id: 'al-race', name: 'AL Race', brand: 'traverse', family: 'route', mat: 'alu', kg: 7.15, cda: 0.315, level: 4, paint: ['#22252b', '#ff7a1a'], shape: { r: 1.3, sx: 0.78, drop: 0.03, tt: false, stem: false, decor: 'biseau', slope: 0.03, welds: true, finish: 'satin' }, desc: 'Aluminium hydroformé : oblique ovalisé, tubes profilés, soudures lissées. Le prix d’un alu, le comportement d’un carbone.' },
  { id: 'poly-pro', name: 'Polyvalent Pro', brand: 'pedalor', family: 'route', mat: 'carbone', kg: 5.95, cda: 0.312, level: 13, paint: ['#0f2a4a', '#e9ecef'], shape: { r: 1.12, sx: 0.8, drop: 0.05, tt: false, stem: true, decor: 'bandes', slope: 0.02 }, desc: 'Carbone haut module et tubes légèrement profilés : un cran plus léger et plus rapide partout.' },
  // Grimpeurs.
  { id: 'al-grimpeur', name: 'AL Grimpeur', brand: 'traverse', family: 'grimpeur', mat: 'alu', kg: 6.85, cda: 0.326, level: 6, paint: ['#f3d37a', '#111111'], shape: { r: 1.08, sx: 1, drop: 0, tt: false, stem: false, decor: 'filet', slope: 0.05, welds: true, finish: 'satin' }, desc: 'Tubes alu à triple épaisseur, parois fines au milieu : le plus léger des aluminiums.' },
  { id: 'plume', name: 'Plume', brand: 'alturo', family: 'grimpeur', mat: 'carbone', kg: 5.55, cda: 0.328, level: 7, paint: ['#f2f2ef', '#c1121f'], shape: { r: 0.78, sx: 1, drop: 0, tt: false, stem: false, decor: 'filet' }, desc: 'Le plus léger du garage à sa sortie : fait pour les cols, un peu moins à l’aise face au vent.' },
  { id: 'plume-sl', name: 'Plume SL', brand: 'alturo', family: 'grimpeur', mat: 'carbone', kg: 5.1, cda: 0.329, level: 18, paint: ['#3a3d42', '#f3d37a'], shape: { r: 0.72, sx: 1, drop: 0.02, tt: false, stem: false, decor: 'filet', slope: 0.05, finish: 'mat' }, desc: 'Fibres ultra haut module, peinture réduite à un voile mat : 5,1 kg sans les roues, la bête des cols.' },
  // Aéro.
  { id: 'al-aero', name: 'AL Aéro', brand: 'traverse', family: 'aero', mat: 'alu', kg: 7.4, cda: 0.306, level: 8, paint: ['#111111', '#ff7a1a'], shape: { r: 1.4, sx: 0.55, drop: 0.08, tt: false, stem: false, decor: 'fleche', welds: true, finish: 'mat' }, desc: 'Profils alu en aile tronquée et haubans abaissés : l’aéro à petit prix, un peu lourd en côte.' },
  { id: 'aero', name: 'Aéro', brand: 'sillage', family: 'aero', mat: 'carbone', kg: 6.35, cda: 0.302, level: 11, paint: ['#111111', '#ff4d4d'], shape: { r: 1.45, sx: 0.5, drop: 0.09, tt: false, stem: true, decor: 'fleche' }, desc: 'Tubes profilés, cintre intégré : des watts gagnés dès 30 km/h.' },
  { id: 'aeropro', name: 'Aéro Pro', brand: 'sillage', family: 'aero', mat: 'carbone', kg: 5.9, cda: 0.297, level: 20, paint: ['#e9ecef', '#111111'], shape: { r: 1.35, sx: 0.5, drop: 0.1, tt: false, stem: true, decor: 'biseau' }, desc: 'Profilé et léger à la fois : le cadre qui va partout.' },
  { id: 'furtif', name: 'Furtif', brand: 'sillage', family: 'aero', mat: 'carbone', kg: 6.4, cda: 0.293, level: 25, paint: ['#1b1d21', '#2b2e33'], shape: { r: 1.55, sx: 0.45, drop: 0.12, tt: false, stem: true, decor: 'degrade', finish: 'mat' }, desc: 'Le vélo de route le plus aéro du garage : tubes très profonds, tout est caché, noir mat.' },
  // Endurance.
  { id: 'al-endurance', name: 'AL Endurance', brand: 'traverse', family: 'endurance', mat: 'alu', kg: 7.9, cda: 0.333, level: 2, paint: ['#5b7f6a', '#efe9dc'], comfort: 0.94, shape: { r: 1.22, sx: 1, drop: 0.04, tt: false, stem: false, decor: 'bicolore', slope: 0.07, welds: true }, desc: 'Douille haute, haubans fins et abaissés : position relevée et confort sur les routes cassées.' },
  { id: 'endurance', name: 'Endurance', brand: 'ravelle', family: 'endurance', mat: 'carbone', kg: 6.55, cda: 0.329, level: 5, paint: ['#0d3b66', '#f4d35e'], comfort: 0.92, shape: { r: 1.05, sx: 1, drop: 0.06, tt: false, stem: false, decor: 'degrade', slope: 0.07 }, desc: 'Carbone souple à l’arrière, position un peu plus haute : rapide sur les longues sorties et les pavés.' },
  { id: 'endurance-pro', name: 'Endurance Pro', brand: 'ravelle', family: 'endurance', mat: 'carbone', kg: 6.1, cda: 0.321, level: 17, paint: ['#f2f2ef', '#0d3b66'], comfort: 0.9, shape: { r: 1.05, sx: 0.82, drop: 0.08, tt: false, stem: true, decor: 'rayure', slope: 0.06 }, desc: 'Le cadre des classiques : filtre les pavés sans perdre l’aéro.' },
  // Gravel.
  { id: 'al-gravel', name: 'AL Gravel', brand: 'gravelune', family: 'gravel', mat: 'alu', kg: 8.4, cda: 0.338, level: 3, paint: ['#6b705c', '#f3d37a'], comfort: 0.86, shape: { r: 1.25, sx: 1, drop: 0.06, tt: false, stem: false, decor: 'bandes', slope: 0.09, welds: true, finish: 'mat' }, desc: 'Alu soudé, tube horizontal plongeant, haubans bas : à l’aise sur les chemins, lourd sur la route.' },
  { id: 'gravel', name: 'Gravel Carbone', brand: 'gravelune', family: 'gravel', mat: 'carbone', kg: 7.25, cda: 0.334, level: 10, paint: ['#5b4636', '#f3d37a'], comfort: 0.85, shape: { r: 1.1, sx: 1, drop: 0.08, tt: false, stem: false, decor: 'bicolore', slope: 0.08, finish: 'satin' }, desc: 'Le gravel de course : léger, souple, et toujours aussi bon sur la terre et les pavés.' },
  { id: 'gravel-ti', name: 'Ti Gravel', brand: 'aubrac', family: 'gravel', mat: 'titane', kg: 7.85, cda: 0.337, level: 16, paint: ['#8d9096', '#c1121f'], comfort: 0.82, shape: { r: 0.9, sx: 1, drop: 0.05, tt: false, stem: false, decor: 'filet', slope: 0.07, welds: true, finish: 'brut' }, desc: 'Titane brossé, soudures fines : le plus confortable du garage, increvable.' },
  // Classiques.
  { id: 'acier', name: 'Acier Randonneur', brand: 'forge', family: 'classique', mat: 'acier', kg: 8.6, cda: 0.326, level: 5, paint: ['#0f4c3a', '#efe9dc'], comfort: 0.94, shape: { r: 0.66, sx: 1, drop: 0, tt: false, stem: false, decor: 'filet', lugs: true }, desc: 'Tubes acier fins et raccords brasés, tube horizontal bien droit : le vélo d’autrefois, souple et lourd.' },
  { id: 'heritage', name: 'Héritage', brand: 'forge', family: 'classique', mat: 'acier', kg: 8.9, cda: 0.327, level: 14, paint: ['#a4161a', '#efe9dc'], comfort: 0.93, shape: { r: 0.64, sx: 1, drop: 0, tt: false, stem: false, decor: 'bandes', lugs: true }, desc: 'Le vélo de course des années 70 : raccords chromés, peinture brillante, filets dorés.' },
  { id: 'titane', name: 'Ti Route', brand: 'aubrac', family: 'classique', mat: 'titane', kg: 6.95, cda: 0.322, level: 12, paint: ['#8d9096', '#111111'], comfort: 0.92, shape: { r: 0.86, sx: 1, drop: 0, tt: false, stem: false, decor: 'filet', slope: 0.03, welds: true, finish: 'brut' }, desc: 'Titane brossé, sans peinture : léger, souple et inusable.' },
  // Contre-la-montre.
  { id: 'al-chrono', name: 'AL Chrono', brand: 'traverse', family: 'chrono', mat: 'alu', kg: 8.1, cda: 0.266, level: 9, paint: ['#e9ecef', '#ff7a1a'], shape: { r: 1.5, sx: 0.5, drop: 0.1, tt: true, stem: true, decor: 'chrono', welds: true }, desc: 'Prolongateurs intégrés et tubes alu profilés : le chrono accessible.' },
  { id: 'chrono', name: 'Chrono', brand: 'sillage', family: 'chrono', mat: 'carbone', kg: 7.2, cda: 0.258, level: 15, paint: ['#111111', '#ff4d4d'], shape: { r: 1.6, sx: 0.46, drop: 0.12, tt: true, stem: true, decor: 'chrono' }, desc: 'Prolongateurs et position couchée : imbattable sur le plat, lourd en côte.' },
  { id: 'chrono-pro', name: 'Chrono Pro', brand: 'sillage', family: 'chrono', mat: 'carbone', kg: 6.85, cda: 0.251, level: 27, paint: ['#1b1d21', '#f3d37a'], shape: { r: 1.65, sx: 0.42, drop: 0.13, tt: true, stem: true, decor: 'degrade', finish: 'mat' }, desc: 'La machine des records de l’heure : la plus aéro du garage.' },
];

/** Marque d'un cadre : marque de vélo, sinon sponsor (Pédalor, Gravelune). */
export function brandOf(id: string): BikeBrand {
  return BIKE_BRANDS.find((b) => b.id === id) ?? sponsorOf(id);
}

/** Familles du catalogue (ordre d'affichage). */
export const FRAME_FAMILIES: [FrameFamily, string][] = [
  ['route', 'Route'],
  ['grimpeur', 'Grimpeur'],
  ['aero', 'Aéro'],
  ['endurance', 'Endurance'],
  ['gravel', 'Gravel'],
  ['classique', 'Acier et titane'],
  ['chrono', 'Chrono'],
];
export const MATERIAL_LABEL: Record<FrameMaterial, string> = { carbone: 'Carbone', alu: 'Aluminium', acier: 'Acier', titane: 'Titane' };

export interface WheelSpec {
  id: string;
  name: string;
  desc: string;
  /** Paire de roues (kg), écart de CdA (m²), inertie (kg équivalents), hauteur de jante (m). */
  kg: number;
  cda: number;
  inertia: number;
  depth: number;
  /** Roue arrière pleine. */
  disc?: boolean;
  /** Bande lumineuse sur les jantes (couleur d'accent du vélo). */
  neon?: boolean;
  level: number;
}

export const WHEELS: WheelSpec[] = [
  { id: 'alu30', name: 'Alu 30', kg: 1.85, cda: 0, inertia: 1.2, depth: 0.03, level: 1, desc: 'Roues d’origine en aluminium, robustes et sans surprise.' },
  { id: 'carbone45', name: 'Carbone 45', kg: 1.5, cda: -0.005, inertia: 1.05, depth: 0.045, level: 4, desc: 'Jantes carbone de 45 mm : plus légères et un peu plus rapides partout.' },
  { id: 'plume25', name: 'Plume 25', kg: 1.25, cda: 0.002, inertia: 0.9, depth: 0.025, level: 9, desc: 'Jantes basses et très légères : relances vives et montées faciles.' },
  { id: 'aero60', name: 'Aéro 60', kg: 1.6, cda: -0.009, inertia: 1.15, depth: 0.06, level: 13, desc: 'Jantes de 60 mm : le bon compromis pour rouler vite.' },
  { id: 'profondes85', name: 'Profondes 85', kg: 1.85, cda: -0.013, inertia: 1.3, depth: 0.085, level: 17, desc: 'Jantes de 85 mm : elles filent sur le plat, plus lourdes à relancer.' },
  { id: 'disque', name: 'Disque', kg: 2.05, cda: -0.018, inertia: 1.45, depth: 0.09, disc: true, level: 22, desc: 'Roue arrière pleine et avant de 90 mm : l’arme du contre-la-montre.' },
  { id: 'neon80', name: 'Néon 80', kg: 1.7, cda: -0.014, inertia: 1.25, depth: 0.08, neon: true, level: 26, desc: 'Jantes de 80 mm cerclées de lumière à la couleur de votre vélo : la récompense des plus hauts niveaux.' },
];

/**
 * Pneus (0.18.4) : coefficient de résistance au roulement relatif (1 = pneu d'origine) sur asphalte
 * et sur route abîmée ou pavée (`rough`), masse ajoutée à la paire (kg). Ordres de grandeur des
 * bancs de roulement : un pneu de course à tringle souple roule 10 à 15 % mieux qu'un pneu
 * d'entraînement, un boyau latex de chrono jusqu'à 20 % ; un pneu large à basse pression perd sur
 * le lisse mais gagne sur le pavé et le gravier. Marques fictives (`sponsors.ts`).
 */
export interface TireSpec { id: string; name: string; brand: string; crr: number; rough: number; kg: number; level: number; wall: number; desc: string }
export const TIRES: TireSpec[] = [
  { id: 'route', name: 'Strada 28', brand: 'pedalor', crr: 1, rough: 1, kg: 0, level: 1, wall: 0x141414, desc: 'Le pneu d’origine : 28 mm, solide et confortable.' },
  { id: 'endurance', name: 'Increvable 32', brand: 'gripo', crr: 1.1, rough: 0.9, kg: 0.18, level: 3, wall: 0x141414, desc: 'Gomme épaisse et 32 mm : un peu plus lent sur le lisse, à l’aise sur les routes cassées et les pavés.' },
  { id: 'gravel', name: 'Terre 35', brand: 'gravelune', crr: 1.18, rough: 0.8, kg: 0.3, level: 5, wall: 0xb08a5a, desc: 'Crampons fins et flancs beiges : le roi des chemins et des secteurs pavés, lourd sur l’asphalte.' },
  { id: 'course', name: 'Vitesse 26', brand: 'gripo', crr: 0.88, rough: 1.04, kg: -0.06, level: 8, wall: 0x141414, desc: 'Carcasse souple de course : 12 % de résistance en moins sur bonne route.' },
  { id: 'flancs', name: 'Classic 25 flancs beiges', brand: 'velocis', crr: 0.9, rough: 1.05, kg: -0.04, level: 11, wall: 0xc9a46a, desc: 'Le look des années 80 et une carcasse de course : rapide et élégant.' },
  { id: 'latex', name: 'Chrono latex 25', brand: 'aerovent', crr: 0.8, rough: 1.12, kg: -0.1, level: 18, wall: 0x141414, desc: 'Chambre latex et gomme fine : le plus rapide du garage, à réserver aux belles routes.' },
];
export const tireOf = (id: string | undefined): TireSpec => TIRES.find((t) => t.id === id) ?? TIRES[0];

/**
 * Transmissions (0.18.4) : rendement de la chaîne au pédalier (0,976 d'origine) et masse ajoutée.
 * Une chaîne cirée et des roulements céramique gagnent quelques dixièmes de point : 2 à 5 W à
 * 250 W, ce que mesurent les bancs de transmission.
 */
export interface DriveSpec { id: string; name: string; brand: string; eff: number; kg: number; level: number; desc: string }
export const DRIVES: DriveSpec[] = [
  { id: 'meca', name: 'Mécanique 2×12', brand: 'cadencia', eff: 0.976, kg: 0, level: 1, desc: 'La transmission d’origine, câbles et chaîne huilée.' },
  { id: 'electro', name: 'Électro 2×12', brand: 'cadencia', eff: 0.977, kg: -0.05, level: 6, desc: 'Passages de vitesse électriques, un peu plus légère.' },
  { id: 'cire', name: 'Chaîne cirée', brand: 'chainon', eff: 0.981, kg: 0, level: 10, desc: 'Chaîne trempée dans la cire : propre et plus rendue (≈ 2 W de mieux).' },
  { id: 'ceramique', name: 'Céramique 2×12', brand: 'cadencia', eff: 0.984, kg: -0.12, level: 16, desc: 'Roulements céramique, galets surdimensionnés et chaîne cirée : chaque watt arrive à la roue.' },
];
export const driveOf = (id: string | undefined): DriveSpec => DRIVES.find((d) => d.id === id) ?? DRIVES[0];

/**
 * Équipement de la boutique (0.18.5) : chaussures, gants, selles, cintres. Écarts de masse (kg) et de
 * CdA par rapport à la pièce d'origine (premier de chaque liste). Ordres de grandeur des essais en
 * soufflerie publiés : couvre-chaussures lisses ≈ −0,003 m², gants aéro ≈ −0,001, cintre aéro
 * intégré ≈ −0,004, cintre étroit (36 cm) ≈ −0,006 (bras resserrés). Marques fictives.
 */
export type GearSlot = 'shoes' | 'gloves' | 'saddle' | 'bars';
/**
 * Pièce d'équipement : écarts de masse et de CdA. `style` (0.20.0) = dessin : chaussures
 * scratch | molette | double | lacets | couvre | montante | gravel | cuir ; gants mitaines | longs ;
 * selles : forme (`SADDLE_SHAPES` dans rider.ts, par id).
 */
export interface GearSpec { id: string; name: string; brand: string; kg: number; cda: number; level: number; desc: string; style?: string }
export const GEAR: Record<GearSlot, GearSpec[]> = {
  shoes: [
    { id: 'route', name: 'Route nylon', brand: 'pedalor', style: 'scratch', kg: 0, cda: 0, level: 1, desc: 'Semelle nylon et trois scratchs : les chaussures d’origine.' },
    { id: 'cuir', name: 'Cuir à lacets', brand: 'forge', style: 'cuir', kg: 0.06, cda: 0, level: 2, desc: 'Cuir pleine fleur et lacets ronds : le style d’autrefois, un peu plus lourdes.' },
    { id: 'gravel', name: 'Gravel crantées', brand: 'gravelune', style: 'gravel', kg: 0.14, cda: 0, level: 3, desc: 'Semelle crantée pour marcher sur les chemins, cale encastrée.' },
    { id: 'carbone', name: 'Carbone à molette', brand: 'mistral', style: 'molette', kg: -0.16, cda: 0, level: 4, desc: 'Semelle carbone et serrage à molette : 160 g de moins la paire.' },
    { id: 'hiver', name: 'Montantes d’hiver', brand: 'mistral', style: 'montante', kg: 0.22, cda: -0.0003, level: 7, desc: 'Tige montante doublée, fermeture étanche : au chaud et un peu plus lisses à l’air.' },
    { id: 'lacets', name: 'Lacets lisses', brand: 'velocis', style: 'lacets', kg: -0.2, cda: -0.0008, level: 12, desc: 'Tige sans boucle ni scratch, lacets cachés : légères et un peu plus lisses à l’air.' },
    { id: 'couvre', name: 'Couvre-chaussures aéro', brand: 'aerovent', style: 'couvre', kg: -0.08, cda: -0.003, level: 19, desc: 'Chaussures carbone sous une housse lisse en lycra : des watts gagnés à chaque coup de pédale.' },
    { id: 'double', name: 'Pro double molette', brand: 'mistral', style: 'double', kg: -0.24, cda: -0.0006, level: 24, desc: 'Coque carbone intégrale et deux molettes : les plus légères du garage.' },
  ],
  gloves: [
    { id: 'mitaines', name: 'Mitaines gel', brand: 'mistral', style: 'mitaines', kg: 0, cda: 0, level: 1, desc: 'Mitaines rembourrées : le confort d’origine.' },
    { id: 'hiver', name: 'Gants d’hiver', brand: 'mistral', style: 'longs', kg: 0.05, cda: 0.0003, level: 2, desc: 'Doigts longs doublés, poignet haut : au chaud, un peu plus épais.' },
    { id: 'gel-pro', name: 'Mitaines gel pro', brand: 'velocis', style: 'mitaines', kg: 0.005, cda: 0, level: 5, desc: 'Coussinets placés sous le talon de la main, dos aéré : pour les longues sorties.' },
    { id: 'legeres', name: 'Mitaines légères', brand: 'mistral', style: 'mitaines', kg: -0.02, cda: -0.0003, level: 6, desc: 'Tissu fin, sans rembourrage.' },
    { id: 'aero', name: 'Gants aéro', brand: 'aerovent', style: 'longs', kg: -0.01, cda: -0.001, level: 14, desc: 'Gants longs en tissu texturé : l’air glisse sur le dos des mains.' },
    { id: 'course-sl', name: 'Course SL', brand: 'aerovent', style: 'longs', kg: -0.025, cda: -0.0014, level: 23, desc: 'Seconde peau sans couture, dos en tissu à alvéoles : les plus rapides.' },
  ],
  saddle: [
    { id: 'confort', name: 'Confort', brand: 'velocis', kg: 0, cda: 0, level: 1, desc: 'Selle rembourrée à rails acier.' },
    { id: 'cuir', name: 'Cuir à rivets', brand: 'forge', kg: 0.18, cda: 0, level: 2, desc: 'Cuir tendu sur cadre acier, rivets cuivrés : elle se fait à vous avec les kilomètres.' },
    { id: 'courte', name: 'Courte à évidement', brand: 'velocis', kg: -0.07, cda: 0, level: 3, desc: 'Bec court, évidement central, rails titane.' },
    { id: 'plate', name: 'Plate longue', brand: 'velocis', kg: -0.06, cda: 0, level: 8, desc: 'Longue et plate : on recule ou on avance selon l’effort.' },
    { id: 'carbone', name: 'Coque carbone', brand: 'pedalor', kg: -0.14, cda: 0, level: 10, desc: 'Coque et rails carbone : 140 g de moins pour les grimpeurs.' },
    { id: 'chrono', name: 'Chrono à double bec', brand: 'aerovent', kg: -0.03, cda: -0.002, level: 16, desc: 'Bec large et coupé pour rouler en avant de la selle : buste plus bas sur les prolongateurs.' },
    { id: 'imprimee', name: 'Alvéoles imprimées', brand: 'velocis', kg: -0.11, cda: -0.0005, level: 22, desc: 'Rembourrage en alvéoles imprimées, bec court : légère, et l’on s’assoit plus en avant.' },
  ],
  bars: [
    { id: 'alu42', name: 'Alu 42 cm', brand: 'pedalor', kg: 0, cda: 0, level: 1, desc: 'Cintre rond et potence alu : l’ensemble d’origine.' },
    { id: 'carbone40', name: 'Carbone 40 cm', brand: 'velocis', kg: -0.12, cda: -0.002, level: 5, desc: 'Plus léger et un peu plus étroit : épaules mieux rentrées.' },
    { id: 'integre', name: 'Aéro intégré', brand: 'ventara', kg: -0.08, cda: -0.004, level: 13, desc: 'Cintre et potence d’une pièce, câbles cachés, dessus profilé.' },
    { id: 'etroit', name: 'Étroit 36 cm évasé', brand: 'ventara', kg: -0.1, cda: -0.006, level: 21, desc: 'Cocottes resserrées, bas du cintre évasé : la position des rouleurs modernes.' },
  ],
};
export const gearOf = (slot: GearSlot, id: string | undefined): GearSpec => GEAR[slot].find((g) => g.id === id) ?? GEAR[slot][0];
/** Écart de masse et de CdA de l'équipement monté (pur). */
export function gearDelta(sel: Partial<Record<GearSlot, string>> | undefined): { kg: number; cda: number } {
  let kg = 0, cda = 0;
  for (const slot of Object.keys(GEAR) as GearSlot[]) {
    const g = gearOf(slot, sel?.[slot]);
    kg += g.kg;
    cda += g.cda;
  }
  return { kg, cda };
}

/** Packs par niveau (0.18.5) : plusieurs pièces montées d'un coup. Seules les pièces débloquées sont montées. */
export interface Pack { id: string; name: string; level: number; desc: string; frame: string; wheels: string; tires: string; drive: string; gear: Record<GearSlot, string>; aerobars: boolean }
export const PACKS: Pack[] = [
  { id: 'debutant', name: 'Premier club', level: 3, desc: 'Le vélo bien réglé pour progresser.', frame: 'polyvalent', wheels: 'carbone45', tires: 'endurance', drive: 'meca', gear: { shoes: 'carbone', gloves: 'mitaines', saddle: 'courte', bars: 'alu42' }, aerobars: false },
  { id: 'paves', name: 'Classiques et pavés', level: 8, desc: 'Pneus larges et cadre solide pour les routes cassées.', frame: 'polyvalent', wheels: 'carbone45', tires: 'gravel', drive: 'meca', gear: { shoes: 'carbone', gloves: 'mitaines', saddle: 'courte', bars: 'carbone40' }, aerobars: false },
  { id: 'gravel', name: 'Gravel', level: 10, desc: 'Cadre gravel, pneus crantés et chaussures pour marcher : pour les chemins de forêt et de montagne.', frame: 'gravel', wheels: 'carbone45', tires: 'gravel', drive: 'meca', gear: { shoes: 'gravel', gloves: 'mitaines', saddle: 'courte', bars: 'alu42' }, aerobars: false },
  { id: 'grimpeur', name: 'Grimpeur', level: 10, desc: 'Le plus léger possible pour les cols.', frame: 'plume', wheels: 'plume25', tires: 'course', drive: 'cire', gear: { shoes: 'carbone', gloves: 'legeres', saddle: 'carbone', bars: 'carbone40' }, aerobars: false },
  { id: 'rouleur', name: 'Rouleur', level: 16, desc: 'Aéro et rapide partout, sur le plat comme en bosse.', frame: 'aero', wheels: 'aero60', tires: 'course', drive: 'ceramique', gear: { shoes: 'lacets', gloves: 'aero', saddle: 'carbone', bars: 'integre' }, aerobars: false },
  { id: 'chrono', name: 'Contre-la-montre', level: 22, desc: 'Tout pour battre le chrono sur le plat.', frame: 'chrono', wheels: 'disque', tires: 'latex', drive: 'ceramique', gear: { shoes: 'couvre', gloves: 'aero', saddle: 'chrono', bars: 'etroit' }, aerobars: true },
];

export const frameOf = (id: string): FrameSpec => (id === 'vtt' ? MTB_FRAME : undefined) ?? FRAMES.find((f) => f.id === id) ?? FRAMES[0];
export const wheelOf = (id: string): WheelSpec => WHEELS.find((w) => w.id === id) ?? WHEELS[0];

export interface BikeBuild {
  kg: number;
  cda: number;
  inertia: number;
  /** Résistance au roulement relative sur asphalte et sur route abîmée ou pavée (pneus). */
  crr: number;
  rough: number;
  /** Rendement de la transmission. */
  eff: number;
}

/** Vélo complet : cadre + roues (+ pneus, transmission). Le vélo d'origine = 8,2 kg, CdA 0,32. */
export function buildOf(frame: string, wheels: string, tires?: string, drive?: string): BikeBuild {
  const f = frameOf(frame);
  const w = wheelOf(wheels);
  const t = tireOf(tires);
  const d = driveOf(drive);
  return { kg: f.kg + w.kg + t.kg + d.kg, cda: f.cda + w.cda, inertia: w.inertia, crr: t.crr, rough: t.rough * (f.comfort ?? 1), eff: d.eff };
}

/** Puissance (W) pour tenir une vitesse (km/h) sur une pente, vélo et cycliste donnés. */
export function wattsAt(b: BikeBuild, riderKg: number, kmh: number, grade: number): number {
  const v = kmh / 3.6;
  return (v * resistance(v, { mass: riderKg + b.kg, cda: b.cda, crr: 0.004 * (b.crr ?? 1), rho: 1.2, grade, headwind: 0 })) / (b.eff ?? DRIVETRAIN);
}

/** Watts gagnés (positif) ou perdus par rapport au vélo actuel : plat à 35 km/h, col à 7 % à 14 km/h. */
export function wattGains(next: BikeBuild, cur: BikeBuild, riderKg: number): { flat: number; climb: number } {
  return {
    flat: wattsAt(cur, riderKg, 35, 0) - wattsAt(next, riderKg, 35, 0),
    climb: wattsAt(cur, riderKg, 14, 7) - wattsAt(next, riderKg, 14, 7),
  };
}

// ------------------------------------------------------------------ déblocages

/**
 * Niveau requis par élément (clé « famille:id »). Absent = libre dès le niveau 1.
 * Tenues (`kit:`), motifs sur mesure (`motif:`), casques (`casque:`), lunettes (`lunettes:`),
 * cadres (`cadre:`), roues (`roues:`).
 */
export const UNLOCKS: Record<string, number> = {
  'kit:cote': 2, 'kit:rayures': 3, 'kit:epaules': 4, 'kit:fluo': 5, 'kit:crepuscule': 6, 'kit:chevrons': 8,
  'kit:damier': 10, 'kit:manches': 12, 'kit:echarpe': 14, 'kit:sommet': 16, 'kit:eclair': 18,
  'motif:cotes': 2, 'motif:epaules': 4, 'motif:degrade': 6, 'motif:chevrons': 8, 'motif:damier': 10,
  'motif:manches': 12, 'motif:echarpe': 14, 'motif:pois': 16,
  ...Object.fromEntries(HELMETS.filter((m) => m.level > 1).map((m) => [`casque:${m.id}`, m.level])),
  'lunettes:cerclees': 5, 'lunettes:masque': 12,
  'coupe:aero': 7, 'coupe:combi': 17,
  'accessoire:prolongateurs': 9,
  ...Object.fromEntries(FRAMES.map((f) => [`cadre:${f.id}`, f.level])),
  ...Object.fromEntries(WHEELS.map((w) => [`roues:${w.id}`, w.level])),
  ...Object.fromEntries(TIRES.filter((t) => t.level > 1).map((t) => [`pneus:${t.id}`, t.level])),
  ...Object.fromEntries(DRIVES.filter((d) => d.level > 1).map((d) => [`transmission:${d.id}`, d.level])),
  ...Object.fromEntries((Object.keys(GEAR) as GearSlot[]).flatMap((slot) => GEAR[slot].filter((g) => g.level > 1).map((g) => [`${slot}:${g.id}`, g.level]))),
  ...Object.fromEntries(PACKS.map((p) => [`pack:${p.id}`, p.level])),
};

export const unlockLevel = (key: string): number => UNLOCKS[key] ?? 1;

/** Éléments débloqués en passant du niveau `from` au niveau `to` (exclu / inclus). */
export function unlockedBetween(from: number, to: number): string[] {
  return Object.entries(UNLOCKS).filter(([, l]) => l > from && l <= to).sort((a, b) => a[1] - b[1]).map(([k]) => k);
}

// ------------------------------------------------------------------ état sur l'appareil

export interface Progress {
  xp: number;
  /** Sorties déjà comptées (identifiants) : chaque sortie ne rapporte qu'une fois. */
  credited: string[];
  frame: string;
  wheels: string;
  /** Prolongateurs aéro montés sur le cintre (0.8.31, accessoire : sur n'importe quel cadre). */
  aerobars?: boolean;
  /** Pneus et transmission (0.18.4, `TIRES`, `DRIVES`) ; absents = d'origine. */
  tires?: string;
  drive?: string;
  /** Équipement de la boutique (0.18.5, `GEAR`) ; absent = d'origine. */
  gear?: Partial<Record<GearSlot, string>>;
  /** Cadre choisi pour les parcours gravel (0.21.0) ; absent = le meilleur cadre gravel débloqué. */
  gravelFrame?: string;
  /** Niveau dont les nouveautés ont été vues (carte « Nouveautés » de Mon cycliste). */
  seenLevel?: number;
}

const KEY = 'riderbike.progression';
let state: Progress | null = null;

export function progress(): Progress {
  if (!state) {
    let saved: Partial<Progress> = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Progress>; } catch { /* rien */ }
    state = { xp: 0, credited: [], frame: 'polyvalent', wheels: 'alu30', ...saved };
  }
  return state;
}

function save(): void {
  localStorage.setItem(KEY, JSON.stringify(progress()));
}

/** Débloqué depuis la dernière fois que les nouveautés ont été vues (jamais vu : le dernier niveau). */
export function newUnlocks(p: Progress = progress()): string[] {
  const lv = levelOf(p.xp).level;
  return unlockedBetween(p.seenLevel ?? Math.max(1, lv - 1), lv);
}

export function markNewsSeen(): void {
  progress().seenLevel = levelOf(progress().xp).level;
  save();
}

/** Pure : ajoute les sorties pas encore comptées (XP déjà calculée par sortie). */
export function credit(p: Progress, rides: { id: string; xp: number }[]): { next: Progress; gained: number } {
  const seen = new Set(p.credited);
  let gained = 0;
  const ids = [...p.credited];
  for (const r of rides) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    ids.push(r.id);
    gained += Math.max(0, Math.round(r.xp));
  }
  return { next: { ...p, xp: p.xp + gained, credited: ids }, gained };
}

/** Compte des sorties enregistrées ; rend l'XP gagnée et les niveaux avant / après. */
export function creditRides(rides: { id: string; xp: number }[]): { gained: number; before: number; after: number } {
  const before = levelOf(progress().xp).level;
  const { next, gained } = credit(progress(), rides);
  if (gained > 0 || next.credited.length !== progress().credited.length) {
    state = next;
    save();
  }
  return { gained, before, after: levelOf(progress().xp).level };
}

export function level(): number {
  return levelOf(progress().xp).level;
}

export function unlocked(key: string): boolean {
  return level() >= unlockLevel(key);
}

/** Monte une pièce d'équipement (chaussures, gants, selle, cintre). */
export function equipGear(slot: GearSlot, id: string): void {
  const p = progress();
  p.gear = { ...p.gear, [slot]: id };
  save();
}

/** Pure : pièces d'un pack que le niveau permet de monter (les autres restent). */
export function packFor(p: Progress, pack: Pack, lv: number): Progress {
  const ok = (key: string) => (UNLOCKS[key] ?? 1) <= lv;
  const gear = { ...p.gear };
  for (const slot of Object.keys(pack.gear) as GearSlot[]) if (ok(`${slot}:${pack.gear[slot]}`)) gear[slot] = pack.gear[slot];
  return {
    ...p,
    frame: ok(`cadre:${pack.frame}`) ? pack.frame : p.frame,
    wheels: ok(`roues:${pack.wheels}`) ? pack.wheels : p.wheels,
    tires: ok(`pneus:${pack.tires}`) ? pack.tires : p.tires,
    drive: ok(`transmission:${pack.drive}`) ? pack.drive : p.drive,
    aerobars: pack.aerobars && ok('accessoire:prolongateurs') ? true : pack.aerobars ? p.aerobars : false,
    gear,
  };
}

export function equipPack(pack: Pack): void {
  state = packFor(progress(), pack, level());
  save();
}

export function equip(part: 'frame' | 'wheels' | 'tires' | 'drive', id: string): void {
  progress()[part] = id;
  save();
}

/** Monte ou retire les prolongateurs aéro. */
export function setAerobars(on: boolean): void {
  progress().aerobars = on;
  save();
}

// ------------------------------------------------------------------ prolongateurs (0.8.31)

/** Masse des prolongateurs à pinces (kg). */
export const AEROBAR_KG = 0.35;
/**
 * Position couchée sur les prolongateurs : CdA −0,04 (buste −0,033, tête rentrée −0,007) (≈ −11 %, ordre de grandeur des essais en
 * soufflerie entre les cocottes et les prolongateurs). Le cadre Chrono a ses prolongateurs
 * intégrés et son CdA (0,258) est donné couché : assis sur les cocottes il perd ce gain.
 */
export const TUCK_BODY_CDA = -0.033;
/** Tête rentrée dans les épaules, casque dans le prolongement du dos (0.8.32). */
export const TUCK_HEAD_CDA = -0.007;
export const TUCK_CDA = TUCK_BODY_CDA + TUCK_HEAD_CDA;
/** Niveau qui débloque les prolongateurs. */
export const AEROBAR_LEVEL = 9;

/** Le vélo a-t-il des prolongateurs (intégrés au Chrono ou montés) ? */
export function hasAerobars(frame: string, mounted: boolean | undefined): boolean {
  return frameOf(frame).shape.tt || !!mounted;
}

/** Écart de CdA lié à la position sur les prolongateurs. */
export function tuckCda(frame: string, mounted: boolean | undefined, tucked: boolean): number {
  if (frameOf(frame).shape.tt) return tucked ? 0 : -TUCK_CDA;
  return mounted && tucked ? TUCK_CDA : 0;
}

/**
 * Pure : position couchée ou non. On se couche sur le plat et en descente rapide (pente < 3 %,
 * plus de 24 km/h, hors abri d'un autre coureur), on se relève dans les côtes (> 4,5 %), sous
 * 19 km/h ou dans les roues (aspiration > 0,3). Hystérésis : pas d'allers-retours.
 */
export function tuckNext(prev: boolean, grade: number, kmh: number, draft: number): boolean {
  if (prev) return grade <= 4.5 && kmh >= 19 && draft <= 0.3;
  return grade < 3 && kmh > 24 && draft < 0.15;
}

/**
 * Mains en bas du cintre (0.9.6) : buste plus bas, CdA −0,02 (≈ −6 %, ordre de grandeur des mesures
 * entre les cocottes et le bas du cintre, coudes pliés).
 */
export const DROPS_CDA = -0.02;

/**
 * Pure : mains en bas du cintre ou non (`effort` = puissance / FTP). On y descend en descente
 * rapide (pente < −2,5 %, plus de 40 km/h) et pour sprinter ou relancer fort (> 1,5 × FTP au-dessus
 * de 30 km/h) ; on remonte sur les cocottes sous −1 % et 34 km/h, ou sous 1,15 × FTP et 26 km/h.
 */
export function dropsNext(prev: boolean, grade: number, kmh: number, effort: number): boolean {
  if (prev) return (grade < -1 && kmh > 34) || (effort > 1.15 && kmh > 26);
  return (grade < -2.5 && kmh > 40) || (effort > 1.5 && kmh > 30);
}

/** Écart de CdA selon le casque (catalogue `HELMETS`, 0.8.55). */
export const HELMET_CDA: Record<string, number> = Object.fromEntries(HELMETS.map((m) => [m.id, m.cda]));
/** Écart de masse selon le casque (kg, par rapport au casque route classique). */
export const HELMET_KG: Record<string, number> = Object.fromEntries(HELMETS.map((m) => [m.id, m.kg]));
/** Masse ajoutée par l'équipement du cycliste (kg) : le casque seulement. */
export const gearKg = (p: { helmet: string }): number => HELMET_KG[p.helmet] ?? 0;

/**
 * Écart de CdA selon la coupe de la tenue (0.8.29) : un maillot ample flotte, une tenue ajustée est
 * la référence, les tissus texturés et la combinaison font gagner sur le haut du corps.
 */
export const CUT_CDA: Record<string, number> = { club: 0.006, course: 0, aero: -0.006, combi: -0.012 };
/** Écart de CdA selon les lunettes (0.8.29) : faible ; le masque lisse l'air devant le visage. */
export const GLASSES_CDA: Record<string, number> = { sans: 0, ecran: -0.001, cerclees: 0, masque: -0.003 };

/**
 * Écart de CdA selon la hauteur des chaussettes (0.8.31) : les chaussettes hautes en tissu texturé
 * lissent l'air autour des mollets (petit gain mesuré en soufflerie), les courtes laissent la peau.
 */
export const SOCK_CDA: Record<string, number> = { courtes: 0.0005, moyennes: 0, hautes: -0.0015 };

/** Écart de CdA de l'équipement du cycliste : casque, coupe de la tenue, lunettes, chaussettes. */
export function gearCda(p: { helmet: string; kitCut?: string; glasses: boolean; glassesModel: string; sockHeight?: string }): number {
  return (HELMET_CDA[p.helmet] ?? 0) + (CUT_CDA[p.kitCut ?? 'course'] ?? 0) + (GLASSES_CDA[p.glasses ? p.glassesModel : 'sans'] ?? 0) + (SOCK_CDA[p.sockHeight ?? 'moyennes'] ?? 0);
}

/** Vélo monté (pour la physique de la sortie), équipement du cycliste compris. */
/** Vélo complet avec prolongateurs éventuels, position et équipement du cycliste (écart de CdA `gear`). */
export function buildFor(frame: string, wheels: string, bars: boolean | undefined, tucked: boolean, gear: number, gearMass = 0, tires?: string, drive?: string): BikeBuild {
  const b = buildOf(frame, wheels, tires, drive);
  const clip = bars && !frameOf(frame).shape.tt ? AEROBAR_KG : 0;
  return { ...b, kg: b.kg + clip + gearMass, cda: b.cda + gear + tuckCda(frame, bars, tucked) };
}

/**
 * Parcours gravel (0.21.0) : le vélo gravel est monté d'office (cadre gravel, pneus Terre 35 :
 * plus larges et plus lourds, roulent moins bien sur l'asphalte et bien mieux sur la terre), sans
 * prolongateurs. Posé par le monde 3D à l'ouverture d'un parcours.
 */
let gravelRide = false;
let mtbRide = false;
export function setMtbRide(on: boolean): void {
  mtbRide = on;
}
/** Le VTT n'est pas au garage : il ne sert que sur les parcours VTT. */
const MTB_FRAME: FrameSpec = { id: 'vtt', name: 'VTT semi-rigide', brand: 'gravelune', family: 'gravel', mat: 'alu', kg: 10.2, cda: 0.42, level: 1, paint: ['#2f5d50', '#f3d37a'], comfort: 0.75, shape: { r: 1.3, sx: 1, drop: 0.11, tt: false, stem: false, decor: 'bicolore', slope: 0.15, finish: 'mat', mtb: true }, desc: 'Fourche suspendue, pneus à crampons, cintre plat : pour les sentiers.' };
export function setGravelRide(on: boolean): void {
  gravelRide = on;
}
export function isGravelRide(): boolean {
  return gravelRide;
}
/** Cadre gravel utilisé : celui choisi s'il est débloqué, sinon le meilleur débloqué, sinon l'AL Gravel (prêté). */
export function gravelFrameId(p: Progress = progress()): string {
  const ok = (id: string) => frameOf(id).family === 'gravel' && frameOf(id).id === id && (unlockLevel(`cadre:${id}`) <= level());
  if (p.gravelFrame && ok(p.gravelFrame)) return p.gravelFrame;
  const best = FRAMES.filter((f) => f.family === 'gravel' && ok(f.id)).sort((a, b) => b.level - a.level)[0];
  return best?.id ?? 'al-gravel';
}
export function setGravelFrame(id: string): void {
  const p = progress();
  p.gravelFrame = id;
  save();
}
/** Vélo de la sortie : le vélo monté, ou le vélo gravel sur un parcours gravel. */
export function rideBike(p: Progress = progress()): { frame: string; wheels: string; tires?: string; drive?: string; aerobars?: boolean } {
  // VTT (0.26.0) : monté d'office sur les parcours VTT, comme le gravel sur les siens.
  if (mtbRide) return { frame: MTB_FRAME.id, wheels: p.wheels, tires: 'gravel', drive: p.drive, aerobars: false };
  if (!gravelRide) return p;
  return { frame: gravelFrameId(p), wheels: p.wheels, tires: 'gravel', drive: p.drive, aerobars: false };
}

export function currentBuild(tucked = false): BikeBuild {
  const p = progress();
  const b = rideBike(p);
  const g = gearDelta(p.gear);
  return buildFor(b.frame, b.wheels, b.aerobars, tucked, gearCda(profile) + g.cda, gearKg(profile) + g.kg, b.tires, b.drive);
}

/** Roues montrées par l'aperçu de « Mon cycliste » (essai avant de les monter), sinon null. */
export const preview: { wheels: string | null; frame: string | null; aerobars: boolean | null; helmet: string | null; tires: string | null } = { wheels: null, frame: null, aerobars: null, helmet: null, tires: null };

