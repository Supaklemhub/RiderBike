// RiderBike — catalogue des parcours (0.16.0, pur et testé) : secteurs géographiques, classements
// par secteur, date (dernière sortie, puis nouveautés), durée estimée et distance.
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface CatalogCourse {
  id: string;
  km: number;
  dplus: number;
}

export type SortMode = 'secteur' | 'date' | 'duree' | 'distance';

export const SORT_LABEL: Record<SortMode, string> = {
  secteur: 'Secteur',
  date: 'Date',
  duree: 'Durée',
  distance: 'Distance',
};

export interface Sector {
  id: string;
  label: string;
  /** Sous-titre de la rangée. */
  blurb: string;
  /** Couleur du secteur (liseré des cartes, titre de la grande image). */
  color: string;
  ids: string[];
}

/** Secteurs, dans l'ordre d'affichage. Chaque parcours est dans un seul secteur. */
export const SECTORS: Sector[] = [
  { id: 'gironde', label: 'Gironde', blurb: 'Vignes, pins et océan', color: '#c98bb0', ids: ['graves', 'bordeaux', 'saint-emilion', 'medoc', 'lacanau', 'arcachon', 'piste-arcachon'] },
  { id: 'atlantique', label: 'Atlantique et Sud-Ouest', blurb: 'Îles, Pays basque, Périgord', color: '#79bfdc', ids: ['ile-de-re', 'oleron', 'cote-basque', 'dordogne', 'sarlat'] },
  { id: 'montagne', label: 'Grands cols', blurb: 'Les montées mythiques', color: '#e9e4d8', ids: ['tourmalet', 'aubisque-ossau', 'alpe-huez', 'ventoux', 'planche-belles-filles'] },
  { id: 'alpes', label: 'Lacs et vallées de montagne', blurb: 'Des boucles roulantes au pied des sommets', color: '#82cfbf', ids: ['annecy', 'aiguebelette', 'paladru', 'oisans', 'campan'] },
  { id: 'sud', label: 'Provence et Méditerranée', blurb: 'Lavande, calanques et corniches', color: '#e9ac63', ids: ['marseille', 'nice', 'luberon', 'verdon', 'camargue', 'cap-ferrat', 'piana'] },
  { id: 'nord', label: 'Nord et Normandie', blurb: 'Pavés, falaises et baies', color: '#a7b1c2', ids: ['arenberg', 'flandres', 'baie-somme', 'cote-opale', 'etretat', 'mont-saint-michel', 'cotentin-moulin'] },
  { id: 'bretagne', label: 'Bretagne', blurb: 'Granit rose et menhirs', color: '#f2a3b3', ids: ['granit-rose', 'carnac'] },
  { id: 'centre', label: 'Paris, Loire et Est', blurb: 'Monuments, châteaux et vignobles', color: '#f3d37a', ids: ['montmartre', 'paris', 'chevreuse', 'loire', 'lyon', 'champagne', 'bourgogne', 'strasbourg', 'colmar', 'alsace'] },
  // 0.21.0 : rubrique à part, cartes à liseré terre (classe `gravel`).
  { id: 'gravel', label: 'Gravel et VTT', blurb: 'Chemins et sentiers de forêt et de montagne', color: '#d4925a', ids: ['gravel-landes', 'gravel-vercors', 'gravel-donon', 'gravel-aigoual', 'vtt-autrans', 'vtt-emparis'] },
  { id: 'invente', label: 'Parcours inventé', blurb: 'La boucle de démonstration', color: '#9fdcb0', ids: ['collines'] },
];

/** Parcours ajoutés dans la dernière version (badge « Nouveau »). */
export const NEW_IDS = new Set(['vtt-emparis', 'oisans', 'campan', 'sarlat']);

export function sectorOf(id: string): Sector {
  return SECTORS.find((s) => s.ids.includes(id)) ?? SECTORS[SECTORS.length - 1];
}

/** Dernière sortie (ms) par parcours, d'après les sorties enregistrées. */
export function lastRidden(rides: { courseId?: string; startedAt: number }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rides) if (r.courseId && (m.get(r.courseId) ?? 0) < r.startedAt) m.set(r.courseId, r.startedAt);
  return m;
}

/**
 * Classement à plat. `minutes` donne la durée estimée ; `order` = rang d'ajout (plus grand = plus récent).
 * Date : parcours roulés du plus récent au plus ancien, puis jamais roulés des plus récents ajouts aux
 * plus anciens. `reverse` inverse l'ordre.
 */
export function sortCourses<T extends CatalogCourse>(list: T[], mode: SortMode, minutes: (c: T) => number, last: Map<string, number>, order: (c: T) => number, reverse = false): T[] {
  const key = (c: T): number[] => {
    switch (mode) {
      case 'date': {
        const t = last.get(c.id);
        return t ? [0, -t] : [1, -order(c)];
      }
      case 'duree': return [minutes(c), c.km];
      case 'distance': return [c.km, c.dplus];
      default: {
        const s = SECTORS.indexOf(sectorOf(c.id));
        return [s, sectorOf(c.id).ids.indexOf(c.id)];
      }
    }
  };
  const out = list.map((c) => ({ c, k: key(c) })).sort((a, b) => {
    for (let i = 0; i < a.k.length; i++) if (a.k[i] !== b.k[i]) return a.k[i] - b.k[i];
    return 0;
  }).map((x) => x.c);
  return reverse ? out.reverse() : out;
}

/** Rangées par secteur (secteurs vides retirés). */
export function groupBySector<T extends CatalogCourse>(list: T[]): { sector: Sector; items: T[] }[] {
  return SECTORS.map((sector) => ({ sector, items: sector.ids.map((id) => list.find((c) => c.id === id)).filter((c): c is T => !!c) })).filter((g) => g.items.length);
}

/** « aujourd'hui », « hier », « il y a 5 j », « il y a 3 sem. », « il y a 2 mois ». */
export function agoLabel(t: number, now: number): string {
  const d = Math.floor((startOfDay(now) - startOfDay(t)) / 86400000);
  if (d <= 0) return "aujourd'hui";
  if (d === 1) return 'hier';
  if (d < 14) return `il y a ${d} j`;
  if (d < 60) return `il y a ${Math.round(d / 7)} sem.`;
  return `il y a ${Math.round(d / 30)} mois`;
}

function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
