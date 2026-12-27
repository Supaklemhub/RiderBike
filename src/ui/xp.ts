// RiderBike — barre d'XP, gains d'une sortie et déblocages (0.8.8).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { courseFactor, creditRides, FRAMES, levelOf, MAX_LEVEL, pending, progress, unlockedBetween, WHEELS, xpOfRide, tireOf, driveOf, gearOf, PACKS, type RideXp } from '../app/garage';
import { KITS } from '../app/kits';
import { helmetOf } from '../app/helmets';
import { recordStats } from '../app/export';
import { allRides, type RideRecord } from '../app/ride';
import { COURSES } from '../scene/course';
import { h } from './dom';

const n = (v: number) => Math.round(v).toLocaleString('fr-FR');

const MOTIFS: Record<string, string> = { cotes: 'Côtés', epaules: 'Épaules', degrade: 'Dégradé', chevrons: 'Chevrons', damier: 'Damier', manches: 'Manches', echarpe: 'Écharpe', pois: 'Pois' };

/** Nom lisible d'un élément débloquable (« Roues Carbone 45 »). */
export function unlockLabel(key: string): string {
  const [fam, id] = key.split(':');
  if (fam === 'kit') return `Tenue ${KITS.find((k) => k.id === id)?.name ?? id}`;
  if (fam === 'motif') return `Motif ${MOTIFS[id] ?? id}`;
  if (fam === 'cadre') return `Cadre ${FRAMES.find((f) => f.id === id)?.name ?? id}`;
  if (fam === 'roues') return `Roues ${WHEELS.find((w) => w.id === id)?.name ?? id}`;
  if (fam === 'casque') return `Casque ${helmetOf(id).name}`;
  if (fam === 'pneus') return `Pneus ${tireOf(id).name}`;
  if (fam === 'transmission') return `Transmission ${driveOf(id).name}`;
  if (fam === 'shoes') return `Chaussures ${gearOf('shoes', id).name}`;
  if (fam === 'gloves') return `Gants ${gearOf('gloves', id).name.replace(/^Gants /, '')}`;
  if (fam === 'saddle') return `Selle ${gearOf('saddle', id).name}`;
  if (fam === 'bars') return `Cintre ${gearOf('bars', id).name}`;
  if (fam === 'pack') return `Pack ${PACKS.find((p) => p.id === id)?.name ?? id}`;
  if (fam === 'coupe') return id === 'combi' ? 'Combinaison' : 'Tenue aéro';
  if (fam === 'accessoire') return 'Prolongateurs aéro';
  if (fam === 'lunettes') return id === 'masque' ? 'Lunettes masque' : 'Lunettes cerclées';
  return key;
}

/** Barre d'XP : niveau, remplissage, points restants. */
export function xpBar(compact = false): HTMLElement {
  const l = levelOf(progress().xp);
  return h(
    'div',
    { class: `xp ${compact ? 'compact' : ''}` },
    h('div', { class: 'xp-lv' }, h('small', {}, 'Niv.'), String(l.level)),
    h(
      'div',
      { class: 'xp-main' },
      h('div', { class: 'xp-track' }, h('div', { class: 'xp-fill', style: `width:${(l.pct * 100).toFixed(1)}%` })),
      h('div', { class: 'xp-txt' }, l.level >= MAX_LEVEL ? `${n(progress().xp)} XP · niveau maximal` : `${n(l.into)} / ${n(l.need)} XP · niveau ${l.level + 1} dans ${n(l.need - l.into)} XP`),
    ),
  );
}

function factorOf(rec: RideRecord): number {
  const c = COURSES.find((x) => x.id === rec.courseId);
  return c ? courseFactor(c.km, c.dplus) : 1;
}

/** XP d'une sortie enregistrée (bonus de course seulement pour la sortie qui vient de finir). */
export function rideXp(rec: RideRecord, withRace: boolean): RideXp {
  return xpOfRide(recordStats(rec).kJ, factorOf(rec), withRace ? pending.race : null);
}

/** Compte les sorties déjà enregistrées qui ne l'ont pas encore été (au lancement). */
export async function syncXp(): Promise<void> {
  const rides = await allRides();
  const todo = rides.filter((r) => !progress().credited.includes(r.id));
  if (todo.length) creditRides(todo.map((r) => ({ id: r.id, xp: rideXp(r, false).total })));
}

/** Gain d'une sortie qui vient de se terminer : détail, barre, niveaux et déblocages. */
export function creditFinished(rec: RideRecord): HTMLElement | null {
  const xp = rideXp(rec, true);
  pending.race = null;
  const res = creditRides([{ id: rec.id, xp: xp.total }]);
  if (!res.gained) return null;
  const unlocked = res.after > res.before ? unlockedBetween(res.before, res.after) : [];
  return h(
    'div',
    { class: 'xp-gain' },
    h('div', { class: 'xp-plus' }, `+${n(res.gained)} XP`),
    h('div', { class: 'xp-parts' }, ...xp.parts.map(([l, v]) => h('div', {}, h('span', {}, l), h('b', {}, `+${n(v)}`)))),
    xpBar(),
    res.after > res.before
      ? h(
          'div',
          { class: 'xp-up' },
          h('b', {}, `Niveau ${res.after} atteint !`),
          unlocked.length ? h('div', {}, `Débloqué : ${unlocked.map(unlockLabel).join(', ')}.`) : null,
          unlocked.length ? h('button', { class: 'btn small', onclick: () => { location.hash = 'cycliste'; } }, 'Voir les nouveautés') : null,
        )
      : null,
  );
}
