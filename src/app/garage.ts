// RiderBike — progression et garage (0.8.8). XP gagnée en roulant (1 point par kJ : la durée et
// l'intensité comptent), niveaux 1 à 30, équipements débloqués par niveau. Cadres et roues ont un
// vrai effet dans la physique (masse, CdA, inertie). Idée de progression vue chez Rouvy et Zwift ;
// barème, noms et objets propres à RiderBike. Partie pure testée dans tests/garage.test.ts.
// SPDX-License-Identifier: AGPL-3.0-or-later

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

export interface FrameSpec {
  id: string;
  name: string;
  desc: string;
  /** Vélo sans les roues (kg) ; CdA cycliste compris (m²). */
  kg: number;
  cda: number;
  level: number;
}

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

export const FRAMES: FrameSpec[] = [
  { id: 'polyvalent', name: 'Polyvalent', kg: 6.35, cda: 0.32, level: 1, desc: 'Cadre carbone de tous les jours, position classique mains sur les cocottes.' },
  { id: 'plume', name: 'Plume', kg: 5.55, cda: 0.328, level: 7, desc: 'Le plus léger du garage : fait pour les cols, un peu moins à l’aise face au vent.' },
  { id: 'aero', name: 'Aéro', kg: 6.35, cda: 0.302, level: 11, desc: 'Tubes profilés, cintre intégré : des watts gagnés dès 30 km/h.' },
  { id: 'chrono', name: 'Chrono', kg: 7.2, cda: 0.258, level: 15, desc: 'Prolongateurs et position couchée : imbattable sur le plat, lourd en côte.' },
  { id: 'aeropro', name: 'Aéro Pro', kg: 5.9, cda: 0.297, level: 20, desc: 'Profilé et léger à la fois : le cadre qui va partout.' },
];

export const WHEELS: WheelSpec[] = [
  { id: 'alu30', name: 'Alu 30', kg: 1.85, cda: 0, inertia: 1.2, depth: 0.03, level: 1, desc: 'Roues d’origine en aluminium, robustes et sans surprise.' },
  { id: 'carbone45', name: 'Carbone 45', kg: 1.5, cda: -0.005, inertia: 1.05, depth: 0.045, level: 4, desc: 'Jantes carbone de 45 mm : plus légères et un peu plus rapides partout.' },
  { id: 'plume25', name: 'Plume 25', kg: 1.25, cda: 0.002, inertia: 0.9, depth: 0.025, level: 9, desc: 'Jantes basses et très légères : relances vives et montées faciles.' },
  { id: 'aero60', name: 'Aéro 60', kg: 1.6, cda: -0.009, inertia: 1.15, depth: 0.06, level: 13, desc: 'Jantes de 60 mm : le bon compromis pour rouler vite.' },
  { id: 'profondes85', name: 'Profondes 85', kg: 1.85, cda: -0.013, inertia: 1.3, depth: 0.085, level: 17, desc: 'Jantes de 85 mm : elles filent sur le plat, plus lourdes à relancer.' },
  { id: 'disque', name: 'Disque', kg: 2.05, cda: -0.018, inertia: 1.45, depth: 0.09, disc: true, level: 22, desc: 'Roue arrière pleine et avant de 90 mm : l’arme du contre-la-montre.' },
  { id: 'neon80', name: 'Néon 80', kg: 1.7, cda: -0.014, inertia: 1.25, depth: 0.08, neon: true, level: 26, desc: 'Jantes de 80 mm cerclées de lumière à la couleur de votre vélo : la récompense des plus hauts niveaux.' },
];

export const frameOf = (id: string): FrameSpec => FRAMES.find((f) => f.id === id) ?? FRAMES[0];
export const wheelOf = (id: string): WheelSpec => WHEELS.find((w) => w.id === id) ?? WHEELS[0];

export interface BikeBuild {
  kg: number;
  cda: number;
  inertia: number;
}

/** Vélo complet : cadre + roues. Le vélo d'origine (Polyvalent + Alu 30) = 8,2 kg, CdA 0,32. */
export function buildOf(frame: string, wheels: string): BikeBuild {
  const f = frameOf(frame);
  const w = wheelOf(wheels);
  return { kg: f.kg + w.kg, cda: f.cda + w.cda, inertia: w.inertia };
}

/** Puissance (W) pour tenir une vitesse (km/h) sur une pente, vélo et cycliste donnés. */
export function wattsAt(b: BikeBuild, riderKg: number, kmh: number, grade: number): number {
  const v = kmh / 3.6;
  return (v * resistance(v, { mass: riderKg + b.kg, cda: b.cda, crr: 0.004, rho: 1.2, grade, headwind: 0 })) / DRIVETRAIN;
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

export function equip(part: 'frame' | 'wheels', id: string): void {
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
  return frame === 'chrono' || !!mounted;
}

/** Écart de CdA lié à la position sur les prolongateurs. */
export function tuckCda(frame: string, mounted: boolean | undefined, tucked: boolean): number {
  if (frame === 'chrono') return tucked ? 0 : -TUCK_CDA;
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
export function buildFor(frame: string, wheels: string, bars: boolean | undefined, tucked: boolean, gear: number, gearMass = 0): BikeBuild {
  const b = buildOf(frame, wheels);
  const clip = bars && frame !== 'chrono' ? AEROBAR_KG : 0;
  return { ...b, kg: b.kg + clip + gearMass, cda: b.cda + gear + tuckCda(frame, bars, tucked) };
}

export function currentBuild(tucked = false): BikeBuild {
  const p = progress();
  return buildFor(p.frame, p.wheels, p.aerobars, tucked, gearCda(profile), gearKg(profile));
}

/** Roues montrées par l'aperçu de « Mon cycliste » (essai avant de les monter), sinon null. */
export const preview: { wheels: string | null; frame: string | null; aerobars: boolean | null; helmet: string | null } = { wheels: null, frame: null, aerobars: null, helmet: null };

