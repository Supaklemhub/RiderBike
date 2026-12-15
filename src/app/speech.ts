// RiderBike — annonces vocales et bips (changements de bloc).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { log } from '../ble/log';
import { profile } from './profile';

let ctx: AudioContext | null = null;
let voice: SpeechSynthesisVoice | null = null;
/** Voix du commentateur de course (0.8.0) : une autre voix française si l'appareil en a une. */
let speakerVoice: SpeechSynthesisVoice | null = null;

// ------------------------------------------------------------------ choix des voix (0.8.2)

/** Ton du commentateur : débit et hauteur passés à la synthèse. */
export type SpeakerStyle = 'reportage' | 'calme' | 'grave' | 'emballe';
export const SPEAKER_STYLES: Record<SpeakerStyle, { label: string; rate: number; pitch: number }> = {
  reportage: { label: 'Reportage', rate: 1.16, pitch: 1.25 },
  calme: { label: 'Posé', rate: 1.0, pitch: 1.0 },
  grave: { label: 'Grave', rate: 1.05, pitch: 0.75 },
  emballe: { label: 'Emballé', rate: 1.3, pitch: 1.45 },
};
/** Débit du coach et des annonces de séance. */
export type CoachPace = 'lent' | 'normal' | 'rapide';
export const COACH_PACES: Record<CoachPace, { label: string; rate: number }> = {
  lent: { label: 'Lent', rate: 0.92 },
  normal: { label: 'Normal', rate: 1.05 },
  rapide: { label: 'Rapide', rate: 1.2 },
};

/** Voix choisies (clé `riderbike.voix`) : identifiants `voiceURI`, vides = automatique. */
export interface VoiceSetup {
  coach: string;
  coachPace: CoachPace;
  speaker: string;
  style: SpeakerStyle;
}
const VOICE_KEY = 'riderbike.voix';

export function loadVoiceSetup(): VoiceSetup {
  try {
    const v = JSON.parse(localStorage.getItem(VOICE_KEY) ?? '{}') as Partial<VoiceSetup>;
    return {
      coach: typeof v.coach === 'string' ? v.coach : '',
      coachPace: v.coachPace && v.coachPace in COACH_PACES ? v.coachPace : 'normal',
      speaker: typeof v.speaker === 'string' ? v.speaker : '',
      style: v.style && v.style in SPEAKER_STYLES ? v.style : 'reportage',
    };
  } catch {
    return { coach: '', coachPace: 'normal', speaker: '', style: 'reportage' };
  }
}

let setup = loadVoiceSetup();

export function saveVoiceSetup(patch: Partial<VoiceSetup>): VoiceSetup {
  setup = { ...setup, ...patch };
  try {
    localStorage.setItem(VOICE_KEY, JSON.stringify(setup));
  } catch {
    /* stockage plein */
  }
  pickVoice();
  return setup;
}

export function voiceSetup(): VoiceSetup {
  return setup;
}

/** Voix proposées : françaises d'abord (fr-FR en tête) ; toutes si l'appareil n'en a aucune. */
export function availableVoices(): SpeechSynthesisVoice[] {
  if (!('speechSynthesis' in window)) return [];
  const all = speechSynthesis.getVoices();
  const fr = all.filter((v) => v.lang.toLowerCase().startsWith('fr'));
  const list = fr.length ? fr : all;
  const rank = (v: SpeechSynthesisVoice): number => (v.lang === 'fr-FR' ? 0 : 1);
  return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'fr'));
}

/** Appelle `cb` quand la liste des voix change (chargée tard sur Chrome et Safari). */
export function onVoices(cb: () => void): void {
  if (!('speechSynthesis' in window)) return;
  try {
    speechSynthesis.addEventListener('voiceschanged', cb);
  } catch {
    /* ancien Safari : seulement onvoiceschanged, déjà pris par pickVoice */
  }
}

function pickVoice(): void {
  if (!('speechSynthesis' in window)) return;
  const voices = speechSynthesis.getVoices();
  const byUri = (uri: string): SpeechSynthesisVoice | null => (uri ? (voices.find((v) => v.voiceURI === uri) ?? null) : null);
  voice = byUri(setup.coach) ?? voices.find((v) => v.lang === 'fr-FR') ?? voices.find((v) => v.lang.startsWith('fr')) ?? null;
  speakerVoice = byUri(setup.speaker) ?? voices.find((v) => v.lang.startsWith('fr') && v !== voice) ?? voice;
}

/** À appeler depuis un geste (iOS n'autorise le son qu'après une action de l'utilisateur). */
export function unlockAudio(): void {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AC && !ctx) ctx = new AC();
    void ctx?.resume();
  } catch {
    /* pas de son */
  }
  if ('speechSynthesis' in window) {
    pickVoice();
    speechSynthesis.onvoiceschanged = pickVoice;
    // Une phrase vide « réveille » la synthèse sur iOS.
    const u = new SpeechSynthesisUtterance('');
    speechSynthesis.speak(u);
  }
}

/** Dit une phrase ; `queue` : à la suite de ce qui se dit déjà (sinon le coupe). */
export function say(text: string, queue = false, force = false): void {
  if (!profile.voice && !force) return;
  log(`Annonce : ${text}`);
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'fr-FR';
  if (!voice) pickVoice();
  if (voice) {
    u.voice = voice;
    u.lang = voice.lang;
  }
  u.rate = COACH_PACES[setup.coachPace].rate;
  if (!queue) speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

/**
 * Commentateur de course : autre voix (si possible), ton choisi (`SPEAKER_STYLES`, reportage par défaut).
 * `urgent` coupe ce qui se dit ; sinon la phrase est abandonnée si quelqu'un parle déjà.
 */
export function shout(text: string, urgent = false, force = false): void {
  if (!profile.voice && !force) return;
  log(`Commentateur : ${text}`);
  if (!('speechSynthesis' in window)) return;
  if (!urgent && speechSynthesis.speaking) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'fr-FR';
  if (!speakerVoice) pickVoice();
  if (speakerVoice) {
    u.voice = speakerVoice;
    u.lang = speakerVoice.lang;
  }
  const st = SPEAKER_STYLES[setup.style];
  u.rate = st.rate;
  u.pitch = st.pitch;
  if (urgent) speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

/** Vrai si la synthèse parle (le coach attend alors la seconde suivante). */
export function speaking(): boolean {
  return 'speechSynthesis' in window && speechSynthesis.speaking;
}

export function beep(freq = 880, ms = 120): void {
  if (!profile.voice || !ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.25, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + ms / 1000);
  o.connect(g).connect(ctx.destination);
  o.start();
  o.stop(ctx.currentTime + ms / 1000);
}
