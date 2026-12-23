/**
 * Sons d'ambiance synthétisés (aucun fichier audio) : vent selon la vitesse, cliquetis de roue libre,
 * pluie, oiseaux le jour hors ville, chiens et cloches au loin de temps en temps.
 * L'AudioContext ne démarre qu'après un geste de l'utilisateur (iOS, Bluefy).
 */
export interface SoundInput {
  speedKmh: number;
  cadenceRpm: number;
  /** jour | soir | nuit | pluie */
  ambiance: string;
  city: boolean;
  /** Public au bord de la route (0–1), haut des cols. */
  crowd?: number;
  /** Distance (m) de la voiture la plus proche, et du troupeau le plus proche. */
  car?: number;
  herd?: number;
  /** Lieu (0.8.38), 0–1 : eau toute proche (ressac), forêt autour (bruissement), dans un bourg,
   *  sur un pont (écho). */
  sea?: number;
  forest?: number;
  town?: number;
  bridge?: number;
  /** Revêtement (0.13.9) : bruit des pneus. */
  surface?: 'route' | 'petite' | 'bourg' | 'pont' | 'paves' | 'terre';
}

/** Houle (0–1) : vague qui monte lentement puis déferle, période ≈ 7–9 s (pure, testée). */
export function swell(t: number): number {
  const a = (t / 7.6) % 1;
  const ph = a < 0.7 ? a / 0.7 : 1 - (a - 0.7) / 0.3;
  const k = ph * ph * (3 - 2 * ph);
  return 0.25 + 0.75 * k * (0.85 + 0.15 * Math.sin(t * 0.37));
}

/** Part (0–1) des points d'un relevé qui ont la nature cherchée, pondérée (pure, testée). */
export function shareOf<T>(samples: readonly T[], weights: readonly number[], want: T): number {
  let a = 0;
  let w = 0;
  samples.forEach((v, i) => {
    w += weights[i] ?? 1;
    if (v === want) a += weights[i] ?? 1;
  });
  return w > 0 ? a / w : 0;
}

/** Cliquetis de roue libre par seconde (≈ 24 cliquets par tour de roue de 2,1 m), plafonné. */
export function freewheelRate(speedKmh: number): number {
  return Math.min(60, ((speedKmh / 3.6) / 2.1) * 24);
}

/** Volume du vent (0–1) : croît avec le carré de la vitesse, saturé vers 55 km/h. */
export function windLevel(speedKmh: number): number {
  const v = Math.max(0, speedKmh) / 55;
  return Math.min(1, v * v);
}

export class Sounds {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private windGain: GainNode | null = null;
  private tyreGain: GainNode | null = null;
  private tyreFilter: BiquadFilterNode | null = null;
  private gritT = 0;
  private windFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private crowdT = 1;
  private carGain: GainNode | null = null;
  private herdT = 3;
  private seaGain: GainNode | null = null;
  private seaFilter: BiquadFilterNode | null = null;
  private leafGain: GainNode | null = null;
  private echoGain: GainNode | null = null;
  /** Bus du vent et de la roue libre : direct + écho (pont, rues étroites). */
  private bus: GainNode | null = null;
  private clock = 0;
  private noise: AudioBuffer | null = null;
  private clickT = 0;
  private birdT = 4;
  private bellT = 40;
  private enabled: boolean;
  private volume = 0.7;

  constructor(enabled: boolean) {
    this.enabled = enabled;
  }

  /** À appeler depuis un geste (clic, toucher) : crée ou réveille le contexte audio. */
  unlock(): void {
    if (!this.enabled) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    if (!this.ctx) {
      try {
        this.ctx = new AC();
      } catch {
        return;
      }
      this.setup(this.ctx);
    }
    if (this.ctx.state !== 'running') void this.ctx.resume();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (on) this.unlock();
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(on ? this.volume : 0, this.ctx.currentTime, 0.1);
  }

  private setup(ctx: AudioContext): void {
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    // Bruit rose approché (filtre de Paul Kellet simplifié) : plus doux que le bruit blanc.
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099;
      b1 = 0.963 * b1 + w * 0.2965;
      b2 = 0.57 * b2 + w * 1.0527;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
    }
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);
    // Bus des bruits du vélo, renvoyé dans un écho court (pont, rues étroites).
    this.bus = ctx.createGain();
    this.bus.connect(this.master);
    this.echoGain = ctx.createGain();
    this.echoGain.gain.value = 0;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.085;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const ef = ctx.createBiquadFilter();
    ef.type = 'lowpass';
    ef.frequency.value = 2400;
    this.bus.connect(this.echoGain).connect(delay).connect(ef).connect(fb).connect(delay);
    ef.connect(this.master);
    // Ressac : bruit grave, volume qui suit la houle.
    const ssrc = ctx.createBufferSource();
    ssrc.buffer = this.noise;
    ssrc.loop = true;
    ssrc.playbackRate.value = 0.7;
    this.seaFilter = ctx.createBiquadFilter();
    this.seaFilter.type = 'lowpass';
    this.seaFilter.frequency.value = 600;
    this.seaGain = ctx.createGain();
    this.seaGain.gain.value = 0;
    ssrc.connect(this.seaFilter).connect(this.seaGain).connect(this.master);
    ssrc.start(0, 0.7);
    // Bruissement des arbres : bruit aigu, par rafales.
    const lsrc = ctx.createBufferSource();
    lsrc.buffer = this.noise;
    lsrc.loop = true;
    lsrc.playbackRate.value = 1.15;
    const lf = ctx.createBiquadFilter();
    lf.type = 'bandpass';
    lf.frequency.value = 2600;
    lf.Q.value = 0.45;
    this.leafGain = ctx.createGain();
    this.leafGain.gain.value = 0;
    lsrc.connect(lf).connect(this.leafGain).connect(this.master);
    lsrc.start(0, 1.3);
    // Vent : bruit filtré passe-bas, fréquence et volume selon la vitesse.
    const wsrc = ctx.createBufferSource();
    wsrc.buffer = this.noise;
    wsrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 300;
    this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wsrc.connect(this.windFilter).connect(this.windGain).connect(this.bus);
    wsrc.start();
    // Pluie : bruit passe-haut.
    const rsrc = ctx.createBufferSource();
    rsrc.buffer = this.noise;
    rsrc.loop = true;
    rsrc.playbackRate.value = 1.3;
    const rf = ctx.createBiquadFilter();
    rf.type = 'highpass';
    rf.frequency.value = 1800;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rsrc.connect(rf).connect(this.rainGain).connect(this.master);
    rsrc.start();
    // Foule : brouhaha de voix (bruit filtré autour de 800 Hz), volume selon la densité du public.
    const csrc = ctx.createBufferSource();
    csrc.buffer = this.noise;
    csrc.loop = true;
    csrc.playbackRate.value = 0.8;
    const cf = ctx.createBiquadFilter();
    cf.type = 'bandpass';
    cf.frequency.value = 820;
    cf.Q.value = 0.9;
    this.crowdGain = ctx.createGain();
    this.crowdGain.gain.value = 0;
    csrc.connect(cf).connect(this.crowdGain).connect(this.master);
    csrc.start();
    // Pneus (0.13.9) : chuintement du bruit filtré autour de 300–900 Hz selon la vitesse, plus fort
    // et plus grenu sur une petite route (gravillons), martelé sur les pavés.
    const tsrc = ctx.createBufferSource();
    tsrc.buffer = this.noise;
    tsrc.loop = true;
    tsrc.playbackRate.value = 1.05;
    this.tyreFilter = ctx.createBiquadFilter();
    this.tyreFilter.type = 'bandpass';
    this.tyreFilter.frequency.value = 400;
    this.tyreFilter.Q.value = 0.8;
    this.tyreGain = ctx.createGain();
    this.tyreGain.gain.value = 0;
    tsrc.connect(this.tyreFilter).connect(this.tyreGain).connect(this.bus);
    tsrc.start(0, 0.4);
    // Voiture qui passe : grondement (bruit passe-bas) selon la distance.
    const vsrc = ctx.createBufferSource();
    vsrc.buffer = this.noise;
    vsrc.loop = true;
    vsrc.playbackRate.value = 0.6;
    const vf = ctx.createBiquadFilter();
    vf.type = 'lowpass';
    vf.frequency.value = 520;
    this.carGain = ctx.createGain();
    this.carGain.gain.value = 0;
    vsrc.connect(vf).connect(this.carGain).connect(this.master);
    vsrc.start();
  }

  update(dt: number, s: SoundInput): void {
    const ctx = this.ctx;
    if (!ctx || !this.enabled || ctx.state !== 'running' || !this.windGain || !this.windFilter || !this.rainGain) return;
    const t = ctx.currentTime;
    const wl = windLevel(s.speedKmh);
    this.windGain.gain.setTargetAtTime(0.02 + wl * 0.5, t, 0.3);
    this.windFilter.frequency.setTargetAtTime(250 + wl * 1100, t, 0.3);
    this.rainGain.gain.setTargetAtTime(s.ambiance === 'pluie' ? 0.16 : 0, t, 0.6);
    this.clock += dt;
    const calm = s.ambiance === 'pluie' ? 0.6 : 1;
    // Ressac : plus fort quand on roule doucement (le vent le couvre au-delà de 35 km/h).
    const sea = Math.max(0, Math.min(1, s.sea ?? 0));
    const sw = swell(this.clock);
    this.seaGain?.gain.setTargetAtTime(sea * calm * 0.3 * sw * (1 - wl * 0.5), t, 0.4);
    this.seaFilter?.frequency.setTargetAtTime(380 + sw * 700, t, 0.5);
    // Arbres : rafales lentes.
    const gust = 0.55 + 0.45 * Math.sin(this.clock * 0.31) * Math.sin(this.clock * 0.113 + 1.3);
    const forest = Math.max(0, Math.min(1, s.forest ?? 0));
    this.leafGain?.gain.setTargetAtTime(forest * 0.07 * gust, t, 0.8);
    // Écho : sur un pont (tablier, parapets), un peu entre les façades d'un bourg.
    const echo = Math.max((s.bridge ?? 0) * 0.55, (s.town ?? 0) * (s.city ? 0.18 : 0.12));
    this.echoGain?.gain.setTargetAtTime(echo, t, 0.25);
    const near = Math.max(0, 1 - (s.car ?? Infinity) / 70);
    if (this.carGain) this.carGain.gain.setTargetAtTime(near * near * 0.6, t, 0.12);
    // Cloches de vache d'un troupeau proche.
    if ((s.herd ?? Infinity) < 110) {
      this.herdT -= dt;
      if (this.herdT <= 0) {
        this.cowbell(t + 0.05, 0.5 * (1 - (s.herd ?? 0) / 110));
        this.herdT = 1.5 + Math.random() * 4;
      }
    }
    // Foule : brouhaha qui enfle et retombe, sifflets et cloches de vache de temps en temps.
    const crowd = Math.max(0, Math.min(1, s.crowd ?? 0));
    if (this.crowdGain) this.crowdGain.gain.setTargetAtTime(crowd * (0.28 + Math.random() * 0.14), t, 0.25);
    if (crowd > 0.08) {
      this.crowdT -= dt * crowd;
      if (this.crowdT <= 0) {
        if (Math.random() < 0.55) this.whistle(t + 0.05, crowd);
        else this.cowbell(t + 0.05, crowd);
        this.crowdT = 0.5 + Math.random() * 1.6;
      }
    }
    // Pneus sur la route.
    if (this.tyreGain && this.tyreFilter) {
      const v = s.speedKmh;
      const surf = s.surface ?? 'route';
      const wet = s.ambiance === 'pluie';
      const lvl = Math.min(1, Math.max(0, (v - 3) / 40)) * (surf === 'paves' ? 0.34 : surf === 'terre' ? 0.3 : surf === 'petite' ? 0.2 : surf === 'bourg' ? 0.17 : 0.11) * (wet ? 1.7 : 1);
      const am = surf === 'paves' ? 0.55 + 0.45 * Math.abs(Math.sin(t * Math.PI * (v / 3.6 / 0.16))) : surf === 'bourg' ? 0.75 + 0.25 * Math.sin(t * Math.PI * 2 * (v / 3.6 / 0.14)) : 1;
      this.tyreGain.gain.setTargetAtTime(lvl * am, t, 0.08);
      this.tyreFilter.frequency.setTargetAtTime((wet ? 1400 : surf === 'paves' ? 210 : surf === 'terre' ? 700 : surf === 'petite' ? 520 : 330) + v * (wet ? 30 : 12), t, 0.2);
      // Gravillons qui craquent sous les pneus.
      if ((surf === 'petite' || surf === 'paves' || surf === 'terre') && v > 6) {
        this.gritT -= dt * (v / 10) * (surf === 'terre' ? 3 : 1);
        while (this.gritT <= 0) {
          this.click(t + Math.random() * 0.05, 0.012 + Math.random() * 0.02);
          this.gritT += 0.05 + Math.random() * 0.25;
        }
      }
    }
    // Roue libre : on roule sans pédaler.
    if (s.cadenceRpm < 8 && s.speedKmh > 4) {
      this.clickT -= dt;
      const rate = freewheelRate(s.speedKmh);
      while (this.clickT <= 0) {
        this.click(t + Math.max(0, this.clickT + dt), 0.05);
        this.clickT += 1 / rate;
      }
    } else this.clickT = 0;
    // Oiseaux : le jour (et le soir), hors ville, sans pluie.
    if (!s.city && (s.ambiance === 'jour' || s.ambiance === 'soir')) {
      this.birdT -= dt;
      if (this.birdT <= 0) {
        this.bird(t + 0.05);
        this.birdT = 2 + Math.random() * 7;
      }
    }
    // Cloche (village, église) : rare en campagne, plus souvent et plus proche dans un bourg.
    const town = Math.max(0, Math.min(1, s.town ?? 0));
    this.bellT -= dt * (1 + town * 3);
    if (this.bellT <= 0) {
      if (s.ambiance !== 'pluie') this.bell(t + 0.05, s.city, town > 0.5 ? 2.2 : 1);
      this.bellT = 70 + Math.random() * 90;
    }
  }

  private click(at: number, vol: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 3800;
    f.Q.value = 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0005, at + 0.012);
    src.connect(f).connect(g).connect(this.bus ?? this.master!);
    src.start(at, Math.random() * 1.5, 0.02);
  }

  /** Sifflet ou « hou ! » d'encouragement. */
  private whistle(at: number, vol: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    const f0 = 1500 + Math.random() * 900;
    o.frequency.setValueAtTime(f0, at);
    o.frequency.linearRampToValueAtTime(f0 * (1.25 + Math.random() * 0.3), at + 0.25);
    o.frequency.linearRampToValueAtTime(f0 * 0.9, at + 0.45);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.03 * vol, at + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pan) {
      pan.pan.value = Math.random() * 1.6 - 0.8;
      o.connect(g).connect(pan).connect(this.master!);
    } else o.connect(g).connect(this.master!);
    o.start(at);
    o.stop(at + 0.55);
  }

  /** Cloche de vache agitée (deux partiels métalliques, trois à cinq coups). */
  private cowbell(at: number, vol: number): void {
    const ctx = this.ctx!;
    const hits = 3 + Math.floor(Math.random() * 3);
    const base = 540 + Math.random() * 120;
    for (let k = 0; k < hits; k++) {
      const s = at + k * (0.11 + Math.random() * 0.05);
      for (const m of [1, 1.48]) {
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = base * m;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, s);
        g.gain.exponentialRampToValueAtTime(0.006 * vol, s + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, s + 0.18);
        o.connect(g).connect(this.master!);
        o.start(s);
        o.stop(s + 0.2);
      }
    }
  }

  private bird(at: number): void {
    const ctx = this.ctx!;
    const notes = 2 + Math.floor(Math.random() * 4);
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pan) pan.pan.value = Math.random() * 1.6 - 0.8;
    const base = 2600 + Math.random() * 1800;
    const vol = 0.012 + Math.random() * 0.02;
    for (let k = 0; k < notes; k++) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      const s = at + k * (0.09 + Math.random() * 0.06);
      const f0 = base * (0.9 + Math.random() * 0.25);
      o.frequency.setValueAtTime(f0, s);
      o.frequency.exponentialRampToValueAtTime(f0 * (Math.random() < 0.5 ? 1.35 : 0.75), s + 0.07);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(vol, s + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.08);
      o.connect(g);
      if (pan) g.connect(pan);
      else g.connect(this.master!);
      o.start(s);
      o.stop(s + 0.1);
    }
    pan?.connect(this.master!);
  }

  private bell(at: number, city: boolean, near = 1): void {
    const ctx = this.ctx!;
    const strokes = city ? 3 : 2 + Math.floor(Math.random() * 3);
    const f = 440 + Math.random() * 120;
    for (let k = 0; k < strokes; k++) {
      const s = at + k * 1.6;
      // Partiels inharmoniques d'une cloche.
      for (const [m, v] of [[0.5, 0.5], [1, 1], [1.19, 0.5], [1.5, 0.35], [2, 0.3], [2.74, 0.15]] as const) {
        const o = ctx.createOscillator();
        o.frequency.value = f * m;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, s);
        g.gain.exponentialRampToValueAtTime(0.012 * v * near, s + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, s + 2.4 / m);
        o.connect(g).connect(this.master!);
        o.start(s);
        o.stop(s + 2.5 / m);
      }
    }
  }

  dispose(): void {
    void this.ctx?.close();
    this.ctx = null;
  }
}
