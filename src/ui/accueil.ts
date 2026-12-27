// RiderBike — écran d'accueil : séance du jour (fenêtre Oui / Non), parcours, entraînements, semaine.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { newUnlocks } from '../app/garage';
import { profile } from '../app/profile';
import { xpBar } from './xp';
import { allRides, type RideRecord } from '../app/ride';
import { loadIntervals, loadPlanned, plannedWorkouts, type PlannedWorkout } from '../net/intervals';
import { COURSES, course, savedCourseId } from '../scene/course';
import { courseCards, courseHero, courseMinutes } from './course-cards';
import { pageHero, quickTile } from './hero';
import { ico } from './icons';
import { NEW_IDS, sectorOf } from '../app/catalog';
import { formatMinutes } from '../app/estimate';
import { BUILTIN } from '../workout/builtin';
import { LIBRARY } from '../workout/library';
import { formatClock, totalDuration, workoutTss, zoneColor, type Workout } from '../workout/model';
import { THEME } from './brand';
import { openRide } from './seance';
import { fmt, h } from './dom';

export interface AccueilCtx {
  render: (now?: boolean) => void;
  /** Lance une séance (dans le monde 3D ou sur l'écran simple). */
  startWorkout: (w: Workout, inWorld: boolean) => void;
  /** Ouvre la séance dans l'onglet Séance (aperçu détaillé). */
  showWorkout: (w: Workout) => void;
  startFree: () => void;
  /** Choisit le parcours (chargé en arrière-plan). */
  chooseCourse: (id: string) => void;
  go: (tab: 'seance' | 'reglages' | 'scene' | 'parcours' | 'cycliste' | 'balade' | 'course') => void;
  flyover?: () => void;
}

// ------------------------------------------------------------------ données (chargées une fois, en arrière-plan)

let planned: PlannedWorkout[] | null = null;
let plannedErr = '';
let today: { p?: PlannedWorkout; w?: Workout } | null = null;
let rides: RideRecord[] | null = null;
let loading = false;
let loadedAt = 0;
let loadedDay = '';

/** Relit les séances au retour dans l'application : autre jour, erreur, ou plus de 10 min. */
export function staleAccueil(now = new Date()): boolean {
  return loading && (loadedDay !== now.toDateString() || !!plannedErr || now.getTime() - loadedAt > 600000);
}

function load(ctx: AccueilCtx): void {
  if (loading) return;
  loading = true;
  loadedAt = Date.now();
  loadedDay = new Date().toDateString();
  void allRides().then((r) => {
    rides = r;
    ctx.render(true);
  });
  if (!loadIntervals().apiKey) {
    planned = [];
    return;
  }
  void plannedWorkouts()
    .then(async (list) => {
      planned = list;
      ctx.render(true);
      const first = list[0];
      if (first) {
        try {
          today = { p: first, w: await loadPlanned(first) };
        } catch {
          today = { p: first };
        }
        ctx.render(true);
      }
    })
    .catch((e: Error) => {
      planned = [];
      plannedErr = e.message;
      ctx.render(true);
    });
}

/** Recharge les séances et sorties (après une sortie, un changement de clé…). */
export function refreshAccueil(): void {
  loading = false;
  planned = null;
  today = null;
  rides = null;
  plannedErr = '';
}

// ------------------------------------------------------------------ petits dessins

export function zoneBars(w: Workout, height: number): HTMLElement {
  const total = totalDuration(w) || 1;
  const box = h('div', { class: 'zbars' });
  box.style.height = `${height}px`;
  for (const s of w.steps) {
    const p = (s.start + s.end) / 2;
    const i = h('i', {});
    i.style.flex = String(s.durationS / total);
    i.style.height = `${Math.max(12, Math.min(100, (p / 1.25) * 100))}%`;
    i.style.background = zoneColor(p);
    box.append(i);
  }
  return box;
}

function svg(markup: string, cls: string): HTMLElement {
  const el = h('div', { class: cls });
  el.innerHTML = markup;
  return el;
}

/** Profil d'altitude du parcours. */
function courseProfile(color: string): HTMLElement {
  const c = course();
  const N = 120;
  const ys: number[] = [];
  for (let k = 0; k <= N; k++) ys.push(c.at((k / N) * c.length).y);
  const min = Math.min(...ys);
  const max = Math.max(...ys);
  const pts = ys.map((y, k) => `${(k / N) * 300},${34 - ((y - min) / (max - min || 1)) * 30 - 2}`).join(' ');
  return svg(`<svg viewBox="0 0 300 34" preserveAspectRatio="none"><polyline points="0,34 ${pts} 300,34" fill="${color}" fill-opacity=".18" stroke="${color}" stroke-width="2"/></svg>`, 'rprofile');
}

/** Paysage illustré (collines en couches) pour une carte de parcours. */
function landscape(seed: number, hue: string): HTMLElement {
  const hill = (y: number, amp: number, f: number, ph: number) => {
    let d = `M0 80 L0 ${y}`;
    for (let x = 0; x <= 320; x += 16) d += ` L${x} ${(y + Math.sin(x / f + ph) * amp + Math.sin(x / (f * 0.37) + ph * 2) * amp * 0.3).toFixed(1)}`;
    return `${d} L320 80 Z`;
  };
  return svg(
    `<svg viewBox="0 0 320 80" preserveAspectRatio="none">
      <defs><linearGradient id="sky${seed}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hue}" stop-opacity=".45"/><stop offset="1" stop-color="${THEME.card}"/></linearGradient></defs>
      <rect width="320" height="80" fill="url(#sky${seed})"/>
      <path d="${hill(36, 9, 38, seed)}" fill="${THEME.muted}" opacity=".22"/>
      <path d="${hill(50, 8, 27, seed * 2)}" fill="${THEME.mint}" opacity=".32"/>
      <path d="${hill(63, 6, 21, seed * 3)}" fill="${THEME.mint}" opacity=".55"/>
    </svg>`,
    'rpic',
  );
}

// ------------------------------------------------------------------ semaine

/** Lundi 0 h de la semaine décalée de `offset` semaines (0 = cette semaine). */
function mondayOf(offset: number): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) + 7 * offset);
}

function weekStats(list: RideRecord[], offset: number) {
  const monday = mondayOf(offset).getTime();
  const end = mondayOf(offset + 1).getTime();
  const days = [0, 0, 0, 0, 0, 0, 0];
  const byDay: RideRecord[][] = [[], [], [], [], [], [], []];
  let time = 0;
  let dist = 0;
  let load = 0;
  let count = 0;
  for (const r of list) {
    if (r.startedAt < monday || r.startedAt >= end) continue;
    const d = Math.min(6, Math.floor((r.startedAt - monday) / 86400000));
    days[d] += r.durationS / 60;
    byDay[d].push(r);
    time += r.durationS;
    dist += r.distanceM;
    load += (r.durationS * (r.avgPower / profile.ftp) ** 2) / 36;
    count++;
  }
  return { days, byDay, time, dist, load, count };
}

/** Semaine affichée (0 = celle-ci, −1 = la précédente…) et jour touché. */
let weekOffset = 0;
let dayPicked = -1;
/** « Plus tard » sur la fenêtre de la séance du jour (jusqu'au prochain lancement). */
let askLater = false;

// ------------------------------------------------------------------ vue

export function accueilView(ctx: AccueilCtx): HTMLElement {
  load(ctx);
  const hasKey = !!loadIntervals().apiKey;
  const date = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

  // --- séance du jour : si Cycling Coach en a prévu une aujourd'hui, on la propose et on
  // demande (Oui / Pas aujourd'hui) au lieu de l'imposer ; la réponse est gardée pour la journée.
  const d = new Date();
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const isToday = !!today?.p && today.p.date === iso;
  const answerKey = isToday ? `riderbike.reponse.${iso}.${today!.p!.id}` : '';
  const answer = answerKey ? localStorage.getItem(answerKey) : null;
  const answerWith = (v: 'oui' | 'non') => {
    localStorage.setItem(answerKey, v);
    if (v === 'oui' && today?.w) ctx.showWorkout(today.w);
    else ctx.render(true);
  };
  const declined = isToday && answer === 'non';
  const w = declined ? BUILTIN[1] : today?.w ?? (hasKey && planned === null ? null : BUILTIN[1]);
  const fromCoach = !!today?.w && !declined;
  const asking = isToday && !answer && !!today?.w;
  const popup = asking && !askLater;
  // --- en tête : plus de séance du jour ici (la fenêtre pose la question, la séance est dans
  // Entraînement) ; on propose de rouler tout de suite sur le parcours choisi.
  const cc = course();
  const todayLine = isToday && today?.p
    ? h(
        'div',
        { class: 'today-line' },
        h('span', {}, answer === 'oui' ? '✓ ' : answer === 'non' ? '· ' : '● ', h('b', {}, today.p.name), answer === 'oui' ? ' · prévue aujourd’hui' : answer === 'non' ? ' · reportée' : ' · prévue aujourd’hui'),
        answer === 'oui' && today.w
          ? h('button', { class: 'link', onclick: () => ctx.showWorkout(today!.w!) }, 'Ouvrir ›')
          : !answer
            ? h('button', { class: 'link', onclick: () => { askLater = false; ctx.render(true); } }, 'Répondre ›')
            : h('button', { class: 'link', onclick: () => { localStorage.removeItem(answerKey); askLater = false; ctx.render(true); } }, 'Finalement, je la fais ›'),
      )
    : null;
  const info = COURSES.find((r) => r.id === savedCourseId()) ?? COURSES[0];
  const hour = new Date().getHours();
  const hello = hour < 6 ? 'Bonne nuit' : hour < 12 ? 'Bonjour' : hour < 18 ? 'Bon après-midi' : 'Bonsoir';
  const hero = pageHero('accueil', {
    key: info.id,
    eyebrow: `${date} · ${sectorOf(info.id).label}`,
    title: `${hello}, prêt à rouler ?`,
    sub: `${info.nom}${cc.real?.id === info.id || info.id === 'collines' ? '' : ' (chargement…)'}`,
    color: sectorOf(info.id).color,
    art: courseHero(info.id),
    stats: [[fmt(info.km, 1), 'km'], [String(info.dplus), 'm D+'], [formatMinutes(courseMinutes(info)), info.aller ? 'aller' : 'le tour']],
    extra: h('div', { class: 'acc-xp', role: 'button', onclick: () => ctx.go('cycliste') }, xpBar(true), ...(newUnlocks().length ? [h('div', { class: 'acc-news' }, `${newUnlocks().length} nouveauté${newUnlocks().length > 1 ? 's' : ''} à découvrir ›`)] : [])),
    actions: [
      h('button', { class: 'btn big', onclick: () => ctx.startFree() }, '▶ Rouler'),
      h('button', { class: 'btn ghost', onclick: () => ctx.go('parcours') }, 'Changer de parcours'),
    ],
  });

  // --- accès rapide : une tuile par façon de rouler
  const tiles = h('section', { class: 'qtiles' },
    quickTile(ico('route', 22), 'Parcours', `${COURSES.length} routes de France`, '#ffa477', () => ctx.go('parcours')),
    quickTile(ico('coach', 22), 'Entraînement', today?.p ? today.p.name : 'Séances guidées en ERG', '#8ec9f0', () => ctx.go('seance')),
    quickTile(ico('flag', 22), 'Course', 'Peloton, CLM, tour à étapes', '#f2a3b3', () => ctx.go('course')),
    quickTile(ico('compass', 22), 'Balade', 'Routes libres des Graves', '#9fdcb0', () => ctx.go('balade')),
    quickTile(ico('jersey', 22), 'Mon cycliste', 'Tenues, casques, vélos', '#f3d37a', () => ctx.go('cycliste')),
  );

  // --- parcours à découvrir : les nouveautés pas encore roulées, puis le reste des nouveautés
  const done = new Set((rides ?? []).map((r) => r.courseId));
  const fresh = COURSES.filter((r) => NEW_IDS.has(r.id));
  fresh.sort((a, b) => Number(done.has(a.id)) - Number(done.has(b.id)));
  const routes = h(
    'section',
    { class: 'acc-new' },
    h('div', { class: 'sec-head' }, h('h2', {}, 'À découvrir'), h('button', { class: 'link', onclick: () => ctx.go('parcours') }, 'Tous les parcours ›')),
    courseCards(savedCourseId(), (id) => { ctx.chooseCourse(id); window.scrollTo({ top: 0, behavior: 'smooth' }); }, false, fresh),
  );

  // --- entraînements
  const items: HTMLElement[] = [];
  for (const p of (planned ?? []).slice(0, 3)) {
    items.push(
      h(
        'button',
        { class: 'item', onclick: async () => { try { ctx.showWorkout(await loadPlanned(p)); } catch { ctx.go('seance'); } } },
        h('span', { class: 'item-day' }, new Date(`${p.date}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })),
        h('div', {}, h('div', { class: 't' }, p.name), h('div', { class: 's' }, `${p.durationS ? formatClock(p.durationS) : ''}${p.load ? ` · ${p.load} TSS` : ''} · Cycling Coach`)),
        h('span', { class: 'go' }, 'Voir ›'),
      ),
    );
  }
  for (const b of BUILTIN) {
    if (items.length >= 4) break;
    items.push(
      h(
        'button',
        { class: 'item', onclick: () => ctx.showWorkout(b) },
        zoneBars(b, 26),
        h('div', {}, h('div', { class: 't' }, b.name), h('div', { class: 's' }, `séance d’essai · ${Math.round(workoutTss(b))} TSS`)),
        h('span', { class: 'go' }, 'Voir ›'),
      ),
    );
  }
  // 0.18.6 : sur grand écran, la colonne de gauche se complète avec la bibliothèque (une séance par famille)
  // pour finir au même niveau que la colonne de droite ; masquées en une colonne.
  for (const g of LIBRARY) {
    if (items.length >= 8) break;
    const b = g.workouts[0];
    if (!b) continue;
    items.push(
      h(
        'button',
        { class: 'item extra', onclick: () => ctx.showWorkout(b) },
        zoneBars(b, 26),
        h('div', {}, h('div', { class: 't' }, b.name), h('div', { class: 's' }, `${g.name.toLowerCase()} · ${Math.round(workoutTss(b))} TSS`)),
        h('span', { class: 'go' }, 'Voir ›'),
      ),
    );
  }
  const trainings = h('section', { class: 'card home-train' }, h('div', { class: 'sec-head' }, h('h2', {}, 'Entraînements'), h('button', { class: 'link', onclick: () => ctx.go('seance') }, 'Tout voir ›')), h('div', { class: 'items' }, ...items));

  // --- colonne de droite : semaine (‹ › pour remonter l'historique, toucher un jour = ses sorties)
  const ws = weekStats(rides ?? [], weekOffset);
  const maxDay = Math.max(30, ...ws.days);
  const monday = mondayOf(weekOffset);
  const todayIdx = weekOffset === 0 ? (new Date().getDay() + 6) % 7 : -1;
  const weekTitle = weekOffset === 0 ? 'Cette semaine' : weekOffset === -1 ? 'Semaine dernière' : `Semaine du ${monday.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`;
  const picked = dayPicked >= 0 ? ws.byDay[dayPicked] : null;
  const pickedDate = dayPicked >= 0 ? new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + dayPicked) : null;
  const week = h(
    'section',
    { class: 'card' },
    h(
      'div',
      { class: 'week-head' },
      h('button', { class: 'wk-nav', 'aria-label': 'Semaine précédente', onclick: () => { weekOffset--; dayPicked = -1; ctx.render(true); } }, '‹'),
      h('div', { class: 'eyebrow' }, weekTitle),
      h('button', { class: 'wk-nav', disabled: weekOffset >= 0, 'aria-label': 'Semaine suivante', onclick: () => { weekOffset = Math.min(0, weekOffset + 1); dayPicked = -1; ctx.render(true); } }, '›'),
    ),
    h('div', { class: 'week' }, ...['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'].map((d, k) => {
      const bar = h('i', { class: ws.days[k] ? 'on' : '' });
      bar.style.height = `${Math.max(6, (ws.days[k] / maxDay) * 56)}px`;
      const n = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + k).getDate();
      return h(
        'button',
        { class: `wk-day${k === dayPicked ? ' on' : ''}${k === todayIdx ? ' today' : ''}`, onclick: () => { dayPicked = dayPicked === k ? -1 : k; ctx.render(true); } },
        bar,
        h('span', {}, d),
        h('b', {}, String(n)),
      );
    })),
    picked && pickedDate
      ? h(
          'div',
          { class: 'day-rides' },
          h('div', { class: 'eyebrow' }, pickedDate.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })),
          picked.length
            ? h('div', {}, ...picked.map((r) => h('button', { class: 'day-ride', onclick: () => { openRide(r); ctx.go('seance'); } }, h('b', {}, r.name), h('span', {}, `${new Date(r.startedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · ${formatClock(r.durationS)} · ${fmt(r.distanceM / 1000, 1)} km · ${r.avgPower} W${r.courseName ? ` · ${r.courseName}` : ''}${r.intervalsId ? ' · ✓ Intervals.icu' : ''}`))))
            : h('p', { class: 'hint' }, 'Pas de sortie ce jour-là.'),
        )
      : null,
    h(
      'div',
      { class: 'kpi' },
      h('div', {}, h('b', {}, ws.time ? `${Math.floor(ws.time / 3600)} h ${String(Math.round((ws.time % 3600) / 60)).padStart(2, '0')}` : '0 h'), 'temps'),
      h('div', {}, h('b', {}, String(Math.round(ws.load))), 'charge (≈ TSS)'),
      h('div', {}, h('b', {}, `${fmt(ws.dist / 1000, 0)} km`), 'distance'),
      h('div', {}, h('b', {}, String(ws.count)), ws.count > 1 ? 'sorties' : 'sortie'),
    ),
  );

  // --- colonne de droite, suite : dernière sortie et records (la colonne restait vide sous la semaine)
  const all = [...(rides ?? [])].sort((a, b) => b.startedAt - a.startedAt);
  const last = all[0];
  const lastCard = h(
    'section',
    { class: 'card side-card' },
    h('div', { class: 'sec-head' }, h('h2', {}, 'Dernière sortie'), last ? h('button', { class: 'link', onclick: () => { openRide(last); ctx.go('seance'); } }, 'Détail ›') : null),
    last
      ? h(
          'div',
          {},
          h('div', { class: 'last-name' }, h('b', {}, last.name), h('span', {}, `${new Date(last.startedAt).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}${last.courseName ? ` · ${last.courseName}` : ''}`)),
          h(
            'div',
            { class: 'kpi' },
            h('div', {}, h('b', {}, formatClock(last.durationS)), 'durée'),
            h('div', {}, h('b', {}, `${fmt(last.distanceM / 1000, 1)} km`), 'distance'),
            h('div', {}, h('b', {}, `${last.avgPower} W`), 'puissance moy.'),
            h('div', {}, h('b', {}, last.avgHr ? `${last.avgHr}` : '—'), 'cardio moy.'),
          ),
          h('div', { class: 'last-sent' }, last.intervalsId ? '✓ Envoyée sur Intervals.icu' : '· Pas encore envoyée sur Intervals.icu'),
        )
      : h('p', { class: 'hint' }, rides === null ? 'Chargement…' : 'Aucune sortie enregistrée pour l’instant. La première apparaîtra ici.'),
  );
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const month = all.filter((r) => r.startedAt >= monthStart);
  const best = (f: (r: RideRecord) => number) => all.reduce((m, r) => Math.max(m, f(r) || 0), 0);
  const recCard = h(
    'section',
    { class: 'card side-card' },
    h('div', { class: 'sec-head' }, h('h2', {}, 'Mes chiffres'), h('button', { class: 'link', onclick: () => ctx.go('cycliste') }, 'Mon cycliste ›')),
    h(
      'div',
      { class: 'kpi' },
      h('div', {}, h('b', {}, `${fmt(month.reduce((t, r) => t + r.distanceM, 0) / 1000, 0)} km`), `ce mois (${month.length} ${month.length > 1 ? 'sorties' : 'sortie'})`),
      h('div', {}, h('b', {}, `${profile.ftp} W`), 'FTP'),
      h('div', {}, h('b', {}, `${fmt(best((r) => r.distanceM) / 1000, 1)} km`), 'plus longue sortie'),
      h('div', {}, h('b', {}, `${best((r) => r.maxPower)} W`), 'puissance max'),
    ),
  );

  // --- fenêtre de la séance du jour (aux trois quarts de l'écran), une fois par jour
  const modal =
    popup && w
      ? h(
          'div',
          { class: 'modal-back', onclick: (e: Event) => { if (e.target === e.currentTarget) { askLater = true; ctx.render(true); } } },
          h(
            'div',
            { class: 'modal card hero' },
            h('div', { class: 'eyebrow' }, `${date} · séance prévue aujourd’hui`),
            h('h1', {}, today!.p!.name),
            h('span', { class: 'src' }, '● Cycling Coach · via Intervals.icu'),
            zoneBars(w, 110),
            h(
              'div',
              { class: 'facts' },
              h('div', {}, h('b', {}, formatClock(totalDuration(w))), 'durée'),
              h('div', {}, h('b', {}, String(Math.round(workoutTss(w)))), 'TSS'),
              h('div', {}, h('b', {}, `${profile.ftp} W`), 'FTP'),
              h('div', {}, h('b', {}, course().name), 'parcours'),
            ),
            h('div', { class: 'ask-q' }, 'Vous la faites aujourd’hui ?'),
            h(
              'div',
              { class: 'btns' },
              h('button', { class: 'btn big', onclick: () => answerWith('oui') }, 'Oui, je la fais'),
              h('button', { class: 'btn ghost', onclick: () => answerWith('non') }, 'Pas aujourd’hui'),
              h('button', { class: 'btn ghost', onclick: () => { askLater = true; ctx.render(true); } }, 'Plus tard'),
            ),
          ),
        )
      : null;

  // Séances qui ne tiennent pas entières dans la carte : masquées (pas de carte coupée en deux).
  const fit = () => {
    const box = trainings.querySelector<HTMLElement>('.items');
    if (!box || !box.isConnected) return;
    const kids = [...box.children] as HTMLElement[];
    kids.forEach((k) => (k.style.visibility = ''));
    const bottom = box.getBoundingClientRect().bottom + 1;
    kids.forEach((k) => { if (k.getBoundingClientRect().bottom > bottom) k.style.visibility = 'hidden'; });
  };
  requestAnimationFrame(() => requestAnimationFrame(fit));
  setTimeout(fit, 700);
  return h('div', { class: 'home home2' }, hero, todayLine,
    // La clé reste sur chaque appareil : sans elle, aucune séance n'est proposée (0.23.4).
    hasKey ? null : h('button', { class: 'link', onclick: () => ctx.go('reglages') }, 'Séance prévue ? Reliez Intervals.icu sur cet appareil (Réglages › Intervals.icu) ›'),
    tiles, h('div', { class: 'home-cols' }, h('div', { class: 'home-main' }, routes, trainings), h('div', { class: 'home-side' }, week, lastCard, recCard)), modal);
}
