// RiderBike — écran de présentation (0.13.0) : pendant le chargement du monde, la carte du
// parcours (photo IGN) en fondu, le tracé qui se dessine, le profil coloré par zones d'effort
// qui se remplit avec le chargement, le logo qui tourne, et des conseils propres au parcours.
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Course } from '../scene/course';
import { findClimbs } from '../app/climbs';
import { climbLength } from '../app/intro-tips';
import { h } from './dom';
import { ico } from './icons';
import { logoMark } from './brand';
import { courseHdImage, type Trace } from './course-cards';

export interface IntroInfo {
  /** Petite ligne au-dessus du titre (« Parcours », « Course · 3 tours »…). */
  kicker: string;
  title: string;
  sub: string;
  course: Course;
  /** Tracé dans le repère de la photo (parcours réels) ; null = tracé du parcours seul. */
  trace: Promise<Trace | null> | null;
  /** Parcours réel dont l'aperçu en 2048 px remplace celui de 512 px une fois chargé. */
  hdId?: string;
  stats: { icon: string; text: string }[];
  /** Conseils, les plus utiles d'abord. */
  tips: string[];
  /** Conseils de remplissage (mélangés après les premiers). */
  more: string[];
  credit?: string;
  /** Éléments ajoutés sous la carte de conseils (capteurs). */
  extra?: HTMLElement;
}

export interface Intro {
  el: HTMLElement;
  set: (p: number, step: string) => void;
  /** Ligne du fantôme, ajoutée quand il est connu. */
  ghost: (text: string) => void;
  error: (text: string) => void;
  close: () => void;
}

/** Couleur de zone d'effort selon la pente (%). */
export function zoneColor(g: number): string {
  if (g <= -2) return '#7fc4f2';
  if (g < 1.5) return '#9fdcb0';
  if (g < 4) return '#f3d37a';
  if (g < 7) return '#ffa477';
  return '#f2a3b3';
}

const ZONES: [string, string][] = [
  ['#7fc4f2', 'Descente'],
  ['#9fdcb0', 'Plat'],
  ['#f3d37a', 'Faux plat'],
  ['#ffa477', 'Montée'],
  ['#f2a3b3', 'Raide'],
];

const N = 360;

export function introScreen(info: IntroInfo): Intro {
  const c = info.course;
  // Profil : N échantillons d'altitude réelle et de pente lissée sur ±60 m.
  const alt = new Float32Array(N);
  const gr = new Float32Array(N);
  const span = c.closed ? c.length : c.length - 1;
  for (let i = 0; i < N; i++) {
    const d = (i / (N - 1)) * span;
    alt[i] = c.alt(d);
    gr[i] = (c.alt(Math.min(span, d + 60)) - c.alt(Math.max(0, d - 60))) / (Math.min(span, d + 60) - Math.max(0, d - 60)) * 100;
  }
  const climbs = findClimbs(Float32Array.from(c.y, (v) => v / c.vis), c.ds, c.closed, 25, 3).slice(0, 4);

  const mapCv = h('canvas', { class: 'in-map' }) as HTMLCanvasElement;
  const profCv = h('canvas', { class: 'in-prof-cv' }) as HTMLCanvasElement;
  // Avancement animé par le compositeur (transformations seulement) : il continue de glisser même
  // quand la construction du monde occupe la page. Profil coloré révélé par deux translations
  // opposées, curseur déplacé, anneau découvert par deux volets qui tournent.
  const fillCv = h('canvas', { class: 'in-prof-cv' }) as HTMLCanvasElement;
  const fillIn = h('div', { class: 'in-fill-in' }, fillCv);
  const fillWrap = h('div', { class: 'in-fill' }, fillIn);
  const cursor = h('div', { class: 'in-cur' });
  const profBox = h('div', { class: 'in-prof-box' }, profCv, fillWrap, cursor);
  const shutR = h('div', { class: 'in-shut' });
  const shutL = h('div', { class: 'in-shut' });
  const pct = h('b', {}, '0 %');
  const step = h('span', {}, 'Préparation…');
  const logo = h('div', { class: 'in-logo' }, h('div', { class: 'in-spin' }, logoMark(26)));
  const ring = h('div', { class: 'in-ring' }, h('div', { class: 'in-half r' }, shutR), h('div', { class: 'in-half l' }, shutL), logo);
  const tipTxt = h('div', { class: 'in-tip-t' });
  const ghostEl = h('div', { class: 'in-ghost' });
  const legend = h('div', { class: 'in-legend' }, ...ZONES.map(([col, l]) => h('span', {}, h('i', { style: `background:${col}` }), l)));
  const marks = h('div', { class: 'in-marks' });
  const el = h(
    'div',
    { class: 'intro' },
    mapCv,
    h('div', { class: 'in-shade' }),
    h(
      'div',
      { class: 'in-info' },
      h('div', { class: 'in-kicker' }, info.kicker),
      h('h1', { class: 'in-title' }, info.title),
      h('div', { class: 'in-sub' }, info.sub),
      h('div', { class: 'in-stats' }, ...info.stats.map((s) => h('span', {}, ico(s.icon, 15), s.text))),
      ghostEl,
      h('div', { class: 'in-tip' }, h('div', { class: 'in-tip-l' }, ico('coach', 14), 'Conseil'), tipTxt),
      info.extra ?? null,
    ),
    h('div', { class: 'in-load' }, ring, h('div', { class: 'in-pct' }, pct, step)),
    h('div', { class: 'in-prof' }, marks, profBox, legend),
    info.credit ? h('div', { class: 'in-credit' }, info.credit) : null,
  );
  ghostEl.style.display = 'none';

  // --- conseils : les propres au parcours d'abord, puis les autres mélangés.
  const tips = [...info.tips, ...[...info.more].sort(() => Math.random() - 0.5)];
  let tipN = 0;
  const nextTip = () => {
    tipTxt.classList.remove('in');
    setTimeout(() => {
      tipTxt.textContent = tips[tipN++ % Math.max(1, tips.length)] ?? '';
      tipTxt.classList.add('in');
    }, tipN ? 380 : 0);
  };
  nextTip();
  const tipTimer = setInterval(nextTip, 5200);

  // --- carte : photo et tracé dans un cadre (à droite en paysage, en haut en portrait).
  let trace: Trace | null = null;
  let base: HTMLCanvasElement | null = null;
  let path: [number, number][] = [];
  const start = performance.now();
  let raf = 0;
  let alive = true;
  const fitMap = () => {
    const r = el.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(r.width * dpr));
    const H = Math.max(1, Math.round(r.height * dpr));
    mapCv.width = W;
    mapCv.height = H;
    const land = r.width >= r.height;
    const box = land ? { x: W * 0.4, y: H * 0.07, w: W * 0.56, h: H * 0.6 } : { x: W * 0.08, y: H * 0.06, w: W * 0.84, h: H * 0.36 };
    let u: number[];
    let v: number[];
    if (trace) {
      u = trace.u;
      v = trace.v;
    } else {
      u = Array.from(c.x);
      v = Array.from(c.z);
    }
    const u0 = Math.min(...u);
    const u1 = Math.max(...u);
    const v0 = Math.min(...v);
    const v1 = Math.max(...v);
    // Photo en pixels de l'image : même aspect en u et v ; tracé seul : mètres (mêmes unités).
    const iw = trace?.image ? trace.image.width : 1;
    const ih = trace?.image ? trace.image.height : 1;
    const sc = Math.min(box.w / Math.max(1e-6, (u1 - u0) * iw), box.h / Math.max(1e-6, (v1 - v0) * ih));
    const ox = box.x + box.w / 2 - ((u0 + u1) / 2) * iw * sc;
    const oy = box.y + box.h / 2 - ((v0 + v1) / 2) * ih * sc;
    path = u.map((uu, i) => [ox + uu * iw * sc, oy + v[i] * ih * sc]);
    base = document.createElement('canvas');
    base.width = W;
    base.height = H;
    const g = base.getContext('2d');
    if (!g) return;
    if (trace?.image) {
      // Photo fondue sur ses propres bords (elle ne couvre pas toujours l'écran).
      const pw = Math.ceil(iw * sc);
      const ph = Math.ceil(ih * sc);
      const tmp = document.createElement('canvas');
      tmp.width = Math.max(1, pw);
      tmp.height = Math.max(1, ph);
      const tg = tmp.getContext('2d');
      if (tg) {
        tg.filter = 'saturate(1.2) contrast(1.08) brightness(1.12)';
        tg.drawImage(trace.image, 0, 0, pw, ph);
        tg.filter = 'none';
        tg.globalCompositeOperation = 'destination-out';
        const fx = pw * 0.14;
        const fy = ph * 0.14;
        const edge = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number) => {
          const lg = tg.createLinearGradient(x0, y0, x1, y1);
          lg.addColorStop(0, 'rgba(0,0,0,1)');
          lg.addColorStop(1, 'rgba(0,0,0,0)');
          tg.fillStyle = lg;
          tg.fillRect(rx, ry, rw, rh);
        };
        edge(0, 0, fx, 0, 0, 0, fx, ph);
        edge(pw, 0, pw - fx, 0, pw - fx, 0, fx, ph);
        edge(0, 0, 0, fy, 0, 0, pw, fy);
        edge(0, ph, 0, ph - fy, 0, ph - fy, pw, fy);
        g.drawImage(tmp, ox, oy);
      }
    } else {
      // Pas de photo : courbes de niveau stylisées autour du tracé.
      g.strokeStyle = 'rgba(255,164,119,.10)';
      g.lineWidth = 1 * dpr;
      for (let k = 1; k < 9; k++) {
        g.beginPath();
        path.forEach(([x, y], i) => {
          const cx = box.x + box.w / 2;
          const cy = box.y + box.h / 2;
          const f = 1 + k * 0.16;
          const px = cx + (x - cx) * f;
          const py = cy + (y - cy) * f;
          if (i) g.lineTo(px, py);
          else g.moveTo(px, py);
        });
        g.stroke();
      }
    }
    // Fondu vers le fond : à gauche (paysage) ou en bas, et sur les bords.
    const bg = (a: number) => `rgba(11,11,14,${a})`;
    if (land) {
      const lg = g.createLinearGradient(box.x - W * 0.1, 0, box.x + box.w * 0.35, 0);
      lg.addColorStop(0, bg(1));
      lg.addColorStop(1, bg(0));
      g.fillStyle = lg;
      g.fillRect(0, 0, box.x + box.w * 0.35, H);
    }
    const bt = g.createLinearGradient(0, H * (land ? 0.5 : 0.32), 0, H * (land ? 0.8 : 0.5));
    bt.addColorStop(0, bg(0));
    bt.addColorStop(1, bg(1));
    g.fillStyle = bt;
    g.fillRect(0, H * (land ? 0.5 : 0.32), W, H);
    g.fillStyle = bg(1);
    g.fillRect(0, H * (land ? 0.8 : 0.5), W, H);
    const tp = g.createLinearGradient(0, 0, 0, H * 0.14);
    tp.addColorStop(0, bg(0.85));
    tp.addColorStop(1, bg(0));
    g.fillStyle = tp;
    g.fillRect(0, 0, W, H * 0.14);
    const rt = g.createLinearGradient(W, 0, W * 0.9, 0);
    rt.addColorStop(0, bg(0.8));
    rt.addColorStop(1, bg(0));
    g.fillStyle = rt;
    g.fillRect(W * 0.9, 0, W * 0.1, H);
  };
  const drawMap = (now: number) => {
    const g = mapCv.getContext('2d');
    if (!g || !base) return;
    const W = mapCv.width;
    const dpr = W / Math.max(1, mapCv.clientWidth);
    g.clearRect(0, 0, W, mapCv.height);
    g.drawImage(base, 0, 0);
    if (path.length < 2) return;
    // Tracé qui se dessine (1,8 s), puis un point lumineux qui le parcourt.
    const t = (now - start) / 1000;
    const k = Math.min(1, Math.max(0, (t - 0.3) / 1.8));
    const e = 1 - Math.pow(1 - k, 3);
    const n = Math.max(2, Math.round(e * path.length));
    const line = (w: number, col: string, blur = 0) => {
      g.save();
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.lineWidth = w * dpr;
      g.strokeStyle = col;
      if (blur) {
        g.shadowColor = col;
        g.shadowBlur = blur * dpr;
      }
      g.beginPath();
      for (let i = 0; i < n; i++) {
        const [x, y] = path[i];
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
      g.restore();
    };
    line(7, 'rgba(11,11,14,.55)');
    line(3.2, '#ffa477', 10);
    line(1.2, '#fff3e6');
    const dot = (p: [number, number], r: number, col: string) => {
      g.beginPath();
      g.arc(p[0], p[1], r * dpr, 0, Math.PI * 2);
      g.fillStyle = col;
      g.fill();
    };
    dot(path[0], 6, '#0b0b0e');
    dot(path[0], 4, '#9fdcb0');
    if (!c.closed && e >= 1) {
      dot(path[path.length - 1], 6, '#0b0b0e');
      dot(path[path.length - 1], 4, '#f2a3b3');
    }
    if (e >= 1) {
      const f = (((t - 2.1) / 9) % 1 + 1) % 1;
      const p = path[Math.min(path.length - 1, Math.floor(f * path.length))];
      g.save();
      g.shadowColor = '#fff';
      g.shadowBlur = 14 * dpr;
      dot(p, 4.5, '#fff');
      g.restore();
    }
  };
  let lastDraw = 0;
  const loop = (now: number) => {
    if (!alive) return;
    raf = requestAnimationFrame(loop);
    if (now - lastDraw < 30) return;
    lastDraw = now;
    if (!base && el.isConnected) fitMap();
    drawMap(now);
  };
  raf = requestAnimationFrame(loop);
  const onResize = () => {
    base = null;
    drawProfile();
    animate();
  };
  window.addEventListener('resize', onResize);
  void (info.trace ?? Promise.resolve(null)).then((t) => {
    trace = t;
    base = null;
    // Photo en 2048 px ensuite (même cadre, fractions u/v inchangées).
    if (t?.image && info.hdId)
      void courseHdImage(info.hdId).then((im) => {
        if (!im || !alive || !trace) return;
        trace = { ...trace, image: im };
        base = null;
      });
  });

  // --- profil : zones d'effort (dessiné une fois par taille ; l'avancement le révèle).
  let geo = { w: 0, h: 0, y: (_p: number) => 0 };
  function drawProfile(): void {
    const r = profBox.getBoundingClientRect();
    if (r.width < 2) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(r.width * dpr);
    const H = Math.round(r.height * dpr);
    for (const cv of [profCv, fillCv]) {
      if (cv.width !== W || cv.height !== H) {
        cv.width = W;
        cv.height = H;
      }
    }
    const g = profCv.getContext('2d');
    const f = fillCv.getContext('2d');
    if (!g || !f) return;
    g.clearRect(0, 0, W, H);
    f.clearRect(0, 0, W, H);
    let lo = Infinity;
    let hi = -Infinity;
    for (const a of alt) {
      lo = Math.min(lo, a);
      hi = Math.max(hi, a);
    }
    const rng = Math.max(40, hi - lo);
    const top = H * 0.1;
    const yOf = (a: number) => top + (1 - (a - lo) / rng) * (H - top - 2 * dpr);
    const xOf = (i: number) => (i / (N - 1)) * W;
    const shape = (c: CanvasRenderingContext2D) => {
      c.beginPath();
      c.moveTo(0, H);
      for (let i = 0; i < N; i++) c.lineTo(xOf(i), yOf(alt[i]));
      c.lineTo(W, H);
      c.closePath();
    };
    const ridge = (c: CanvasRenderingContext2D) => {
      c.beginPath();
      for (let i = 0; i < N; i++) c[i ? 'lineTo' : 'moveTo'](xOf(i), yOf(alt[i]));
      c.lineWidth = 1.6 * dpr;
      c.strokeStyle = 'rgba(255,255,255,.55)';
      c.stroke();
    };
    // Fond : profil estompé sur toute la longueur.
    shape(g);
    g.fillStyle = 'rgba(255,255,255,.06)';
    g.fill();
    ridge(g);
    // Zones d'effort : un dégradé horizontal (couleur de chaque échantillon), estompé vers le bas.
    const hz = f.createLinearGradient(0, 0, W, 0);
    for (let i = 0; i < N; i += 2) hz.addColorStop(i / (N - 1), zoneColor(gr[i]));
    shape(f);
    f.fillStyle = hz;
    f.globalAlpha = 0.85;
    f.fill();
    f.globalAlpha = 1;
    f.globalCompositeOperation = 'destination-out';
    const vt = f.createLinearGradient(0, top, 0, H);
    vt.addColorStop(0, 'rgba(0,0,0,0)');
    vt.addColorStop(1, 'rgba(0,0,0,.8)');
    f.fillStyle = vt;
    f.fillRect(0, 0, W, H);
    f.globalCompositeOperation = 'source-over';
    ridge(f);
    geo = { w: r.width, h: r.height, y: (p: number) => yOf(alt[Math.min(N - 1, Math.round((p / 100) * (N - 1)))]) / dpr };
  }
  // Étiquettes des montées (HTML, au-dessus du profil).
  const placeMarks = () => {
    marks.textContent = '';
    let last = -1;
    for (const k of [...climbs].sort((a, b) => a.top - b.top)) {
      const f = Math.min(1, Math.max(0, k.top / span));
      // Étiquettes trop proches : seule la première est gardée.
      if (last >= 0 && f - last < 0.16) continue;
      last = f;
      const len = climbLength(k, c.closed ? c.length : 0) / 1000;
      const m = h('span', { class: 'in-mark' }, `▲ ${len.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km · ${k.avg.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`);
      m.style.left = `${(f * 100).toFixed(1)}%`;
      // Près des bords : l'étiquette reste dans le profil.
      if (f < 0.1) m.style.setProperty('--tx', '0%');
      else if (f > 0.9) m.style.setProperty('--tx', '-100%');
      marks.append(m);
    }
  };
  placeMarks();
  requestAnimationFrame(() => {
    drawProfile();
    animate();
  });

  // Avancement affiché : glisse vers la valeur reçue (les étapes du chargement arrivent par
  // paliers), puis continue d'avancer doucement (au plus 7 points devant, 99 au plus) jusqu'au
  // palier suivant. Le trajet est calculé d'avance et confié au compositeur (Web Animations) ;
  // `shownAt` retrouve la valeur affichée à tout instant.
  let target = 0;
  let plan = { t0: 0, ts: [0], ps: [0] };
  const shownAt = (now: number): number => {
    const t = (now - plan.t0) / 1000;
    const { ts, ps } = plan;
    if (t <= 0) return ps[0];
    for (let i = 1; i < ts.length; i++) if (t <= ts[i]) return ps[i - 1] + ((ps[i] - ps[i - 1]) * (t - ts[i - 1])) / (ts[i] - ts[i - 1] || 1);
    return ps[ps.length - 1];
  };
  let anims: Animation[] = [];
  const ringT = (p: number) => [`rotate(${(Math.min(p, 50) * 3.6).toFixed(2)}deg)`, `rotate(${(Math.max(0, p - 50) * 3.6).toFixed(2)}deg)`];
  const frames = (p: number) => {
    const [r1, r2] = ringT(p);
    const k = (1 - p / 100) * 100;
    return {
      shutR: r1,
      shutL: r2,
      wrap: `translateX(${(-k).toFixed(3)}%)`,
      inner: `translateX(${k.toFixed(3)}%)`,
      cur: `translate(${((p / 100) * geo.w).toFixed(1)}px, ${geo.y(p).toFixed(1)}px)`,
      op: p > 0.3 && p < 99.7 ? 1 : 0,
    };
  };
  const show = (p: number) => {
    const fr = frames(p);
    shutR.style.transform = fr.shutR;
    shutL.style.transform = fr.shutL;
    fillWrap.style.transform = fr.wrap;
    fillIn.style.transform = fr.inner;
    cursor.style.transform = fr.cur;
    cursor.style.opacity = String(fr.op);
  };
  function animate(): void {
    const now = performance.now();
    const cur = shownAt(now);
    const ts: number[] = [0];
    const ps: number[] = [cur];
    const from = Math.max(cur, target);
    if (target > cur) {
      // Rattrapage en douceur (sortie amortie), de 0,25 à 0,9 s selon l'écart.
      const dc = Math.min(0.9, Math.max(0.25, (target - cur) * 0.012));
      for (let i = 1; i <= 8; i++) {
        const u = i / 8;
        ts.push(dc * u);
        ps.push(cur + (target - cur) * (1 - (1 - u) ** 3));
      }
    }
    if (target < 100) {
      const goal = Math.max(from, Math.min(99, target + 7));
      const t1 = ts[ts.length - 1];
      for (let i = 1; i <= 16; i++) {
        const u = i / 16;
        ts.push(t1 + 8 * u);
        ps.push(from + (goal - from) * ((1 - Math.exp(-3 * u)) / (1 - Math.exp(-3))));
      }
    }
    plan = { t0: now, ts, ps };
    for (const a of anims) a.cancel();
    anims = [];
    const total = ts[ts.length - 1] * 1000;
    if (total <= 0 || typeof shutR.animate !== 'function') {
      show(ps[ps.length - 1]);
      return;
    }
    show(ps[ps.length - 1]); // valeur finale (gardée après l'animation)
    const list = ps.map(frames);
    const offs = ts.map((t) => t / ts[ts.length - 1]);
    const go = (el: HTMLElement, key: 'shutR' | 'shutL' | 'wrap' | 'inner' | 'cur') =>
      anims.push(el.animate(list.map((f, i) => ({ transform: f[key], offset: offs[i] })), { duration: total, fill: 'forwards' }));
    go(shutR, 'shutR');
    go(shutL, 'shutL');
    go(fillWrap, 'wrap');
    go(fillIn, 'inner');
    go(cursor, 'cur');
    anims.push(cursor.animate(list.map((f, i) => ({ opacity: f.op, offset: offs[i] })), { duration: total, fill: 'forwards' }));
  }
  // Texte du pourcentage : suit le trajet quand la page a la main.
  let textRaf = 0;
  const text = () => {
    pct.textContent = `${Math.round(shownAt(performance.now()))} %`;
    textRaf = requestAnimationFrame(text);
  };
  textRaf = requestAnimationFrame(text);
  show(0);

  let closed = false;
  return {
    el,
    set: (p, s) => {
      const t = Math.max(target, Math.min(100, p));
      step.textContent = s;
      if (t === target && anims.length) return;
      target = t;
      animate();
    },
    ghost: (text) => {
      ghostEl.textContent = '';
      ghostEl.append(h('i', {}), text);
      ghostEl.style.display = '';
    },
    error: (text) => {
      step.textContent = text;
      el.classList.add('err');
    },
    close: () => {
      if (closed) return;
      closed = true;
      clearInterval(tipTimer);
      cancelAnimationFrame(textRaf);
      target = 100;
      animate();
      pct.textContent = '100 %';
      window.removeEventListener('resize', onResize);
      el.classList.add('out');
      setTimeout(() => {
        alive = false;
        cancelAnimationFrame(raf);
        el.remove();
      }, 700);
    },
  };
}
