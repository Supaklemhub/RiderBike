// RiderBike — écran d'accueil : séance du jour, parcours, entraînements, semaine, cycliste.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { profile } from '../app/profile';
import { allRides, type RideRecord } from '../app/ride';
import { loadIntervals, loadPlanned, plannedWorkouts, type PlannedWorkout } from '../net/intervals';
import { COURSES, course, savedCourseId } from '../scene/course';
import { BUILTIN } from '../workout/builtin';
import { formatClock, totalDuration, workoutTss, zoneColor, type Workout } from '../workout/model';
import { THEME } from './brand';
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
  go: (tab: 'seance' | 'reglages' | 'scene' | 'parcours' | 'cycliste') => void;
}

// ------------------------------------------------------------------ données (chargées une fois, en arrière-plan)

let planned: PlannedWorkout[] | null = null;
let plannedErr = '';
let today: { p?: PlannedWorkout; w?: Workout } | null = null;
let rides: RideRecord[] | null = null;
let loading = false;

function load(ctx: AccueilCtx): void {
  if (loading) return;
  loading = true;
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

function riderDrawing(): HTMLElement {
  const jersey = profile.jerseyColor;
  const helmet = profile.helmet === 'aucun' ? 'none' : profile.helmetColor;
  return svg(
    `<svg viewBox="0 0 200 130">
      <g fill="none" stroke="${THEME.muted}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="52" cy="98" r="26"/><circle cx="150" cy="98" r="26"/>
        <path d="M52 98l30-46h48l20 46M82 52l26 46H52M130 52l-6-16h-12" stroke="${THEME.text}"/>
      </g>
      <path d="M104 30 C 96 40, 90 46, 86 56 L 108 98 M 92 50 L 124 46 L 132 40" stroke="#c99a7e" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M103 31 C 96 40, 91 46, 87 55 L 96 54 L 120 47" stroke="${jersey}" stroke-width="10" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="112" cy="22" r="9" fill="#c99a7e"/>
      ${helmet === 'none' ? '' : `<path d="M101 22 a11 10 0 0 1 22 -2 z" fill="${helmet}"/>`}
    </svg>`,
    'rider-pic',
  );
}

// ------------------------------------------------------------------ semaine

function weekStats(list: RideRecord[]) {
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)).getTime();
  const days = [0, 0, 0, 0, 0, 0, 0];
  let time = 0;
  let dist = 0;
  let load = 0;
  let count = 0;
  for (const r of list) {
    if (r.startedAt < monday) continue;
    const d = Math.min(6, Math.floor((r.startedAt - monday) / 86400000));
    days[d] += r.durationS / 60;
    time += r.durationS;
    dist += r.distanceM;
    load += (r.durationS * (r.avgPower / profile.ftp) ** 2) / 36;
    count++;
  }
  return { days, time, dist, load, count };
}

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
  const label = !fromCoach ? 'suggestion' : isToday ? 'séance prévue aujourd’hui' : `prochaine séance · ${new Date(`${today!.p!.date}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' })}`;
  const hero = h(
    'section',
    { class: 'card hero' },
    h(
      'div',
      { class: 'hero-top' },
      h(
        'div',
        {},
        h('div', { class: 'eyebrow' }, `${date} · ${label}`),
        h('h1', {}, declined ? 'Pas de séance aujourd’hui' : today?.p?.name ?? w?.name ?? 'Chargement de vos séances…'),
        declined
          ? h('span', { class: 'src muted-src' }, `« ${today!.p!.name} » reportée · envie de rouler quand même ?`)
          : fromCoach
            ? h('span', { class: 'src' }, '● Cycling Coach · via Intervals.icu')
            : h('span', { class: 'src muted-src' }, hasKey ? (plannedErr ? `Intervals.icu : ${plannedErr}` : planned?.length === 0 ? 'Aucune séance prévue cette semaine' : 'Intervals.icu…') : 'Séance d’essai · reliez Intervals.icu dans Réglages'),
      ),
      h('div', { class: 'hero-route' }, h('div', { class: 'eyebrow' }, 'Parcours'), h('b', {}, course().name)),
    ),
    w && !declined ? zoneBars(w, 70) : null,
    w && !declined
      ? h(
          'div',
          { class: 'facts' },
          h('div', {}, h('b', {}, formatClock(totalDuration(w))), 'durée'),
          h('div', {}, h('b', {}, String(Math.round(workoutTss(w)))), 'TSS'),
          h('div', {}, h('b', {}, `${profile.ftp} W`), 'FTP'),
        )
      : null,
    asking
      ? h(
          'div',
          { class: 'ask' },
          h('div', { class: 'ask-q' }, 'Vous la faites aujourd’hui ?'),
          h(
            'div',
            { class: 'btns' },
            h('button', { class: 'btn big', onclick: () => answerWith('oui') }, 'Oui, je la fais'),
            h('button', { class: 'btn ghost', onclick: () => answerWith('non') }, 'Pas aujourd’hui'),
          ),
        )
      : declined
        ? h(
            'div',
            { class: 'btns' },
            h('button', { class: 'btn big', onclick: () => ctx.go('parcours') }, 'Choisir un parcours'),
            h('button', { class: 'btn ghost', onclick: () => ctx.go('seance') }, 'Une autre séance'),
            h('button', { class: 'btn ghost', onclick: () => { localStorage.removeItem(answerKey); ctx.render(true); } }, 'Finalement, je la fais'),
          )
        : h(
            'div',
            { class: 'btns' },
            h('button', { class: 'btn big', disabled: !w, onclick: () => w && ctx.startWorkout(w, true) }, `▶ Démarrer sur ${course().name}`),
            h('button', { class: 'btn ghost', disabled: !w, onclick: () => w && ctx.showWorkout(w) }, 'Voir le détail'),
            h('button', { class: 'btn ghost', onclick: () => ctx.go('seance') }, 'Autre séance'),
          ),
  );

  // --- parcours
  const c = course();
  const routes = h(
    'section',
    {},
    h('div', { class: 'sec-head' }, h('h2', {}, 'Parcours')),
    h(
      'div',
      { class: 'routes' },
      ...COURSES.map((r, i) => {
        const on = r.id === savedCourseId() && (course().real?.id ?? 'collines') === r.id;
        const pic = r.id === 'collines' ? landscape(1, THEME.sky) : h('div', { class: 'rpic photo', style: `background-image:url(${import.meta.env.BASE_URL}parcours/${r.id}/apercu.jpg)` });
        return h(
          'button',
          { class: `card route ${on ? 'on' : ''}`, onclick: () => { if (!on) ctx.chooseCourse(r.id); ctx.go('parcours'); } },
          pic,
          h('span', { class: 'rtag' }, on ? '✓ Parcours choisi' : r.id === 'collines' ? 'Inventé' : 'Réel · IGN'),
          h(
            'div',
            { class: 'rbody' },
            h('b', {}, r.nom),
            h('div', { class: 'rmeta' }, on ? `${fmt(c.length / 1000, 1)} km · ↑ ${Math.round(c.climb)} m · ${Math.round(c.maxGrade)} % max ` : `${r.meta}`),
            on ? courseProfile(i ? THEME.butter : THEME.sky) : null,
          ),
        );
      }),
      h(
        'div',
        { class: 'card route soon' },
        landscape(2, THEME.rose),
        h('span', { class: 'rtag' }, 'Bientôt · GPX'),
        h('div', { class: 'rbody' }, h('b', {}, 'Vos parcours GPX'), h('div', { class: 'rmeta' }, 'cols et boucles réels (lot 3)')),
      ),
      h(
        'button',
        { class: 'card route', onclick: () => ctx.go('parcours') },
        landscape(3, THEME.butter),
        h('span', { class: 'rtag' }, 'Libre'),
        h('div', { class: 'rbody' }, h('b', {}, 'Balade libre'), h('div', { class: 'rmeta' }, 'sans séance · à votre rythme, braquets virtuels')),
      ),
    ),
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
  const trainings = h('section', { class: 'card' }, h('div', { class: 'sec-head' }, h('h2', {}, 'Entraînements'), h('button', { class: 'link', onclick: () => ctx.go('seance') }, 'Tout voir ›')), h('div', { class: 'items' }, ...items));

  // --- colonne de droite
  const ws = weekStats(rides ?? []);
  const maxDay = Math.max(30, ...ws.days);
  const week = h(
    'section',
    { class: 'card' },
    h('div', { class: 'eyebrow' }, 'Cette semaine'),
    h('div', { class: 'week' }, ...'LMMJVSD'.split('').map((d, k) => {
      const bar = h('i', { class: ws.days[k] ? 'on' : '' });
      bar.style.height = `${Math.max(6, (ws.days[k] / maxDay) * 64)}px`;
      return h('div', {}, bar, d);
    })),
    h(
      'div',
      { class: 'kpi' },
      h('div', {}, h('b', {}, ws.time ? `${Math.floor(ws.time / 3600)} h ${String(Math.round((ws.time % 3600) / 60)).padStart(2, '0')}` : '0 h'), 'temps'),
      h('div', {}, h('b', {}, String(Math.round(ws.load))), 'charge (≈ TSS)'),
      h('div', {}, h('b', {}, `${fmt(ws.dist / 1000, 0)} km`), 'distance'),
      h('div', {}, h('b', {}, String(ws.count)), ws.count > 1 ? 'sorties' : 'sortie'),
    ),
  );
  const rider = h(
    'section',
    { class: 'card' },
    h('div', { class: 'eyebrow' }, 'Votre cycliste'),
    h('div', { class: 'rider-box' }, riderDrawing()),
    h(
      'div',
      { class: 'rider-foot' },
      h('span', { class: 'muted' }, profile.helmet === 'aucun' ? 'Sans casque' : profile.helmet === 'aero' ? 'Casque aéro' : 'Casque route'),
      h('button', { class: 'link', onclick: () => ctx.go('cycliste') }, 'Personnaliser ›'),
    ),
  );

  return h('div', { class: 'home' }, h('div', { class: 'home-main' }, hero, routes, trainings), h('div', { class: 'home-side' }, week, rider));
}
