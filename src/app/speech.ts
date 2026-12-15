// RiderBike — annonces vocales et bips (changements de bloc).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { log } from '../ble/log';
import { profile } from './profile';

let ctx: AudioContext | null = null;
let voice: SpeechSynthesisVoice | null = null;

function pickVoice(): void {
  if (!('speechSynthesis' in window)) return;
  const voices = speechSynthesis.getVoices();
  voice = voices.find((v) => v.lang === 'fr-FR') ?? voices.find((v) => v.lang.startsWith('fr')) ?? null;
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
export function say(text: string, queue = false): void {
  if (!profile.voice) return;
  log(`Annonce : ${text}`);
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'fr-FR';
  if (voice) u.voice = voice;
  u.rate = 1.05;
  if (!queue) speechSynthesis.cancel();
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
